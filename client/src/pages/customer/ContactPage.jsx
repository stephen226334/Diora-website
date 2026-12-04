import { useState } from 'react';
import { MapPin, Phone, Mail, Clock, Send } from 'lucide-react';
import api from '../../services/api';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function ContactPage() {
  useDocumentTitle('Contact Concierge');
  const { settings } = useStore();
  const { toast } = useToast();

  const [form, setForm] = useState({ name: '', email: '', subject: '', message: '' });
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const { data } = await api.post('/store/contact', form);
      toast.success(data.message);
      setForm({ name: '', email: '', subject: '', message: '' });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <section className="bg-cream border-b border-beige py-14 sm:py-20">
        <div className="diora-container text-center max-w-2xl">
          <p className="section-eyebrow mb-3">DIORA Concierge</p>
          <h1 className="font-serif text-4xl sm:text-5xl text-ink mb-4">We Would Love to Hear From You</h1>
          <p className="text-sm text-muted leading-relaxed">
            Reach out for private styling advice, bridal customisations, corporate gifting, or
            assistance with your order.
          </p>
        </div>
      </section>

      <section className="diora-container py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5 space-y-6">
            <div className="diora-card p-8 space-y-6">
              <h2 className="font-serif text-3xl text-ink">Atelier Coordinates</h2>
              <div className="space-y-5 text-sm">
                <div className="flex items-start gap-3.5">
                  <MapPin className="w-5 h-5 text-gold shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs uppercase tracking-luxury text-muted mb-1">Flagship Studio</p>
                    <p className="text-ink">{settings.studioAddress}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <Phone className="w-5 h-5 text-gold shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs uppercase tracking-luxury text-muted mb-1">Concierge Line</p>
                    <p className="text-ink">{settings.supportPhone}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <Mail className="w-5 h-5 text-gold shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs uppercase tracking-luxury text-muted mb-1">Email</p>
                    <p className="text-ink">{settings.supportEmail}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <Clock className="w-5 h-5 text-gold shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs uppercase tracking-luxury text-muted mb-1">Studio Hours</p>
                    <p className="text-ink">Tuesday – Sunday, 11:00 AM – 7:30 PM IST</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <form onSubmit={handleSubmit} className="diora-card p-8 space-y-5">
              <h2 className="font-serif text-3xl text-ink mb-2">Send a Message</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div>
                  <label className="diora-label">Full Name *</label>
                  <input
                    required
                    type="text"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Your name"
                    className="diora-input"
                  />
                </div>
                <div>
                  <label className="diora-label">Email Address *</label>
                  <input
                    required
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="you@example.com"
                    className="diora-input"
                  />
                </div>
              </div>
              <div>
                <label className="diora-label">Subject</label>
                <input
                  type="text"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  placeholder="Order inquiry, bespoke consultation, gifting..."
                  className="diora-input"
                />
              </div>
              <div>
                <label className="diora-label">Message *</label>
                <textarea
                  required
                  rows={5}
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                  placeholder="How can our concierge assist you?"
                  className="diora-input resize-none"
                />
              </div>
              <button type="submit" disabled={submitting} className="btn-primary">
                <Send className="w-4 h-4" />
                {submitting ? 'Sending...' : 'Send Message'}
              </button>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
}
