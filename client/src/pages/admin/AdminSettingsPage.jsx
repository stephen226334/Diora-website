import { useState, useEffect } from 'react';
import { Save, Plus, Trash2, Tag } from 'lucide-react';
import api from '../../services/api';
import { useStore } from '../../context/StoreContext';
import { useToast } from '../../context/ToastContext';
import { formatINR, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

export default function AdminSettingsPage() {
  useDocumentTitle('Admin Store Settings');
  const { refreshStore } = useStore();
  const { toast } = useToast();

  const [settings, setSettings] = useState(null);
  const [coupons, setCoupons] = useState([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [newCoupon, setNewCoupon] = useState({
    code: '',
    description: '',
    discountType: 'percentage',
    discountValue: 10,
    minOrderAmount: 1500,
    maxDiscountAmount: 1500,
  });

  const loadSettings = async () => {
    try {
      setLoadError('');
      const [sRes, cRes] = await Promise.all([
        api.get('/admin/settings'),
        api.get('/admin/coupons'),
      ]);
      setSettings(sRes.data.settings);
      setCoupons(cRes.data.coupons || []);
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Unable to load store settings.'));
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  if (loadError) {
    return (
      <div className="diora-card p-8 text-center space-y-3">
        <p className="text-sm text-ink">{loadError}</p>
        <button type="button" onClick={loadSettings} className="btn-secondary py-2 px-5 text-xs">
          Retry
        </button>
      </div>
    );
  }

  if (!settings) return <p className="text-sm text-muted">Loading settings...</p>;

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const { data } = await api.put('/admin/settings', settings);
      setSettings(data.settings);
      refreshStore();
      toast.success('Store settings saved.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleAddCoupon = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post('/admin/coupons', newCoupon);
      setCoupons((prev) => [data.coupon, ...prev]);
      setNewCoupon({
        code: '',
        description: '',
        discountType: 'percentage',
        discountValue: 10,
        minOrderAmount: 1500,
        maxDiscountAmount: 1500,
      });
      toast.success('Coupon created.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleDeleteCoupon = async (id) => {
    if (!window.confirm('Delete this promo coupon?')) return;
    try {
      await api.delete(`/admin/coupons/${id}`);
      setCoupons((prev) => prev.filter((c) => c._id !== id));
      toast.info('Coupon deleted.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <p className="section-eyebrow mb-1">Atelier Configuration</p>
        <h1 className="font-serif text-3xl sm:text-4xl text-ink">Store Settings & Promotions</h1>
      </div>

      {/* Main Store, Shipping & Tax Settings */}
      <form onSubmit={handleSaveSettings} className="diora-card p-6 sm:p-8 space-y-6">
        <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3">
          Store Information, Shipping & GST
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="diora-label">Store Name</label>
            <input
              className="diora-input"
              value={settings.storeName || ''}
              onChange={(e) => setSettings({ ...settings, storeName: e.target.value })}
            />
          </div>
          <div>
            <label className="diora-label">Tagline</label>
            <input
              className="diora-input"
              value={settings.tagline || ''}
              onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
            />
          </div>
          <div>
            <label className="diora-label">Support Email</label>
            <input
              className="diora-input"
              value={settings.supportEmail || ''}
              onChange={(e) => setSettings({ ...settings, supportEmail: e.target.value })}
            />
          </div>
          <div>
            <label className="diora-label">Support Phone</label>
            <input
              className="diora-input"
              value={settings.supportPhone || ''}
              onChange={(e) => setSettings({ ...settings, supportPhone: e.target.value })}
            />
          </div>
        </div>

        <div>
          <label className="diora-label">Atelier Studio Address</label>
          <input
            className="diora-input"
            value={settings.studioAddress || ''}
            onChange={(e) => setSettings({ ...settings, studioAddress: e.target.value })}
          />
        </div>

        <div>
          <label className="diora-label">Top Announcement Bar Text</label>
          <input
            className="diora-input"
            value={settings.announcementText || ''}
            onChange={(e) => setSettings({ ...settings, announcementText: e.target.value })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
          <div>
            <label className="diora-label">Free Shipping Threshold (₹)</label>
            <input
              type="number"
              min="0"
              className="diora-input"
              value={settings.freeShippingThreshold ?? 2499}
              onChange={(e) =>
                setSettings({ ...settings, freeShippingThreshold: Number(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="diora-label">Standard Shipping Fee (₹)</label>
            <input
              type="number"
              min="0"
              className="diora-input"
              value={settings.standardShippingFee ?? 149}
              onChange={(e) =>
                setSettings({ ...settings, standardShippingFee: Number(e.target.value) })
              }
            />
          </div>
          <div>
            <label className="diora-label">Jewellery GST Tax Rate (%)</label>
            <input
              type="number"
              min="0"
              max="28"
              step="0.5"
              className="diora-input"
              value={settings.taxRate ?? 3}
              onChange={(e) => setSettings({ ...settings, taxRate: Number(e.target.value) })}
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-beige">
          <button type="submit" disabled={saving} className="btn-primary">
            <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Promo Coupons Management */}
      <div className="diora-card p-6 sm:p-8 space-y-6">
        <h2 className="font-serif text-2xl text-ink border-b border-beige pb-3 flex items-center gap-2">
          <Tag className="w-5 h-5 text-gold" /> Privilege Coupons
        </h2>

        <form onSubmit={handleAddCoupon} className="grid grid-cols-1 sm:grid-cols-6 gap-3 bg-cream/50 p-4 border border-beige">
          <input
            required
            placeholder="CODE (e.g. FESTIVE20)"
            className="diora-input uppercase font-mono text-xs sm:col-span-1"
            value={newCoupon.code}
            onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
          />
          <input
            placeholder="Description"
            className="diora-input text-xs sm:col-span-2"
            value={newCoupon.description}
            onChange={(e) => setNewCoupon({ ...newCoupon, description: e.target.value })}
          />
          <select
            className="diora-input text-xs"
            value={newCoupon.discountType}
            onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
          >
            <option value="percentage">% Off</option>
            <option value="fixed">Flat ₹ Off</option>
          </select>
          <input
            required
            type="number"
            min="1"
            placeholder="Value"
            className="diora-input text-xs"
            value={newCoupon.discountValue}
            onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: Number(e.target.value) })}
          />
          <button type="submit" className="btn-primary py-2 px-4 text-[11px]">
            <Plus className="w-3.5 h-3.5" /> Add
          </button>
        </form>

        <div className="divide-y divide-beige">
          {coupons.map((c) => (
            <div key={c._id} className="py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <span className="font-mono font-semibold text-sm text-ink mr-3">{c.code}</span>
                <span className="text-gold-dark font-medium">
                  {c.discountType === 'percentage'
                    ? `${c.discountValue}% off`
                    : `${formatINR(c.discountValue)} off`}
                </span>
                <p className="text-muted mt-0.5">
                  {c.description || 'Atelier promotion'} &bull; Min order {formatINR(c.minOrderAmount)} &bull; Used {c.usedCount} times
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleDeleteCoupon(c._id)}
                className="p-2 border border-beige text-muted hover:text-terracotta hover:border-terracotta"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
