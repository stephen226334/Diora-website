import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, X, ArrowRight } from 'lucide-react';
import api from '../../services/api';
import useDebounce from '../../hooks/useDebounce';
import { formatINR, resolveImageUrl } from '../../utils/formatters';
import { useStore } from '../../context/StoreContext';

export default function SearchOverlay({ open, onClose }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const debounced = useDebounce(query, 280);
  const inputRef = useRef(null);
  const navigate = useNavigate();
  const { categories } = useStore();

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 100);
    } else {
      setQuery('');
      setResults([]);
    }
  }, [open]);

  useEffect(() => {
    if (!debounced.trim()) {
      setResults([]);
      return;
    }
    let active = true;
    (async () => {
      try {
        setSearching(true);
        const { data } = await api.get('/products', { params: { search: debounced.trim(), limit: 6 } });
        if (active) setResults(data.products || []);
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setSearching(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [debounced]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    onClose();
    navigate(`/shop?search=${encodeURIComponent(query.trim())}`);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
          />
          <motion.div
            initial={{ y: -32, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -24, opacity: 0 }}
            transition={{ duration: 0.24 }}
            className="relative bg-warmwhite border-b border-beige shadow-elevated"
          >
            <div className="diora-container py-8">
              <form onSubmit={handleSubmit} className="flex items-center gap-4 border-b border-ink/25 pb-4">
                <Search className="w-5 h-5 text-gold shrink-0" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search handcrafted earrings, baroque pearls, polki, bangles, keychains..."
                  className="w-full bg-transparent text-lg sm:text-xl font-serif text-ink placeholder:text-muted/65 focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="text-xs uppercase tracking-luxury text-muted hover:text-ink"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close search"
                  className="p-1.5 text-ink hover:text-gold transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </form>

              {/* Results or Category Shortcuts */}
              <div className="mt-6">
                {!query.trim() ? (
                  <div>
                    <p className="text-[11px] uppercase tracking-editorial text-muted mb-3">
                      Explore Categories
                    </p>
                    <div className="flex flex-wrap gap-2.5">
                      {categories.map((cat) => (
                        <Link
                          key={cat._id}
                          to={`/shop?category=${cat.slug}`}
                          onClick={onClose}
                          className="px-4 py-2 text-xs uppercase tracking-luxury bg-cream border border-beige hover:border-gold hover:text-gold transition-colors"
                        >
                          {cat.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                ) : searching ? (
                  <p className="text-xs uppercase tracking-editorial text-muted py-4">Searching collection...</p>
                ) : results.length === 0 ? (
                  <p className="text-sm text-muted py-4">
                    No pieces found for "{query}". Try searching for "pearl", "polki", "gold", or "bracelet".
                  </p>
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <p className="text-[11px] uppercase tracking-editorial text-muted">
                        Matching Pieces
                      </p>
                      <button
                        type="button"
                        onClick={handleSubmit}
                        className="text-xs uppercase tracking-luxury text-gold hover:text-ink flex items-center gap-1"
                      >
                        View all results <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {results.map((p) => (
                        <Link
                          key={p._id}
                          to={`/product/${p.slug || p._id}`}
                          onClick={onClose}
                          className="flex items-center gap-3.5 p-2 hover:bg-cream transition-colors border border-transparent hover:border-beige"
                        >
                          <img
                            src={resolveImageUrl(p.images?.[0]?.url)}
                            alt={p.name}
                            className="w-16 h-20 object-cover bg-cream border border-beige shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-[10px] uppercase tracking-wider text-muted">
                              {p.category?.name}
                            </p>
                            <p className="font-serif text-base text-ink truncate">{p.name}</p>
                            <p className="text-xs font-medium text-ink mt-0.5">
                              {formatINR(p.discountPrice || p.price)}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
