import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api, { setInMemoryCsrfToken } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function ResetPasswordPage() {
  useDocumentTitle('Set New Password');
  const { token } = useParams();
  const navigate = useNavigate();
  const { refreshUser } = useAuth();
  const { toast } = useToast();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      toast.error('Passwords do not match.');
      return;
    }
    try {
      setLoading(true);
      const { data } = await api.post('/auth/reset-password', { token, password });
      if (data.csrfToken) setInMemoryCsrfToken(data.csrfToken);
      await refreshUser();
      toast.success(data.message);
      navigate('/account', { replace: true });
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
          <p className="section-eyebrow mb-2 text-center">Security</p>
          <h1 className="font-serif text-4xl text-ink text-center mb-6">Choose New Password</h1>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="diora-label">New Password (min 8 chars)</label>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="diora-input"
              />
            </div>
            <div>
              <label className="diora-label">Confirm New Password</label>
              <input
                required
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="diora-input"
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Updating...' : 'Reset Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
