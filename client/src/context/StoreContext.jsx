import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';

const StoreContext = createContext(null);

export function StoreProvider({ children }) {
  const [settings, setSettings] = useState({
    storeName: 'DIORA',
    tagline: 'Handcrafted Jewellery & Bespoke Accessories',
    supportEmail: 'atelier@diora.luxury',
    supportPhone: '+91 98204 71290',
    studioAddress: '14 Kala Ghoda Courtyard, Fort, Mumbai, Maharashtra 400001, India',
    freeShippingThreshold: 2499,
    standardShippingFee: 149,
    taxRate: 3,
    announcementText:
      'Complimentary insured shipping across India on orders above ₹2,499 • Handcrafted in small batches',
    promotionalBanners: [],
    socialLinks: {},
  });
  const [categories, setCategories] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const refreshStore = useCallback(async () => {
    try {
      const [settingsRes, catRes] = await Promise.all([
        api.get('/store/settings'),
        api.get('/categories'),
      ]);
      if (settingsRes.data?.settings) setSettings(settingsRes.data.settings);
      if (catRes.data?.categories) setCategories(catRes.data.categories);
    } catch (err) {
      console.error('Failed to hydrate store config:', err.message);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    refreshStore();
  }, [refreshStore]);

  return (
    <StoreContext.Provider value={{ settings, categories, loaded, refreshStore }}>
      {children}
    </StoreContext.Provider>
  );
}

export const useStore = () => {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used within StoreProvider');
  return ctx;
};
