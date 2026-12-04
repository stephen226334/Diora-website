import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, Gem, HeartHandshake } from 'lucide-react';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AboutPage() {
  useDocumentTitle('Our Story & Craftsmanship');

  return (
    <div>
      <section className="bg-cream border-b border-beige py-16 sm:py-24">
        <div className="diora-container max-w-4xl text-center">
          <p className="section-eyebrow mb-3">The DIORA House</p>
          <h1 className="font-serif text-4xl sm:text-6xl text-ink leading-[1.08] mb-6">
            Where Quiet Modernity Meets <em className="italic text-gold-dark">Indian Karigari</em>
          </h1>
          <p className="text-base text-muted leading-relaxed max-w-2xl mx-auto">
            Founded in Mumbai with partner workshops in Jaipur, DIORA creates small-batch handcrafted
            jewellery and keepsake accessories designed to accompany life’s everyday rituals and most
            treasured celebrations.
          </p>
        </div>
      </section>

      <section className="diora-container py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6">
            <img
              src="/images/bespoke-atelier.jpg"
              alt="DIORA jewellery crafting bench"
              className="w-full aspect-[4/3] object-cover border border-beige shadow-soft"
            />
          </div>
          <div className="lg:col-span-6 space-y-5">
            <p className="section-eyebrow">Slow Jewellery Philosophy</p>
            <h2 className="font-serif text-4xl text-ink">Never Mass-Produced. Always Personal.</h2>
            <p className="text-sm sm:text-[15px] text-ink/80 leading-relaxed">
              Every DIORA earring, bangle, stone pendant, and brass keychain passes through the hands
              of skilled artisans—from hand-beating brass forms and setting natural semi-precious
              cabochons to brushing our signature warm satin-champagne finish.
            </p>
            <p className="text-sm sm:text-[15px] text-ink/80 leading-relaxed">
              We craft in intentionally limited runs to eliminate overproduction and ensure each
              collector receives a piece imbued with human touch and lasting integrity.
            </p>
            <div className="pt-3 flex flex-wrap gap-3">
              <Link to="/shop" className="btn-primary">
                Explore Jewellery <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/custom-designs" className="btn-secondary">
                Visit Bespoke Atelier
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-cream border-y border-beige py-20">
        <div className="diora-container">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                icon: Gem,
                title: 'Ethically Sourced Stones',
                text: 'Every freshwater baroque pearl, uncut polki, rose quartz, and emerald is hand-selected for natural luminosity and responsible provenance.',
              },
              {
                icon: HeartHandshake,
                title: 'Fair Karigar Partnerships',
                text: 'We partner directly with family-run artisan studios across Jaipur and Mumbai, guaranteeing fair wages and preserving heritage techniques.',
              },
              {
                icon: Sparkles,
                title: 'Made-to-Order Bespoke Care',
                text: 'Whether personalising initials or designing a custom bridal parure, our studio works one-on-one with you from concept sketch to velvet box.',
              },
            ].map((item) => (
              <div key={item.title} className="bg-warmwhite border border-beige p-8 space-y-4">
                <item.icon className="w-6 h-6 text-gold" strokeWidth={1.5} />
                <h3 className="font-serif text-2xl text-ink">{item.title}</h3>
                <p className="text-sm text-muted leading-relaxed">{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
