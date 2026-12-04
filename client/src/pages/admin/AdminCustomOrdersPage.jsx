import { useState, useEffect, useCallback } from 'react';
import { Eye, Send, X } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { CUSTOM_ORDER_WORKFLOW } from '../../utils/constants';
import { formatINR, formatDate, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const ALL_STATUSES = [...CUSTOM_ORDER_WORKFLOW, 'Rejected'];

export default function AdminCustomOrdersPage() {
  useDocumentTitle('Admin Custom Design Requests');
  const { toast } = useToast();

  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);

  const [form, setForm] = useState({
    status: 'Submitted',
    amount: '',
    estimatedDays: 12,
    breakdown: '',
    adminNotes: '',
    note: '',
  });
  const [replyText, setReplyText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/custom-orders', {
        params: { status: statusFilter },
      });
      setRequests(data.customOrders || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openModal = (req) => {
    setSelected(req);
    setForm({
      status: req.status,
      amount: req.quotation?.amount || '',
      estimatedDays: req.quotation?.estimatedDays || 12,
      breakdown: req.quotation?.breakdown || '',
      adminNotes: req.adminNotes || '',
      note: '',
    });
    setReplyText('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!selected) return;
    try {
      setSaving(true);
      const payload = {
        status: form.status,
        adminNotes: form.adminNotes,
        note: form.note,
      };
      if (form.amount) {
        payload.quotation = {
          amount: Number(form.amount),
          estimatedDays: Number(form.estimatedDays) || 12,
          breakdown: form.breakdown,
        };
      }
      const { data } = await api.patch(`/admin/custom-orders/${selected._id}`, payload);
      setRequests((prev) => prev.map((r) => (r._id === selected._id ? data.customOrder : r)));
      setSelected(data.customOrder);
      toast.success('Custom request updated & customer notified.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selected) return;
    try {
      const { data } = await api.post(`/admin/custom-orders/${selected._id}/messages`, {
        text: replyText.trim(),
      });
      setRequests((prev) => prev.map((r) => (r._id === selected._id ? data.customOrder : r)));
      setSelected(data.customOrder);
      setReplyText('');
      toast.success('Message sent to customer.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Bespoke Atelier Queue</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">
            Custom Design Requests ({requests.length})
          </h1>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="diora-input w-56 py-2.5 text-sm"
        >
          <option value="all">All Stages</option>
          {ALL_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Request #</th>
              <th className="py-3.5 px-4">Customer</th>
              <th className="py-3.5 px-4">Category & Budget</th>
              <th className="py-3.5 px-4">Quotation</th>
              <th className="py-3.5 px-4">Workflow Stage</th>
              <th className="py-3.5 px-4 text-right">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige/70">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted">Loading bespoke queue...</td>
              </tr>
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-muted">No custom requests found.</td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr key={r._id} className="hover:bg-cream/40">
                  <td className="py-3.5 px-4">
                    <p className="font-mono font-semibold text-ink">{r.requestNumber}</p>
                    <p className="text-[11px] text-muted">{formatDate(r.createdAt)}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{r.customerName}</p>
                    <p className="text-[11px] text-muted">{r.email}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{r.category}</p>
                    <p className="text-[11px] text-muted">{r.budgetRange}</p>
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-ink">
                    {r.quotation?.amount ? formatINR(r.quotation.amount) : 'Pending quote'}
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openModal(r)}
                      className="btn-secondary py-1.5 px-3 text-[10px]"
                    >
                      <Eye className="w-3.5 h-3.5" /> Review & Quote
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Review, Quotation & Messaging Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 overflow-y-auto">
          <div className="bg-warmwhite border border-beige w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-elevated my-auto space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-beige">
              <div>
                <p className="section-eyebrow">Bespoke Commission</p>
                <h2 className="font-serif text-3xl text-ink">{selected.requestNumber}</h2>
              </div>
              <button type="button" onClick={() => setSelected(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-cream/60 border border-beige p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <span className="text-muted block">Customer</span>
                  <strong className="text-ink">{selected.customerName}</strong>
                </div>
                <div>
                  <span className="text-muted block">Phone / Email</span>
                  <strong className="text-ink">{selected.phone}</strong>
                </div>
                <div>
                  <span className="text-muted block">Category</span>
                  <strong className="text-ink">{selected.category}</strong>
                </div>
                <div>
                  <span className="text-muted block">Budget</span>
                  <strong className="text-ink">{selected.budgetRange}</strong>
                </div>
              </div>
              <div className="pt-2 border-t border-beige">
                <span className="text-muted block mb-1">Design Brief</span>
                <p className="text-sm text-ink leading-relaxed">{selected.designDescription}</p>
              </div>
              <div className="flex flex-wrap gap-4 pt-1 text-muted">
                <span>Material: <strong className="text-ink">{selected.preferredMaterial}</strong></span>
                <span>Colour: <strong className="text-ink">{selected.preferredColor}</strong></span>
                {selected.requiredDeliveryDate && (
                  <span>Target Date: <strong className="text-ink">{formatDate(selected.requiredDeliveryDate)}</strong></span>
                )}
              </div>

              {selected.referenceImages?.length > 0 && (
                <div className="pt-2">
                  <span className="text-muted block mb-2">Uploaded Reference Images</span>
                  <div className="flex flex-wrap gap-3">
                    {selected.referenceImages.map((img, i) => (
                      <a
                        key={i}
                        href={resolveImageUrl(img.url)}
                        target="_blank"
                        rel="noreferrer"
                        className="w-24 h-24 border border-beige overflow-hidden block"
                      >
                        <img
                          src={resolveImageUrl(img.url)}
                          alt="Customer reference"
                          className="w-full h-full object-cover"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Quotation & Status Form */}
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="diora-label">Workflow Stage</label>
                  <select
                    className="diora-input"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    {ALL_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="diora-label">Quotation Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    className="diora-input"
                    placeholder="e.g. 14500"
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Estimated Days</label>
                  <input
                    type="number"
                    min="1"
                    className="diora-input"
                    value={form.estimatedDays}
                    onChange={(e) => setForm({ ...form, estimatedDays: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="diora-label">Quotation Cost Breakdown (Visible to Customer)</label>
                <textarea
                  rows={2}
                  className="diora-input resize-none"
                  placeholder="Material, stone setting, plating & crafting timeline details..."
                  value={form.breakdown}
                  onChange={(e) => setForm({ ...form, breakdown: e.target.value })}
                />
              </div>

              <div>
                <label className="diora-label">Internal Design & Karigar Notes</label>
                <textarea
                  rows={2}
                  className="diora-input resize-none"
                  value={form.adminNotes}
                  onChange={(e) => setForm({ ...form, adminNotes: e.target.value })}
                />
              </div>

              <div className="flex justify-end gap-3">
                <button type="submit" disabled={saving} className="btn-primary py-2.5 px-6">
                  {saving ? 'Updating...' : 'Save Quotation & Status'}
                </button>
              </div>
            </form>

            {/* Customer Communication Thread */}
            <div className="pt-5 border-t border-beige space-y-3">
              <p className="diora-label">Direct Customer Communication</p>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {(selected.messages || []).map((m, idx) => (
                  <div
                    key={idx}
                    className={`p-3 text-xs border ${
                      m.senderRole === 'admin' ? 'bg-cream border-sand' : 'bg-warmwhite border-beige'
                    }`}
                  >
                    <div className="flex justify-between text-[10px] text-muted mb-1">
                      <strong className="text-ink">{m.senderName} ({m.senderRole})</strong>
                      <span>{formatDate(m.createdAt, true)}</span>
                    </div>
                    <p>{m.text}</p>
                  </div>
                ))}
              </div>
              <form onSubmit={handleReply} className="flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Reply directly to customer..."
                  className="diora-input py-2 text-xs flex-1"
                />
                <button type="submit" className="btn-secondary py-2 px-4 text-[11px]">
                  <Send className="w-3.5 h-3.5" /> Reply
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
