import { useState, useEffect } from 'react';
import { Star, Trash2, CheckCircle2, EyeOff } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { formatDate, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminReviewsPage() {
  useDocumentTitle('Admin Reviews');
  const { toast } = useToast();
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/reviews');
      setReviews(data.reviews || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleApprove = async (rev) => {
    try {
      const { data } = await api.patch(`/admin/reviews/${rev._id}`, { isApproved: !rev.isApproved });
      setReviews((prev) => prev.map((r) => (r._id === rev._id ? { ...r, isApproved: data.review.isApproved } : r)));
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Permanently delete this customer review?')) return;
    try {
      await api.delete(`/admin/reviews/${id}`);
      setReviews((prev) => prev.filter((r) => r._id !== id));
      toast.success('Review deleted.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="section-eyebrow mb-1">Collector Moderation</p>
        <h1 className="font-serif text-3xl sm:text-4xl text-ink">Reviews ({reviews.length})</h1>
      </div>

      <div className="space-y-4">
        {loading ? (
          <p className="text-sm text-muted">Loading reviews...</p>
        ) : reviews.length === 0 ? (
          <div className="diora-card p-10 text-center text-muted">No customer reviews yet.</div>
        ) : (
          reviews.map((rev) => (
            <div key={rev._id} className="diora-card p-5 flex flex-col sm:flex-row justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-medium text-sm text-ink">{rev.userName}</span>
                  <span className="text-xs text-muted">on {rev.product?.name || 'Product'}</span>
                  <StatusBadge
                    status={rev.isApproved ? 'delivered' : 'cancelled'}
                    label={rev.isApproved ? 'Published' : 'Hidden'}
                  />
                </div>
                <div className="flex items-center gap-1">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <Star
                      key={idx}
                      className={`w-3.5 h-3.5 ${
                        idx < rev.rating ? 'fill-gold text-gold' : 'text-beige'
                      }`}
                    />
                  ))}
                  <span className="text-xs text-muted ml-2">{formatDate(rev.createdAt)}</span>
                </div>
                {rev.title && <p className="font-serif text-lg text-ink">{rev.title}</p>}
                <p className="text-sm text-ink/80">{rev.comment}</p>
              </div>
              <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleApprove(rev)}
                  className="btn-secondary py-1.5 px-3 text-[10px]"
                >
                  {rev.isApproved ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" /> Hide
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Publish
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(rev._id)}
                  className="p-2 border border-beige text-muted hover:text-terracotta hover:border-terracotta"
                  aria-label="Delete review"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
