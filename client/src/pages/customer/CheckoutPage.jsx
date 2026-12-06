import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { MapPin, Plus, CreditCard, Smartphone, Banknote, ShieldCheck, ArrowRight, Check, Loader2 } from 'lucide-react';
import api from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { formatINR, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import { INDIAN_STATES } from '../../utils/constants';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function CheckoutPage() {
  useDocumentTitle('Checkout');
  const navigate = useNavigate();
  const { cart, clearCartLocal, refreshCart } = useCart();
  const { user } = useAuth();
  const { toast } = useToast();

  const [addresses, setAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState(null);
  const checkoutKeyRef = useRef({ signature: '', key: '' });

  const [newAddress, setNewAddress] = useState({
    label: 'Home',
    fullName: user?.name || '',
    phone: user?.phone || '',
    line1: '',
    line2: '',
    landmark: '',
    city: '',
    state: 'Maharashtra',
    postalCode: '',
  });

  useEffect(() => {
    (async () => {
      try {
        const [addrRes, cfgRes] = await Promise.all([
          api.get('/addresses'),
          api.get('/payments/config').catch(() => ({ data: { paymentConfig: null } })),
        ]);
        setPaymentConfig(cfgRes.data?.paymentConfig || null);
        const list = addrRes.data.addresses || [];
        setAddresses(list);
        if (list.length > 0) {
          const def = list.find((a) => a.isDefault) || list[0];
          setSelectedAddressId(def._id);
        } else {
          setShowNewAddress(true);
        }
      } catch {
        setShowNewAddress(true);
      }
    })();
  }, []);

  if (cart.items.length === 0) {
    return (
      <div className="diora-container py-20 text-center max-w-md">
        <h1 className="font-serif text-3xl text-ink mb-3">No Items Ready for Checkout</h1>
        <p className="text-sm text-muted mb-6">Add handcrafted jewellery to your bag first.</p>
        <Link to="/shop" className="btn-primary">Return to Shop</Link>
      </div>
    );
  }

  const handleSaveNewAddress = async (e) => {
    e.preventDefault();
    try {
      setSavingAddress(true);
      const { data } = await api.post('/addresses', { ...newAddress, isDefault: addresses.length === 0 });
      setAddresses((prev) => [data.address, ...prev]);
      setSelectedAddressId(data.address._id);
      setShowNewAddress(false);
      toast.success('Shipping address saved.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSavingAddress(false);
    }
  };

  const generateKey = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `ord-${crypto.randomUUID()}`;
    }
    return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  };

  const handleContinueToPayment = async () => {
    if (submittingCheckout) return;
    const selectedAddress = addresses.find((a) => a._id === selectedAddressId);
    if (!selectedAddress) {
      toast.error('Please select or add a delivery address to continue.');
      return;
    }

    const useRealGateway = paymentMethod === 'COD' || Boolean(paymentConfig?.gatewayReady) || !paymentConfig?.demoEnabled;

    if (!useRealGateway) {
      navigate('/payment/demo', {
        state: {
          addressId: selectedAddress._id,
          shippingAddress: selectedAddress,
          paymentMethod,
          notes,
          couponCode: cart.couponCode,
          summary: {
            subtotal: cart.subtotal,
            discount: cart.discount,
            shippingFee: cart.shippingFee,
            tax: cart.tax,
            totalAmount: cart.totalAmount,
            itemCount: cart.itemCount,
          },
        },
      });
      return;
    }

    try {
      setSubmittingCheckout(true);
      const sig = `${selectedAddress._id}:${paymentMethod}:${cart.couponCode || ''}:${cart.totalAmount}`;
      if (checkoutKeyRef.current.signature !== sig || !checkoutKeyRef.current.key) {
        checkoutKeyRef.current = { signature: sig, key: generateKey() };
      }

      const { data } = await api.post(
        '/orders/checkout',
        {
          addressId: selectedAddress._id,
          paymentMethod,
          couponCode: cart.couponCode || '',
          notes,
        },
        { headers: { 'Idempotency-Key': checkoutKeyRef.current.key } }
      );

      if (paymentMethod === 'COD' && data.order) {
        clearCartLocal();
        await refreshCart();
        toast.success(data.message || 'Order confirmed with Cash on Delivery.');
        navigate(`/order-confirmation/${data.order._id}`, {
          replace: true,
          state: { order: data.order, payment: data.payment },
        });
      } else if (data.order?._id) {
        navigate(`/payment/${data.order._id}`);
      }
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to initiate checkout.'));
    } finally {
      setSubmittingCheckout(false);
    }
  };

  return (
    <div className="diora-container py-10 sm:py-14">
      <div className="mb-10 pb-6 border-b border-beige">
        <p className="section-eyebrow mb-1">Secure Checkout</p>
        <h1 className="font-serif text-4xl sm:text-5xl text-ink">Delivery & Payment</h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Left: Address & Payment Method */}
        <div className="lg:col-span-7 space-y-8">
          {/* 1. Delivery Address */}
          <div className="diora-card p-6 sm:p-8 space-y-5">
            <div className="flex items-center justify-between gap-4 border-b border-beige pb-4">
              <h2 className="font-serif text-2xl text-ink flex items-center gap-2.5">
                <MapPin className="w-5 h-5 text-gold" /> 1. Shipping Address
              </h2>
              <button
                type="button"
                onClick={() => setShowNewAddress((s) => !s)}
                className="text-xs uppercase tracking-luxury text-gold-dark hover:text-ink flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> {showNewAddress ? 'Cancel' : 'Add Address'}
              </button>
            </div>

            {addresses.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {addresses.map((addr) => {
                  const active = selectedAddressId === addr._id;
                  return (
                    <button
                      key={addr._id}
                      type="button"
                      onClick={() => setSelectedAddressId(addr._id)}
                      className={`text-left p-4 border transition-all relative ${
                        active ? 'border-gold bg-cream/60' : 'border-beige hover:border-sand'
                      }`}
                    >
                      {active && (
                        <span className="absolute top-3 right-3 w-5 h-5 bg-gold text-warmwhite flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                      <span className="text-[10px] uppercase tracking-editorial text-gold font-semibold">
                        {addr.label}
                      </span>
                      <p className="font-medium text-sm text-ink mt-1">{addr.fullName}</p>
                      <p className="text-xs text-muted mt-1 leading-relaxed">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ''}
                        <br />
                        {addr.city}, {addr.state} — {addr.postalCode}
                      </p>
                      <p className="text-xs text-ink mt-1.5">{addr.phone}</p>
                    </button>
                  );
                })}
              </div>
            )}

            {showNewAddress && (
              <form onSubmit={handleSaveNewAddress} className="pt-4 border-t border-beige space-y-4">
                <h3 className="text-xs uppercase tracking-editorial text-ink font-semibold">
                  New Delivery Address
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="diora-label">Full Name *</label>
                    <input
                      required
                      className="diora-input"
                      value={newAddress.fullName}
                      onChange={(e) => setNewAddress({ ...newAddress, fullName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="diora-label">Phone Number *</label>
                    <input
                      required
                      className="diora-input"
                      placeholder="+91 98XXX XXXXX"
                      value={newAddress.phone}
                      onChange={(e) => setNewAddress({ ...newAddress, phone: e.target.value })}
                    />
                  </div>
                </div>
                <div>
                  <label className="diora-label">Address Line 1 *</label>
                  <input
                    required
                    className="diora-input"
                    placeholder="House / Flat, Building, Street"
                    value={newAddress.line1}
                    onChange={(e) => setNewAddress({ ...newAddress, line1: e.target.value })}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="diora-label">Address Line 2</label>
                    <input
                      className="diora-input"
                      placeholder="Area / Locality"
                      value={newAddress.line2}
                      onChange={(e) => setNewAddress({ ...newAddress, line2: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="diora-label">Label</label>
                    <select
                      className="diora-input"
                      value={newAddress.label}
                      onChange={(e) => setNewAddress({ ...newAddress, label: e.target.value })}
                    >
                      <option value="Home">Home</option>
                      <option value="Work">Work</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="diora-label">City *</label>
                    <input
                      required
                      className="diora-input"
                      value={newAddress.city}
                      onChange={(e) => setNewAddress({ ...newAddress, city: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="diora-label">State *</label>
                    <select
                      required
                      className="diora-input"
                      value={newAddress.state}
                      onChange={(e) => setNewAddress({ ...newAddress, state: e.target.value })}
                    >
                      {INDIAN_STATES.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="diora-label">PIN Code *</label>
                    <input
                      required
                      className="diora-input"
                      placeholder="400001"
                      value={newAddress.postalCode}
                      onChange={(e) => setNewAddress({ ...newAddress, postalCode: e.target.value })}
                    />
                  </div>
                </div>
                <button type="submit" disabled={savingAddress} className="btn-secondary">
                  {savingAddress ? 'Saving...' : 'Save & Use This Address'}
                </button>
              </form>
            )}
          </div>

          {/* 2. Payment Method */}
          <div className="diora-card p-6 sm:p-8 space-y-5">
            <div className="border-b border-beige pb-4 flex items-center justify-between">
              <h2 className="font-serif text-2xl text-ink">2. Payment Method</h2>
              <span className="text-[10px] uppercase tracking-editorial bg-sand/35 text-ink px-2.5 py-1 border border-sand">
                {paymentConfig?.gatewayReady
                  ? paymentConfig.mode === 'live'
                    ? 'Razorpay Secure'
                    : 'Razorpay Sandbox'
                  : paymentConfig?.demoEnabled
                    ? 'Local Dev Sandbox'
                    : 'Razorpay Gateway'}
              </span>
            </div>

            <div className="space-y-3">
              {[
                {
                  id: 'UPI',
                  title: 'UPI (GPay, PhonePe, Paytm, BHIM)',
                  desc: 'Instant server-verified UPI payment via Razorpay Secure Checkout.',
                  icon: Smartphone,
                },
                {
                  id: 'CARD',
                  title: 'Credit / Debit Card & Netbanking',
                  desc: 'Visa, Mastercard, RuPay & Indian bank netbanking powered by Razorpay.',
                  icon: CreditCard,
                },
                {
                  id: 'COD',
                  title: 'Cash on Delivery',
                  desc: 'Confirm your order now and settle upon insured doorstep delivery.',
                  icon: Banknote,
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-4 p-4 border cursor-pointer transition-all ${
                    paymentMethod === opt.id
                      ? 'border-gold bg-cream/60'
                      : 'border-beige hover:border-sand'
                  }`}
                >
                  <input
                    type="radio"
                    name="paymentMethod"
                    value={opt.id}
                    checked={paymentMethod === opt.id}
                    onChange={() => setPaymentMethod(opt.id)}
                    className="mt-1 accent-gold"
                  />
                  <opt.icon className="w-5 h-5 text-gold shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-ink">{opt.title}</p>
                    <p className="text-xs text-muted mt-0.5">{opt.desc}</p>
                  </div>
                </label>
              ))}
            </div>

            <div>
              <label className="diora-label">Gift Message / Delivery Instructions (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Include a handwritten DIORA gift note or preferred delivery timing..."
                className="diora-input resize-none"
              />
            </div>
          </div>
        </div>

        {/* Right: Order Review */}
        <div className="lg:col-span-5">
          <div className="diora-card p-6 sm:p-8 bg-cream/40 space-y-5 sticky top-28">
            <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
              Order Review ({cart.itemCount})
            </h2>

            <div className="space-y-3.5 max-h-72 overflow-y-auto pr-1">
              {cart.items.map((item) => (
                <div key={item._id} className="flex gap-3.5 items-center">
                  <img
                    src={resolveImageUrl(item.product?.images?.[0]?.url)}
                    alt={item.product?.name}
                    className="w-14 h-16 object-cover bg-cream border border-beige shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-serif text-base text-ink truncate">{item.product?.name}</p>
                    <p className="text-xs text-muted">
                      Qty {item.quantity} {item.selectedColor ? `• ${item.selectedColor}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-medium text-ink">{formatINR(item.lineTotal)}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2.5 text-sm pt-4 border-t border-beige">
              <div className="flex justify-between">
                <span className="text-muted">Subtotal</span>
                <span>{formatINR(cart.subtotal)}</span>
              </div>
              {cart.discount > 0 && (
                <div className="flex justify-between text-forest">
                  <span>Discount ({cart.couponCode})</span>
                  <span>-{formatINR(cart.discount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted">Shipping</span>
                <span>{cart.shippingFee === 0 ? 'Complimentary' : formatINR(cart.shippingFee)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">GST ({cart.taxRate || 3}%)</span>
                <span>{formatINR(cart.tax)}</span>
              </div>
              <div className="flex justify-between text-lg font-semibold text-ink pt-3 border-t border-beige">
                <span>Payable Total</span>
                <span>{formatINR(cart.totalAmount)}</span>
              </div>
            </div>

            <button
              type="button"
              disabled={submittingCheckout}
              onClick={handleContinueToPayment}
              className="btn-primary w-full py-4"
            >
              {submittingCheckout ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Preparing Secure Order...
                </>
              ) : paymentMethod === 'COD' ? (
                <>
                  Place Cash on Delivery Order <ArrowRight className="w-4 h-4" />
                </>
              ) : (
                <>
                  Proceed to Secure Payment <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <p className="text-[11px] text-muted flex items-center justify-center gap-1.5 text-center">
              <ShieldCheck className="w-4 h-4 text-gold shrink-0" />
              {paymentConfig?.gatewayReady
                ? 'Razorpay Encrypted Checkout • Server-Verified Totals & Signatures'
                : 'Authoritative Server Pricing • Encrypted Checkout Protection'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
