import { useState, useEffect, useCallback } from 'react';
import { Search, Eye, X, UserCheck, UserX } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate, getErrorMessage } from '../../utils/formatters';
import useDebounce from '../../hooks/useDebounce';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminCustomersPage() {
  useDocumentTitle('Admin Customers');
  const { toast } = useToast();

  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedDetail, setSelectedDetail] = useState(null);

  const debounced = useDebounce(search, 280);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/customers', { params: { search: debounced } });
      setCustomers(data.customers || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  useEffect(() => {
    load();
  }, [load]);

  const inspectCustomer = async (id) => {
    try {
      const { data } = await api.get(`/admin/customers/${id}`);
      setSelectedDetail(data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const toggleStatus = async (c) => {
    try {
      const { data } = await api.patch(`/admin/customers/${c._id}/status`, {
        isActive: !c.isActive,
      });
      setCustomers((prev) => prev.map((x) => (x._id === c._id ? { ...x, isActive: data.customer.isActive } : x)));
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="section-eyebrow mb-1">Collector Directory</p>
        <h1 className="font-serif text-3xl sm:text-4xl text-ink">
          Customers ({customers.length})
        </h1>
      </div>

      <div className="diora-card p-4">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customers by name, email, or phone..."
            className="diora-input pl-10 py-2.5 text-sm"
          />
        </div>
      </div>

      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Customer</th>
              <th className="py-3.5 px-4">Phone</th>
              <th className="py-3.5 px-4">Orders</th>
              <th className="py-3.5 px-4">Lifetime Spend</th>
              <th className="py-3.5 px-4">Joined</th>
              <th className="py-3.5 px-4">Account</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige/70">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">Loading customers...</td>
              </tr>
            ) : customers.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">No customers found.</td>
              </tr>
            ) : (
              customers.map((c) => (
                <tr key={c._id} className="hover:bg-cream/40">
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink text-sm">{c.name}</p>
                    <p className="text-muted">{c.email}</p>
                  </td>
                  <td className="py-3.5 px-4">{c.phone || '—'}</td>
                  <td className="py-3.5 px-4 font-medium">{c.orderCount || 0}</td>
                  <td className="py-3.5 px-4 font-semibold text-ink">{formatINR(c.totalSpent || 0)}</td>
                  <td className="py-3.5 px-4 text-muted">{formatDate(c.createdAt)}</td>
                  <td className="py-3.5 px-4">
                    <StatusBadge
                      status={c.isActive ? 'delivered' : 'cancelled'}
                      label={c.isActive ? 'Active' : 'Suspended'}
                    />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => inspectCustomer(c._id)}
                        className="btn-secondary py-1.5 px-3 text-[10px]"
                      >
                        <Eye className="w-3.5 h-3.5" /> Profile
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleStatus(c)}
                        title={c.isActive ? 'Suspend account' : 'Activate account'}
                        className="p-1.5 border border-beige text-muted hover:text-ink hover:border-gold"
                      >
                        {c.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Customer Detail Modal */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 overflow-y-auto">
          <div className="bg-warmwhite border border-beige w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 sm:p-8 shadow-elevated space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-beige">
              <div>
                <p className="section-eyebrow">Customer Profile</p>
                <h2 className="font-serif text-3xl text-ink">{selectedDetail.customer.name}</h2>
                <p className="text-xs text-muted">
                  {selectedDetail.customer.email} &bull; {selectedDetail.customer.phone || 'No phone'}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedDetail(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <h3 className="font-serif text-2xl text-ink mb-3">
                Order History ({selectedDetail.orders.length})
              </h3>
              {selectedDetail.orders.length === 0 ? (
                <p className="text-xs text-muted">No orders placed yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {selectedDetail.orders.map((o) => (
                    <div key={o._id} className="p-3.5 border border-beige flex items-center justify-between text-xs">
                      <div>
                        <p className="font-mono font-semibold text-ink">{o.orderNumber}</p>
                        <p className="text-muted">
                          {formatDate(o.createdAt)} &bull; {o.items.length} item(s)
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <StatusBadge status={o.orderStatus} />
                        <span className="font-semibold text-ink">{formatINR(o.totalAmount)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h3 className="font-serif text-2xl text-ink mb-3">
                Custom Requests ({selectedDetail.customOrders.length})
              </h3>
              {selectedDetail.customOrders.length === 0 ? (
                <p className="text-xs text-muted">No bespoke design requests.</p>
              ) : (
                <div className="space-y-2.5">
                  {selectedDetail.customOrders.map((c) => (
                    <div key={c._id} className="p-3.5 border border-beige flex items-center justify-between text-xs">
                      <div>
                        <p className="font-mono font-semibold text-ink">{c.requestNumber}</p>
                        <p className="text-muted">{c.category} &bull; {c.budgetRange}</p>
                      </div>
                      <StatusBadge status={c.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
