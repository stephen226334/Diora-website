import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, Plus, Trash2, Tag, ArrowRight, ShoppingBag, ShieldCheck, X } from 'lucide-react';
import api from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { formatINR, resolveImageUrl } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function CartPage() {
  useDocumentTitle('Shopping Bag');
  const { cart, updateQuantity, removeItem, applyCoupon, removeCoupon } = useCart();
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [couponInput, setCouponInput] = useState('');
  const [applying, setApplying] = useState(false);
  const [availableCoupons, setAvailableCoupons] = useState([]);

  useEffect(() => {
    api
      .get('/store/coupons')
      .then((res) => setAvailableCoupons(res.data?.coupons || []))
      .catch(() => {});
  }, []);

  const handleApplyCoupon = async (e) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    setApplying(true);
    const ok = await applyCoupon(couponInput.trim());
    if (ok) setCouponInput('');
    setApplying(false);
  };

  if (cart.items.length === 0) {
    return (
      <div className="diora-container py-24 text-center max-w-lg">
        <div className="w-20 h-20 rounded-full bg-cream border border-beige flex items-center justify-center mx-auto mb-6">
          <ShoppingBag className="w-8 h-8 text-gold" strokeWidth={1.5} />
        </div>
        <h1 className="font-serif text-4xl text-ink mb-3">Your Shopping Bag is Empty</h1>
        <p className="text-sm text-muted mb-8 leading-relaxed">
          Discover handcrafted earrings, bracelets, bangles, stone works, and bespoke accessories
          crafted in small batches.
        </p>
        <Link to="/shop" className="btn-primary">
          Explore Collection <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="diora-container py-10 sm:py-14">
      <div className="mb-10 pb-6 border-b border-beige">
        <p className="section-eyebrow mb-1">Your Selection</p>
        <h1 className="font-serif text-4xl sm:text-5xl text-ink">
          Shopping Bag <span className="text-muted text-2xl">({cart.itemCount})</span>
        </h1>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        {/* Items Table */}
        <div className="lg:col-span-8 space-y-5">
          {cart.items.map((item) => (
            <div
              key={item._id}
              className="diora-card p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center"
            >
              <Link
                to={`/product/${item.product?.slug || item.product?._id}`}
                className="w-24 h-28 bg-cream border border-beige shrink-0 overflow-hidden"
              >
                <img
                  src={resolveImageUrl(item.product?.images?.[0]?.url)}
                  alt={item.product?.name}
                  className="w-full h-full object-cover"
                />
              </Link>

              <div className="flex-1 min-w-0">
                <p className="text-[10px] uppercase tracking-editorial text-muted">
                  {item.product?.category?.name} &bull; {item.product?.sku}
                </p>
                <Link
                  to={`/product/${item.product?.slug || item.product?._id}`}
                  className="font-serif text-xl text-ink hover:text-gold transition-colors"
                >
                  {item.product?.name}
                </Link>
                {item.selectedColor && (
                  <p className="text-xs text-muted mt-1">Finish: {item.selectedColor}</p>
                )}
                {item.customNote && (
                  <p className="text-xs text-gold-dark mt-1">Personalisation: {item.customNote}</p>
                )}
                <p className="text-sm font-medium text-ink mt-2">
                  {formatINR(item.unitPrice)}{' '}
                  <span className="text-xs text-muted font-normal">each</span>
                </p>
              </div>

              <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto gap-4">
                <div className="inline-flex items-center border border-beige">
                  <button
                    type="button"
                    onClick={() => updateQuantity(item._id, item.quantity - 1)}
                    className="w-8 h-8 flex items-center justify-center hover:bg-cream"
                    aria-label="Decrease"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-10 text-center text-sm font-medium">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => updateQuantity(item._id, item.quantity + 1)}
                    className="w-8 h-8 flex items-center justify-center hover:bg-cream"
                    aria-label="Increase"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-4">
                  <span className="text-base font-semibold text-ink">
                    {formatINR(item.lineTotal)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeItem(item._id)}
                    className="text-muted hover:text-terracotta transition-colors"
                    aria-label="Remove item"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Summary Card */}
        <div className="lg:col-span-4 space-y-6">
          <div className="diora-card p-6 bg-cream/40 space-y-5">
            <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
              Order Summary
            </h2>

            {/* Coupon Box */}
            <div>
              <label className="diora-label">Atelier Privilege Code</label>
              {cart.couponCode ? (
                <div className="flex items-center justify-between bg-warmwhite border border-forest/40 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-forest flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5" /> {cart.couponCode} applied
                  </span>
                  <button
                    type="button"
                    onClick={removeCoupon}
                    className="text-muted hover:text-terracotta"
                    aria-label="Remove coupon"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <form onSubmit={handleApplyCoupon} className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="e.g. DIORA10"
                    className="diora-input py-2 text-xs uppercase bg-warmwhite"
                  />
                  <button
                    type="submit"
                    disabled={applying}
                    className="btn-secondary py-2 px-4 text-[11px]"
                  >
                    Apply
                  </button>
                </form>
              )}

              {availableCoupons.length > 0 && !cart.couponCode && (
                <div className="mt-3 space-y-1.5">
                  {availableCoupons.slice(0, 3).map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => setCouponInput(c.code)}
                      className="block w-full text-left text-[11px] text-muted hover:text-gold transition-colors"
                    >
                      <span className="font-semibold text-ink">{c.code}</span> — {c.description}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-3 text-sm pt-2 border-t border-beige">
              <div className="flex justify-between">
                <span className="text-muted">Subtotal</span>
                <span className="text-ink font-medium">{formatINR(cart.subtotal)}</span>
              </div>
              {cart.discount > 0 && (
                <div className="flex justify-between text-forest">
                  <span>Privilege Discount</span>
                  <span>-{formatINR(cart.discount)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted">Insured Shipping</span>
                <span className={cart.shippingFee === 0 ? 'text-forest font-medium' : 'text-ink'}>
                  {cart.shippingFee === 0 ? 'Complimentary' : formatINR(cart.shippingFee)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted">Estimated GST ({cart.taxRate || 3}%)</span>
                <span className="text-ink">{formatINR(cart.tax)}</span>
              </div>
              <div className="flex justify-between text-base font-semibold text-ink pt-3 border-t border-beige">
                <span>Total</span>
                <span>{formatINR(cart.totalAmount)}</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(isAuthenticated ? '/checkout' : '/login?redirect=/checkout')}
              className="btn-primary w-full"
            >
              {isAuthenticated ? 'Proceed to Checkout' : 'Sign In to Checkout'}{' '}
              <ArrowRight className="w-4 h-4" />
            </button>

            <p className="text-[11px] text-muted flex items-center justify-center gap-1.5 text-center">
              <ShieldCheck className="w-3.5 h-3.5 text-gold" /> All totals are verified securely on
              DIORA servers.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
