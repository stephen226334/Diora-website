import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, RotateCcw, X } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const generateRefundKey = (paymentId) => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rfnd-${paymentId.slice(-6)}-${crypto.randomUUID()}`;
  }
  return `rfnd-${paymentId.slice(-6)}-${Date.now()}`;
};

export default function AdminPaymentsPage() {
  useDocumentTitle('Admin Payments Ledger');
  const { toast } = useToast();

  const [payments, setPayments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [actionId, setActionId] = useState('');
  const [refundTarget, setRefundTarget] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/payments', {
        params: { status: statusFilter, method: methodFilter },
      });
      setPayments(data.payments || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to load payment records.'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, methodFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const totalCollected = payments
    .filter((p) => p.status === 'captured' || p.status === 'success' || p.status === 'partially_refunded')
    .reduce((sum, p) => sum + Math.max(0, (p.amount || 0) - (p.refundedAmount || 0)), 0);

  const handleReconcile = async (payment) => {
    try {
      setActionId(payment._id);
      const { data } = await api.post(`/admin/payments/${payment._id}/reconcile`);
      toast.success(data.message || 'Payment reconciled.');
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Reconciliation failed.'));
    } finally {
      setActionId('');
    }
  };

  const openRefundModal = (payment) => {
    const remaining = Math.max(0, (payment.amount || 0) - (payment.refundedAmount || 0));
    setRefundTarget(payment);
    setRefundAmount(String(remaining));
    setRefundReason('');
  };

  const handleSubmitRefund = async (e) => {
    e.preventDefault();
    if (!refundTarget || submittingRefund) return;
    try {
      setSubmittingRefund(true);
      const idempotencyKey = generateRefundKey(refundTarget._id);
      const { data } = await api.post(
        `/admin/payments/${refundTarget._id}/refund`,
        {
          amount: Number(refundAmount),
          reason: refundReason || 'Admin initiated refund',
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      toast.success(data.message || 'Refund request submitted.');
      setRefundTarget(null);
      await load();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Refund initiation failed.'));
    } finally {
      setSubmittingRefund(false);
    }
  };

  const canRefundPayment = (p) =>
    !p.isDemo &&
    p.provider === 'razorpay' &&
    Boolean(p.gatewayPaymentId) &&
    ['captured', 'partially_refunded', 'refund_pending'].includes(p.status) &&
    (p.amount || 0) - (p.refundedAmount || 0) > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Gateway &amp; Settlement Ledger</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">Payments ({payments.length})</h1>
        </div>
        <div className="diora-card px-5 py-3 text-right">
          <p className="text-[10px] uppercase tracking-editorial text-muted">Net Captured Volume</p>
          <p className="font-serif text-2xl text-ink">{formatINR(totalCollected)}</p>
        </div>
      </div>

      <div className="diora-card p-4 flex flex-wrap gap-3">
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="diora-input w-44 py-2 text-sm"
        >
          <option value="all">All Methods</option>
          <option value="UPI">UPI</option>
          <option value="CARD">Card</option>
          <option value="NETBANKING">Netbanking</option>
          <option value="WALLET">Wallet</option>
          <option value="COD">COD</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="diora-input w-48 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="created">Created</option>
          <option value="pending">Pending</option>
          <option value="authorized">Authorized</option>
          <option value="captured">Captured</option>
          <option value="success">Success (Demo)</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
          <option value="refund_pending">Refund Pending</option>
          <option value="partially_refunded">Partially Refunded</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Transaction / Gateway ID</th>
              <th className="py-3.5 px-4">Order #</th>
              <th className="py-3.5 px-4">Customer</th>
              <th className="py-3.5 px-4">Provider &amp; Method</th>
              <th className="py-3.5 px-4">Amount / Refunded</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige/70">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">Loading payments...</td>
              </tr>
            ) : payments.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">No payment records.</td>
              </tr>
            ) : (
              payments.map((p) => (
                <tr key={p._id} className="hover:bg-cream/40">
                  <td className="py-3.5 px-4">
                    <p className="font-mono font-semibold text-ink">
                      {p.gatewayPaymentId || p.transactionId}
                    </p>
                    {p.gatewayOrderId && (
                      <p className="text-[10px] font-mono text-muted">{p.gatewayOrderId}</p>
                    )}
                    <p className="text-[11px] text-muted">{formatDate(p.createdAt, true)}</p>
                  </td>
                  <td className="py-3.5 px-4 font-mono">{p.order?.orderNumber || '—'}</td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{p.user?.name || 'Customer'}</p>
                    <p className="text-[11px] text-muted">{p.user?.email}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink uppercase">
                      {p.provider || (p.isDemo ? 'demo' : 'cod')} &bull; {p.method}
                    </p>
                    <p className="text-[11px] text-muted font-mono">{p.maskedReference}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-ink">{formatINR(p.amount)}</p>
                    {(p.refundedAmount || 0) > 0 && (
                      <p className="text-[11px] text-terracotta">
                        Refunded: {formatINR(p.refundedAmount)}
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 space-y-1">
                    <div>
                      <StatusBadge status={p.status} />
                    </div>
                    {p.reconciliation?.status === 'manual_review' && (
                      <div>
                        <StatusBadge status="manual_review" label="Manual Review" />
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                    {!p.isDemo && p.provider === 'razorpay' && (
                      <button
                        type="button"
                        disabled={actionId === p._id}
                        onClick={() => handleReconcile(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-beige hover:border-gold text-ink text-[11px]"
                      >
                        <RefreshCw className={`w-3 h-3 ${actionId === p._id ? 'animate-spin' : ''}`} />
                        Reconcile
                      </button>
                    )}
                    {canRefundPayment(p) && (
                      <button
                        type="button"
                        onClick={() => openRefundModal(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-terracotta/40 text-terracotta hover:bg-terracotta/5 text-[11px]"
                      >
                        <RotateCcw className="w-3 h-3" /> Refund
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {refundTarget && (
        <div className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-4">
          <div className="bg-warmwhite border border-beige max-w-md w-full p-6 space-y-5 shadow-luxe">
            <div className="flex items-center justify-between border-b border-beige pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-editorial text-gold">Gateway Refund</p>
                <h2 className="font-serif text-2xl text-ink">Initiate Razorpay Refund</h2>
              </div>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="text-muted hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRefund} className="space-y-4 text-xs">
              <div className="bg-cream border border-beige p-3 space-y-1">
                <p>
                  <span className="text-muted">Payment ID:</span>{' '}
                  <span className="font-mono font-semibold">{refundTarget.gatewayPaymentId}</span>
                </p>
                <p>
                  <span className="text-muted">Remaining Refundable:</span>{' '}
                  <span className="font-semibold">
                    {formatINR(
                      Math.max(0, (refundTarget.amount || 0) - (refundTarget.refundedAmount || 0))
                    )}
                  </span>
                </p>
              </div>

              <div>
                <label className="diora-label">Refund Amount (INR) *</label>
                <input
                  required
                  type="number"
                  min={1}
                  max={Math.max(1, (refundTarget.amount || 0) - (refundTarget.refundedAmount || 0))}
                  step="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  className="diora-input"
                />
              </div>

              <div>
                <label className="diora-label">Reason *</label>
                <input
                  required
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Customer cancellation / partial adjustment..."
                  className="diora-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="btn-secondary py-2 px-4"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRefund}
                  className="btn-primary py-2 px-5"
                >
                  {submittingRefund ? 'Submitting...' : 'Submit Refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
