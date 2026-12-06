import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  Lock,
  ShieldCheck,
  RefreshCw,
  Loader2,
  XCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
} from 'lucide-react';
import api from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { PageLoader } from '../../components/common/LoadingSkeleton';
import { formatINR, getErrorMessage } from '../../utils/formatters';
import { loadRazorpayCheckout } from '../../utils/razorpayLoader';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const generateIdempotencyKey = (prefix = 'pay') => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

export default function PaymentCheckoutPage() {
  useDocumentTitle('Secure Payment');
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { clearCartLocal, refreshCart } = useCart();
  const { toast } = useToast();

  const [order, setOrder] = useState(null);
  const [payment, setPayment] = useState(null);
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [feedback, setFeedback] = useState(null); // { type: 'error'|'info'|'warning', message: string }

  const inFlightRef = useRef(false);
  const attemptKeyRef = useRef('');

  const syncAuthoritativeStatus = useCallback(
    async ({ silent = false } = {}) => {
      if (!orderId) return null;
      try {
        if (!silent) setCheckingStatus(true);
        const { data } = await api.get(`/payments/orders/${orderId}/status`);
        setOrder(data.order);
        setPayment(data.payment || null);

        if (data.paymentStatus === 'paid' || data.order?.paymentStatus === 'paid') {
          clearCartLocal();
          await refreshCart();
          if (data.recovered) {
            toast.success('Payment confirmed via gateway verification.');
          }
          navigate(`/order-confirmation/${data.order._id}`, {
            replace: true,
            state: { order: data.order, payment: data.payment },
          });
          return data;
        }
        return data;
      } catch (err) {
        if (!silent) {
          const msg = getErrorMessage(err, 'Unable to fetch payment status.');
          setFeedback({ type: 'error', message: msg });
        }
        return null;
      } finally {
        if (!silent) setCheckingStatus(false);
      }
    },
    [orderId, clearCartLocal, refreshCart, navigate, toast]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const [cfgRes] = await Promise.all([
          api.get('/payments/config').catch(() => ({ data: { paymentConfig: null } })),
          syncAuthoritativeStatus({ silent: true }),
        ]);
        if (active) {
          setPaymentConfig(cfgRes.data?.paymentConfig || null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [syncAuthoritativeStatus]);

  const handleLaunchGateway = async () => {
    if (inFlightRef.current || processing || verifying || !order) return;

    inFlightRef.current = true;
    setProcessing(true);
    setFeedback(null);

    try {
      if (!attemptKeyRef.current) {
        attemptKeyRef.current = generateIdempotencyKey('rzpord');
      }

      // 1. Create or idempotently reuse server-side Razorpay payment order
      const { data } = await api.post(
        '/payments/orders',
        { orderId: order._id },
        { headers: { 'Idempotency-Key': attemptKeyRef.current } }
      );

      const checkout = data.checkout;
      setPayment(data.payment || null);

      if (!checkout?.keyId || !checkout?.gatewayOrderId) {
        throw new Error('Gateway checkout details are unavailable. Please contact concierge.');
      }

      // 2. Load official Razorpay Checkout.js SDK dynamically
      const sdkLoaded = await loadRazorpayCheckout();
      if (!sdkLoaded || typeof window.Razorpay !== 'function') {
        setFeedback({
          type: 'warning',
          message:
            'Razorpay Checkout SDK could not be loaded (check internet connection or script blocker). Your order is safely saved — retry once online or check status below.',
        });
        return;
      }

      // 3. Open official Razorpay modal using ONLY public keyId and server-created gatewayOrderId
      const rzp = new window.Razorpay({
        key: checkout.keyId,
        amount: checkout.amountPaise,
        currency: checkout.currency,
        name: 'DIORA Atelier',
        description: `Order ${checkout.orderNumber}`,
        order_id: checkout.gatewayOrderId,
        prefill: checkout.prefill,
        notes: {
          orderNumber: checkout.orderNumber,
        },
        theme: {
          color: '#9F8046',
        },
        handler: async (response) => {
          // NEVER trust frontend callback alone — verify cryptographically on the backend
          setVerifying(true);
          setFeedback({
            type: 'info',
            message: 'Verifying your payment signature with DIORA servers...',
          });
          try {
            const verifyRes = await api.post('/payments/verify', {
              orderId: order._id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            if (verifyRes.data?.verified) {
              clearCartLocal();
              await refreshCart();
              toast.success('Payment verified and order confirmed.');
              navigate(`/order-confirmation/${order._id}`, {
                replace: true,
                state: { order: verifyRes.data.order, payment: verifyRes.data.payment },
              });
            }
          } catch (verifyErr) {
            const msg = getErrorMessage(
              verifyErr,
              'Payment verification could not be completed immediately. Click "Check Payment Status" to reconcile.'
            );
            setFeedback({ type: 'error', message: msg });
            toast.error(msg);
          } finally {
            setVerifying(false);
            inFlightRef.current = false;
            setProcessing(false);
          }
        },
        modal: {
          ondismiss: () => {
            inFlightRef.current = false;
            setProcessing(false);
            setFeedback({
              type: 'info',
              message:
                'Payment window closed before confirmation. If funds were debited, click "Check Payment Status" to recover automatically.',
            });
          },
        },
      });

      rzp.on('payment.failed', (failureEvt) => {
        attemptKeyRef.current = '';
        inFlightRef.current = false;
        setProcessing(false);
        const reason =
          failureEvt?.error?.description ||
          failureEvt?.error?.reason ||
          'Payment did not succeed. Your shopping bag and order remain preserved for retry.';
        setFeedback({ type: 'error', message: reason });
        toast.error(reason);
      });

      rzp.open();
    } catch (err) {
      const msg = getErrorMessage(err, 'Unable to initialize secure payment.');
      setFeedback({ type: 'error', message: msg });
      toast.error(msg);
      inFlightRef.current = false;
      setProcessing(false);
    }
  };

  if (loading) {
    return <PageLoader label="Loading authoritative order & payment status..." />;
  }

  if (!order) {
    return (
      <div className="diora-container py-20 text-center max-w-md">
        <h1 className="font-serif text-3xl text-ink mb-3">Order Not Found</h1>
        <p className="text-sm text-muted mb-6">
          We could not locate this payment session. Check your order history or return to checkout.
        </p>
        <div className="flex items-center justify-center gap-3">
          <Link to="/account?tab=orders" className="btn-primary">
            View My Orders
          </Link>
          <Link to="/checkout" className="btn-secondary">
            Checkout
          </Link>
        </div>
      </div>
    );
  }

  const isCancelled = order.orderStatus === 'cancelled';
  const gatewayReady = Boolean(paymentConfig?.gatewayReady);

  return (
    <div className="min-h-[80vh] bg-cream py-10 sm:py-14">
      <div className="diora-container max-w-4xl">
        <div className="bg-ink text-warmwhite px-5 py-3.5 mb-8 flex flex-wrap items-center justify-between gap-2 border border-gold/40">
          <div className="flex items-center gap-2.5 text-xs">
            <ShieldCheck className="w-4 h-4 text-gold shrink-0" />
            <span className="uppercase tracking-luxury font-semibold text-sand">
              {paymentConfig?.mode === 'live' ? 'RAZORPAY SECURE PAYMENT' : 'RAZORPAY SANDBOX CHECKOUT'}
            </span>
            <span className="text-cream/75 hidden sm:inline">
              — Server-verified signature &amp; webhook protection.
            </span>
          </div>
          <span className="text-[10px] uppercase tracking-editorial text-gold">
            {paymentConfig?.currency || 'INR'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 bg-warmwhite border border-beige p-6 sm:p-8 shadow-soft space-y-6">
            <div className="flex items-center justify-between border-b border-beige pb-4">
              <div>
                <p className="text-[10px] uppercase tracking-editorial text-gold">
                  Order {order.orderNumber}
                </p>
                <h1 className="font-serif text-3xl text-ink">Complete Secure Payment</h1>
              </div>
              <Lock className="w-5 h-5 text-gold" />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">Order Status:</span>
              <StatusBadge status={order.orderStatus} />
              <span className="text-muted ml-2">Payment Status:</span>
              <StatusBadge status={order.paymentStatus} />
            </div>

            {!gatewayReady && (
              <div className="p-4 border border-gold/50 bg-gold/10 text-xs text-ink space-y-2">
                <div className="flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 text-gold-dark shrink-0" />
                  <span>Online Payment Gateway Temporarily Unavailable</span>
                </div>
                <p className="text-muted leading-relaxed">
                  Online Razorpay checkout is not active in this environment yet. You may return to
                  checkout to select Cash on Delivery or try again once the gateway is enabled.
                </p>
              </div>
            )}

            {feedback && (
              <div
                className={`p-4 border text-xs space-y-1.5 ${
                  feedback.type === 'error'
                    ? 'border-terracotta/40 bg-terracotta/5 text-ink'
                    : feedback.type === 'warning'
                      ? 'border-gold/50 bg-gold/10 text-ink'
                      : 'border-beige bg-cream text-ink'
                }`}
              >
                <div className="flex items-center gap-2 font-medium">
                  {feedback.type === 'error' ? (
                    <XCircle className="w-4 h-4 text-terracotta shrink-0" />
                  ) : feedback.type === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-gold-dark shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
                  )}
                  <span>{feedback.message}</span>
                </div>
                {payment?.gatewayOrderId && (
                  <p className="font-mono text-[11px] text-muted">
                    Gateway Order: {payment.gatewayOrderId}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-3 pt-2">
              {!isCancelled && (
                <button
                  type="button"
                  disabled={processing || verifying || !gatewayReady}
                  onClick={handleLaunchGateway}
                  className="btn-primary w-full py-4"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Verifying Payment Signature...
                    </>
                  ) : processing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Initializing Razorpay Checkout...
                    </>
                  ) : (
                    <>
                      <Lock className="w-4 h-4" /> Pay {formatINR(order.totalAmount)} via Razorpay
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                disabled={checkingStatus || verifying}
                onClick={() => syncAuthoritativeStatus({ silent: false })}
                className="btn-secondary w-full py-3 text-xs"
              >
                {checkingStatus ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking Authoritative Status...
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" /> Check / Recover Payment Status
                  </>
                )}
              </button>

              <Link
                to="/checkout"
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink pt-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Return to Checkout
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-warmwhite border border-beige p-6 space-y-5">
              <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
                Authoritative Order Summary
              </h2>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">Items</span>
                  <span>{order.items?.reduce((s, i) => s + i.quantity, 0) || 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Subtotal</span>
                  <span>{formatINR(order.subtotal)}</span>
                </div>
                {order.discount > 0 && (
                  <div className="flex justify-between text-forest">
                    <span>Discount</span>
                    <span>-{formatINR(order.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted">Shipping</span>
                  <span>{order.shippingFee === 0 ? 'Complimentary' : formatINR(order.shippingFee)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">GST</span>
                  <span>{formatINR(order.tax)}</span>
                </div>
                <div className="flex justify-between text-lg font-semibold text-ink pt-3 border-t border-beige">
                  <span>Payable Total</span>
                  <span>{formatINR(order.totalAmount)}</span>
                </div>
              </div>

              {order.shippingAddress && (
                <div className="pt-4 border-t border-beige text-xs text-muted space-y-1">
                  <p className="uppercase tracking-editorial text-[10px] text-gold font-semibold">
                    Delivering To
                  </p>
                  <p className="text-ink font-medium">{order.shippingAddress.fullName}</p>
                  <p>
                    {order.shippingAddress.line1}, {order.shippingAddress.city},{' '}
                    {order.shippingAddress.state} — {order.shippingAddress.postalCode}
                  </p>
                  <p>{order.shippingAddress.phone}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
