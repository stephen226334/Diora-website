import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Minus, Plus, Trash2, ShoppingBag, ArrowRight } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { formatINR, resolveImageUrl } from '../../utils/formatters';

export default function CartDrawer() {
  const { cart, drawerOpen, setDrawerOpen, updateQuantity, removeItem } = useCart();
  const navigate = useNavigate();

  const remainingForFreeShipping = Math.max(0, (cart.freeShippingThreshold || 2499) - (cart.subtotal || 0));
  const shippingProgress = Math.min(
    100,
    Math.round(((cart.subtotal || 0) / (cart.freeShippingThreshold || 2499)) * 100)
  );

  const handleCheckout = () => {
    setDrawerOpen(false);
    navigate('/checkout');
  };

  return (
    <AnimatePresence>
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDrawerOpen(false)}
            className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'tween', duration: 0.28 }}
            className="relative w-full max-w-md bg-warmwhite h-full flex flex-col border-l border-beige shadow-elevated"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-5 border-b border-beige">
              <div>
                <h2 className="font-serif text-2xl text-ink">Shopping Bag</h2>
                <p className="text-[11px] uppercase tracking-luxury text-muted">
                  {cart.itemCount} {cart.itemCount === 1 ? 'Piece' : 'Pieces'} Selected
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close bag"
                className="p-2 text-ink hover:text-gold transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Free shipping bar */}
            {cart.items.length > 0 && (
              <div className="px-6 py-3 bg-cream border-b border-beige">
                <p className="text-xs text-ink mb-2">
                  {remainingForFreeShipping === 0
                    ? 'Complimentary insured shipping unlocked across India.'
                    : `Add ${formatINR(remainingForFreeShipping)} more for complimentary insured shipping.`}
                </p>
                <div className="h-1 bg-beige overflow-hidden">
                  <div
                    className="h-full bg-gold transition-all duration-500"
                    style={{ width: `${shippingProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Items */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {cart.items.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12">
                  <div className="w-16 h-16 rounded-full bg-cream border border-beige flex items-center justify-center mb-4">
                    <ShoppingBag className="w-6 h-6 text-gold" />
                  </div>
                  <h3 className="font-serif text-2xl text-ink mb-2">Your bag is empty</h3>
                  <p className="text-sm text-muted max-w-xs mb-6">
                    Explore our small-batch handcrafted jewellery or commission a bespoke piece.
                  </p>
                  <Link
                    to="/shop"
                    onClick={() => setDrawerOpen(false)}
                    className="btn-primary"
                  >
                    Explore Collection
                  </Link>
                </div>
              ) : (
                cart.items.map((item) => (
                  <div key={item._id} className="flex gap-4 pb-5 border-b border-beige/80 last:border-0">
                    <Link
                      to={`/product/${item.product?.slug || item.product?._id}`}
                      onClick={() => setDrawerOpen(false)}
                      className="w-20 h-24 bg-cream border border-beige shrink-0 overflow-hidden"
                    >
                      <img
                        src={resolveImageUrl(item.product?.images?.[0]?.url)}
                        alt={item.product?.name}
                        className="w-full h-full object-cover"
                      />
                    </Link>

                    <div className="flex-1 min-w-0 flex flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          to={`/product/${item.product?.slug || item.product?._id}`}
                          onClick={() => setDrawerOpen(false)}
                          className="font-serif text-base text-ink hover:text-gold transition-colors line-clamp-1"
                        >
                          {item.product?.name}
                        </Link>
                        <button
                          type="button"
                          onClick={() => removeItem(item._id)}
                          className="text-muted hover:text-terracotta transition-colors p-0.5"
                          aria-label="Remove item"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {item.selectedColor && (
                        <p className="text-[11px] text-muted mt-0.5">{item.selectedColor}</p>
                      )}
                      {item.customNote && (
                        <p className="text-[11px] text-gold-dark mt-0.5 line-clamp-1">
                          Note: {item.customNote}
                        </p>
                      )}

                      <div className="flex items-center justify-between mt-auto pt-3">
                        <div className="inline-flex items-center border border-beige">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item._id, item.quantity - 1)}
                            className="w-7 h-7 flex items-center justify-center text-ink hover:bg-cream transition-colors"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-8 text-center text-xs font-medium">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item._id, item.quantity + 1)}
                            className="w-7 h-7 flex items-center justify-center text-ink hover:bg-cream transition-colors"
                            aria-label="Increase quantity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-sm font-medium text-ink">
                          {formatINR(item.lineTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            {cart.items.length > 0 && (
              <div className="border-t border-beige bg-cream/60 px-6 py-5 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted">Subtotal</span>
                  <span className="font-medium text-ink">{formatINR(cart.subtotal)}</span>
                </div>
                {cart.discount > 0 && (
                  <div className="flex items-center justify-between text-xs text-forest">
                    <span>Discount ({cart.couponCode})</span>
                    <span>-{formatINR(cart.discount)}</span>
                  </div>
                )}
                <p className="text-[11px] text-muted">
                  Insured shipping & {cart.taxRate || 3}% GST calculated at checkout.
                </p>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <Link
                    to="/cart"
                    onClick={() => setDrawerOpen(false)}
                    className="btn-secondary py-3 px-4 text-center"
                  >
                    View Bag
                  </Link>
                  <button type="button" onClick={handleCheckout} className="btn-primary py-3 px-4">
                    Checkout <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
