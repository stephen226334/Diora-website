import { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, Search, X, Upload, Star } from 'lucide-react';
import api from '../../services/api';
import { useToast } from '../../context/ToastContext';
import StatusBadge from '../../components/common/StatusBadge';
import { formatINR, resolveImageUrl, getErrorMessage } from '../../utils/formatters';
import useDebounce from '../../hooks/useDebounce';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const EMPTY_FORM = {
  name: '',
  sku: '',
  category: '',
  price: '',
  discountPrice: '',
  stock: 12,
  availability: 'in_stock',
  description: '',
  materials: '22K Gold-Plated Brass',
  colors: 'Champagne Gold',
  tags: 'handcrafted, luxury',
  weight: '',
  dimensions: '',
  imageUrls: '',
  featured: false,
  isBestSeller: false,
  isNewArrival: true,
  customizable: false,
};

export default function AdminProductsPage() {
  useDocumentTitle('Admin Products');
  const { toast } = useToast();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1 });
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [imageFiles, setImageFiles] = useState([]);
  const [saving, setSaving] = useState(false);

  const debouncedSearch = useDebounce(search, 280);

  const loadCategories = useCallback(async () => {
    try {
      const { data } = await api.get('/categories?all=true');
      setCategories(data.categories || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to load categories.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/admin/products', {
        params: { search: debouncedSearch, category: catFilter, page, limit: 20 },
      });
      setProducts(data.products || []);
      setPagination(data.pagination || { total: 0, page: 1, pages: 1 });
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, catFilter, page]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const openCreateModal = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM, category: categories[0]?._id || '' });
    setImageFiles([]);
    setModalOpen(true);
  };

  const openEditModal = (product) => {
    setEditingId(product._id);
    setForm({
      name: product.name,
      sku: product.sku,
      category: product.category?._id || product.category || '',
      price: product.price,
      discountPrice: product.discountPrice || '',
      stock: product.stock,
      availability: product.availability,
      description: product.description,
      materials: (product.materials || []).join(', '),
      colors: (product.colors || []).map((c) => c.name).join(', '),
      tags: (product.tags || []).join(', '),
      weight: product.weight || '',
      dimensions: product.dimensions || '',
      imageUrls: (product.images || []).map((i) => i.url).join('\n'),
      featured: Boolean(product.featured),
      isBestSeller: Boolean(product.isBestSeller),
      isNewArrival: Boolean(product.isNewArrival),
      customizable: Boolean(product.customizable),
    });
    setImageFiles([]);
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      const fd = new FormData();
      fd.append('name', form.name);
      fd.append('sku', form.sku);
      fd.append('category', form.category);
      fd.append('price', form.price);
      if (form.discountPrice !== '') fd.append('discountPrice', form.discountPrice);
      else fd.append('discountPrice', '');
      fd.append('stock', form.stock);
      fd.append('availability', form.availability);
      fd.append('description', form.description);
      fd.append('materials', form.materials);
      fd.append('colors', form.colors);
      fd.append('tags', form.tags);
      fd.append('weight', form.weight);
      fd.append('dimensions', form.dimensions);
      fd.append('featured', String(form.featured));
      fd.append('isBestSeller', String(form.isBestSeller));
      fd.append('isNewArrival', String(form.isNewArrival));
      fd.append('customizable', String(form.customizable));

      const urlList = form.imageUrls
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (urlList.length > 0) {
        fd.append('images', JSON.stringify(urlList));
      }

      imageFiles.forEach((file) => fd.append('imageFiles', file));

      if (editingId) {
        const { data } = await api.put(`/products/${editingId}`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success(data.message);
      } else {
        const { data } = await api.post('/products', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        toast.success(data.message);
      }

      setModalOpen(false);
      loadProducts();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to save product.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (product) => {
    if (!window.confirm(`Permanently delete "${product.name}" (${product.sku})?`)) return;
    try {
      await api.delete(`/products/${product._id}`);
      toast.success('Product deleted.');
      loadProducts();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const toggleFeatured = async (product) => {
    try {
      const { data } = await api.put(`/products/${product._id}`, { featured: !product.featured });
      setProducts((prev) => prev.map((p) => (p._id === product._id ? data.product : p)));
      toast.success(data.product.featured ? 'Marked as featured.' : 'Removed from featured.');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="section-eyebrow mb-1">Inventory Management</p>
          <h1 className="font-serif text-3xl sm:text-4xl text-ink">
            Products <span className="text-xl text-muted">({pagination.total})</span>
          </h1>
        </div>
        <button type="button" onClick={openCreateModal} className="btn-primary">
          <Plus className="w-4 h-4" /> Add New Product
        </button>
      </div>

      {/* Filters */}
      <div className="diora-card p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by product name, SKU, or tag..."
            className="diora-input pl-10 py-2.5 text-sm"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value);
            setPage(1);
          }}
          className="diora-input sm:w-56 py-2.5 text-sm"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c._id} value={c._id}>{c.name}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="diora-card overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-cream border-b border-beige text-muted uppercase tracking-wider">
            <tr>
              <th className="py-3.5 px-4">Piece</th>
              <th className="py-3.5 px-4">SKU</th>
              <th className="py-3.5 px-4">Category</th>
              <th className="py-3.5 px-4">Price</th>
              <th className="py-3.5 px-4">Stock</th>
              <th className="py-3.5 px-4">Featured</th>
              <th className="py-3.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-beige/70">
            {loading ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">Loading inventory...</td>
              </tr>
            ) : products.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted">No products found.</td>
              </tr>
            ) : (
              products.map((p) => (
                <tr key={p._id} className="hover:bg-cream/40">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={resolveImageUrl(p.images?.[0]?.url)}
                        alt={p.name}
                        className="w-11 h-12 object-cover bg-cream border border-beige shrink-0"
                      />
                      <span className="font-medium text-ink text-sm">{p.name}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-muted">{p.sku}</td>
                  <td className="py-3 px-4">{p.category?.name}</td>
                  <td className="py-3 px-4">
                    <span className="font-semibold text-ink">
                      {formatINR(p.discountPrice || p.price)}
                    </span>
                    {p.discountPrice && (
                      <span className="block text-[10px] text-muted line-through">
                        {formatINR(p.price)}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      status={p.availability}
                      label={p.availability === 'made_to_order' ? 'Bespoke' : `${p.stock} in stock`}
                    />
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => toggleFeatured(p)}
                      className={`p-1.5 border ${
                        p.featured
                          ? 'border-gold bg-cream text-gold'
                          : 'border-beige text-muted hover:text-gold'
                      }`}
                      title="Toggle featured"
                    >
                      <Star className={`w-3.5 h-3.5 ${p.featured ? 'fill-gold' : ''}`} />
                    </button>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="p-1.5 border border-beige text-ink hover:border-gold hover:text-gold"
                        aria-label="Edit product"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(p)}
                        className="p-1.5 border border-beige text-muted hover:border-terracotta hover:text-terracotta"
                        aria-label="Delete product"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination.pages > 1 && (
        <div className="flex items-center justify-end gap-2">
          {Array.from({ length: pagination.pages }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setPage(idx + 1)}
              className={`w-9 h-9 text-xs border ${
                page === idx + 1 ? 'bg-ink text-warmwhite border-ink' : 'bg-warmwhite border-beige'
              }`}
            >
              {idx + 1}
            </button>
          ))}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 overflow-y-auto">
          <div className="bg-warmwhite border border-beige w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 sm:p-8 shadow-elevated my-auto">
            <div className="flex items-center justify-between pb-4 mb-6 border-b border-beige">
              <h2 className="font-serif text-3xl text-ink">
                {editingId ? 'Edit Product' : 'Create Handcrafted Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-ink hover:text-gold"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="diora-label">Product Name *</label>
                  <input
                    required
                    className="diora-input"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Unique SKU *</label>
                  <input
                    required
                    className="diora-input uppercase font-mono"
                    placeholder="DR-EAR-099"
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="diora-label">Category *</label>
                  <select
                    required
                    className="diora-input"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  >
                    {categories.map((c) => (
                      <option key={c._id} value={c._id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="diora-label">Price (₹) *</label>
                  <input
                    required
                    type="number"
                    min="1"
                    className="diora-input"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Discount Price (₹)</label>
                  <input
                    type="number"
                    min="0"
                    className="diora-input"
                    placeholder="Optional"
                    value={form.discountPrice}
                    onChange={(e) => setForm({ ...form, discountPrice: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="diora-label">Stock Quantity *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    className="diora-input"
                    value={form.stock}
                    onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Availability</label>
                  <select
                    className="diora-input"
                    value={form.availability}
                    onChange={(e) => setForm({ ...form, availability: e.target.value })}
                  >
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Low Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="made_to_order">Made to Order</option>
                  </select>
                </div>
                <div>
                  <label className="diora-label">Weight / Dimensions</label>
                  <input
                    className="diora-input"
                    placeholder="e.g. 8.5g"
                    value={form.weight}
                    onChange={(e) => setForm({ ...form, weight: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="diora-label">Description *</label>
                <textarea
                  required
                  rows={3}
                  className="diora-input resize-none"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="diora-label">Materials (comma-sep)</label>
                  <input
                    className="diora-input"
                    value={form.materials}
                    onChange={(e) => setForm({ ...form, materials: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Colours (comma-sep)</label>
                  <input
                    className="diora-input"
                    value={form.colors}
                    onChange={(e) => setForm({ ...form, colors: e.target.value })}
                  />
                </div>
                <div>
                  <label className="diora-label">Tags (comma-sep)</label>
                  <input
                    className="diora-input"
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  />
                </div>
              </div>

              <div>
                <label className="diora-label">Image URLs (one per line)</label>
                <textarea
                  rows={2}
                  className="diora-input font-mono text-xs resize-none"
                  placeholder="https://images.pexels.com/..."
                  value={form.imageUrls}
                  onChange={(e) => setForm({ ...form, imageUrls: e.target.value })}
                />
              </div>

              <div>
                <label className="diora-label">Or Upload Product Images</label>
                <label className="flex items-center gap-2 border border-dashed border-sand bg-cream/50 px-4 py-3 cursor-pointer text-xs text-ink">
                  <Upload className="w-4 h-4 text-gold" />
                  <span>
                    {imageFiles.length > 0
                      ? `${imageFiles.length} file(s) selected`
                      : 'Choose JPG / PNG / WEBP files'}
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => setImageFiles(Array.from(e.target.files || []))}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {[
                  { key: 'featured', label: 'Featured' },
                  { key: 'isBestSeller', label: 'Best Seller' },
                  { key: 'isNewArrival', label: 'New Arrival' },
                  { key: 'customizable', label: 'Customisable' },
                ].map((flag) => (
                  <label key={flag.key} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form[flag.key]}
                      onChange={(e) => setForm({ ...form, [flag.key]: e.target.checked })}
                      className="accent-gold"
                    />
                    <span>{flag.label}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-beige">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="btn-secondary py-2.5 px-5"
                >
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="btn-primary py-2.5 px-6">
                  {saving ? 'Saving...' : editingId ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
