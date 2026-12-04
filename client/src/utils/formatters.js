import { SERVER_ORIGIN } from '../services/api';

export const formatINR = (amount = 0) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

export const formatDate = (dateStr, includeTime = false) => {
  if (!dateStr) return '—';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
};

export const resolveImageUrl = (url = '') => {
  if (!url) return '/images/hero-editorial.jpg';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  if (url.startsWith('/uploads/')) {
    return SERVER_ORIGIN ? `${SERVER_ORIGIN}${url}` : url;
  }
  return url;
};

export const getAvailabilityMeta = (availability, stock) => {
  if (availability === 'made_to_order') {
    return { label: 'Made to Order', tone: 'gold', canPurchase: true };
  }
  if (availability === 'out_of_stock' || stock === 0) {
    return { label: 'Sold Out', tone: 'terracotta', canPurchase: false };
  }
  if (availability === 'low_stock' || (typeof stock === 'number' && stock <= 5)) {
    return { label: `Only ${stock} Left`, tone: 'amber', canPurchase: true };
  }
  return { label: 'In Stock', tone: 'forest', canPurchase: true };
};

export const getErrorMessage = (err, fallback = 'Something went wrong. Please try again.') => {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ECONNABORTED') {
    return 'Request timed out while contacting the server. Please try again.';
  }
  if (!err?.response && (err?.code === 'ERR_NETWORK' || err?.message === 'Network Error')) {
    return 'Unable to connect to the DIORA server. Please check your internet connection or try again shortly.';
  }
  return err?.message || fallback;
};
