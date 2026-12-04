import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Instagram, Mail, MapPin, Phone, ArrowRight } from 'lucide-react';
import BrandLogo from './BrandLogo';
import api from '../../services/api';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';

export default function Footer() {
  const { settings, categories } = useStore();
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubscribe = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    try {
      setSubmitting(true);
      const { data } = await api.post('/store/newsletter', { email });
      toast.success(data.message);
      setEmail('');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <footer className="bg-ink text-cream/85 mt-20">
      <div className="diora-container pt-16 pb-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 pb-14 border-b border-cream/15">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-5">
            <BrandLogo light subtitle size="md" />
            <p className="text-sm text-cream/70 leading-relaxed max-w-sm">
              Handcrafted in small batches across Mumbai and Jaipur. DIORA unites archival Indian
              karigari with warm, contemporary minimalism.
            </p>
            <div className="space-y-2 text-xs text-cream/65 pt-1">
              <p className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-gold shrink-0 mt-0.5" />
                <span>{settings.studioAddress}</span>
              </p>
              <p className="flex items-center gap-2.5">
                <Phone className="w-4 h-4 text-gold shrink-0" />
                <span>{settings.supportPhone}</span>
              </p>
              <p className="flex items-center gap-2.5">
                <Mail className="w-4 h-4 text-gold shrink-0" />
                <span>{settings.supportEmail}</span>
              </p>
            </div>
          </div>

          {/* Categories */}
          <div className="lg:col-span-2">
            <h3 className="font-sans text-[11px] uppercase tracking-editorial text-sand mb-5">
              Collections
            </h3>
            <ul className="space-y-2.5 text-sm text-cream/75">
              {categories.length > 0
                ? categories.map((cat) => (
                    <li key={cat._id}>
                      <Link
                        to={`/shop?category=${cat.slug}`}
                        className="hover:text-gold transition-colors"
                      >
                        {cat.name}
                      </Link>
                    </li>
                  ))
                : ['Earrings', 'Bracelets', 'Keychains', 'Bangles', 'Stone Works', 'Custom Designs'].map(
                    (name) => (
                      <li key={name}>
                        <Link
                          to={`/shop?category=${name.toLowerCase().replace(/\s+/g, '-')}`}
                          className="hover:text-gold transition-colors"
                        >
                          {name}
                        </Link>
                      </li>
                    )
                  )}
            </ul>
          </div>

          {/* Client Care */}
          <div className="lg:col-span-2">
            <h3 className="font-sans text-[11px] uppercase tracking-editorial text-sand mb-5">
              Atelier Care
            </h3>
            <ul className="space-y-2.5 text-sm text-cream/75">
              <li>
                <Link to="/custom-designs" className="hover:text-gold transition-colors">
                  Bespoke Commissions
                </Link>
              </li>
              <li>
                <Link to="/about" className="hover:text-gold transition-colors">
                  Our Craftsmanship
                </Link>
              </li>
              <li>
                <Link to="/account" className="hover:text-gold transition-colors">
                  Track Your Order
                </Link>
              </li>
              <li>
                <Link to="/contact" className="hover:text-gold transition-colors">
                  Contact Concierge
                </Link>
              </li>
              <li>
                <Link to="/admin/login" className="hover:text-gold transition-colors text-cream/55">
                  Atelier Admin Portal
                </Link>
              </li>
            </ul>
          </div>

          {/* Newsletter */}
          <div className="lg:col-span-4">
            <h3 className="font-sans text-[11px] uppercase tracking-editorial text-sand mb-5">
              The Private Circle
            </h3>
            <p className="text-sm text-cream/70 leading-relaxed mb-5">
              Receive early invitations to seasonal drops, atelier trunk shows, and bespoke design
              slots.
            </p>
            <form onSubmit={handleSubscribe} className="flex border border-cream/25 focus-within:border-gold transition-colors">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                className="flex-1 bg-transparent px-4 py-3 text-sm text-warmwhite placeholder:text-cream/40 focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting}
                className="px-5 bg-gold text-warmwhite text-xs uppercase tracking-luxury hover:bg-gold-dark transition-colors flex items-center gap-1.5"
              >
                Join <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </form>
            <div className="flex items-center gap-4 mt-6 text-xs text-cream/60">
              <a
                href={settings.socialLinks?.instagram || '#'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-gold transition-colors"
              >
                <Instagram className="w-4 h-4" /> @diora.atelier
              </a>
            </div>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-cream/50">
          <p>&copy; {new Date().getFullYear()} DIORA Handcrafted Jewellery. All rights reserved.</p>
          <p className="tracking-wider uppercase text-[10px]">
            Ethically Sourced &bull; Crafted in India &bull; Insured Delivery
          </p>
        </div>
      </div>
    </footer>
  );
}
