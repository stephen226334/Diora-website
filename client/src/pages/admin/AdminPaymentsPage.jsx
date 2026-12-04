import { useState, useEffect, useCallback } from 'react';
import api from '../../services/api';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminPaymentsPage() {
  useDocumentTitle('Admin Payments Log');
  const [payments, setPayments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/payments', {
        params: { status: statusFilter, method: methodFilter },
      });
      setPayments(data.payments || []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, methodFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const totalCollected = payments
    .filter((p) => p.status === 'success')
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Simulated Gateway Ledger</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">Payments ({payments.length})</h1>
        </div>
        <div className="diora-card px-5 py-3 text-right">
          <p className="text-[10px] uppercase tracking-editorial text-muted">Successful Demo Volume</p>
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
          <option value="UPI">UPI (Demo)</option>
          <option value="CARD">Card (Demo)</option>
          <option value="COD">COD</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="diora-input w-44 py-2 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="success">Success</option>
          <option value="initiated">Initiated (COD)</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
          <option value="refunded">Refunded</option>
        </select>
      </div>

      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Transaction ID</th>
              <th className="py-3.5 px-4">Order #</th>
              <th className="py-3.5 px-4">Customer</th>
              <th className="py-3.5 px-4">Method & Reference</th>
              <th className="py-3.5 px-4">Scenario</th>
              <th className="py-3.5 px-4">Amount</th>
              <th className="py-3.5 px-4">Status</th>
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
                    <p className="font-mono font-semibold text-ink">{p.transactionId}</p>
                    <p className="text-[11px] text-muted">{formatDate(p.createdAt, true)}</p>
                  </td>
                  <td className="py-3.5 px-4 font-mono">{p.order?.orderNumber || '—'}</td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{p.user?.name || 'Customer'}</p>
                    <p className="text-[11px] text-muted">{p.user?.email}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{p.method}</p>
                    <p className="text-[11px] text-muted font-mono">{p.maskedReference}</p>
                  </td>
                  <td className="py-3.5 px-4 font-mono text-[11px] text-muted">{p.demoScenario}</td>
                  <td className="py-3.5 px-4 font-semibold text-ink">{formatINR(p.amount)}</td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={p.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
