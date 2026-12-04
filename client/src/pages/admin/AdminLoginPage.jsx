import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ShieldCheck, Lock, ArrowRight } from 'lucide-react';
import BrandLogo from '../../components/common/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminLoginPage() {
  useDocumentTitle('Admin Portal Sign In');
  const { login, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      const res = await login(email, password);
      if (res.user?.role !== 'admin') {
        await logout();
        toast.error('Access denied. Administrator role is required for this portal.');
        return;
      }
      toast.success('Signed in to DIORA Admin Console.');
      navigate('/admin', { replace: true });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid administrator credentials.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-ink flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-warmwhite border border-sand/40 p-8 sm:p-10 shadow-elevated">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandLogo to="/" size="md" />
          </div>
          <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-editorial text-gold-dark bg-cream px-3 py-1 border border-beige mt-2">
            <ShieldCheck className="w-3.5 h-3.5 text-gold" /> Role-Protected Admin Portal
          </div>
          <h1 className="font-serif text-3xl text-ink mt-4">Administrator Sign In</h1>
          <p className="text-xs text-muted mt-1">
            Authorised DIORA atelier personnel only.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="diora-label">Admin Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@diora.luxury"
              className="diora-input"
            />
          </div>
          <div>
            <label className="diora-label">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter administrator password"
              className="diora-input"
            />
          </div>
          <button type="submit" disabled={loading} className="btn-primary w-full py-3.5">
            <Lock className="w-3.5 h-3.5" />
            {loading ? 'Verifying Role...' : 'Access Admin Console'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-beige text-center">
          <Link to="/" className="text-xs text-muted hover:text-gold transition-colors">
            &larr; Return to DIORA Storefront
          </Link>
        </div>
      </div>
    </div>
  );
}
