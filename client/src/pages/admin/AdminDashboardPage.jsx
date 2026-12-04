import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  IndianRupee,
  ShoppingBag,
  Gem,
  Users,
  Clock,
  Sparkles,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import api from '../../services/api';
import StatusBadge from '../../components/common/StatusBadge';
import { PageLoader } from '../../components/common/LoadingSkeleton';
import { formatINR, formatDate, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminDashboardPage() {
  useDocumentTitle('Admin Dashboard');
  const [dashboard, setDashboard] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadMetrics = async () => {
    try {
      setLoading(true);
      setError('');
      const [dashRes, anRes] = await Promise.all([
        api.get('/admin/dashboard'),
        api.get('/admin/analytics'),
      ]);
      setDashboard(dashRes.data);
      setAnalytics(anRes.data.analytics);
    } catch (err) {
      const msg = getErrorMessage(err, 'Unable to load admin metrics right now.');
      setError(msg);
      console.error('Admin dashboard fetch failed:', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMetrics();
  }, []);

  if (loading) return <PageLoader label="Loading live atelier metrics..." />;

  if (error || !dashboard) {
    return (
      <div className="diora-card p-10 text-center space-y-4">
        <h2 className="font-serif text-3xl text-ink">Unable to Load Dashboard Metrics</h2>
        <p className="text-sm text-muted max-w-md mx-auto">
          {error || 'Could not reach the DIORA backend service.'}
        </p>
        <button type="button" onClick={loadMetrics} className="btn-primary py-2.5 px-6 text-xs">
          Retry
        </button>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Total Revenue',
      value: formatINR(dashboard.kpis.totalRevenue),
      sub: `Avg order ${formatINR(dashboard.kpis.avgOrderValue)}`,
      icon: IndianRupee,
    },
    {
      label: 'Total Orders',
      value: dashboard.kpis.totalOrders,
      sub: 'All recorded orders',
      icon: ShoppingBag,
    },
    {
      label: 'Total Products',
      value: dashboard.kpis.totalProducts,
      sub: 'Across 6 categories',
      icon: Gem,
    },
    {
      label: 'Total Customers',
      value: dashboard.kpis.totalCustomers,
      sub: 'Registered collectors',
      icon: Users,
    },
    {
      label: 'Pending Orders',
      value: dashboard.kpis.pendingOrders,
      sub: 'Pending / processing',
      icon: Clock,
    },
    {
      label: 'Custom Requests',
      value: dashboard.kpis.customRequestsCount,
      sub: 'Bespoke commissions',
      icon: Sparkles,
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Live Database Telemetry</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">Atelier Overview</h1>
        </div>
        <div className="flex gap-3">
          <Link to="/admin/products" className="btn-primary py-2.5 px-5 text-[11px]">
            Manage Products
          </Link>
          <Link to="/admin/analytics" className="btn-secondary py-2.5 px-5 text-[11px]">
            Full Analytics
          </Link>
        </div>
      </div>

      {/* 6 Analytics KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
        {kpis.map((card) => (
          <div key={card.label} className="diora-card p-6 flex items-start justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-editorial text-muted">{card.label}</p>
              <p className="font-serif text-3xl text-ink mt-2">{card.value}</p>
              <p className="text-xs text-muted mt-1">{card.sub}</p>
            </div>
            <div className="w-11 h-11 bg-cream border border-beige flex items-center justify-center text-gold shrink-0">
              <card.icon className="w-5 h-5" />
            </div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 diora-card p-6">
          <div className="mb-5">
            <h2 className="font-serif text-2xl text-ink">Revenue Overview</h2>
            <p className="text-xs text-muted">Monthly sales revenue from MongoDB orders (₹)</p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics?.monthlySales || []}>
                <defs>
                  <linearGradient id="dioraGoldGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#B89A65" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#B89A65" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D2" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#898174' }} />
                <YAxis tick={{ fontSize: 11, fill: '#898174' }} />
                <Tooltip
                  formatter={(val) => formatINR(val)}
                  contentStyle={{ background: '#FFFDF9', border: '1px solid #D8C3A5', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  stroke="#B89A65"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#dioraGoldGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 diora-card p-6">
          <div className="mb-5">
            <h2 className="font-serif text-2xl text-ink">Category-Wise Sales</h2>
            <p className="text-xs text-muted">Revenue contribution across jewellery collections</p>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.categorySales || []} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D2" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#898174' }} />
                <YAxis
                  dataKey="category"
                  type="category"
                  width={90}
                  tick={{ fontSize: 11, fill: '#29251F' }}
                />
                <Tooltip
                  formatter={(val) => formatINR(val)}
                  contentStyle={{ background: '#FFFDF9', border: '1px solid #D8C3A5', fontSize: 12 }}
                />
                <Bar dataKey="revenue" fill="#29251F" radius={[0, 2, 2, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Activity Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recent Orders */}
        <div className="lg:col-span-7 diora-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl text-ink">Recent Orders</h2>
            <Link to="/admin/orders" className="text-xs text-gold-dark hover:underline flex items-center gap-1">
              View All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-beige text-muted uppercase tracking-wider">
                <tr>
                  <th className="py-2.5 pr-3">Order #</th>
                  <th className="py-2.5 pr-3">Customer</th>
                  <th className="py-2.5 pr-3">Total</th>
                  <th className="py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-beige/70">
                {dashboard.recentOrders.map((o) => (
                  <tr key={o._id}>
                    <td className="py-3 pr-3 font-mono font-medium text-ink">{o.orderNumber}</td>
                    <td className="py-3 pr-3">
                      <p className="text-ink font-medium">{o.user?.name || o.shippingAddress?.fullName}</p>
                      <p className="text-[11px] text-muted">{formatDate(o.createdAt)}</p>
                    </td>
                    <td className="py-3 pr-3 font-semibold text-ink">{formatINR(o.totalAmount)}</td>
                    <td className="py-3">
                      <StatusBadge status={o.orderStatus} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div className="lg:col-span-5 diora-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl text-ink flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-gold" /> Low-Stock Pieces
            </h2>
            <Link to="/admin/products" className="text-xs text-gold-dark hover:underline">
              Restock
            </Link>
          </div>
          <div className="space-y-3">
            {dashboard.lowStockProducts.length === 0 ? (
              <p className="text-sm text-muted py-6 text-center">All inventory levels look healthy.</p>
            ) : (
              dashboard.lowStockProducts.map((p) => (
                <div key={p._id} className="flex items-center gap-3 pb-3 border-b border-beige/60 last:border-0">
                  <img
                    src={resolveImageUrl(p.images?.[0]?.url)}
                    alt={p.name}
                    className="w-11 h-12 object-cover bg-cream border border-beige"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{p.name}</p>
                    <p className="text-[11px] text-muted">
                      {p.sku} &bull; {p.category?.name}
                    </p>
                  </div>
                  <StatusBadge status={p.availability} label={`${p.stock} left`} />
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Bottom Row: Recent Custom Orders & Latest Customers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 diora-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl text-ink">Custom Design Requests</h2>
            <Link to="/admin/custom-orders" className="text-xs text-gold-dark hover:underline flex items-center gap-1">
              Manage All <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="space-y-3">
            {dashboard.recentCustomOrders.map((c) => (
              <div
                key={c._id}
                className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-beige/70 last:border-0"
              >
                <div>
                  <p className="text-sm font-medium text-ink">
                    {c.customerName} <span className="font-mono text-xs text-muted">({c.requestNumber})</span>
                  </p>
                  <p className="text-xs text-muted">
                    {c.category} &bull; Budget {c.budgetRange}
                  </p>
                </div>
                <StatusBadge status={c.status} />
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 diora-card p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-serif text-2xl text-ink">Latest Registrations</h2>
            <Link to="/admin/customers" className="text-xs text-gold-dark hover:underline">
              Directory
            </Link>
          </div>
          <div className="space-y-3">
            {dashboard.latestCustomers.map((u) => (
              <div key={u._id} className="flex items-center justify-between pb-3 border-b border-beige/70 last:border-0 text-xs">
                <div>
                  <p className="text-sm font-medium text-ink">{u.name}</p>
                  <p className="text-muted">{u.email}</p>
                </div>
                <span className="text-muted">{formatDate(u.createdAt)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
