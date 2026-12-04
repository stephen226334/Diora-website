import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, User, Heart, ShoppingBag, Menu, X, ShieldCheck } from 'lucide-react';
import BrandLogo from './BrandLogo';
import { useAuth } from '../../context/AuthContext';
import { useCart } from '../../context/CartContext';
import { useWishlist } from '../../context/WishlistContext';
import { useStore } from '../../context/StoreContext';

const NAV_LINKS = [
  { label: 'Home', to: '/' },
  { label: 'Shop', to: '/shop' },
  { label: 'Collections', to: '/collections' },
  { label: 'Custom Designs', to: '/custom-designs' },
  { label: 'About', to: '/about' },
  { label: 'Contact', to: '/contact' },
];

export default function Navbar({ onOpenSearch }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isAuthenticated, isAdmin, user } = useAuth();
  const { cart, setDrawerOpen } = useCart();
  const { count: wishlistCount } = useWishlist();
  const { settings } = useStore();

  return (
    <header className="sticky top-0 z-40 bg-warmwhite/95 backdrop-blur-md border-b border-beige">
      {/* Subtle luxury announcement ribbon */}
      {settings.announcementText && (
        <div className="bg-ink text-cream text-[11px] tracking-[0.14em] uppercase py-2 px-4 text-center">
          {settings.announcementText}
        </div>
      )}

      <div className="diora-container">
        <div className="h-18 sm:h-20 flex items-center justify-between gap-4">
          {/* Mobile menu trigger */}
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="lg:hidden p-2 -ml-2 text-ink hover:text-gold transition-colors"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Brand Logo */}
          <BrandLogo subtitle />

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-8" aria-label="Primary navigation">
            {NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `text-[12px] uppercase tracking-[0.16em] transition-colors relative py-1 ${
                    isActive
                      ? 'text-gold font-medium after:absolute after:inset-x-0 after:-bottom-0.5 after:h-px after:bg-gold'
                      : 'text-ink/85 hover:text-gold'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Utility Actions */}
          <div className="flex items-center gap-2 sm:gap-4">
            <button
              type="button"
              onClick={onOpenSearch}
              className="p-2 text-ink hover:text-gold transition-colors"
              aria-label="Search jewellery"
            >
              <Search className="w-[18px] h-[18px]" strokeWidth={1.6} />
            </button>

            {isAdmin && (
              <Link
                to="/admin"
                title="Admin Dashboard"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] uppercase tracking-luxury border border-gold text-gold-dark hover:bg-gold hover:text-warmwhite transition-colors"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Admin
              </Link>
            )}

            <Link
              to={isAuthenticated ? '/account' : '/login'}
              className="p-2 text-ink hover:text-gold transition-colors flex items-center gap-1.5"
              aria-label={isAuthenticated ? 'My account' : 'Sign in'}
              title={isAuthenticated ? user?.name : 'Sign In'}
            >
              <User className="w-[18px] h-[18px]" strokeWidth={1.6} />
              {isAuthenticated && (
                <span className="hidden xl:inline text-[11px] uppercase tracking-wider text-muted">
                  {user?.name?.split(' ')[0]}
                </span>
              )}
            </Link>

            <Link
              to={isAuthenticated ? '/account?tab=wishlist' : '/login'}
              className="relative p-2 text-ink hover:text-gold transition-colors"
              aria-label="Wishlist"
            >
              <Heart className="w-[18px] h-[18px]" strokeWidth={1.6} />
              {wishlistCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 bg-gold text-warmwhite text-[9px] font-semibold flex items-center justify-center rounded-full">
                  {wishlistCount}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative p-2 text-ink hover:text-gold transition-colors"
              aria-label="Open shopping bag"
            >
              <ShoppingBag className="w-[18px] h-[18px]" strokeWidth={1.6} />
              {cart.itemCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[16px] h-4 px-1 bg-ink text-warmwhite text-[9px] font-semibold flex items-center justify-center rounded-full">
                  {cart.itemCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="absolute inset-0 bg-ink/45"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.25 }}
              className="relative w-80 max-w-[85vw] h-full bg-warmwhite border-r border-beige flex flex-col"
            >
              <div className="flex items-center justify-between px-6 py-5 border-b border-beige">
                <BrandLogo size="sm" subtitle />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  className="p-2 text-ink hover:text-gold"
                  aria-label="Close navigation"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 px-6 py-6 flex flex-col gap-1 overflow-y-auto">
                {NAV_LINKS.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      `py-3 border-b border-beige/60 text-xs uppercase tracking-[0.18em] ${
                        isActive ? 'text-gold font-medium' : 'text-ink'
                      }`
                    }
                  >
                    {item.label}
                  </NavLink>
                ))}
                {isAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="py-3 border-b border-beige/60 text-xs uppercase tracking-[0.18em] text-gold-dark font-medium"
                  >
                    Admin Dashboard
                  </Link>
                )}
              </nav>
              <div className="p-6 bg-cream border-t border-beige space-y-3">
                <Link
                  to={isAuthenticated ? '/account' : '/login'}
                  onClick={() => setMobileOpen(false)}
                  className="btn-primary w-full"
                >
                  {isAuthenticated ? `My Account (${user?.name?.split(' ')[0]})` : 'Sign In / Register'}
                </Link>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </header>
  );
}
