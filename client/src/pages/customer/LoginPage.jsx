import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, ArrowRight } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function LoginPage() {
  useDocumentTitle('Sign In');
  const { login } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawRedirect = searchParams.get('redirect') || '/account';
  // Prevent open-redirect attacks: only allow safe internal relative paths without control chars
  const redirect =
    /^\/(?!\/|\\)/.test(rawRedirect) && !/[\u0000-\u001f\u007f]/.test(rawRedirect)
      ? rawRedirect
      : '/account';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      const res = await login(email, password);
      toast.success(`Welcome back, ${res.user.name.split(' ')[0]}.`);
      navigate(res.user.role === 'admin' && redirect === '/account' ? '/admin' : redirect, {
        replace: true,
      });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid credentials.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[75vh] bg-cream/60 py-14 sm:py-20 flex items-center">
      <div className="diora-container max-w-md w-full">
        <div className="bg-warmwhite border border-beige p-8 sm:p-10 shadow-soft">
          <div className="text-center mb-8">
            <p className="section-eyebrow mb-2">Welcome Back</p>
            <h1 className="font-serif text-4xl text-ink">Sign In to DIORA</h1>
            <p className="text-xs text-muted mt-2">
              Access your wishlist, order tracking, and bespoke atelier requests.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="diora-label">Email Address</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="diora-input"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="diora-label mb-0">Password</label>
                <Link
                  to="/forgot-password"
                  className="text-[11px] text-gold-dark hover:underline"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  required
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="diora-input pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                  aria-label="Toggle password visibility"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className="btn-primary w-full py-3.5">
              {loading ? 'Signing In...' : 'Sign In'} <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <p className="text-center text-xs text-muted mt-6 pt-6 border-t border-beige">
            New to DIORA?{' '}
            <Link to="/register" className="text-ink font-medium underline hover:text-gold">
              Create an Account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
