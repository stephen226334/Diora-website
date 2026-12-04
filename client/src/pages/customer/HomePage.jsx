import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Sparkles,
  ShieldCheck,
  Gem,
  Truck,
  Star,
  Instagram,
  CheckCircle2,
} from 'lucide-react';
import api from '../../services/api';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import ProductCard from '../../components/common/ProductCard';
import { ProductCardSkeleton } from '../../components/common/LoadingSkeleton';
import { resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const TESTIMONIALS = [
  {
    quote:
      'My polki choker and pearl chandbalis arrived in a raw linen box that felt like opening a family heirloom. The weight, satin gold finish, and comfort were extraordinary.',
    author: 'Meera Kapoor',
    location: 'Mumbai',
    piece: 'Ruhani Uncut Polki & Emerald Choker',
  },
  {
    quote:
      'I commissioned matching bridesmaid earrings through DIORA’s Bespoke Atelier. They shared sketches, matched our blush lehenga shade, and delivered ahead of schedule.',
    author: 'Aisha Deshmukh',
    location: 'New Delhi',
    piece: 'Bespoke Bridal Commission',
  },
  {
    quote:
      'Every piece feels quietly luxurious without trying too hard. The Aurelia hoops and Veda leather keychain have become my everyday signatures.',
    author: 'Rhea Nair',
    location: 'Bengaluru',
    piece: 'Aurelia Sculpted Gold Hoops',
  },
];

const GALLERY_PHOTOS = [
  {
    url: 'https://images.unsplash.com/photo-1630019852942-f89202989a59?auto=format&fit=crop&w=700&q=80',
    caption: 'Aurelia Gold Hoops in morning sun',
    link: '/shop?category=earrings',
  },
  {
    url: 'https://images.pexels.com/photos/37485307/pexels-photo-37485307.jpeg?auto=compress&cs=tinysrgb&w=700',
    caption: 'Kaveri heritage bangles',
    link: '/shop?category=bangles',
  },
  {
    url: 'https://images.pexels.com/photos/13779685/pexels-photo-13779685.jpeg?auto=compress&cs=tinysrgb&w=700',
    caption: 'Hand-set kundan stone works',
    link: '/shop?category=stone-works',
  },
  {
    url: '/images/keychain-editorial.jpg',
    caption: 'Sculpted brass & pearl keepsakes',
    link: '/shop?category=keychains',
  },
  {
    url: 'https://images.pexels.com/photos/14509642/pexels-photo-14509642.jpeg?auto=compress&cs=tinysrgb&w=700',
    caption: 'Fluid wrist layering',
    link: '/shop?category=bracelets',
  },
  {
    url: 'https://images.pexels.com/photos/32988525/pexels-photo-32988525.jpeg?auto=compress&cs=tinysrgb&w=700',
    caption: 'Emerald heirloom artistry',
    link: '/shop?category=stone-works',
  },
];

export default function HomePage() {
  useDocumentTitle('Handcrafted Luxury Jewellery & Bespoke Atelier');
  const { categories, refreshStore } = useStore();
  const { toast } = useToast();

  const [bestSellers, setBestSellers] = useState([]);
  const [newArrivals, setNewArrivals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [submittingNews, setSubmittingNews] = useState(false);

  const loadHomepageProducts = async () => {
    try {
      setLoading(true);
      setLoadError('');
      const [bestRes, newRes] = await Promise.all([
        api.get('/products', { params: { bestSeller: 'true', limit: 8, sort: 'popular' } }),
        api.get('/products', { params: { newArrival: 'true', limit: 4, sort: 'newest' } }),
      ]);
      setBestSellers(bestRes.data?.products || []);
      setNewArrivals(newRes.data?.products || []);
    } catch (err) {
      const msg = getErrorMessage(err, 'Unable to load featured pieces right now.');
      setLoadError(msg);
      console.error('Homepage load failed:', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHomepageProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewsletter = async (e) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    try {
      setSubmittingNews(true);
      const { data } = await api.post('/store/newsletter', { email: newsletterEmail });
      toast.success(data.message);
      setNewsletterEmail('');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmittingNews(false);
    }
  };

  return (
    <div>
      {/* 1. EDITORIAL HERO BANNER */}
      <section className="relative bg-cream overflow-hidden border-b border-beige">
        <div className="diora-container py-12 lg:py-0">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center lg:min-h-[640px]">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65 }}
              className="lg:col-span-5 py-4 lg:py-16 space-y-6"
            >
              <span className="section-eyebrow inline-flex items-center gap-2">
                <span className="w-8 h-px bg-gold inline-block" />
                Atelier Edit &bull; Small-Batch Craft
              </span>
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[60px] font-normal text-ink leading-[1.06]">
                Sculpted by Hand, <em className="italic font-light text-gold-dark">Born to Endure</em>
              </h1>
              <p className="text-sm sm:text-[15px] text-ink/75 leading-relaxed max-w-md">
                Modern heirloom jewellery handcrafted by Indian master karigars—uniting luminous
                freshwater pearls, uncut polki stones, and warm satin-gold silhouettes.
              </p>
              <div className="flex flex-wrap gap-3.5 pt-2">
                <Link to="/shop" className="btn-primary">
                  Explore Collection <ArrowRight className="w-4 h-4" />
                </Link>
                <Link to="/custom-designs" className="btn-secondary">
                  Bespoke Atelier
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-6 pt-6 border-t border-beige max-w-md">
                <div>
                  <p className="font-serif text-2xl text-ink">70+</p>
                  <p className="text-[11px] uppercase tracking-wider text-muted mt-0.5">Artisan Pieces</p>
                </div>
                <div>
                  <p className="font-serif text-2xl text-ink">22K</p>
                  <p className="text-[11px] uppercase tracking-wider text-muted mt-0.5">Micron Finish</p>
                </div>
                <div>
                  <p className="font-serif text-2xl text-ink">100%</p>
                  <p className="text-[11px] uppercase tracking-wider text-muted mt-0.5">Handcrafted</p>
                </div>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.75, delay: 0.1 }}
              className="lg:col-span-7 relative"
            >
              <div className="aspect-[16/11] lg:aspect-[16/12] overflow-hidden border border-beige shadow-elevated bg-sand/20">
                <img
                  src="/images/hero-editorial.jpg"
                  alt="DIORA handcrafted 22K gold earrings, pearl drops and uncut polki pendant on travertine stone"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="hidden sm:flex items-center gap-3 absolute -bottom-5 -left-5 bg-warmwhite border border-beige px-5 py-3.5 shadow-soft">
                <Sparkles className="w-4 h-4 text-gold shrink-0" />
                <div>
                  <p className="text-[10px] uppercase tracking-editorial text-muted">Signature Edition</p>
                  <p className="font-serif text-base text-ink">Solis Pearl & Polki Capsule</p>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* 2. CRAFTSMANSHIP PILLARS */}
      <section className="border-b border-beige bg-warmwhite">
        <div className="diora-container py-9">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
            {[
              { icon: Gem, title: 'Artisan Handcrafted', desc: 'Forged & stone-set in small batches' },
              { icon: Sparkles, title: 'Bespoke Atelier', desc: 'Custom designs tailored to your sketch' },
              { icon: ShieldCheck, title: 'Skin-Safe Materials', desc: 'Nickel-free 925 silver & 22K plating' },
              { icon: Truck, title: 'Insured Delivery', desc: 'Complimentary across India above ₹2,499' },
            ].map((pillar) => (
              <div key={pillar.title} className="flex items-start gap-3.5">
                <pillar.icon className="w-5 h-5 text-gold shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  <h3 className="font-sans text-xs font-semibold uppercase tracking-luxury text-ink">
                    {pillar.title}
                  </h3>
                  <p className="text-xs text-muted mt-1 leading-relaxed">{pillar.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 3. SHOP BY CATEGORY (ALL 6 CATEGORIES) */}
      <section className="diora-container py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
          <div>
            <p className="section-eyebrow mb-2">Six Signature Worlds</p>
            <h2 className="section-heading">Shop by Category</h2>
          </div>
          <Link to="/collections" className="btn-ghost px-0">
            Explore All Collections <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 sm:gap-5">
          {categories.map((cat) => (
            <Link
              key={cat._id}
              to={`/shop?category=${cat.slug}`}
              className="group block"
            >
              <div className="aspect-[3/4] bg-cream border border-beige overflow-hidden mb-3 relative">
                <img
                  src={cat.slug === 'keychains' ? '/images/keychain-editorial.jpg' : resolveImageUrl(cat.image)}
                  alt={cat.name}
                  loading="lazy"
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-ink/40 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition-opacity" />
                {typeof cat.productCount === 'number' && (
                  <span className="absolute bottom-2.5 left-2.5 bg-warmwhite/90 text-ink px-2 py-0.5 text-[10px] uppercase tracking-wider">
                    {cat.productCount} pieces
                  </span>
                )}
              </div>
              <h3 className="font-serif text-xl text-ink group-hover:text-gold transition-colors">
                {cat.name}
              </h3>
              <p className="text-xs text-muted line-clamp-1 mt-0.5">{cat.tagline}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 4. FEATURED COLLECTIONS LOOKBOOK */}
      <section className="bg-cream/70 border-y border-beige py-20">
        <div className="diora-container">
          <div className="text-center max-w-xl mx-auto mb-12">
            <p className="section-eyebrow mb-2">Curated Capsules</p>
            <h2 className="section-heading">Featured Collections</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                eyebrow: 'Heritage Stone Works',
                title: 'Uncut Polki & Emerald',
                desc: 'Hand-foiled heirloom chokers, bezel rings, and bridal kundan sets made to be treasured.',
                image: 'https://images.pexels.com/photos/13779685/pexels-photo-13779685.jpeg?auto=compress&cs=tinysrgb&w=900',
                to: '/shop?category=stone-works',
              },
              {
                eyebrow: 'Everyday Sculpture',
                title: 'Luminous Pearls & Gold',
                desc: 'Feather-light hammered hoops, baroque pearl drops, and fluid herringbone wristwear.',
                image: 'https://images.unsplash.com/photo-1617038260897-41a1f14a8ca0?auto=format&fit=crop&w=900&q=80',
                to: '/shop?category=earrings',
              },
              {
                eyebrow: 'Artisan Keepsakes',
                title: 'Brass & Tassel Charms',
                desc: 'Monogrammed brushed brass keychains, pearl bag charms, and engraved keepsake lockets.',
                image: '/images/keychain-editorial.jpg',
                to: '/shop?category=keychains',
              },
            ].map((col) => (
              <Link
                key={col.title}
                to={col.to}
                className="group bg-warmwhite border border-beige overflow-hidden flex flex-col hover:border-gold transition-colors"
              >
                <div className="aspect-[4/3] overflow-hidden bg-cream">
                  <img
                    src={col.image}
                    alt={col.title}
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                </div>
                <div className="p-6 flex-1 flex flex-col">
                  <span className="text-[10px] uppercase tracking-editorial text-gold mb-1.5">
                    {col.eyebrow}
                  </span>
                  <h3 className="font-serif text-2xl text-ink group-hover:text-gold transition-colors mb-2">
                    {col.title}
                  </h3>
                  <p className="text-sm text-muted leading-relaxed mb-5 flex-1">{col.desc}</p>
                  <span className="inline-flex items-center gap-2 text-xs uppercase tracking-luxury text-ink font-medium group-hover:text-gold transition-colors">
                    Discover Edit <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* 5. BEST SELLERS */}
      <section className="diora-container py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
          <div>
            <p className="section-eyebrow mb-2">Most Coveted</p>
            <h2 className="section-heading">Best Sellers</h2>
          </div>
          <Link to="/shop?sort=popular" className="btn-ghost px-0">
            Shop All Best Sellers <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {loadError && !loading ? (
          <div className="bg-cream/60 border border-beige p-8 text-center space-y-3">
            <p className="text-sm text-ink">{loadError}</p>
            <button
              type="button"
              onClick={() => {
                refreshStore();
                loadHomepageProducts();
              }}
              className="btn-secondary py-2 px-5 text-xs"
            >
              Retry Loading Collection
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-7">
            {loading
              ? Array.from({ length: 8 }).map((_, i) => <ProductCardSkeleton key={i} />)
              : bestSellers.map((product) => <ProductCard key={product._id} product={product} />)}
          </div>
        )}
      </section>

      {/* 6. BESPOKE CUSTOM DESIGNS PROMOTIONAL SECTION */}
      <section className="bg-ink text-warmwhite py-20">
        <div className="diora-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-6">
              <div className="aspect-[4/3] overflow-hidden border border-cream/15">
                <img
                  src="/images/bespoke-atelier.jpg"
                  alt="DIORA bespoke jewellery workshop with sketches, raw emeralds, rose quartz, pearls and brass calipers"
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 space-y-6">
              <span className="text-[11px] uppercase tracking-editorial text-sand inline-flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-gold" /> DIORA Bespoke Atelier
              </span>
              <h2 className="font-serif text-3xl sm:text-5xl font-normal leading-[1.1] text-warmwhite">
                Envision Your Own <em className="italic text-sand">One-of-a-Kind</em> Piece
              </h2>
              <p className="text-sm sm:text-[15px] text-cream/75 leading-relaxed">
                Upload your inspiration sketch, bridal outfit swatch, or heirloom reference. Our
                designers collaborate with you from quotation to hand-finishing, with transparent
                stage-by-stage tracking in your dashboard.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {[
                  'Upload personal design references',
                  'Custom stone, metal & colour matching',
                  'Transparent atelier quotation & approval',
                  'Live 7-stage production tracking',
                ].map((pt) => (
                  <div key={pt} className="flex items-center gap-2.5 text-xs text-cream/85">
                    <CheckCircle2 className="w-4 h-4 text-gold shrink-0" />
                    <span>{pt}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-4 pt-3">
                <Link to="/custom-designs" className="btn-gold">
                  Commission Custom Design <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/shop?category=custom-designs"
                  className="inline-flex items-center justify-center gap-2 border border-sand/50 text-cream px-7 py-3.5 text-xs font-medium uppercase tracking-luxury hover:border-gold hover:text-gold transition-colors"
                >
                  View Made-to-Order
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. NEW ARRIVALS */}
      <section className="diora-container py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
          <div>
            <p className="section-eyebrow mb-2">Fresh from the Bench</p>
            <h2 className="section-heading">New Arrivals</h2>
          </div>
          <Link to="/shop?sort=newest" className="btn-ghost px-0">
            View Latest Release <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-7">
          {loading
            ? Array.from({ length: 4 }).map((_, i) => <ProductCardSkeleton key={i} />)
            : newArrivals.map((product) => <ProductCard key={product._id} product={product} />)}
        </div>
      </section>

      {/* 8. CUSTOMER TESTIMONIALS */}
      <section className="bg-cream border-y border-beige py-20">
        <div className="diora-container">
          <div className="text-center max-w-xl mx-auto mb-12">
            <p className="section-eyebrow mb-2">Collector Reflections</p>
            <h2 className="section-heading">Worn & Cherished</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {TESTIMONIALS.map((item) => (
              <blockquote
                key={item.author}
                className="bg-warmwhite border border-beige p-8 flex flex-col justify-between shadow-card"
              >
                <div>
                  <div className="flex items-center gap-1 text-gold mb-4">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <Star key={idx} className="w-3.5 h-3.5 fill-gold text-gold" />
                    ))}
                  </div>
                  <p className="font-serif text-xl text-ink leading-relaxed mb-6">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                </div>
                <footer className="pt-4 border-t border-beige">
                  <p className="text-xs font-semibold uppercase tracking-luxury text-ink">
                    {item.author} &bull; {item.location}
                  </p>
                  <p className="text-xs text-muted mt-0.5">{item.piece}</p>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      {/* 9. INSTAGRAM-INSPIRED EDITORIAL GALLERY */}
      <section className="diora-container py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="section-eyebrow mb-2 inline-flex items-center gap-1.5">
              <Instagram className="w-3.5 h-3.5" /> @diora.atelier
            </p>
            <h2 className="section-heading">Inside the DIORA World</h2>
          </div>
          <Link to="/shop" className="btn-ghost px-0">
            Shop the Feed <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {GALLERY_PHOTOS.map((item) => (
            <Link
              key={item.caption}
              to={item.link}
              className="group relative aspect-square overflow-hidden bg-cream border border-beige block"
            >
              <img
                src={item.url}
                alt={item.caption}
                loading="lazy"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-ink/50 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-end p-3">
                <p className="text-[11px] text-warmwhite leading-snug">{item.caption}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 10. NEWSLETTER BAND */}
      <section className="diora-container pb-6">
        <div className="bg-cream border border-sand/60 px-6 py-14 sm:px-12 text-center">
          <p className="section-eyebrow mb-2">Private Invitations</p>
          <h2 className="section-heading mb-3">Join the DIORA Circle</h2>
          <p className="text-sm text-muted max-w-md mx-auto mb-7">
            Be the first to discover limited stone-work releases, seasonal capsules, and enjoy
            10% off your first handcrafted order with code <span className="text-ink font-semibold">DIORA10</span>.
          </p>
          <form
            onSubmit={handleNewsletter}
            className="flex flex-col sm:flex-row gap-3 max-w-lg mx-auto"
          >
            <input
              type="email"
              required
              value={newsletterEmail}
              onChange={(e) => setNewsletterEmail(e.target.value)}
              placeholder="Your email address"
              className="diora-input flex-1 bg-warmwhite"
            />
            <button type="submit" disabled={submittingNews} className="btn-primary whitespace-nowrap">
              {submittingNews ? 'Joining...' : 'Subscribe'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
