import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Heart,
  ShoppingBag,
  Minus,
  Plus,
  Star,
  Sparkles,
  ShieldCheck,
  Truck,
  Check,
  ChevronRight,
} from 'lucide-react';
import api from '../../services/api';
import { useCart } from '../../context/CartContext';
import { useWishlist } from '../../context/WishlistContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import ProductCard from '../../components/common/ProductCard';
import { PageLoader } from '../../components/common/LoadingSkeleton';
import StatusBadge from '../../components/common/StatusBadge';
import {
  formatINR,
  formatDate,
  resolveImageUrl,
  getAvailabilityMeta,
  getErrorMessage,
} from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addToCart } = useCart();
  const { isWishlisted, toggleWishlist } = useWishlist();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [product, setProduct] = useState(null);
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  const [activeImage, setActiveImage] = useState(0);
  const [selectedColor, setSelectedColor] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [customNote, setCustomNote] = useState('');
  const [activeTab, setActiveTab] = useState('details');

  // Review form state
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  useDocumentTitle(product?.name || 'Handcrafted Jewellery');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const { data } = await api.get(`/products/${id}`);
        if (!active) return;
        setProduct(data.product);
        setRelatedProducts(data.relatedProducts || []);
        setReviews(data.reviews || []);
        setActiveImage(0);
        setQuantity(1);
        setCustomNote('');
        setSelectedColor(data.product?.colors?.[0]?.name || '');
      } catch (err) {
        toast.error(getErrorMessage(err, 'Product not found.'));
        navigate('/shop');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (loading || !product) return <PageLoader label="Preparing piece details..." />;

  const wishlisted = isWishlisted(product._id);
  const avail = getAvailabilityMeta(product.availability, product.stock);
  const effectivePrice =
    product.discountPrice && product.discountPrice < product.price
      ? product.discountPrice
      : product.price;
  const hasDiscount = product.discountPrice && product.discountPrice < product.price;
  const maxQty = product.availability === 'made_to_order' ? 10 : Math.min(10, product.stock || 1);

  const handleAddToBag = async () => {
    await addToCart(product, { quantity, selectedColor, customNote, openDrawer: true });
  };

  const handleBuyNow = async () => {
    const added = await addToCart(product, { quantity, selectedColor, customNote, openDrawer: false });
    if (added) navigate('/checkout');
  };

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!isAuthenticated) {
      toast.info('Please sign in to leave a collector review.');
      navigate('/login');
      return;
    }
    try {
      setSubmittingReview(true);
      const { data } = await api.post('/reviews', {
        productId: product._id,
        rating: reviewRating,
        title: reviewTitle,
        comment: reviewComment,
      });
      setReviews((prev) => [data.review, ...prev]);
      setReviewTitle('');
      setReviewComment('');
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="diora-container py-8 sm:py-12">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-2 text-xs text-muted uppercase tracking-wider mb-8 flex-wrap">
        <Link to="/" className="hover:text-gold">Home</Link>
        <ChevronRight className="w-3.5 h-3.5" />
        <Link to="/shop" className="hover:text-gold">Shop</Link>
        {product.category && (
          <>
            <ChevronRight className="w-3.5 h-3.5" />
            <Link to={`/shop?category=${product.category.slug}`} className="hover:text-gold">
              {product.category.name}
            </Link>
          </>
        )}
        <ChevronRight className="w-3.5 h-3.5" />
        <span className="text-ink">{product.name}</span>
      </nav>

      {/* Main Product Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
        {/* Image Gallery */}
        <div className="lg:col-span-7 space-y-4">
          <div className="aspect-[4/4.5] bg-cream border border-beige overflow-hidden">
            <img
              src={resolveImageUrl(product.images?.[activeImage]?.url)}
              alt={product.images?.[activeImage]?.alt || product.name}
              className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
            />
          </div>

          {product.images?.length > 1 && (
            <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
              {product.images.map((img, idx) => (
                <button
                  key={`${img.url}-${idx}`}
                  type="button"
                  onClick={() => setActiveImage(idx)}
                  className={`aspect-square overflow-hidden border transition-all ${
                    activeImage === idx
                      ? 'border-gold ring-1 ring-gold'
                      : 'border-beige opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={resolveImageUrl(img.url)}
                    alt={`${product.name} thumbnail ${idx + 1}`}
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Product Information */}
        <div className="lg:col-span-5 space-y-6">
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-[11px] uppercase tracking-editorial text-gold">
                {product.category?.name} &bull; {product.sku}
              </span>
              <StatusBadge status={product.availability} label={avail.label} />
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl text-ink leading-tight mb-3">
              {product.name}
            </h1>

            <div className="flex items-center gap-3 mb-4">
              <div className="flex items-center gap-0.5 text-gold">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Star
                    key={i}
                    className={`w-3.5 h-3.5 ${
                      i < Math.round(product.ratingsAverage || 5)
                        ? 'fill-gold text-gold'
                        : 'text-beige'
                    }`}
                  />
                ))}
              </div>
              <span className="text-xs text-muted">
                {product.ratingsAverage?.toFixed(1) || '4.8'} ({reviews.length || product.ratingsCount || 0}{' '}
                reviews)
              </span>
            </div>

            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-medium text-ink">{formatINR(effectivePrice)}</span>
              {hasDiscount && (
                <>
                  <span className="text-base text-muted line-through">
                    {formatINR(product.price)}
                  </span>
                  <span className="text-xs uppercase tracking-wider text-forest font-medium">
                    Save {formatINR(product.price - product.discountPrice)}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-muted mt-1">Inclusive of luxury linen gift box packaging.</p>
          </div>

          <p className="text-sm text-ink/80 leading-relaxed border-y border-beige py-5">
            {product.description}
          </p>

          {/* Finish / Color Selector */}
          {product.colors?.length > 0 && (
            <div>
              <p className="diora-label">
                Finish / Tone: <span className="text-ink">{selectedColor}</span>
              </p>
              <div className="flex flex-wrap gap-2.5">
                {product.colors.map((c) => {
                  const active = selectedColor === c.name;
                  return (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => setSelectedColor(c.name)}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 border text-xs transition-all ${
                        active
                          ? 'border-ink bg-cream text-ink font-medium'
                          : 'border-beige text-muted hover:border-gold'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-ink/20"
                        style={{ backgroundColor: c.hex || '#B89A65' }}
                      />
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Customisation Note */}
          {product.customizable && (
            <div className="bg-cream/80 border border-sand/70 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-luxury text-ink flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-gold" /> Personalisation Available
                </span>
                <Link to="/custom-designs" className="text-[11px] text-gold-dark underline">
                  Need full bespoke design?
                </Link>
              </div>
              {product.customizationNote && (
                <p className="text-xs text-muted">{product.customizationNote}</p>
              )}
              <input
                type="text"
                maxLength={250}
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="Optional engraving initials, bangle size (2.4 / 2.6 / 2.8), or chain length..."
                className="diora-input py-2.5 text-xs bg-warmwhite"
              />
            </div>
          )}

          {/* Quantity & Action Buttons */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center border border-beige bg-warmwhite">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-11 h-12 flex items-center justify-center hover:bg-cream transition-colors"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-12 text-center text-sm font-medium">{quantity}</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(maxQty, q + 1))}
                  className="w-11 h-12 flex items-center justify-center hover:bg-cream transition-colors"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                disabled={!avail.canPurchase}
                onClick={handleAddToBag}
                className="btn-primary flex-1 h-12"
              >
                <ShoppingBag className="w-4 h-4" />
                {avail.canPurchase ? 'Add to Bag' : 'Out of Stock'}
              </button>

              <button
                type="button"
                onClick={() => toggleWishlist(product._id)}
                aria-label="Toggle wishlist"
                className={`w-12 h-12 border flex items-center justify-center transition-colors ${
                  wishlisted
                    ? 'border-gold bg-cream text-gold'
                    : 'border-beige text-ink hover:border-gold'
                }`}
              >
                <Heart className={`w-4 h-4 ${wishlisted ? 'fill-gold text-gold' : ''}`} />
              </button>
            </div>

            {avail.canPurchase && (
              <button type="button" onClick={handleBuyNow} className="btn-gold w-full h-12">
                Buy Now
              </button>
            )}
          </div>

          {/* Craftsmanship Details Tabs */}
          <div className="pt-4 border-t border-beige">
            <div className="flex gap-6 border-b border-beige mb-4">
              {[
                { key: 'details', label: 'Materials & Specs' },
                { key: 'care', label: 'Jewellery Care' },
                { key: 'shipping', label: 'Shipping' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`pb-2.5 text-[11px] uppercase tracking-luxury transition-colors border-b-2 ${
                    activeTab === tab.key
                      ? 'border-gold text-ink font-medium'
                      : 'border-transparent text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'details' && (
              <div className="space-y-2.5 text-sm text-ink/80">
                {product.materials?.length > 0 && (
                  <div>
                    <span className="text-muted text-xs uppercase tracking-wider block mb-1">
                      Materials
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {product.materials.map((m) => (
                        <span key={m} className="px-2.5 py-1 bg-cream border border-beige text-xs">
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-4 pt-2 text-xs">
                  {product.weight && (
                    <div>
                      <span className="text-muted uppercase tracking-wider block">Approx. Weight</span>
                      <span className="text-ink font-medium">{product.weight}</span>
                    </div>
                  )}
                  {product.dimensions && (
                    <div>
                      <span className="text-muted uppercase tracking-wider block">Dimensions / Fit</span>
                      <span className="text-ink font-medium">{product.dimensions}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'care' && (
              <p className="text-sm text-ink/80 leading-relaxed">{product.careInstructions}</p>
            )}

            {activeTab === 'shipping' && (
              <div className="space-y-2 text-xs text-ink/80">
                <p className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-gold shrink-0" /> Complimentary insured delivery on
                  orders above ₹2,499 across India (4–6 business days).
                </p>
                <p className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-gold shrink-0" /> Every piece undergoes
                  hand-inspection before velvet wrapping & dispatch.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Customer Reviews Section */}
      <section className="mt-20 pt-14 border-t border-beige">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5">
            <p className="section-eyebrow mb-2">Collector Reviews</p>
            <h2 className="font-serif text-3xl text-ink mb-4">Share Your Impressions</h2>
            <form onSubmit={handleReviewSubmit} className="diora-card p-6 space-y-4">
              <div>
                <label className="diora-label">Your Rating</label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setReviewRating(star)}
                      className="p-1"
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= reviewRating ? 'fill-gold text-gold' : 'text-beige'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="diora-label">Headline (Optional)</label>
                <input
                  type="text"
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder="e.g. Exquisite finish and feather-light"
                  className="diora-input"
                />
              </div>
              <div>
                <label className="diora-label">Your Review</label>
                <textarea
                  required
                  rows={4}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Tell fellow collectors about the craftsmanship, comfort, and styling..."
                  className="diora-input resize-none"
                />
              </div>
              <button type="submit" disabled={submittingReview} className="btn-primary w-full">
                {submittingReview ? 'Submitting...' : 'Submit Review'}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <h3 className="font-serif text-2xl text-ink">
              Verified Reviews ({reviews.length})
            </h3>
            {reviews.length === 0 ? (
              <div className="p-8 bg-cream/60 border border-beige text-sm text-muted">
                Be the first collector to review {product.name}.
              </div>
            ) : (
              reviews.map((rev) => (
                <div key={rev._id} className="diora-card p-6">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm text-ink">{rev.userName}</span>
                      {rev.isVerifiedPurchase && (
                        <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider text-forest bg-forest/10 px-2 py-0.5">
                          <Check className="w-3 h-3" /> Verified Buyer
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted">{formatDate(rev.createdAt)}</span>
                  </div>
                  <div className="flex items-center gap-0.5 mb-2">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${
                          i < rev.rating ? 'fill-gold text-gold' : 'text-beige'
                        }`}
                      />
                    ))}
                  </div>
                  {rev.title && <h4 className="font-serif text-lg text-ink mb-1">{rev.title}</h4>}
                  <p className="text-sm text-ink/80 leading-relaxed">{rev.comment}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <section className="mt-20 pt-14 border-t border-beige">
          <div className="flex items-end justify-between mb-10">
            <div>
              <p className="section-eyebrow mb-2">Complete the Look</p>
              <h2 className="section-heading">You May Also Adore</h2>
            </div>
            <Link to={`/shop?category=${product.category?.slug || ''}`} className="btn-ghost px-0">
              View All
            </Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-7">
            {relatedProducts.map((item) => (
              <ProductCard key={item._id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
