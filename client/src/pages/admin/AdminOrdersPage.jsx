import { useState, useEffect, useCallback } from 'react';
import { Eye, Search, X } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDebounce from '../../hooks/useDebounce';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
const ALLOWED_NEXT_STATUSES = {
  pending: ['confirmed', 'processing', 'cancelled'],
  confirmed: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export default function AdminOrdersPage() {
  useDocumentTitle('Admin Orders');
  const { toast } = useToast();

  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [updateForm, setUpdateForm] = useState({
    orderStatus: '',
    courierName: '',
    trackingNumber: '',
    note: '',
  });
  const [updating, setUpdating] = useState(false);

  const debounced = useDebounce(search, 280);

  const loadOrders = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/orders', {
        params: { status: statusFilter, search: debounced, limit: 50 },
      });
      setOrders(data.orders || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, debounced]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  const openOrderModal = (order) => {
    setSelectedOrder(order);
    setUpdateForm({
      orderStatus: order.orderStatus,
      courierName: order.courierName || '',
      trackingNumber: order.trackingNumber || '',
      note: '',
    });
  };

  const handleUpdateOrder = async (e) => {
    e.preventDefault();
    if (!selectedOrder) return;
    try {
      setUpdating(true);
      const { data } = await api.patch(`/admin/orders/${selectedOrder._id}/status`, updateForm);
      setOrders((prev) => prev.map((o) => (o._id === selectedOrder._id ? data.order : o)));
      setSelectedOrder(data.order);
      toast.success('Order updated successfully.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="section-eyebrow mb-1">Fulfilment & Dispatch</p>
        <h1 className="font-serif text-3xl sm:text-4xl text-ink">Orders ({orders.length})</h1>
      </div>

      <div className="diora-card p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order #, customer name, or city..."
            className="diora-input pl-10 py-2.5 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="diora-input sm:w-52 py-2.5 text-sm"
        >
          <option value="all">All Statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s} className="capitalize">
              {s.toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Order #</th>
              <th className="py-3.5 px-4">Customer</th>
              <th className="py-3.5 px-4">Items</th>
              <th className="py-3.5 px-4">Payment</th>
              <th className="py-3.5 px-4">Total</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4 text-right">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige/70">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">Loading orders...</td>
              </tr>
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">No matching orders.</td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr key={o._id} className="hover:bg-cream/40">
                  <td className="py-3.5 px-4">
                    <p className="font-mono font-semibold text-ink">{o.orderNumber}</p>
                    <p className="text-[11px] text-muted">{formatDate(o.createdAt, true)}</p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{o.user?.name || o.shippingAddress?.fullName}</p>
                    <p className="text-[11px] text-muted">{o.shippingAddress?.city}, {o.shippingAddress?.state}</p>
                  </td>
                  <td className="py-3.5 px-4">{o.items?.length} item(s)</td>
                  <td className="py-3.5 px-4">
                    <span className="font-medium text-ink block">{o.paymentMethod}</span>
                    <StatusBadge status={o.paymentStatus} />
                  </td>
                  <td className="py-3.5 px-4 font-semibold text-ink">{formatINR(o.totalAmount)}</td>
                  <td className="py-3.5 px-4">
                    <StatusBadge status={o.orderStatus} />
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openOrderModal(o)}
                      className="btn-secondary py-1.5 px-3 text-[10px]"
                    >
                      <Eye className="w-3.5 h-3.5" /> Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Order Detail & Status Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 overflow-y-auto">
          <div className="bg-warmwhite border border-beige w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-elevated my-auto space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-beige">
              <div>
                <p className="text-[10px] uppercase tracking-editorial text-gold">Order Inspection</p>
                <h2 className="font-serif text-3xl text-ink">{selectedOrder.orderNumber}</h2>
              </div>
              <button type="button" onClick={() => setSelectedOrder(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
              <div className="bg-cream/60 border border-beige p-4 space-y-1">
                <p className="uppercase tracking-wider text-[10px] text-gold font-semibold">
                  Customer & Shipping
                </p>
                <p className="text-sm font-medium text-ink">{selectedOrder.shippingAddress?.fullName}</p>
                <p className="text-muted">{selectedOrder.user?.email}</p>
                <p>{selectedOrder.shippingAddress?.phone}</p>
                <p className="pt-1 text-ink/85">
                  {selectedOrder.shippingAddress?.line1}, {selectedOrder.shippingAddress?.city},{' '}
                  {selectedOrder.shippingAddress?.state} — {selectedOrder.shippingAddress?.postalCode}
                </p>
              </div>
              <div className="bg-cream/60 border border-beige p-4 space-y-1.5">
                <p className="uppercase tracking-wider text-[10px] text-gold font-semibold">
                  Payment Details
                </p>
                <p>Method: <strong>{selectedOrder.paymentMethod}</strong></p>
                <p className="flex items-center gap-2">
                  <span>Payment Status:</span>
                  <StatusBadge status={selectedOrder.paymentStatus} />
                </p>
                <p>
                  Transaction ID:{' '}
                  <span className="font-mono">{selectedOrder.payment?.transactionId || 'N/A'}</span>
                </p>
                <p>Reference: {selectedOrder.payment?.maskedReference || 'Demo'}</p>
                <p className="text-sm font-semibold text-ink pt-1">
                  Total: {formatINR(selectedOrder.totalAmount)}
                </p>
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2.5">
              <p className="diora-label">Ordered Pieces</p>
              {selectedOrder.items.map((item, idx) => (
                <div key={idx} className="flex items-center gap-3 p-3 border border-beige">
                  <img
                    src={resolveImageUrl(item.image)}
                    alt={item.name}
                    className="w-12 h-14 object-cover bg-cream border border-beige"
                  />
                  <div className="flex-1 text-xs">
                    <p className="font-medium text-ink text-sm">{item.name}</p>
                    <p className="text-muted">
                      SKU {item.sku} &bull; Qty {item.quantity} &times; {formatINR(item.price)}
                    </p>
                    {item.customNote && <p className="text-gold-dark">Note: {item.customNote}</p>}
                  </div>
                  <span className="text-sm font-semibold text-ink">{formatINR(item.lineTotal)}</span>
                </div>
              ))}
            </div>

            {/* Status & Shipping Form */}
            <form onSubmit={handleUpdateOrder} className="pt-4 border-t border-beige space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="diora-label">Order Status</label>
                  <select
                    className="diora-input"
                    value={updateForm.orderStatus}
                    onChange={(e) => setUpdateForm({ ...updateForm, orderStatus: e.target.value })}
                  >
                    {[
                      selectedOrder.orderStatus,
                      ...(ALLOWED_NEXT_STATUSES[selectedOrder.orderStatus] || []),
                    ].map((s) => (
                      <option key={s} value={s}>{s.toUpperCase()}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="diora-label">Courier Partner</label>
                  <input
                    className="diora-input"
                    placeholder="BlueDart Insured"
                    value={updateForm.courierName}
                    onChange={(e) => setUpdateForm({ ...updateForm, courierName: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Tracking Number</label>
                  <input
                    className="diora-input font-mono"
                    placeholder="BD9928..."
                    value={updateForm.trackingNumber}
                    onChange={(e) => setUpdateForm({ ...updateForm, trackingNumber: e.target.value })}
                  />
                </div>
              </div>
              <div>
                <label className="diora-label">Status Update Note</label>
                <input
                  className="diora-input"
                  placeholder="Optional internal / customer tracking note"
                  value={updateForm.note}
                  onChange={(e) => setUpdateForm({ ...updateForm, note: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="btn-secondary py-2.5 px-5"
                >
                  Close
                </button>
                <button type="submit" disabled={updating} className="btn-primary py-2.5 px-6">
                  {updating ? 'Updating...' : 'Update Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
