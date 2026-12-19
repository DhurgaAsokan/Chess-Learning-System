import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { logoutUser } from '../lib/firebase';

export function KnightMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M18.2 20H5.8c-.4 0-.8.3-.8.8s.3.8.8.8h12.4c.4 0 .8-.3.8-.8s-.4-.8-.8-.8Zm-1.5-2.2H7.3l.7-3.4c.2-1 1-1.8 2-2.1 1.6-.5 2.4-1.4 2.4-2.4 0-.3-.1-.5-.3-.6-.2-.1-.5 0-.8.2-.8.7-1.9 1.1-3.1 1-.9-.1-1.6-.6-1.9-1.4-.3-.8 0-1.7.7-2.4l3.5-3.3.3-1.4c.1-.3.4-.5.7-.3l1.6.9c2.8 1.5 4.6 4.4 4.6 7.6v7.6Z" />
    </svg>
  );
}

export function Navbar() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { label: 'Home', to: '/' },
    { label: 'Workspace', to: '/workspace' },
    { label: 'Play', to: '/play' },
    { label: 'AI Tutor', to: '/tutor' },
    { label: 'Performance', to: '/performance' },
    { label: 'Library', to: '/dashboard' },
  ];

  const handleLogout = async () => {
    await logoutUser();
    setMobileOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 bg-[#FFFFFF]/95 backdrop-blur-md border-b border-[#E2E8F0]">
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-[#0B2545] font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0"
        >
          <span className="w-9 h-9 rounded-lg bg-[#0B2545] border border-[#D4AF37] text-[#D4AF37] flex items-center justify-center shadow-sm">
            <KnightMark className="w-4 h-4" />
          </span>
          <span>
            KnightMind <span className="text-[#1E40AF]">AI</span>
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-1.5 text-sm font-medium">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `whitespace-nowrap shrink-0 px-3.5 py-1.5 rounded-lg transition-colors ${
                  isActive
                    ? 'bg-[#0B2545] text-[#FFFFFF] font-semibold border-b-2 border-[#D4AF37]'
                    : 'text-[#334155] hover:text-[#0B2545] hover:bg-[#EFF6FF]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-3 shrink-0">
          {user ? (
            <div className="flex items-center gap-3">
              <Link
                to="/dashboard"
                className="text-xs font-semibold text-[#133C73] hover:text-[#0B2545] transition-colors whitespace-nowrap max-w-[140px] truncate"
              >
                {profile?.displayName || user.displayName || 'Account'}
              </Link>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-4 py-2 text-xs font-bold text-white bg-[#0B2545] rounded-lg hover:bg-[#133C73] transition-colors whitespace-nowrap shrink-0"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="px-4 py-2 text-xs font-bold text-[#FFFFFF] bg-[#0B2545] border border-[#0B2545] rounded-lg hover:bg-[#133C73] transition-colors whitespace-nowrap shrink-0 shadow-sm"
            >
              Login / Register
            </Link>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#0B2545] hover:bg-[#EFF6FF]"
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-[#E2E8F0] bg-[#FFFFFF] px-4 py-4 space-y-1.5 shadow-xl">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `block px-3.5 py-3 rounded-lg text-sm font-medium ${
                  isActive
                    ? 'bg-[#0B2545] text-[#FFFFFF] font-semibold'
                    : 'text-[#334155] hover:bg-[#EFF6FF] hover:text-[#0B2545]'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
          <div className="pt-2 border-t border-[#E2E8F0]">
            {user ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full px-4 py-3 text-sm font-bold text-[#FFFFFF] bg-[#0B2545] rounded-lg"
              >
                Sign Out ({profile?.displayName || 'Account'})
              </button>
            ) : (
              <Link
                to="/login"
                onClick={() => setMobileOpen(false)}
                className="block w-full text-center px-4 py-3 text-sm font-bold text-[#FFFFFF] bg-[#0B2545] rounded-lg"
              >
                Login / Register
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
