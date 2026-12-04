import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, X } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../context/StoreContext';
import { resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const EMPTY_CAT = {
  name: '',
  tagline: '',
  description: '',
  image: '',
  displayOrder: 7,
  isActive: true,
};

export default function AdminCategoriesPage() {
  useDocumentTitle('Admin Categories');
  const { toast } = useToast();
  const { refreshStore } = useStore();

  const [categories, setCategories] = useState([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_CAT);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const { data } = await api.get('/categories?all=true');
    setCategories(data.categories || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...EMPTY_CAT, displayOrder: categories.length + 1 });
    setModalOpen(true);
  };

  const openEdit = (cat) => {
    setEditingId(cat._id);
    setForm({
      name: cat.name,
      tagline: cat.tagline || '',
      description: cat.description || '',
      image: cat.image || '',
      displayOrder: cat.displayOrder || 0,
      isActive: Boolean(cat.isActive),
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      if (editingId) {
        await api.put(`/categories/${editingId}`, form);
        toast.success('Category updated.');
      } else {
        await api.post('/categories', form);
        toast.success('Category created.');
      }
      setModalOpen(false);
      await load();
      refreshStore();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cat) => {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await api.delete(`/categories/${cat._id}`);
      toast.success('Category deleted.');
      await load();
      refreshStore();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Catalog Structure</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">
            Categories ({categories.length})
          </h1>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary">
          <Plus className="w-4 h-4" /> Add Category
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {categories.map((cat) => (
          <div key={cat._id} className="diora-card overflow-hidden flex flex-col">
            <div className="aspect-[16/10] bg-cream overflow-hidden relative">
              <img
                src={resolveImageUrl(cat.image)}
                alt={cat.name}
                className="w-full h-full object-cover"
              />
              <span className="absolute top-3 left-3 bg-warmwhite/95 px-2.5 py-1 text-[10px] uppercase tracking-wider border border-beige">
                {cat.productCount || 0} products
              </span>
            </div>
            <div className="p-5 flex-1 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-serif text-2xl text-ink">{cat.name}</h2>
                  <p className="text-[11px] font-mono text-muted">/{cat.slug}</p>
                </div>
                <span className="text-xs text-muted">Order #{cat.displayOrder}</span>
              </div>
              <p className="text-xs text-muted mt-2 leading-relaxed flex-1">{cat.description}</p>
              <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-beige">
                <button
                  type="button"
                  onClick={() => openEdit(cat)}
                  className="btn-secondary py-2 px-3.5 text-[11px]"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(cat)}
                  className="p-2 border border-beige text-muted hover:border-terracotta hover:text-terracotta"
                  aria-label="Delete category"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50">
          <div className="bg-warmwhite border border-beige w-full max-w-lg p-6 sm:p-8 shadow-elevated">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-beige">
              <h2 className="font-serif text-3xl text-ink">
                {editingId ? 'Edit Category' : 'New Category'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="diora-label">Category Name *</label>
                <input
                  required
                  className="diora-input"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div>
                <label className="diora-label">Editorial Tagline</label>
                <input
                  className="diora-input"
                  value={form.tagline}
                  onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                />
              </div>
              <div>
                <label className="diora-label">Description</label>
                <textarea
                  rows={3}
                  className="diora-input resize-none"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="col-span-2">
                  <label className="diora-label">Image URL *</label>
                  <input
                    required
                    className="diora-input text-xs"
                    value={form.image}
                    onChange={(e) => setForm({ ...form, image: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Display Order</label>
                  <input
                    type="number"
                    className="diora-input"
                    value={form.displayOrder}
                    onChange={(e) => setForm({ ...form, displayOrder: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-beige">
                <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary py-2 px-5">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary py-2 px-6">
                  {saving ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
