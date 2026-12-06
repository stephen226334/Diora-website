import { useState, useEffect } from 'react';
import { useParams, useLocation, Link } from 'react-router-dom';
import { CheckCircle2, Package, ArrowRight, Sparkles } from 'lucide-react';
import api from '../../services/api';
import { PageLoader } from '../../components/common/LoadingSkeleton';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, formatDate, resolveImageUrl } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function OrderConfirmationPage() {
  useDocumentTitle('Order Confirmed');
  const { id } = useParams();
  const location = useLocation();

  const [order, setOrder] = useState(location.state?.order || null);
  const [loading, setLoading] = useState(!location.state?.order);

  useEffect(() => {
    if (order) return;
    (async () => {
      try {
        const { data } = await api.get(`/orders/${id}`);
        setOrder(data.order);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, order]);

  if (loading) return <PageLoader label="Preparing your DIORA confirmation..." />;

  if (!order) {
    return (
      <div className="diora-container py-20 text-center">
        <h1 className="font-serif text-3xl text-ink mb-4">Order Not Found</h1>
        <Link to="/account?tab=orders" className="btn-primary">
          View My Orders
        </Link>
      </div>
    );
  }

  return (
    <div className="diora-container py-12 sm:py-16 max-w-4xl">
      <div className="bg-cream border border-sand/70 p-8 sm:p-12 text-center mb-10">
        <div className="w-16 h-16 rounded-full bg-warmwhite border border-gold flex items-center justify-center mx-auto mb-5">
          <CheckCircle2 className="w-8 h-8 text-forest" />
        </div>
        <p className="section-eyebrow mb-2">Atelier Order Confirmed</p>
        <h1 className="font-serif text-4xl sm:text-5xl text-ink mb-3">
          Thank You for Choosing DIORA
        </h1>
        <p className="text-sm text-muted max-w-lg mx-auto leading-relaxed">
          Your handcrafted pieces are now scheduled for quality inspection and velvet gift-box
          preparation at our atelier.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-8 pt-6 border-t border-beige text-left bg-warmwhite p-5 border">
          <div>
            <p className="text-[10px] uppercase tracking-editorial text-muted">Order Number</p>
            <p className="font-mono text-sm font-semibold text-ink mt-1">{order.orderNumber}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-editorial text-muted">
              {order.payment?.isDemo ? 'Demo Transaction ID' : 'Payment Reference'}
            </p>
            <p className="font-mono text-sm font-semibold text-ink mt-1">
              {order.payment?.gatewayPaymentId || order.payment?.transactionId || 'COD-CONFIRMED'}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-editorial text-muted">Payment & Status</p>
            <div className="flex items-center gap-2 mt-1">
              <StatusBadge status={order.orderStatus} />
              <StatusBadge status={order.paymentStatus} />
            </div>
          </div>
        </div>
      </div>

      {/* Order Details */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
        <div className="md:col-span-7 diora-card p-6 space-y-4">
          <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3 flex items-center gap-2">
            <Package className="w-5 h-5 text-gold" /> Handcrafted Pieces
          </h2>
          {order.items.map((item, idx) => (
            <div key={idx} className="flex items-center gap-4 pb-4 border-b border-beige/70 last:border-0">
              <img
                src={resolveImageUrl(item.image)}
                alt={item.name}
                className="w-16 h-20 object-cover bg-cream border border-beige"
              />
              <div className="flex-1 min-w-0">
                <p className="font-serif text-lg text-ink truncate">{item.name}</p>
                <p className="text-xs text-muted">
                  SKU {item.sku} &bull; Qty {item.quantity}
                  {item.selectedColor ? ` • ${item.selectedColor}` : ''}
                </p>
                {item.customNote && (
                  <p className="text-xs text-gold-dark mt-0.5">Note: {item.customNote}</p>
                )}
              </div>
              <span className="text-sm font-semibold text-ink">{formatINR(item.lineTotal)}</span>
            </div>
          ))}
        </div>

        <div className="md:col-span-5 space-y-5">
          <div className="diora-card p-6 space-y-3 text-sm">
            <h3 className="font-serif text-2xl text-ink border-b border-beige pb-2.5">Summary</h3>
            <div className="flex justify-between">
              <span className="text-muted">Order Date</span>
              <span>{formatDate(order.createdAt, true)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Payment Method</span>
              <span>
                {order.paymentMethod}
                {order.payment?.isDemo ? ' (Demo)' : order.paymentProvider === 'razorpay' ? ' (Razorpay)' : ''}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Subtotal</span>
              <span>{formatINR(order.subtotal)}</span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-forest">
                <span>Discount</span>
                <span>-{formatINR(order.discount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted">Shipping</span>
              <span>{order.shippingFee === 0 ? 'Complimentary' : formatINR(order.shippingFee)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">GST</span>
              <span>{formatINR(order.tax)}</span>
            </div>
            <div className="flex justify-between text-base font-semibold text-ink pt-3 border-t border-beige">
              <span>Total Paid</span>
              <span>{formatINR(order.totalAmount)}</span>
            </div>
          </div>

          <div className="diora-card p-6 text-xs text-muted space-y-1.5">
            <p className="uppercase tracking-editorial text-[10px] text-gold font-semibold">
              Shipping Address
            </p>
            <p className="text-sm font-medium text-ink">{order.shippingAddress?.fullName}</p>
            <p>
              {order.shippingAddress?.line1}
              {order.shippingAddress?.line2 ? `, ${order.shippingAddress.line2}` : ''}
            </p>
            <p>
              {order.shippingAddress?.city}, {order.shippingAddress?.state} —{' '}
              {order.shippingAddress?.postalCode}
            </p>
            <p>{order.shippingAddress?.phone}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-4 mt-10">
        <Link to="/account?tab=orders" className="btn-primary">
          Track in Order History <ArrowRight className="w-4 h-4" />
        </Link>
        <Link to="/shop" className="btn-secondary">
          <Sparkles className="w-4 h-4" /> Continue Shopping
        </Link>
      </div>
    </div>
  );
}
