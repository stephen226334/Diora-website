import { useState } from 'react';
import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Gem,
  FolderKanban,
  ShoppingBag,
  Users,
  Sparkles,
  CreditCard,
  Star,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from 'lucide-react';
import BrandLogo from '../components/common/BrandLogo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const ADMIN_NAV = [
  { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
  { label: 'Products', to: '/admin/products', icon: Gem },
  { label: 'Categories', to: '/admin/categories', icon: FolderKanban },
  { label: 'Orders', to: '/admin/orders', icon: ShoppingBag },
  { label: 'Customers', to: '/admin/customers', icon: Users },
  { label: 'Custom Requests', to: '/admin/custom-orders', icon: Sparkles },
  { label: 'Payments', to: '/admin/payments', icon: CreditCard },
  { label: 'Reviews', to: '/admin/reviews', icon: Star },
  { label: 'Analytics', to: '/admin/analytics', icon: BarChart3 },
  { label: 'Settings', to: '/admin/settings', icon: Settings },
];

export default function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    toast.info('Signed out of DIORA Admin.');
    navigate('/admin/login', { replace: true });
  };

  const SidebarBody = (
    <div className="flex flex-col h-full bg-ink text-cream">
      <div className="px-6 py-6 border-b border-cream/10 flex items-center justify-between">
        <div>
          <BrandLogo to="/admin" light size="sm" />
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold mt-1">Admin Atelier</p>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden text-cream/70 hover:text-warmwhite"
          aria-label="Close sidebar"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {ADMIN_NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 px-4 py-2.5 text-xs uppercase tracking-[0.14em] transition-colors ${
                isActive
                  ? 'bg-gold text-warmwhite font-medium'
                  : 'text-cream/75 hover:bg-cream/10 hover:text-warmwhite'
              }`
            }
          >
            <item.icon className="w-4 h-4 shrink-0" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="p-4 border-t border-cream/10 space-y-2">
        <Link
          to="/"
          className="flex items-center gap-2.5 px-4 py-2 text-xs text-sand hover:text-warmwhite transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" /> View Live Storefront
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2.5 px-4 py-2.5 text-xs uppercase tracking-luxury text-cream/75 hover:bg-terracotta/80 hover:text-warmwhite transition-colors"
        >
          <LogOut className="w-4 h-4" /> Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream/60 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">{SidebarBody}</aside>

      {/* Mobile Sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="absolute inset-0 bg-ink/50" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-64 h-full z-10">{SidebarBody}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 bg-warmwhite border-b border-beige px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 text-ink hover:text-gold"
              aria-label="Open admin menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs uppercase tracking-editorial text-muted">
              DIORA Operations Console
            </span>
          </div>
          <div className="flex items-center gap-3 text-right">
            <div className="hidden sm:block">
              <p className="text-xs font-medium text-ink">{user?.name}</p>
              <p className="text-[10px] uppercase tracking-wider text-gold">Administrator</p>
            </div>
            <div className="w-8 h-8 bg-ink text-warmwhite text-xs font-serif flex items-center justify-center">
              {user?.name?.charAt(0) || 'A'}
            </div>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
