import { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link, useNavigate } from 'react-router-dom';
import {
  User,
  Package,
  MapPin,
  Heart,
  Sparkles,
  LogOut,
  Plus,
  Trash2,
  Check,
  Send,
  XCircle,
} from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useWishlist } from '../../context/WishlistContext';
import { useToast } from '../../context/ToastContext';
import ProductCard from '../../components/common/ProductCard';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import { ORDER_WORKFLOW, CUSTOM_ORDER_WORKFLOW, INDIAN_STATES } from '../../utils/constants';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const TABS = [
  { id: 'orders', label: 'Orders & Tracking', icon: Package },
  { id: 'custom-orders', label: 'Custom Designs', icon: Sparkles },
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'addresses', label: 'Saved Addresses', icon: MapPin },
  { id: 'profile', label: 'Personal Details', icon: User },
];

export default function AccountDashboardPage() {
  useDocumentTitle('My Account');
  const { user, logout, updateUserLocal } = useAuth();
  const { products: wishlistProducts } = useWishlist();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const activeTab = searchParams.get('tab') || 'orders';
  const setTab = (tab) => setSearchParams({ tab }, { replace: true });

  const [orders, setOrders] = useState([]);
  const [customOrders, setCustomOrders] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [loadingData, setLoadingData] = useState(true);

  // Profile form
  const [profileForm, setProfileForm] = useState({
    name: user?.name || '',
    phone: user?.phone || '',
    newsletterSubscribed: Boolean(user?.newsletterSubscribed),
  });
  const [passForm, setPassForm] = useState({ currentPassword: '', newPassword: '' });

  // New Address form
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [addrForm, setAddrForm] = useState({
    label: 'Home',
    fullName: user?.name || '',
    phone: user?.phone || '',
    line1: '',
    line2: '',
    city: '',
    state: 'Maharashtra',
    postalCode: '',
  });

  // Custom order message draft keyed by request ID
  const [msgDrafts, setMsgDrafts] = useState({});

  const loadDashboardData = useCallback(async () => {
    try {
      setLoadingData(true);
      const [ordRes, custRes, addrRes] = await Promise.all([
        api.get('/orders/my-orders'),
        api.get('/custom-orders/my-requests'),
        api.get('/addresses'),
      ]);
      setOrders(ordRes.data?.orders || []);
      setCustomOrders(custRes.data?.customOrders || []);
      setAddresses(addrRes.data?.addresses || []);
    } catch (err) {
      console.error('Account data error:', err.message);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out safely.');
    navigate('/');
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put('/auth/profile', profileForm);
      updateUserLocal(data.user);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleUpdatePassword = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put('/auth/password', passForm);
      setPassForm({ currentPassword: '', newPassword: '' });
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleCancelOrder = async (orderId) => {
    if (!window.confirm('Cancel this order and release items back to atelier stock?')) return;
    try {
      const { data } = await api.patch(`/orders/${orderId}/cancel`, {
        reason: 'Cancelled by customer from account dashboard',
      });
      setOrders((prev) => prev.map((o) => (o._id === orderId ? data.order : o)));
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleAddAddress = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/addresses', addrForm);
      setAddresses((prev) => [data.address, ...prev]);
      setShowAddrForm(false);
      setAddrForm({
        label: 'Home',
        fullName: user?.name || '',
        phone: user?.phone || '',
        line1: '',
        line2: '',
        city: '',
        state: 'Maharashtra',
        postalCode: '',
      });
      toast.success('Address saved.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleSetDefaultAddr = async (id) => {
    try {
      const { data } = await api.patch(`/addresses/${id}/default`);
      setAddresses(data.addresses || []);
      toast.success('Default address updated.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleDeleteAddr = async (id) => {
    try {
      await api.delete(`/addresses/${id}`);
      setAddresses((prev) => prev.filter((a) => a._id !== id));
      toast.info('Address removed.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleQuotationDecision = async (reqId, decision) => {
    try {
      const { data } = await api.patch(`/custom-orders/${reqId}/decision`, { decision });
      setCustomOrders((prev) => prev.map((r) => (r._id === reqId ? data.customOrder : r)));
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleSendCustomMessage = async (e, reqId) => {
    e.preventDefault();
    const text = (msgDrafts[reqId] || '').trim();
    if (!text) return;
    try {
      const { data } = await api.post(`/custom-orders/${reqId}/messages`, { text });
      setCustomOrders((prev) => prev.map((r) => (r._id === reqId ? data.customOrder : r)));
      setMsgDrafts((prev) => ({ ...prev, [reqId]: '' }));
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="diora-container py-10 sm:py-14">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 mb-10 border-b border-beige">
        <div>
          <p className="section-eyebrow mb-1">Collector Dashboard</p>
          <h1 className="font-serif text-4xl sm:text-5xl text-ink">
            Hello, {user?.name?.split(' ')[0]}
          </h1>
          <p className="text-xs text-muted mt-1">{user?.email}</p>
        </div>
        <button type="button" onClick={handleLogout} className="btn-secondary py-2.5 px-5 self-start sm:self-auto">
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10">
        {/* Sidebar Tabs */}
        <aside className="lg:col-span-3">
          <div className="diora-card p-2 flex lg:flex-col overflow-x-auto gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-3 px-4 py-3 text-xs uppercase tracking-luxury whitespace-nowrap transition-colors ${
                  activeTab === t.id
                    ? 'bg-ink text-warmwhite font-medium'
                    : 'text-ink hover:bg-cream'
                }`}
              >
                <t.icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Tab Content */}
        <div className="lg:col-span-9">
          {/* 1. ORDERS & TRACKING */}
          {activeTab === 'orders' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-3xl text-ink">Order History & Tracking</h2>
                <span className="text-xs text-muted uppercase tracking-wider">
                  {orders.length} order(s)
                </span>
              </div>

              {loadingData ? (
                <p className="text-sm text-muted">Loading your orders...</p>
              ) : orders.length === 0 ? (
                <div className="diora-card p-12 text-center">
                  <p className="font-serif text-2xl text-ink mb-2">No Orders Yet</p>
                  <p className="text-sm text-muted mb-6">
                    Your handcrafted DIORA orders and live tracking timelines will appear here.
                  </p>
                  <Link to="/shop" className="btn-primary">Explore Jewellery</Link>
                </div>
              ) : (
                orders.map((order) => {
                  const stageIdx = ORDER_WORKFLOW.indexOf(order.orderStatus);
                  return (
                    <div key={order._id} className="diora-card p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-beige">
                        <div>
                          <p className="font-mono text-sm font-semibold text-ink">
                            {order.orderNumber}
                          </p>
                          <p className="text-xs text-muted mt-0.5">
                            Placed on {formatDate(order.createdAt, true)} &bull;{' '}
                            {order.paymentMethod} ({order.payment?.transactionId || 'Demo'})
                          </p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <StatusBadge status={order.orderStatus} />
                          <StatusBadge status={order.paymentStatus} />
                          <span className="text-base font-semibold text-ink ml-2">
                            {formatINR(order.totalAmount)}
                          </span>
                        </div>
                      </div>

                      {/* Order Tracking Stepper */}
                      {order.orderStatus !== 'cancelled' ? (
                        <div className="grid grid-cols-5 gap-2 py-2">
                          {ORDER_WORKFLOW.map((step, idx) => {
                            const done = idx <= stageIdx;
                            return (
                              <div key={step} className="text-center">
                                <div
                                  className={`h-1.5 mb-2 transition-colors ${
                                    done ? 'bg-gold' : 'bg-beige'
                                  }`}
                                />
                                <span
                                  className={`text-[10px] uppercase tracking-wider ${
                                    done ? 'text-ink font-semibold' : 'text-muted'
                                  }`}
                                >
                                  {step}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="text-xs text-terracotta bg-terracotta/5 border border-terracotta/25 px-3 py-2">
                          Order cancelled {order.cancelReason ? `— ${order.cancelReason}` : ''}
                        </p>
                      )}

                      {order.trackingNumber && (
                        <p className="text-xs bg-cream px-3.5 py-2 border border-beige">
                          <span className="text-muted">Courier:</span>{' '}
                          <strong>{order.courierName || 'Insured Express'}</strong> &bull;{' '}
                          <span className="text-muted">Tracking #:</span>{' '}
                          <span className="font-mono">{order.trackingNumber}</span>
                        </p>
                      )}

                      {/* Items */}
                      <div className="space-y-3">
                        {order.items.map((item, idx) => (
                          <div key={idx} className="flex items-center gap-3.5">
                            <img
                              src={resolveImageUrl(item.image)}
                              alt={item.name}
                              className="w-14 h-16 object-cover bg-cream border border-beige"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="font-serif text-base text-ink truncate">{item.name}</p>
                              <p className="text-xs text-muted">
                                Qty {item.quantity} &times; {formatINR(item.price)}
                                {item.selectedColor ? ` • ${item.selectedColor}` : ''}
                              </p>
                            </div>
                            <span className="text-sm font-medium text-ink">
                              {formatINR(item.lineTotal)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {['pending', 'confirmed'].includes(order.orderStatus) && (
                        <div className="pt-3 border-t border-beige flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleCancelOrder(order._id)}
                            className="text-xs uppercase tracking-luxury text-terracotta hover:underline flex items-center gap-1"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Cancel Order
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* 2. CUSTOM DESIGN REQUESTS */}
          {activeTab === 'custom-orders' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-serif text-3xl text-ink">My Custom Design Requests</h2>
                <Link to="/custom-designs" className="btn-primary py-2.5 px-5 text-[11px]">
                  <Plus className="w-3.5 h-3.5" /> New Bespoke Request
                </Link>
              </div>

              {customOrders.length === 0 ? (
                <div className="diora-card p-12 text-center">
                  <p className="font-serif text-2xl text-ink mb-2">No Custom Commissions Yet</p>
                  <p className="text-sm text-muted mb-6">
                    Upload your jewellery inspiration and work 1-on-1 with our artisans.
                  </p>
                  <Link to="/custom-designs" className="btn-gold">Start Custom Request</Link>
                </div>
              ) : (
                customOrders.map((req) => {
                  const stageIdx = CUSTOM_ORDER_WORKFLOW.indexOf(req.status);
                  return (
                    <div key={req._id} className="diora-card p-6 space-y-5">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-beige">
                        <div>
                          <p className="font-mono text-sm font-semibold text-ink">
                            {req.requestNumber}
                          </p>
                          <p className="text-xs text-muted mt-0.5">
                            {req.category} &bull; Budget {req.budgetRange} &bull; Submitted{' '}
                            {formatDate(req.createdAt)}
                          </p>
                        </div>
                        <StatusBadge status={req.status} />
                      </div>

                      {/* 7-Stage Visual Tracker */}
                      {req.status !== 'Rejected' && (
                        <div className="grid grid-cols-7 gap-1.5">
                          {CUSTOM_ORDER_WORKFLOW.map((step, i) => {
                            const active = i <= stageIdx;
                            return (
                              <div key={step} className="text-center">
                                <div className={`h-1.5 mb-1.5 ${active ? 'bg-gold' : 'bg-beige'}`} />
                                <span
                                  className={`text-[9px] uppercase tracking-wide block leading-tight ${
                                    active ? 'text-ink font-semibold' : 'text-muted'
                                  }`}
                                >
                                  {step}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <p className="text-sm text-ink/85 leading-relaxed">{req.designDescription}</p>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs bg-cream/60 p-4 border border-beige">
                        <div>
                          <span className="text-muted block">Preferred Material</span>
                          <span className="text-ink font-medium">{req.preferredMaterial}</span>
                        </div>
                        <div>
                          <span className="text-muted block">Preferred Finish</span>
                          <span className="text-ink font-medium">{req.preferredColor}</span>
                        </div>
                        <div>
                          <span className="text-muted block">Target Delivery</span>
                          <span className="text-ink font-medium">
                            {req.requiredDeliveryDate ? formatDate(req.requiredDeliveryDate) : 'Flexible'}
                          </span>
                        </div>
                      </div>

                      {/* Reference Images */}
                      {req.referenceImages?.length > 0 && (
                        <div className="flex flex-wrap gap-2.5">
                          {req.referenceImages.map((img, i) => (
                            <a
                              key={i}
                              href={resolveImageUrl(img.url)}
                              target="_blank"
                              rel="noreferrer"
                              className="w-20 h-20 border border-beige overflow-hidden block"
                            >
                              <img
                                src={resolveImageUrl(img.url)}
                                alt="Design reference"
                                className="w-full h-full object-cover"
                              />
                            </a>
                          ))}
                        </div>
                      )}

                      {/* Quotation Card */}
                      {req.quotation?.amount && (
                        <div className="bg-cream border border-gold/60 p-5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs uppercase tracking-editorial text-gold-dark font-semibold">
                              DIORA Atelier Quotation
                            </p>
                            <span className="font-serif text-2xl text-ink">
                              {formatINR(req.quotation.amount)}
                            </span>
                          </div>
                          {req.quotation.breakdown && (
                            <p className="text-xs text-ink/80 leading-relaxed">
                              {req.quotation.breakdown}
                            </p>
                          )}
                          <p className="text-xs text-muted">
                            Estimated crafting timeline: {req.quotation.estimatedDays || 12} days
                          </p>

                          {req.status === 'Quotation Sent' && req.customerDecision === 'pending' && (
                            <div className="flex flex-wrap gap-3 pt-2">
                              <button
                                type="button"
                                onClick={() => handleQuotationDecision(req._id, 'approved')}
                                className="btn-primary py-2.5 px-5 text-[11px]"
                              >
                                <Check className="w-3.5 h-3.5" /> Approve Quotation
                              </button>
                              <button
                                type="button"
                                onClick={() => handleQuotationDecision(req._id, 'declined')}
                                className="btn-secondary py-2.5 px-5 text-[11px]"
                              >
                                Request Revision
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Designer Messages Thread */}
                      <div className="pt-4 border-t border-beige space-y-3">
                        <p className="text-[11px] uppercase tracking-editorial text-muted">
                          Atelier Communication ({req.messages?.length || 0})
                        </p>
                        {req.messages?.length > 0 && (
                          <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                            {req.messages.map((m, idx) => (
                              <div
                                key={idx}
                                className={`p-3 text-xs border ${
                                  m.senderRole === 'admin'
                                    ? 'bg-cream border-sand/70'
                                    : 'bg-warmwhite border-beige ml-6'
                                }`}
                              >
                                <div className="flex justify-between text-[10px] text-muted mb-1">
                                  <strong className="text-ink">{m.senderName}</strong>
                                  <span>{formatDate(m.createdAt, true)}</span>
                                </div>
                                <p className="text-ink/90">{m.text}</p>
                              </div>
                            ))}
                          </div>
                        )}
                        <form
                          onSubmit={(e) => handleSendCustomMessage(e, req._id)}
                          className="flex gap-2"
                        >
                          <input
                            type="text"
                            value={msgDrafts[req._id] || ''}
                            onChange={(e) =>
                              setMsgDrafts((prev) => ({ ...prev, [req._id]: e.target.value }))
                            }
                            placeholder="Write a note to your DIORA designer..."
                            className="diora-input py-2 text-xs flex-1"
                          />
                          <button type="submit" className="btn-secondary py-2 px-4 text-[11px]">
                            <Send className="w-3.5 h-3.5" /> Send
                          </button>
                        </form>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* 3. WISHLIST */}
          {activeTab === 'wishlist' && (
            <div className="space-y-6">
              <h2 className="font-serif text-3xl text-ink">
                Saved Wishlist ({wishlistProducts.length})
              </h2>
              {wishlistProducts.length === 0 ? (
                <div className="diora-card p-12 text-center">
                  <p className="font-serif text-2xl text-ink mb-2">Your Wishlist is Empty</p>
                  <p className="text-sm text-muted mb-6">
                    Tap the heart icon on any handcrafted piece to save it for later.
                  </p>
                  <Link to="/shop" className="btn-primary">Discover Pieces</Link>
                </div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
                  {wishlistProducts.map((p) => (
                    <ProductCard key={p._id} product={p} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 4. SAVED ADDRESSES */}
          {activeTab === 'addresses' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-3xl text-ink">Saved Addresses</h2>
                <button
                  type="button"
                  onClick={() => setShowAddrForm((s) => !s)}
                  className="btn-primary py-2.5 px-5 text-[11px]"
                >
                  <Plus className="w-3.5 h-3.5" /> {showAddrForm ? 'Cancel' : 'Add Address'}
                </button>
              </div>

              {showAddrForm && (
                <form onSubmit={handleAddAddress} className="diora-card p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="diora-label">Full Name *</label>
                      <input
                        required
                        className="diora-input"
                        value={addrForm.fullName}
                        onChange={(e) => setAddrForm({ ...addrForm, fullName: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="diora-label">Phone *</label>
                      <input
                        required
                        className="diora-input"
                        value={addrForm.phone}
                        onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="diora-label">Address Line 1 *</label>
                    <input
                      required
                      className="diora-input"
                      value={addrForm.line1}
                      onChange={(e) => setAddrForm({ ...addrForm, line1: e.target.value })}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="diora-label">City *</label>
                      <input
                        required
                        className="diora-input"
                        value={addrForm.city}
                        onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className="diora-label">State *</label>
                      <select
                        className="diora-input"
                        value={addrForm.state}
                        onChange={(e) => setAddrForm({ ...addrForm, state: e.target.value })}
                      >
                        {INDIAN_STATES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="diora-label">PIN Code *</label>
                      <input
                        required
                        className="diora-input"
                        value={addrForm.postalCode}
                        onChange={(e) => setAddrForm({ ...addrForm, postalCode: e.target.value })}
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-primary">Save Address</button>
                </form>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {addresses.map((addr) => (
                  <div key={addr._id} className="diora-card p-6 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-[10px] uppercase tracking-editorial text-gold font-semibold">
                          {addr.label}
                        </span>
                        {addr.isDefault && (
                          <span className="text-[10px] uppercase tracking-wider bg-cream px-2 py-0.5 border border-sand text-ink">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="font-medium text-sm text-ink">{addr.fullName}</p>
                      <p className="text-xs text-muted mt-1 leading-relaxed">
                        {addr.line1}
                        {addr.line2 ? `, ${addr.line2}` : ''}
                        <br />
                        {addr.city}, {addr.state} — {addr.postalCode}
                      </p>
                      <p className="text-xs text-ink mt-1.5">{addr.phone}</p>
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-beige text-xs">
                      {!addr.isDefault ? (
                        <button
                          type="button"
                          onClick={() => handleSetDefaultAddr(addr._id)}
                          className="text-gold-dark hover:underline"
                        >
                          Set as Default
                        </button>
                      ) : (
                        <span className="text-muted">Primary Shipping</span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteAddr(addr._id)}
                        className="text-muted hover:text-terracotta flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 5. PROFILE & SECURITY */}
          {activeTab === 'profile' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <form onSubmit={handleUpdateProfile} className="diora-card p-6 space-y-4">
                <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
                  Personal Details
                </h2>
                <div>
                  <label className="diora-label">Full Name</label>
                  <input
                    required
                    className="diora-input"
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Email Address</label>
                  <input disabled value={user?.email || ''} className="diora-input bg-cream/60 text-muted" />
                </div>
                <div>
                  <label className="diora-label">Phone Number</label>
                  <input
                    className="diora-input"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                  />
                </div>
                <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={profileForm.newsletterSubscribed}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, newsletterSubscribed: e.target.checked })
                    }
                    className="accent-gold"
                  />
                  <span>Receive DIORA private release invitations</span>
                </label>
                <button type="submit" className="btn-primary w-full">Save Profile</button>
              </form>

              <form onSubmit={handleUpdatePassword} className="diora-card p-6 space-y-4">
                <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
                  Change Password
                </h2>
                <div>
                  <label className="diora-label">Current Password</label>
                  <input
                    required
                    type="password"
                    className="diora-input"
                    value={passForm.currentPassword}
                    onChange={(e) => setPassForm({ ...passForm, currentPassword: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">New Password (min 8 chars)</label>
                  <input
                    required
                    type="password"
                    minLength={8}
                    className="diora-input"
                    value={passForm.newPassword}
                    onChange={(e) => setPassForm({ ...passForm, newPassword: e.target.value })}
                  />
                </div>
                <button type="submit" className="btn-secondary w-full">Update Password</button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
