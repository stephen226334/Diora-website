import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';
import { useStore } from './StoreContext';
import { useToast } from './ToastContext';
import { getErrorMessage } from '../utils/formatters';

const CartContext = createContext(null);
const GUEST_CART_KEY = 'diora_guest_cart';

const emptyCart = (settings) => ({
  items: [],
  itemCount: 0,
  subtotal: 0,
  discount: 0,
  couponCode: '',
  shippingFee: 0,
  freeShippingThreshold: settings?.freeShippingThreshold ?? 2499,
  taxRate: settings?.taxRate ?? 3,
  tax: 0,
  totalAmount: 0,
});

const computeGuestSummary = (rawItems, settings) => {
  const threshold = settings?.freeShippingThreshold ?? 2499;
  const standardFee = settings?.standardShippingFee ?? 149;
  const taxRate = settings?.taxRate ?? 3;

  const items = rawItems.map((entry) => {
    const unitPrice =
      entry.product.discountPrice && entry.product.discountPrice < entry.product.price
        ? entry.product.discountPrice
        : entry.product.price;
    return {
      ...entry,
      unitPrice,
      lineTotal: unitPrice * entry.quantity,
    };
  });

  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  const shippingFee = subtotal === 0 || subtotal >= threshold ? 0 : standardFee;
  const tax = Math.round((subtotal * taxRate) / 100);
  const totalAmount = subtotal + shippingFee + tax;

  return {
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    subtotal,
    discount: 0,
    couponCode: '',
    shippingFee,
    freeShippingThreshold: threshold,
    taxRate,
    tax,
    totalAmount,
  };
};

export function CartProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const { settings } = useStore();
  const { toast } = useToast();

  const [cart, setCart] = useState(() => emptyCart(settings));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const loadGuestCart = useCallback(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      setCart(computeGuestSummary(Array.isArray(saved) ? saved : [], settings));
    } catch {
      setCart(emptyCart(settings));
    }
  }, [settings]);

  const fetchServerCart = useCallback(async () => {
    try {
      setLoading(true);
      const guestSaved = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      if (Array.isArray(guestSaved) && guestSaved.length > 0) {
        const syncPayload = guestSaved.map((i) => ({
          productId: i.product._id,
          quantity: i.quantity,
          selectedColor: i.selectedColor,
          customNote: i.customNote,
        }));
        const { data } = await api.post('/cart/sync', { items: syncPayload });
        localStorage.removeItem(GUEST_CART_KEY);
        setCart(data.cart);
      } else {
        const { data } = await api.get('/cart');
        setCart(data.cart);
      }
    } catch (err) {
      console.error('Cart load error:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthenticated && user) {
      fetchServerCart();
    } else {
      loadGuestCart();
    }
  }, [isAuthenticated, user?._id, fetchServerCart, loadGuestCart]);

  const addToCart = async (product, { quantity = 1, selectedColor = '', customNote = '', openDrawer = true } = {}) => {
    const color = selectedColor || product.colors?.[0]?.name || '';
    if (isAuthenticated) {
      try {
        const { data } = await api.post('/cart/items', {
          productId: product._id,
          quantity,
          selectedColor: color,
          customNote,
        });
        setCart(data.cart);
        toast.success(data.message || 'Added to your DIORA bag.');
        if (openDrawer) setDrawerOpen(true);
        return true;
      } catch (err) {
        toast.error(getErrorMessage(err, 'Could not add item to bag.'));
        return false;
      }
    } else {
      const existing = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      const idx = existing.findIndex(
        (i) => i.product._id === product._id && i.selectedColor === color && i.customNote === customNote
      );
      if (idx > -1) {
        existing[idx].quantity = Math.min(20, existing[idx].quantity + quantity);
      } else {
        existing.push({
          _id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          product,
          quantity,
          selectedColor: color,
          customNote,
        });
      }
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(existing));
      setCart(computeGuestSummary(existing, settings));
      toast.success(`"${product.name}" added to your bag.`);
      if (openDrawer) setDrawerOpen(true);
      return true;
    }
  };

  const updateQuantity = async (itemId, quantity) => {
    if (quantity < 1) return removeItem(itemId);
    if (isAuthenticated) {
      try {
        const { data } = await api.put(`/cart/items/${itemId}`, { quantity });
        setCart(data.cart);
      } catch (err) {
        toast.error(getErrorMessage(err, 'Failed to update quantity.'));
      }
    } else {
      const existing = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      const next = existing.map((i) => (i._id === itemId ? { ...i, quantity } : i));
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
      setCart(computeGuestSummary(next, settings));
    }
  };

  const removeItem = async (itemId) => {
    if (isAuthenticated) {
      try {
        const { data } = await api.delete(`/cart/items/${itemId}`);
        setCart(data.cart);
        toast.info('Item removed from bag.');
      } catch (err) {
        toast.error(getErrorMessage(err, 'Failed to remove item.'));
      }
    } else {
      const existing = JSON.parse(localStorage.getItem(GUEST_CART_KEY) || '[]');
      const next = existing.filter((i) => i._id !== itemId);
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(next));
      setCart(computeGuestSummary(next, settings));
      toast.info('Item removed from bag.');
    }
  };

  const applyCoupon = async (code) => {
    if (!isAuthenticated) {
      toast.info('Please sign in to apply promo coupons at checkout.');
      return false;
    }
    try {
      const { data } = await api.post('/cart/coupon', { code });
      setCart(data.cart);
      toast.success(data.message);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err, 'Invalid coupon code.'));
      return false;
    }
  };

  const removeCoupon = async () => {
    if (!isAuthenticated) return;
    try {
      const { data } = await api.delete('/cart/coupon');
      setCart(data.cart);
      toast.info('Coupon removed.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const clearCartLocal = () => {
    localStorage.removeItem(GUEST_CART_KEY);
    setCart(emptyCart(settings));
  };

  return (
    <CartContext.Provider
      value={{
        cart,
        loading,
        drawerOpen,
        setDrawerOpen,
        addToCart,
        updateQuantity,
        removeItem,
        applyCoupon,
        removeCoupon,
        refreshCart: fetchServerCart,
        clearCartLocal,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
};
