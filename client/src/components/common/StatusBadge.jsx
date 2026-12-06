const STYLES = {
  // Orders
  pending: 'bg-cream text-muted border-beige',
  confirmed: 'bg-sand/30 text-ink border-sand',
  processing: 'bg-gold/15 text-gold-dark border-gold/40',
  shipped: 'bg-ink/10 text-ink border-ink/25',
  delivered: 'bg-forest/10 text-forest border-forest/30',
  cancelled: 'bg-terracotta/10 text-terracotta border-terracotta/30',
  // Payments
  created: 'bg-cream text-muted border-beige',
  authorized: 'bg-gold/15 text-gold-dark border-gold/40',
  captured: 'bg-forest/10 text-forest border-forest/30',
  paid: 'bg-forest/10 text-forest border-forest/30',
  success: 'bg-forest/10 text-forest border-forest/30',
  initiated: 'bg-cream text-muted border-beige',
  failed: 'bg-terracotta/10 text-terracotta border-terracotta/30',
  refund_pending: 'bg-gold/20 text-gold-dark border-gold/50',
  partially_refunded: 'bg-sand/35 text-ink border-gold/40',
  refunded: 'bg-sand/40 text-ink border-sand',
  manual_review: 'bg-terracotta/15 text-terracotta border-terracotta/40',
  reconciled: 'bg-forest/10 text-forest border-forest/30',
  matched: 'bg-cream text-ink border-beige',
  // Custom workflow
  Submitted: 'bg-cream text-muted border-beige',
  'Under Review': 'bg-sand/35 text-ink border-sand',
  'Quotation Sent': 'bg-gold/15 text-gold-dark border-gold/40',
  Approved: 'bg-forest/10 text-forest border-forest/30',
  'In Production': 'bg-ink/10 text-ink border-ink/30',
  Completed: 'bg-forest/15 text-forest border-forest/35',
  Delivered: 'bg-forest/20 text-forest border-forest/40',
  Rejected: 'bg-terracotta/10 text-terracotta border-terracotta/30',
  // Availability
  in_stock: 'bg-forest/10 text-forest border-forest/25',
  low_stock: 'bg-gold/15 text-gold-dark border-gold/35',
  out_of_stock: 'bg-terracotta/10 text-terracotta border-terracotta/25',
  made_to_order: 'bg-sand/30 text-ink border-sand',
};

export default function StatusBadge({ status, label }) {
  const style = STYLES[status] || 'bg-cream text-ink border-beige';
  const text = label || String(status || '').replace(/_/g, ' ');

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.12em] border ${style}`}
    >
      {text}
    </span>
  );
}
