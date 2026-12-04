import { useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import api from '../../services/api';
import { PageLoader } from '../../components/common/LoadingSkeleton';
import { formatINR, resolveImageUrl } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const PIE_COLORS = ['#B89A65', '#29251F', '#3D5A45', '#D8C3A5', '#898174', '#A94438'];

export default function AdminAnalyticsPage() {
  useDocumentTitle('Admin Analytics');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/admin/analytics');
        setAnalytics(data.analytics);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading || !analytics) return <PageLoader label="Aggregating MongoDB analytics..." />;

  return (
    <div className="space-y-8">
      <div>
        <p className="section-eyebrow mb-1">MongoDB Aggregation Suite</p>
        <h1 className="font-serif text-3xl sm:text-4xl text-ink">Sales & Order Analytics</h1>
      </div>

      {/* Row 1: Monthly Revenue & Monthly Order Volume */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="diora-card p-6">
          <h2 className="font-serif text-2xl text-ink mb-1">Monthly Revenue Trend</h2>
          <p className="text-xs text-muted mb-5">Gross non-cancelled order revenue in INR (₹)</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.monthlySales}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D2" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#898174' }} />
                <YAxis tick={{ fontSize: 11, fill: '#898174' }} />
                <Tooltip formatter={(val) => formatINR(val)} />
                <Area type="monotone" dataKey="revenue" stroke="#B89A65" fill="#D8C3A5" fillOpacity={0.35} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="diora-card p-6">
          <h2 className="font-serif text-2xl text-ink mb-1">Monthly Orders Volume</h2>
          <p className="text-xs text-muted mb-5">Number of fulfilled & active orders per month</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.monthlySales}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D2" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#898174' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#898174' }} />
                <Tooltip />
                <Bar dataKey="orders" fill="#29251F" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Category Sales & Order Status Pie */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 diora-card p-6">
          <h2 className="font-serif text-2xl text-ink mb-1">Category-Wise Revenue</h2>
          <p className="text-xs text-muted mb-5">Performance across DIORA’s six jewellery categories</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.categorySales}>
                <CartesianGrid strokeDasharray="3 3" stroke="#EAE0D2" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#29251F' }} />
                <YAxis tick={{ fontSize: 11, fill: '#898174' }} />
                <Tooltip formatter={(val) => formatINR(val)} />
                <Bar dataKey="revenue" fill="#B89A65" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 diora-card p-6">
          <h2 className="font-serif text-2xl text-ink mb-1">Order Statistics</h2>
          <p className="text-xs text-muted mb-5">Distribution by current fulfilment status</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={analytics.orderStats}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={90}
                  paddingAngle={3}
                >
                  {analytics.orderStats.map((_, index) => (
                    <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Best-Selling Products Leaderboard */}
      <div className="diora-card p-6">
        <h2 className="font-serif text-2xl text-ink mb-4">Best-Selling Handcrafted Pieces</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4">Product</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Price</th>
                <th className="py-3 px-4">Units Sold</th>
                <th className="py-3 px-4">Rating</th>
                <th className="py-3 px-4">Stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-beige/70">
              {analytics.bestSellers.map((p) => (
                <tr key={p._id}>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={resolveImageUrl(p.images?.[0]?.url)}
                        alt={p.name}
                        className="w-10 h-11 object-cover bg-cream border border-beige"
                      />
                      <div>
                        <p className="font-medium text-ink text-sm">{p.name}</p>
                        <p className="font-mono text-[10px] text-muted">{p.sku}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4">{p.category?.name}</td>
                  <td className="py-3 px-4 font-medium">{formatINR(p.discountPrice || p.price)}</td>
                  <td className="py-3 px-4 font-semibold text-gold-dark">{p.salesCount}</td>
                  <td className="py-3 px-4">{p.ratingsAverage?.toFixed(1)} ★</td>
                  <td className="py-3 px-4">{p.stock}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
