import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {dashboardPath} from '../utils/dashboardPath';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';
import { LogOut, User, Settings, LayoutDashboard, Menu, X, Flame, Coins } from 'lucide-react';

export default function Navbar() {
  const { user, profile, streak, logout, portalTest } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setDropdownOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.hash]);

  const handleLogout = () => {
    logout();
    navigate('/');
    setDropdownOpen(false);
    setMobileMenuOpen(false);
  };

  const getDashboardPath = () => dashboardPath(user);

  return (
    <nav className="sticky top-0 z-40 w-full border-b border-slate-200/80 bg-white/95 supports-[backdrop-filter]:bg-white/90 supports-[backdrop-filter]:backdrop-blur-sm dark:border-slate-800/80 dark:bg-darkbg/95 dark:supports-[backdrop-filter]:bg-darkbg/90 transition-colors duration-150">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          {/* Logo Section */}
          <Link to="/" className="flex items-center gap-2 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            <img src="/favicon.svg.png" alt="Navta Logo" className="h-8 w-8 object-contain" />
            <span className="bg-gradient-to-r from-primary-500 to-indigo-600 dark:from-primary-400 dark:to-indigo-400 bg-clip-text text-transparent">
              Navta
            </span>
          </Link>

          {/* Desktop Navigation */}
          <div className="hidden md:flex items-center gap-6">
            <Link to="/" className="text-sm font-medium text-slate-600 hover:text-primary-500 dark:text-slate-300 dark:hover:text-primary-400">
              Home
            </Link>
            <Link to="/about" className="text-sm font-medium text-slate-600 hover:text-primary-500 dark:text-slate-300 dark:hover:text-primary-400">
              About
            </Link>

            {user && (
              <Link to={getDashboardPath()} className="text-sm font-medium text-slate-600 hover:text-primary-500 dark:text-slate-300 dark:hover:text-primary-400">
                Dashboard
              </Link>
            )}
          </div>

          {/* Actions & Profile */}
          <div className="flex items-center gap-2 max-[359px]:gap-1 lg:gap-4">
            {user && !portalTest && !user.mustChangePassword && (
              <NotificationBell key={[user.id || user._id, user.role, user.isMainAdmin].join(':')} user={user} onOpen={() => {
                setDropdownOpen(false);
                setMobileMenuOpen(false);
              }} />
            )}
            <ThemeToggle />

            {user ? (
              <div className="hidden md:flex items-center gap-2 lg:gap-4">
                {/* Gamification Items for Students */}
                {user.role === 'student' && (
                  <div className="flex items-center gap-3">
                    {/* Streak Info */}
                    <Link to="/streak" className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-950/30 border border-amber-200/50 dark:border-amber-900/30 text-amber-600 dark:text-amber-400" title="NAVTA Test streak">
                      <Flame className="w-4 h-4 fill-amber-500 stroke-amber-500" />
                      <span className="text-xs font-semibold">{streak?.currentStreak ?? 0} Days</span>
                    </Link>

                    {/* Coins Info */}
                    <Link to="/rewards" className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-200/50 dark:border-yellow-900/30 text-yellow-600 dark:text-yellow-400" title="Navta Coins balance">
                      <Coins className="w-4 h-4 text-yellow-500" />
                      <span className="text-xs font-semibold">{profile?.coins ?? 0}</span>
                    </Link>
                  </div>
                )}

                {/* Profile Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setDropdownOpen(!dropdownOpen)}
                    className="flex items-center gap-2 p-1 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors duration-200 focus:outline-none"
                  >
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-500 text-white font-semibold text-sm">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                  </button>

                  {dropdownOpen && (
                    <div className="absolute right-0 mt-2 w-48 rounded-2xl border border-slate-100 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-900 text-slate-700 dark:text-slate-300">
                      <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                        <p className="text-xs font-semibold truncate text-slate-900 dark:text-white">{user.name}</p>
                        <p className="text-[10px] text-slate-400 truncate capitalize">{user.role}</p>
                      </div>
                      <Link
                        to={user.role==='parent'?'/guardian':'/profile'}
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-150"
                      >
                        <User className="w-4 h-4 text-slate-400" />
                        {user.role==='parent'?'Linked students':'My Profile'}
                      </Link>
                      <Link
                        to={user.role==='parent'?'/guardian/settings':'/settings'}
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-150"
                      >
                        <Settings className="w-4 h-4 text-slate-400" />
                        Settings
                      </Link>
                      <Link
                        to={getDashboardPath()}
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors duration-150"
                      >
                        <LayoutDashboard className="w-4 h-4 text-slate-400" />
                        Dashboard
                      </Link>
                      <button
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 transition-colors duration-150 text-left"
                      >
                        <LogOut className="w-4 h-4" />
                        Log Out
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="hidden md:flex items-center gap-2">
                <Link to="/login" className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
                  Log in
                </Link>
                <Link to="/signup" className="rounded-xl bg-primary-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-primary-500 transition-colors duration-150">
                  Sign up
                </Link>
              </div>
            )}
            <button
              aria-label={mobileMenuOpen?'Close navigation menu':'Open navigation menu'} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu Drawer */}
      {mobileMenuOpen && (
        <div id="mobile-navigation" className="navta-scroll-area md:hidden max-h-[calc(100vh-4rem)] overflow-y-auto border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-950 p-4 space-y-3">
          <Link
            to="/"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-xl text-base font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
          >
            Home
          </Link>
          <Link
            to="/about"
            onClick={() => setMobileMenuOpen(false)}
            className="block px-3 py-2 rounded-xl text-base font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
          >
            About
          </Link>

          {user ? (
            <>
              {user.role === 'student' && (
                <div className="flex gap-4 px-3 py-2">
                  <Link
                    to="/streak"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-1 text-amber-600"
                    title="NAVTA Test streak"
                  >
                    <Flame className="w-4 h-4 fill-amber-500 stroke-amber-500" />
                    <span className="text-xs font-semibold">{streak?.currentStreak ?? 0} Days</span>
                  </Link>

                  <Link
                    to="/rewards"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-1 text-yellow-600"
                    title="Navta Coins balance"
                  >
                    <Coins className="w-4 h-4 text-yellow-500" />
                    <span className="text-xs font-semibold">{profile?.coins ?? 0} Coins</span>
                  </Link>
                </div>
              )}
              <Link
                to={getDashboardPath()}
                onClick={() => setMobileMenuOpen(false)}
                className="block px-3 py-2 rounded-xl text-base font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
              >
                Dashboard
              </Link>
              <Link
                to={user.role==='parent'?'/guardian':'/profile'}
                onClick={() => setMobileMenuOpen(false)}
                className="block px-3 py-2 rounded-xl text-base font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
              >
                {user.role==='parent'?'Linked students':'My Profile'}
              </Link>
              <Link
                to={user.role==='parent'?'/guardian/settings':'/settings'}
                onClick={() => setMobileMenuOpen(false)}
                className="block px-3 py-2 rounded-xl text-base font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900"
              >
                Settings
              </Link>
              <button
                onClick={handleLogout}
                className="block w-full text-left px-3 py-2 rounded-xl text-base font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20"
              >
                Log Out
              </button>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Link
                to="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-primary-600 hover:bg-primary-500 rounded-xl shadow-md"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      )}
    </nav>
  );
}
