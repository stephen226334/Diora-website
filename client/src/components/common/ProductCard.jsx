import { Link } from 'react-router-dom';
import { Heart, ShoppingBag, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { formatINR, resolveImageUrl, getAvailabilityMeta } from '../../utils/formatters';
import { useCart } from '../../context/CartContext';
import { useWishlist } from '../../context/WishlistContext';

export default function ProductCard({ product }) {
  const { addToCart } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();

  const wishlisted = isWishlisted(product._id);
  const avail = getAvailabilityMeta(product.availability, product.stock);
  const effectivePrice =
    product.discountPrice && product.discountPrice < product.price
      ? product.discountPrice
      : product.price;
  const hasDiscount = product.discountPrice && product.discountPrice < product.price;

  const primaryImage = resolveImageUrl(product.images?.[0]?.url);
  const secondaryImage = product.images?.[1]?.url ? resolveImageUrl(product.images[1].url) : null;

  const handleQuickAdd = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!avail.canPurchase) return;
    addToCart(product, { quantity: 1 });
  };

  const handleWishlist = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleWishlist(product._id);
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.35 }}
      className="group flex flex-col"
    >
      <Link
        to={`/product/${product.slug || product._id}`}
        className="relative aspect-[4/5] bg-cream overflow-hidden border border-beige/70 block mb-4"
      >
        <img
          src={primaryImage}
          alt={product.name}
          loading="lazy"
          className={`w-full h-full object-cover transition-all duration-700 ease-out group-hover:scale-[1.04] ${
            secondaryImage ? 'group-hover:opacity-0' : ''
          }`}
        />
        {secondaryImage && (
          <img
            src={secondaryImage}
            alt={`${product.name} alternate view`}
            loading="lazy"
            className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 group-hover:scale-[1.04] transition-all duration-700 ease-out"
          />
        )}

        {/* Top badges */}
        <div className="absolute top-3 left-3 flex flex-col gap-1.5 z-10">
          {product.availability === 'made_to_order' && (
            <span className="inline-flex items-center gap-1 bg-warmwhite/95 backdrop-blur-sm text-ink px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] border border-beige">
              <Sparkles className="w-2.5 h-2.5 text-gold" /> Bespoke
            </span>
          )}
          {hasDiscount && (
            <span className="bg-ink/90 text-warmwhite px-2.5 py-1 text-[10px] uppercase tracking-[0.14em]">
              Save {Math.round(((product.price - product.discountPrice) / product.price) * 100)}%
            </span>
          )}
          {!avail.canPurchase && (
            <span className="bg-warmwhite/95 text-terracotta px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] border border-terracotta/30">
              Sold Out
            </span>
          )}
        </div>

        {/* Wishlist button */}
        <button
          type="button"
          onClick={handleWishlist}
          aria-label={wishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          className="absolute top-3 right-3 z-10 w-9 h-9 bg-warmwhite/90 backdrop-blur-sm border border-beige/80 flex items-center justify-center transition-colors hover:border-gold"
        >
          <Heart
            className={`w-4 h-4 transition-colors ${
              wishlisted ? 'fill-gold text-gold' : 'text-ink hover:text-gold'
            }`}
          />
        </button>

        {/* Quick add bar */}
        <div className="absolute inset-x-0 bottom-0 translate-y-full group-hover:translate-y-0 transition-transform duration-300 z-10">
          <button
            type="button"
            disabled={!avail.canPurchase}
            onClick={handleQuickAdd}
            className="w-full bg-ink/95 backdrop-blur-sm text-warmwhite py-3 text-[11px] uppercase tracking-luxury font-medium flex items-center justify-center gap-2 hover:bg-gold transition-colors disabled:bg-muted/80"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            {avail.canPurchase ? 'Add to Bag' : 'Out of Stock'}
          </button>
        </div>
      </Link>

      {/* Product info */}
      <div className="flex flex-col flex-1">
        <div className="flex items-center justify-between gap-2 mb-1">
          <span className="text-[10px] uppercase tracking-[0.18em] text-muted">
            {product.category?.name || 'DIORA Atelier'}
          </span>
          {product.colors?.length > 0 && (
            <div className="flex items-center gap-1">
              {product.colors.slice(0, 3).map((c) => (
                <span
                  key={c.name}
                  title={c.name}
                  className="w-2.5 h-2.5 rounded-full border border-ink/15"
                  style={{ backgroundColor: c.hex || '#B89A65' }}
                />
              ))}
            </div>
          )}
        </div>

        <Link
          to={`/product/${product.slug || product._id}`}
          className="font-serif text-[19px] leading-snug text-ink group-hover:text-gold transition-colors line-clamp-1 mb-1.5"
        >
          {product.name}
        </Link>

        <div className="flex items-baseline gap-2.5 mt-auto">
          <span className="text-sm font-medium text-ink">{formatINR(effectivePrice)}</span>
          {hasDiscount && (
            <span className="text-xs text-muted line-through">{formatINR(product.price)}</span>
          )}
          {product.availability === 'low_stock' && (
            <span className="text-[10px] text-gold-dark ml-auto uppercase tracking-wider">
              {product.stock} left
            </span>
          )}
        </div>
      </div>
    </motion.article>
  );
}
