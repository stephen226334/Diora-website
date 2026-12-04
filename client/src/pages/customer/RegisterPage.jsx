import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function RegisterPage() {
  useDocumentTitle('Create Account');
  const { register } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.password.length < 8) {
      toast.error('Password must be at least 8 characters long.');
      return;
    }
    if (form.password !== form.confirm) {
      toast.error('Passwords do not match.');
      return;
    }
    try {
      setLoading(true);
      await register({
        name: form.name,
        email: form.email,
        phone: form.phone,
        password: form.password,
      });
      toast.success('Welcome to the DIORA circle.');
      navigate('/account', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Registration failed.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[75vh] bg-cream/60 py-14 sm:py-20 flex items-center">
      <div className="diora-container max-w-md w-full">
        <div className="bg-warmwhite border border-beige p-8 sm:p-10 shadow-soft">
          <div className="text-center mb-8">
            <p className="section-eyebrow mb-2">Join DIORA</p>
            <h1 className="font-serif text-4xl text-ink">Create Account</h1>
            <p className="text-xs text-muted mt-2">
              Save favourites, enjoy effortless checkout, and track bespoke commissions.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="diora-label">Full Name *</label>
              <input
                required
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Ananya Verma"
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

            <div>
              <label className="diora-label">Phone Number</label>
              <input
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+91 98XXX XXXXX"
                className="diora-input"
              />
            </div>

            <div>
              <label className="diora-label">Password (min 8 characters) *</label>
              <div className="relative">
                <input
                  required
                  type={showPass ? 'text' : 'password'}
                  minLength={8}
                  value={form.password}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                  placeholder="Create a strong password"
                  className="diora-input pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="diora-label">Confirm Password *</label>
              <input
                required
                type="password"
                value={form.confirm}
                onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                placeholder="Re-enter password"
                className="diora-input"
              />
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full py-3.5 mt-2">
              {loading ? 'Creating Account...' : 'Create Account'} <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="text-center text-xs text-muted mt-6 pt-6 border-t border-beige">
            Already have a DIORA account?{' '}
            <Link to="/login" className="text-ink font-medium underline hover:text-gold">
              Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
