import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, Search, X, ChevronLeft, ChevronRight } from 'lucide-react';
import api from '../../services/api';
import { useStore } from '../../context/StoreContext';
import ProductCard from '../../components/common/ProductCard';
import { ProductCardSkeleton } from '../../components/common/LoadingSkeleton';
import { getErrorMessage } from '../../utils/formatters';
import useDebounce from '../../hooks/useDebounce';
import useDocumentTitle from '../../hooks/useDocumentTitle';

const PRICE_PRESETS = [
  { label: 'All Prices', min: '', max: '' },
  { label: 'Under ₹1,500', min: '', max: '1500' },
  { label: '₹1,500 – ₹3,500', min: '1500', max: '3500' },
  { label: '₹3,500 – ₹7,500', min: '3500', max: '7500' },
  { label: '₹7,500 & Above', min: '7500', max: '' },
];

export default function ShopPage() {
  useDocumentTitle('Shop Handcrafted Collection');
  const { categories } = useStore();
  const [searchParams, setSearchParams] = useSearchParams();

  const [category, setCategory] = useState(searchParams.get('category') || 'all');
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [minPrice, setMinPrice] = useState(searchParams.get('minPrice') || '');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') || '');
  const [sort, setSort] = useState(searchParams.get('sort') || 'newest');
  const [availability, setAvailability] = useState(searchParams.get('availability') || 'all');
  const [customizable, setCustomizable] = useState(searchParams.get('customizable') === 'true');
  const [page, setPage] = useState(Number(searchParams.get('page')) || 1);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, pages: 1, limit: 12 });
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');

  const debouncedSearch = useDebounce(search, 300);

  // Sync URL query params into state when navigating via Navbar/Footer
  useEffect(() => {
    const urlCat = searchParams.get('category') || 'all';
    const urlSearch = searchParams.get('search') || '';
    const urlSort = searchParams.get('sort') || 'newest';
    setCategory(urlCat);
    if (urlSearch !== search) setSearch(urlSearch);
    setSort(urlSort);
    setPage(Number(searchParams.get('page')) || 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.toString()]);

  const fetchProducts = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError('');
      const params = {
        page,
        limit: 12,
        sort,
      };
      if (category && category !== 'all') params.category = category;
      if (debouncedSearch.trim()) params.search = debouncedSearch.trim();
      if (minPrice !== '') params.minPrice = minPrice;
      if (maxPrice !== '') params.maxPrice = maxPrice;
      if (availability !== 'all') params.availability = availability;
      if (customizable) params.customizable = 'true';

      const { data } = await api.get('/products', { params });
      setProducts(data.products || []);
      setPagination(data.pagination || { total: 0, page: 1, pages: 1, limit: 12 });
    } catch (err) {
      const msg = getErrorMessage(err, 'Unable to load the jewellery catalogue right now.');
      setFetchError(msg);
      console.error('Shop fetch failed:', msg);
    } finally {
      setLoading(false);
    }
  }, [category, debouncedSearch, minPrice, maxPrice, sort, availability, customizable, page]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const updateCategory = (slug) => {
    setCategory(slug);
    setPage(1);
    const next = new URLSearchParams(searchParams);
    if (slug === 'all') next.delete('category');
    else next.set('category', slug);
    next.delete('page');
    setSearchParams(next, { replace: true });
  };

  const resetFilters = () => {
    setCategory('all');
    setSearch('');
    setMinPrice('');
    setMaxPrice('');
    setSort('newest');
    setAvailability('all');
    setCustomizable(false);
    setPage(1);
    setSearchParams({}, { replace: true });
  };

  const activeCategoryObj = categories.find((c) => c.slug === category);

  const FilterPanel = (
    <div className="space-y-8">
      {/* Categories */}
      <div>
        <h3 className="text-[11px] font-semibold uppercase tracking-editorial text-ink mb-4">
          Categories
        </h3>
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => {
              updateCategory('all');
              setMobileFiltersOpen(false);
            }}
            className={`w-full flex items-center justify-between text-left px-3 py-2 text-sm transition-colors ${
              category === 'all'
                ? 'bg-cream text-ink font-medium border-l-2 border-gold'
                : 'text-muted hover:text-ink hover:bg-cream/50'
            }`}
          >
            <span>All Jewellery</span>
          </button>
          {categories.map((cat) => (
            <button
              key={cat._id}
              type="button"
              onClick={() => {
                updateCategory(cat.slug);
                setMobileFiltersOpen(false);
              }}
              className={`w-full flex items-center justify-between text-left px-3 py-2 text-sm transition-colors ${
                category === cat.slug
                  ? 'bg-cream text-ink font-medium border-l-2 border-gold'
                  : 'text-muted hover:text-ink hover:bg-cream/50'
              }`}
            >
              <span>{cat.name}</span>
              {typeof cat.productCount === 'number' && (
                <span className="text-xs text-muted">{cat.productCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Price Range */}
      <div className="pt-6 border-t border-beige">
        <h3 className="text-[11px] font-semibold uppercase tracking-editorial text-ink mb-4">
          Price Range (₹)
        </h3>
        <div className="space-y-2 mb-4">
          {PRICE_PRESETS.map((preset) => {
            const active = minPrice === preset.min && maxPrice === preset.max;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setMinPrice(preset.min);
                  setMaxPrice(preset.max);
                  setPage(1);
                }}
                className={`block w-full text-left text-sm px-3 py-1.5 transition-colors ${
                  active ? 'bg-cream text-gold-dark font-medium' : 'text-muted hover:text-ink'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <input
            type="number"
            min="0"
            placeholder="Min ₹"
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            className="diora-input py-2 px-3 text-xs"
          />
          <input
            type="number"
            min="0"
            placeholder="Max ₹"
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(1);
            }}
            className="diora-input py-2 px-3 text-xs"
          />
        </div>
      </div>

      {/* Availability & Customisation */}
      <div className="pt-6 border-t border-beige space-y-4">
        <h3 className="text-[11px] font-semibold uppercase tracking-editorial text-ink">
          Availability & Atelier
        </h3>
        <select
          value={availability}
          onChange={(e) => {
            setAvailability(e.target.value);
            setPage(1);
          }}
          className="diora-input py-2.5 text-xs"
        >
          <option value="all">All Availability</option>
          <option value="in_stock">Ready to Ship (In Stock)</option>
          <option value="low_stock">Limited Edition (Low Stock)</option>
          <option value="made_to_order">Made to Order (Bespoke)</option>
        </select>

        <label className="flex items-center gap-2.5 cursor-pointer text-sm text-ink">
          <input
            type="checkbox"
            checked={customizable}
            onChange={(e) => {
              setCustomizable(e.target.checked);
              setPage(1);
            }}
            className="accent-gold w-4 h-4"
          />
          <span>Customisable Pieces Only</span>
        </label>

        <button
          type="button"
          onClick={resetFilters}
          className="w-full btn-secondary py-2.5 text-[11px]"
        >
          Reset All Filters
        </button>
      </div>
    </div>
  );

  return (
    <div>
      {/* Editorial Shop Banner */}
      <section className="bg-cream border-b border-beige py-12 sm:py-16">
        <div className="diora-container">
          <p className="section-eyebrow mb-2">DIORA Catalogue</p>
          <h1 className="font-serif text-4xl sm:text-5xl text-ink mb-3">
            {activeCategoryObj ? activeCategoryObj.name : 'All Handcrafted Jewellery'}
          </h1>
          <p className="text-sm text-muted max-w-2xl leading-relaxed">
            {activeCategoryObj?.description ||
              'Explore our complete archive of handcrafted earrings, bracelets, keychains, bangles, natural stone works, and bespoke custom commissions.'}
          </p>
        </div>
      </section>

      <section className="diora-container py-10 sm:py-14">
        {/* Top Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 mb-8 border-b border-beige">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="lg:hidden inline-flex items-center gap-2 border border-beige px-3.5 py-2.5 text-xs uppercase tracking-luxury text-ink hover:border-gold"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Filters
            </button>
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search by piece, stone, material, or SKU..."
                className="diora-input pl-10 pr-8 py-2.5 text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-4">
            <p className="text-xs uppercase tracking-wider text-muted">
              Showing <span className="text-ink font-medium">{products.length}</span> of{' '}
              <span className="text-ink font-medium">{pagination.total}</span> pieces
            </p>
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              aria-label="Sort products"
              className="diora-input w-auto py-2 px-3.5 text-xs uppercase tracking-wider"
            >
              <option value="newest">Sort: Newest</option>
              <option value="popular">Sort: Popularity</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
              <option value="rating">Highest Rated</option>
            </select>
          </div>
        </div>

        {/* Category Quick Pills */}
        <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-6">
          <button
            type="button"
            onClick={() => updateCategory('all')}
            className={`px-4 py-1.5 text-xs uppercase tracking-luxury whitespace-nowrap border transition-colors ${
              category === 'all'
                ? 'bg-ink text-warmwhite border-ink'
                : 'bg-warmwhite text-ink border-beige hover:border-gold'
            }`}
          >
            All ({categories.reduce((s, c) => s + (c.productCount || 0), 0) || 70})
          </button>
          {categories.map((cat) => (
            <button
              key={cat._id}
              type="button"
              onClick={() => updateCategory(cat.slug)}
              className={`px-4 py-1.5 text-xs uppercase tracking-luxury whitespace-nowrap border transition-colors ${
                category === cat.slug
                  ? 'bg-ink text-warmwhite border-ink'
                  : 'bg-warmwhite text-ink border-beige hover:border-gold'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Desktop Sidebar Filters */}
          <aside className="hidden lg:block lg:col-span-3 pr-4 border-r border-beige/70">
            {FilterPanel}
          </aside>

          {/* Product Grid */}
          <div className="lg:col-span-9">
            {loading ? (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-5 sm:gap-7">
                {Array.from({ length: 9 }).map((_, idx) => (
                  <ProductCardSkeleton key={idx} />
                ))}
              </div>
            ) : fetchError ? (
              <div className="text-center py-20 bg-cream/50 border border-beige px-6">
                <h3 className="font-serif text-3xl text-ink mb-2">Unable to Load Collection</h3>
                <p className="text-sm text-muted max-w-md mx-auto mb-6">{fetchError}</p>
                <button type="button" onClick={fetchProducts} className="btn-primary">
                  Try Again
                </button>
              </div>
            ) : products.length === 0 ? (
              <div className="text-center py-20 bg-cream/50 border border-beige px-6">
                <h3 className="font-serif text-3xl text-ink mb-2">No Pieces Found</h3>
                <p className="text-sm text-muted max-w-md mx-auto mb-6">
                  Try widening your price range or clearing filters to explore more handcrafted
                  DIORA jewellery.
                </p>
                <button type="button" onClick={resetFilters} className="btn-primary">
                  Clear All Filters
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-5 sm:gap-7">
                  {products.map((product) => (
                    <ProductCard key={product._id} product={product} />
                  ))}
                </div>

                {/* Pagination */}
                {pagination.pages > 1 && (
                  <div className="flex items-center justify-center gap-2 mt-14 pt-8 border-t border-beige">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => {
                        setPage((p) => Math.max(1, p - 1));
                        window.scrollTo({ top: 200, behavior: 'smooth' });
                      }}
                      className="p-2.5 border border-beige text-ink hover:border-gold disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {Array.from({ length: pagination.pages }).map((_, idx) => {
                      const num = idx + 1;
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => {
                            setPage(num);
                            window.scrollTo({ top: 200, behavior: 'smooth' });
                          }}
                          className={`w-10 h-10 text-xs font-medium border transition-colors ${
                            page === num
                              ? 'bg-ink text-warmwhite border-ink'
                              : 'bg-warmwhite text-ink border-beige hover:border-gold'
                          }`}
                        >
                          {num}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      disabled={page >= pagination.pages}
                      onClick={() => {
                        setPage((p) => Math.min(pagination.pages, p + 1));
                        window.scrollTo({ top: 200, behavior: 'smooth' });
                      }}
                      className="p-2.5 border border-beige text-ink hover:border-gold disabled:opacity-40"
                      aria-label="Next page"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* Mobile Filters Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="absolute inset-0 bg-ink/45" onClick={() => setMobileFiltersOpen(false)} />
          <div className="relative w-80 max-w-[85vw] bg-warmwhite h-full p-6 overflow-y-auto border-r border-beige">
            <div className="flex items-center justify-between pb-4 mb-6 border-b border-beige">
              <h2 className="font-serif text-2xl text-ink">Refine Collection</h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="p-1 text-ink hover:text-gold"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
