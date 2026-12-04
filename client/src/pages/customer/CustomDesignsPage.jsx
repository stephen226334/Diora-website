import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { Sparkles, Upload, X, CheckCircle2, ArrowRight, Image as ImageIcon } from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  CATEGORY_OPTIONS,
  BUDGET_RANGES,
  PREFERRED_MATERIALS,
  PREFERRED_COLORS,
  CUSTOM_ORDER_WORKFLOW,
} from '../../utils/constants';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function CustomDesignsPage() {
  useDocumentTitle('Bespoke Custom Designs Atelier');
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [submittedRequest, setSubmittedRequest] = useState(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm({
    defaultValues: {
      customerName: user?.name || '',
      email: user?.email || '',
      phone: user?.phone || '',
      category: 'Earrings',
      preferredColor: PREFERRED_COLORS[0],
      preferredMaterial: PREFERRED_MATERIALS[0],
      budgetRange: BUDGET_RANGES[1],
    },
  });

  const handleFileChange = (e) => {
    const incoming = Array.from(e.target.files || []);
    if (incoming.length === 0) return;

    const combined = [...files, ...incoming].slice(0, 5);
    setFiles(combined);

    const nextPreviews = combined.map((f) => ({
      name: f.name,
      url: URL.createObjectURL(f),
    }));
    setPreviews(nextPreviews);
  };

  const removeFile = (index) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
    setPreviews((prev) => prev.filter((_, idx) => idx !== index));
  };

  const onSubmit = async (values) => {
    try {
      setSubmitting(true);
      const formData = new FormData();
      Object.entries(values).forEach(([key, val]) => {
        if (val !== undefined && val !== null && val !== '') {
          formData.append(key, val);
        }
      });
      files.forEach((file) => formData.append('referenceImages', file));

      const { data } = await api.post('/custom-orders', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setSubmittedRequest(data.customOrder);
      toast.success(data.message);
      reset();
      setFiles([]);
      setPreviews([]);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not submit your custom request.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      {/* Editorial Hero */}
      <section className="bg-cream border-b border-beige py-14 sm:py-20">
        <div className="diora-container">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-6 space-y-5">
              <span className="section-eyebrow inline-flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-gold" /> Bespoke Commission Studio
              </span>
              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] text-ink leading-[1.08]">
                Crafted Around <em className="italic text-gold-dark">Your Sketch & Story</em>
              </h1>
              <p className="text-sm sm:text-[15px] text-muted leading-relaxed max-w-xl">
                Share a sketch, bridal embroidery swatch, heirloom photograph, or moodboard. Our
                karigars hand-craft personalised earrings, bangles, stone works, bracelets, and
                engraved keychains exclusively for you.
              </p>
            </div>
            <div className="lg:col-span-6">
              <div className="aspect-[16/10] overflow-hidden border border-beige shadow-soft">
                <img
                  src="/images/bespoke-atelier.jpg"
                  alt="DIORA Bespoke Atelier studio"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7-Stage Workflow Banner */}
      <section className="border-b border-beige bg-warmwhite py-10">
        <div className="diora-container">
          <p className="text-[10px] uppercase tracking-editorial text-muted text-center mb-6">
            Our Transparent Seven-Stage Bespoke Journey
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {CUSTOM_ORDER_WORKFLOW.map((step, i) => (
              <div
                key={step}
                className="bg-cream/60 border border-beige px-3 py-3.5 text-center"
              >
                <span className="text-[10px] font-mono text-gold">0{i + 1}</span>
                <p className="text-xs font-medium text-ink mt-1">{step}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Commission Form */}
      <section className="diora-container py-16 max-w-4xl">
        {submittedRequest ? (
          <div className="diora-card bg-cream/50 p-10 text-center space-y-5">
            <div className="w-16 h-16 rounded-full bg-warmwhite border border-gold flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8 text-forest" />
            </div>
            <p className="section-eyebrow">Commission Received</p>
            <h2 className="font-serif text-4xl text-ink">
              Request {submittedRequest.requestNumber} Submitted
            </h2>
            <p className="text-sm text-muted max-w-lg mx-auto leading-relaxed">
              Thank you, {submittedRequest.customerName}. Our lead designer is reviewing your brief
              and reference images for your custom <strong>{submittedRequest.category}</strong>. You
              will receive an atelier quotation shortly.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4 pt-3">
              {isAuthenticated ? (
                <Link to="/account?tab=custom-orders" className="btn-primary">
                  Track My Custom Request <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link to="/login" className="btn-primary">
                  Sign In to Track Progress <ArrowRight className="w-4 h-4" />
                </Link>
              )}
              <button
                type="button"
                onClick={() => setSubmittedRequest(null)}
                className="btn-secondary"
              >
                Submit Another Request
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="diora-card p-6 sm:p-10 space-y-7">
            <div className="border-b border-beige pb-5">
              <p className="section-eyebrow mb-1">Personalised Design Brief</p>
              <h2 className="font-serif text-3xl text-ink">Commission Your DIORA Piece</h2>
              <p className="text-xs text-muted mt-1">
                Fields marked with * are required. Signed-in customers can track quotations & chat
                with designers directly from their dashboard.
              </p>
            </div>

            {/* Contact Details */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <label className="diora-label">Customer Name *</label>
                <input
                  {...register('customerName', { required: 'Name is required' })}
                  placeholder="Your full name"
                  className="diora-input"
                />
                {errors.customerName && (
                  <p className="text-xs text-terracotta mt-1">{errors.customerName.message}</p>
                )}
              </div>
              <div>
                <label className="diora-label">Email Address *</label>
                <input
                  type="email"
                  {...register('email', { required: 'Valid email is required' })}
                  placeholder="you@example.com"
                  className="diora-input"
                />
                {errors.email && (
                  <p className="text-xs text-terracotta mt-1">{errors.email.message}</p>
                )}
              </div>
              <div>
                <label className="diora-label">Phone Number *</label>
                <input
                  {...register('phone', { required: 'Phone number is required' })}
                  placeholder="+91 98XXX XXXXX"
                  className="diora-input"
                />
                {errors.phone && (
                  <p className="text-xs text-terracotta mt-1">{errors.phone.message}</p>
                )}
              </div>
            </div>

            {/* Category, Material, Colour */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <div>
                <label className="diora-label">Product Category *</label>
                <select {...register('category', { required: true })} className="diora-input">
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="diora-label">Preferred Colour / Finish</label>
                <select {...register('preferredColor')} className="diora-input">
                  {PREFERRED_COLORS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="diora-label">Preferred Material</label>
                <select {...register('preferredMaterial')} className="diora-input">
                  {PREFERRED_MATERIALS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Budget & Delivery Date */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="diora-label">Estimated Budget Range (₹) *</label>
                <select {...register('budgetRange', { required: true })} className="diora-input">
                  {BUDGET_RANGES.map((b) => (
                    <option key={b} value={b}>{b}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="diora-label">Required Delivery Date</label>
                <input
                  type="date"
                  min={new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]}
                  {...register('requiredDeliveryDate')}
                  className="diora-input"
                />
              </div>
            </div>

            {/* Description */}
            <div>
              <label className="diora-label">Design Description & Measurements *</label>
              <textarea
                rows={5}
                {...register('designDescription', {
                  required: 'Please describe your custom design idea.',
                  minLength: {
                    value: 15,
                    message: 'Please provide at least 15 characters describing your vision.',
                  },
                })}
                placeholder="Tell us about the occasion, motifs, stone colours, engraving text, bangle/ring sizing, or outfit palette..."
                className="diora-input resize-none"
              />
              {errors.designDescription && (
                <p className="text-xs text-terracotta mt-1">{errors.designDescription.message}</p>
              )}
            </div>

            {/* Reference Image Upload */}
            <div>
              <label className="diora-label">
                Reference Images (Optional — Up to 5 JPG/PNG/WEBP, max 5 MB each)
              </label>
              <label className="flex flex-col items-center justify-center border border-dashed border-sand bg-cream/50 p-8 cursor-pointer hover:border-gold transition-colors">
                <Upload className="w-6 h-6 text-gold mb-2" />
                <span className="text-sm font-medium text-ink">
                  Click to upload inspiration photos, sketches, or outfit swatches
                </span>
                <span className="text-xs text-muted mt-1">JPEG, PNG or WEBP up to 5 MB</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {previews.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-4">
                  {previews.map((item, idx) => (
                    <div key={idx} className="relative aspect-square border border-beige bg-cream">
                      <img
                        src={item.url}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => removeFile(idx)}
                        aria-label="Remove reference image"
                        className="absolute top-1 right-1 w-6 h-6 bg-ink/85 text-warmwhite flex items-center justify-center hover:bg-terracotta"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-t border-beige">
              <p className="text-xs text-muted flex items-center gap-1.5">
                <ImageIcon className="w-4 h-4 text-gold" /> No upfront payment needed — pay only
                after approving your atelier quotation.
              </p>
              <button type="submit" disabled={submitting} className="btn-primary py-4 px-10">
                {submitting ? 'Submitting Brief...' : 'Submit Bespoke Request'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
