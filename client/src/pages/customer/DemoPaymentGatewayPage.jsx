import { useState, useRef, useEffect } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import {
  ShieldAlert,
  Smartphone,
  CreditCard,
  Banknote,
  Lock,
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowLeft,
} from 'lucide-react';
import api from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useToast } from '../../context/ToastContext';
import { formatINR, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const CARD_SCENARIOS = [
  {
    id: 'SUCCESS',
    label: 'Demo Visa •••• 4242',
    ref: '4242',
    outcome: 'Instant Payment Success',
    badge: 'Approved',
  },
  {
    id: 'INSUFFICIENT_FUNDS',
    label: 'Demo Card •••• 0002',
    ref: '0002',
    outcome: 'Simulates Insufficient Balance Failure',
    badge: 'Fail Test',
  },
  {
    id: 'DECLINED',
    label: 'Demo Card •••• 4000',
    ref: '4000',
    outcome: 'Simulates Issuer Decline',
    badge: 'Decline Test',
  },
];

const UPI_SCENARIOS = [
  { id: 'SUCCESS', handle: 'success@diorademo', outcome: 'Instant UPI Approval' },
  { id: 'DECLINED', handle: 'decline@diorademo', outcome: 'Simulated UPI Bank Decline' },
  { id: 'INSUFFICIENT_FUNDS', handle: 'lowbal@diorademo', outcome: 'Simulated Low Balance' },
];

const generateIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `chk-${crypto.randomUUID()}`;
  }
  return `chk-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

export default function DemoPaymentGatewayPage() {
  useDocumentTitle('DEMO Payment Gateway');
  const location = useLocation();
  const navigate = useNavigate();
  const { cart, clearCartLocal, refreshCart } = useCart();
  const { toast } = useToast();

  const checkoutState = location.state;

  const [method, setMethod] = useState(checkoutState?.paymentMethod || 'UPI');
  const [scenario, setScenario] = useState('SUCCESS');
  const [demoUpiHandle, setDemoUpiHandle] = useState('success@diorademo');
  const [demoCardHolder, setDemoCardHolder] = useState('DEMO TEST CUSTOMER');
  const [demoCardPreset, setDemoCardPreset] = useState(CARD_SCENARIOS[0]);

  const [processing, setProcessing] = useState(false);
  const [result, setResult] = useState(null); // { status: 'failed'|'cancelled', payment, message }
  const [demoDisabled, setDemoDisabled] = useState(false);
  const attemptKeyRef = useRef({ signature: '', key: '' });

  useEffect(() => {
    api
      .get('/payments/config')
      .then(({ data }) => {
        if (data?.paymentConfig?.demoEnabled === false) {
          setDemoDisabled(true);
        }
      })
      .catch(() => {});
  }, []);

  if (demoDisabled) {
    return (
      <div className="diora-container py-20 text-center max-w-md">
        <h1 className="font-serif text-3xl text-ink mb-3">Demo Payments Disabled</h1>
        <p className="text-sm text-muted mb-6">
          Simulated demo payments are disabled in production environments. Please complete your
          order through DIORA&apos;s verified Razorpay checkout.
        </p>
        <Link to="/checkout" className="btn-primary">
          Proceed to Secure Checkout
        </Link>
      </div>
    );
  }

  if (!checkoutState?.addressId) {
    return (
      <div className="diora-container py-20 text-center max-w-md">
        <h1 className="font-serif text-3xl text-ink mb-3">Checkout Session Required</h1>
        <p className="text-sm text-muted mb-6">
          Please confirm your delivery address on the checkout page before launching the Demo
          Payment Gateway.
        </p>
        <Link to="/checkout" className="btn-primary">
          Return to Checkout
        </Link>
      </div>
    );
  }

  const payableAmount = checkoutState.summary?.totalAmount || cart.totalAmount;

  const executeSimulation = async (overrideScenario) => {
    if (processing) return;
    const activeScenario = overrideScenario || (method === 'COD' ? 'SUCCESS' : scenario);
    const demoRef =
      method === 'UPI' ? demoUpiHandle : method === 'CARD' ? demoCardPreset.ref : 'COD';

    const signature = `${checkoutState.addressId}:${method}:${activeScenario}:${checkoutState.couponCode || ''}`;
    if (attemptKeyRef.current.signature !== signature || !attemptKeyRef.current.key) {
      attemptKeyRef.current = { signature, key: generateIdempotencyKey() };
    }
    const idempotencyKey = attemptKeyRef.current.key;

    setProcessing(true);
    setResult(null);

    // Realistic gateway processing delay
    await new Promise((r) => setTimeout(r, 1100));

    try {
      const { data } = await api.post(
        '/payments/simulate',
        {
          method,
          demoScenario: activeScenario,
          demoReference: demoRef,
          addressId: checkoutState.addressId,
          couponCode: checkoutState.couponCode || '',
          notes: checkoutState.notes || '',
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        }
      );

      if (data.success && data.order) {
        clearCartLocal();
        await refreshCart();
        toast.success(data.message);
        navigate(`/order-confirmation/${data.order._id}`, {
          replace: true,
          state: { order: data.order, payment: data.payment },
        });
      } else {
        // Rotate key after a completed simulated failure so an intentional user retry creates a fresh attempt
        attemptKeyRef.current = { signature: '', key: '' };
        setResult({
          status: data.paymentStatus || 'failed',
          message: data.message,
          payment: data.payment,
        });
        toast.error(data.message || 'Simulated payment did not complete.');
      }
    } catch (err) {
      const msg = getErrorMessage(err, 'Payment simulation error.');
      setResult({ status: 'failed', message: msg, payment: null });
      toast.error(msg);
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="min-h-[82vh] bg-cream py-10 sm:py-14">
      <div className="diora-container max-w-4xl">
        {/* Prominent DEMO Banner */}
        <div className="bg-ink text-warmwhite px-5 py-3.5 mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border border-gold/40">
          <div className="flex items-center gap-2.5 text-xs">
            <ShieldAlert className="w-4 h-4 text-gold shrink-0" />
            <span className="uppercase tracking-luxury font-semibold text-sand">
              DEMO PAYMENT ENVIRONMENT
            </span>
            <span className="text-cream/75 hidden md:inline">
              — Simulated gateway only. Never enter real card numbers, CVVs, or UPI PINs.
            </span>
          </div>
          <span className="text-[10px] uppercase tracking-editorial text-gold">
            Sandbox Mode v1.0
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Gateway Controls */}
          <div className="lg:col-span-7 bg-warmwhite border border-beige p-6 sm:p-8 shadow-soft space-y-6">
            <div className="flex items-center justify-between border-b border-beige pb-4">
              <div>
                <p className="text-[10px] uppercase tracking-editorial text-gold">
                  DIORA Simulated Pay
                </p>
                <h1 className="font-serif text-3xl text-ink">Complete Demo Payment</h1>
              </div>
              <Lock className="w-5 h-5 text-gold" />
            </div>

            {/* Method Tabs */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'UPI', label: 'Demo UPI', icon: Smartphone },
                { id: 'CARD', label: 'Demo Card', icon: CreditCard },
                { id: 'COD', label: 'Cash on Delivery', icon: Banknote },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={processing}
                  onClick={() => {
                    setMethod(m.id);
                    setScenario('SUCCESS');
                    setResult(null);
                  }}
                  className={`flex flex-col items-center justify-center gap-1.5 py-3.5 px-2 border text-xs uppercase tracking-wider transition-all ${
                    method === m.id
                      ? 'border-ink bg-ink text-warmwhite'
                      : 'border-beige text-ink hover:border-gold bg-warmwhite'
                  }`}
                >
                  <m.icon className="w-4 h-4" />
                  <span>{m.label}</span>
                </button>
              ))}
            </div>

            {/* Method-specific Test Inputs */}
            {method === 'UPI' && (
              <div className="space-y-4">
                <div>
                  <label className="diora-label">Select Test UPI Scenario</label>
                  <div className="space-y-2">
                    {UPI_SCENARIOS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setScenario(opt.id);
                          setDemoUpiHandle(opt.handle);
                        }}
                        className={`w-full text-left px-4 py-3 border flex items-center justify-between transition-colors ${
                          scenario === opt.id
                            ? 'border-gold bg-cream/80'
                            : 'border-beige hover:border-sand'
                        }`}
                      >
                        <div>
                          <p className="text-sm font-medium text-ink font-mono">{opt.handle}</p>
                          <p className="text-xs text-muted">{opt.outcome}</p>
                        </div>
                        <span
                          className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border ${
                            opt.id === 'SUCCESS'
                              ? 'border-forest/40 text-forest bg-forest/10'
                              : 'border-terracotta/40 text-terracotta bg-terracotta/10'
                          }`}
                        >
                          {opt.id === 'SUCCESS' ? 'Success' : 'Fail Test'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="diora-label">Demo UPI ID (Test-Only Input)</label>
                  <input
                    type="text"
                    value={demoUpiHandle}
                    onChange={(e) => setDemoUpiHandle(e.target.value)}
                    placeholder="success@diorademo"
                    className="diora-input font-mono text-sm"
                  />
                </div>
              </div>
            )}

            {method === 'CARD' && (
              <div className="space-y-4">
                <p className="text-xs text-muted bg-cream border border-beige p-3">
                  For your security, DIORA Demo Gateway uses predefined test card tokens only. Do
                  not enter real credit/debit card numbers or CVVs.
                </p>
                <div className="space-y-2">
                  <label className="diora-label">Choose Demo Test Card Preset</label>
                  {CARD_SCENARIOS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setDemoCardPreset(preset);
                        setScenario(preset.id);
                      }}
                      className={`w-full text-left px-4 py-3 border flex items-center justify-between transition-colors ${
                        demoCardPreset.id === preset.id
                          ? 'border-gold bg-cream/80'
                          : 'border-beige hover:border-sand'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-medium text-ink font-mono">{preset.label}</p>
                        <p className="text-xs text-muted">{preset.outcome}</p>
                      </div>
                      <span
                        className={`text-[10px] uppercase tracking-wider px-2 py-0.5 border ${
                          preset.id === 'SUCCESS'
                            ? 'border-forest/40 text-forest bg-forest/10'
                            : 'border-terracotta/40 text-terracotta bg-terracotta/10'
                        }`}
                      >
                        {preset.badge}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="diora-label">Test Cardholder Label</label>
                    <input
                      type="text"
                      value={demoCardHolder}
                      onChange={(e) => setDemoCardHolder(e.target.value)}
                      className="diora-input text-xs uppercase"
                    />
                  </div>
                  <div>
                    <label className="diora-label">Demo Expiry</label>
                    <input
                      type="text"
                      readOnly
                      value="12 / 29 (Test)"
                      className="diora-input text-xs bg-cream/60 text-muted"
                    />
                  </div>
                </div>
              </div>
            )}

            {method === 'COD' && (
              <div className="bg-cream/80 border border-beige p-5 space-y-2">
                <p className="text-sm font-medium text-ink">Cash on Delivery Selected</p>
                <p className="text-xs text-muted leading-relaxed">
                  Your handcrafted DIORA pieces will be confirmed immediately and dispatched in
                  tamper-evident insured packaging. Pay {formatINR(payableAmount)} upon delivery.
                </p>
              </div>
            )}

            {/* Failure / Cancelled Feedback Banner */}
            {result && (
              <div className="p-4 border border-terracotta/40 bg-terracotta/5 space-y-2">
                <div className="flex items-center gap-2 text-terracotta font-medium text-sm">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {result.status === 'cancelled'
                      ? 'Demo Payment Cancelled'
                      : 'Simulated Payment Failed'}
                  </span>
                </div>
                <p className="text-xs text-ink/80">{result.message}</p>
                {result.payment?.transactionId && (
                  <p className="text-[11px] font-mono text-muted">
                    Reference: {result.payment.transactionId}
                  </p>
                )}
                <p className="text-xs text-muted">
                  Your shopping bag has been preserved. Switch to an Approved scenario and retry
                  below.
                </p>
              </div>
            )}

            {/* Action Buttons */}
            <div className="space-y-3 pt-2">
              <button
                type="button"
                disabled={processing}
                onClick={() => executeSimulation()}
                className="btn-primary w-full py-4"
              >
                {processing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" /> Processing Simulated Payment...
                  </>
                ) : method === 'COD' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Confirm COD Order ({formatINR(payableAmount)})
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" /> Pay {formatINR(payableAmount)} (Demo)
                  </>
                )}
              </button>

              {method !== 'COD' && (
                <button
                  type="button"
                  disabled={processing}
                  onClick={() => executeSimulation('CANCELLED')}
                  className="btn-secondary w-full py-3 text-xs"
                >
                  Simulate Cancelled Payment
                </button>
              )}

              <Link
                to="/checkout"
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink pt-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Checkout
              </Link>
            </div>
          </div>

          {/* Right: Live Transaction Summary */}
          <div className="lg:col-span-5">
            <div className="bg-warmwhite border border-beige p-6 space-y-5">
              <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
                Payment Summary
              </h2>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted">Items</span>
                  <span>{checkoutState.summary?.itemCount || cart.itemCount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">Subtotal</span>
                  <span>{formatINR(checkoutState.summary?.subtotal || cart.subtotal)}</span>
                </div>
                {(checkoutState.summary?.discount || 0) > 0 && (
                  <div className="flex justify-between text-forest">
                    <span>Discount</span>
                    <span>-{formatINR(checkoutState.summary.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted">Shipping</span>
                  <span>
                    {(checkoutState.summary?.shippingFee || 0) === 0
                      ? 'Complimentary'
                      : formatINR(checkoutState.summary.shippingFee)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted">GST (3%)</span>
                  <span>{formatINR(checkoutState.summary?.tax || cart.tax)}</span>
                </div>
                <div className="flex justify-between text-lg font-semibold text-ink pt-3 border-t border-beige">
                  <span>Amount</span>
                  <span>{formatINR(payableAmount)}</span>
                </div>
              </div>

              {checkoutState.shippingAddress && (
                <div className="pt-4 border-t border-beige text-xs text-muted space-y-1">
                  <p className="uppercase tracking-editorial text-[10px] text-gold font-semibold">
                    Delivering To
                  </p>
                  <p className="text-ink font-medium">{checkoutState.shippingAddress.fullName}</p>
                  <p>
                    {checkoutState.shippingAddress.line1}, {checkoutState.shippingAddress.city},{' '}
                    {checkoutState.shippingAddress.state} — {checkoutState.shippingAddress.postalCode}
                  </p>
                  <p>{checkoutState.shippingAddress.phone}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
