import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { getErrorMessage } from '../utils/formatters';

const WishlistContext = createContext(null);

export function WishlistProvider({ children }) {
  const { isAuthenticated, user } = useAuth();
  const { toast } = useToast();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(false);

  const fetchWishlist = useCallback(async () => {
    if (!isAuthenticated) {
      setProducts([]);
      return;
    }
    try {
      setLoading(true);
      const { data } = await api.get('/wishlist');
      setProducts(data.products || []);
    } catch {
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchWishlist();
  }, [fetchWishlist, user?._id]);

  const isWishlisted = useCallback(
    (productId) => products.some((p) => (p._id || p) === productId),
    [products]
  );

  const toggleWishlist = async (productId) => {
    if (!isAuthenticated) {
      toast.info('Sign in to save favourite pieces to your wishlist.');
      return false;
    }
    try {
      const { data } = await api.post(`/wishlist/toggle/${productId}`);
      setProducts(data.products || []);
      toast.success(data.message);
      return data.wishlisted;
    } catch (err) {
      toast.error(getErrorMessage(err, 'Unable to update wishlist.'));
      return false;
    }
  };

  return (
    <WishlistContext.Provider
      value={{
        products,
        count: products.length,
        loading,
        isWishlisted,
        toggleWishlist,
        refreshWishlist: fetchWishlist,
      }}
    >
      {children}
    </WishlistContext.Provider>
  );
}

export const useWishlist = () => {
  const ctx = useContext(WishlistContext);
  if (!ctx) throw new Error('useWishlist must be used within WishlistProvider');
  return ctx;
};
