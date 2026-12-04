import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { resolveImageUrl } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function CollectionsPage() {
  useDocumentTitle('Collections');
  const { categories } = useStore();

  return (
    <div>
      <section className="bg-cream border-b border-beige py-14 sm:py-20">
        <div className="diora-container text-center max-w-2xl">
          <p className="section-eyebrow mb-3">Curated Archives</p>
          <h1 className="font-serif text-4xl sm:text-6xl text-ink mb-4">
            The Six Worlds of DIORA
          </h1>
          <p className="text-sm sm:text-base text-muted leading-relaxed">
            Every collection celebrates tactile craft—whether cast in solid brass, beaded with
            natural pearls, or hand-foiled with uncut polki stones.
          </p>
        </div>
      </section>

      <section className="diora-container py-16 space-y-16">
        {categories.map((cat, idx) => (
          <div
            key={cat._id}
            className={`grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-14 items-center pb-16 border-b border-beige last:border-0`}
          >
            <div className={`lg:col-span-6 ${idx % 2 === 1 ? 'lg:order-2' : ''}`}>
              <Link
                to={`/shop?category=${cat.slug}`}
                className="block aspect-[4/3] overflow-hidden bg-cream border border-beige group"
              >
                <img
                  src={cat.slug === 'keychains' ? '/images/keychain-editorial.jpg' : resolveImageUrl(cat.image)}
                  alt={cat.name}
                  loading="lazy"
                  className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                />
              </Link>
            </div>
            <div className={`lg:col-span-6 space-y-5 ${idx % 2 === 1 ? 'lg:order-1' : ''}`}>
              <span className="section-eyebrow">
                0{idx + 1} &bull; {cat.productCount || 10}+ Handcrafted Pieces
              </span>
              <h2 className="font-serif text-4xl sm:text-5xl text-ink">{cat.name}</h2>
              <p className="text-base font-serif italic text-gold-dark">{cat.tagline}</p>
              <p className="text-sm sm:text-[15px] text-muted leading-relaxed max-w-lg">
                {cat.description}
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <Link to={`/shop?category=${cat.slug}`} className="btn-primary">
                  Shop {cat.name} <ArrowRight className="w-4 h-4" />
                </Link>
                {cat.slug === 'custom-designs' && (
                  <Link to="/custom-designs" className="btn-secondary">
                    <Sparkles className="w-4 h-4" /> Request Bespoke Design
                  </Link>
                )}
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
