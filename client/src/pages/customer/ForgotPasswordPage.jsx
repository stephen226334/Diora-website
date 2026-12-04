import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, ArrowLeft } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function ForgotPasswordPage() {
  useDocumentTitle('Forgot Password');
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      const { data } = await api.post('/auth/forgot-password', { email });
      setSent(true);
      if (data.devResetUrl) setDevResetUrl(data.devResetUrl);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[70vh] bg-cream/60 py-16 flex items-center">
      <div className="diora-container max-w-md w-full">
        <div className="bg-warmwhite border border-beige p-8 sm:p-10 shadow-soft">
          <p className="section-eyebrow mb-2 text-center">Account Recovery</p>
          <h1 className="font-serif text-4xl text-ink text-center mb-3">Reset Password</h1>

          {sent ? (
            <div className="text-center space-y-4 pt-2">
              <div className="w-12 h-12 rounded-full bg-cream border border-gold flex items-center justify-center mx-auto">
                <Mail className="w-5 h-5 text-gold" />
              </div>
              <p className="text-sm text-muted leading-relaxed">
                If an account exists for <strong>{email}</strong>, password reset instructions have
                been sent.
              </p>
              {devResetUrl && (
                <div className="p-3 bg-cream border border-sand text-left text-xs break-all">
                  <p className="uppercase tracking-wider text-[10px] text-gold-dark font-semibold mb-1">
                    Dev Mode Reset Link (SMTP not configured):
                  </p>
                  <Link
                    to={devResetUrl.replace(/^https?:\/\/[^/]+/, '')}
                    className="text-ink underline hover:text-gold"
                  >
                    Click here to open Reset Password page
                  </Link>
                </div>
              )}
              <Link to="/login" className="btn-secondary w-full mt-2">
                Return to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5 mt-5">
              <p className="text-xs text-muted text-center leading-relaxed">
                Enter your registered email address and we will send a link to choose a new
                password.
              </p>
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
              <button type="submit" disabled={loading} className="btn-primary w-full">
                {loading ? 'Sending...' : 'Send Reset Link'}
              </button>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
              </Link>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
