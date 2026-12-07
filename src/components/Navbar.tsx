import { Briefcase, Lock, LogIn, LogOut, Menu, Phone, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { BUSINESS_INFO } from '../data/businessData';

const PUBLIC_NAV_LINKS = [
  { label: 'Services', href: '#services' },
  { label: 'Print Studio', href: '#design-studio' },
  { label: 'Checklist', href: '#workflow' },
  { label: 'Reviews', href: '#reviews' },
  { label: 'Contact', href: '#contact' },
];

const CUSTOMER_NAV_LINKS = [
  { label: 'Services', href: '#services' },
  { label: 'Print Studio', href: '#design-studio' },
  { label: 'My Portal', href: '#customer-portal' },
  { label: 'Reviews', href: '#reviews' },
  { label: 'Contact', href: '#contact' },
];

const ADMIN_NAV_LINKS = [
  { label: 'Services', href: '#services' },
  { label: 'Billing', href: '#billing' },
  { label: 'Staff & Pay', href: '#staff-payroll' },
  { label: 'Stocks', href: '#stocks' },
  { label: 'Nalavariyam', href: '#nalavariyam-register' },
];

const STAFF_NAV_LINKS = [
  { label: 'Attendance', href: '#staff-workspace' },
  { label: 'Pay Slips', href: '#staff-payslips' },
  { label: 'Services', href: '#services' },
];

export function dispatchWorkspaceFocus(href: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('am-workspace-focus', { detail: href }));
}

export function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeHref, setActiveHref] = useState<string>('');
  const [scrolled, setScrolled] = useState(false);
  const { isShopOwner, isAdmin, isStaff, isCustomer, openLoginModal, signOutAccount } =
    useShopAuth();

  const navLinks = useMemo(
    () =>
      isAdmin
        ? ADMIN_NAV_LINKS
        : isStaff
          ? STAFF_NAV_LINKS
          : isCustomer
            ? CUSTOMER_NAV_LINKS
            : PUBLIC_NAV_LINKS,
    [isAdmin, isStaff, isCustomer]
  );

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 12);
      const scrollY = window.scrollY + 130;
      let current = '';
      for (const link of navLinks) {
        const el = document.querySelector(link.href);
        if (el instanceof HTMLElement && el.offsetHeight > 0 && el.offsetTop <= scrollY) {
          current = link.href;
        }
      }
      setActiveHref(current);
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [navLinks]);

  const handleLinkClick = (href: string) => {
    dispatchWorkspaceFocus(href);
    setActiveHref(href);
    setMobileMenuOpen(false);
  };

  return (
    <header
      className={`glass-nav sticky top-0 z-40 transition-shadow duration-300 print:hidden ${
        scrolled
          ? 'border-b border-indigo-200/70 shadow-[0_10px_36px_-12px_rgba(79,70,229,0.2)]'
          : 'border-b border-indigo-200/45'
      }`}
    >
      <div
        aria-hidden="true"
        className="animate-gradient-flow h-[2.5px] w-full bg-gradient-to-r from-violet-600 via-blue-600 via-cyan-500 via-pink-500 to-orange-500"
      />
      <div className="mx-auto flex h-16 w-full max-w-[1920px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10 xl:px-12 2xl:px-16">
        {/* Zone 1 (Left): Mobile Menu Toggle + Brand Wordmark */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-indigo-200/80 bg-white/85 text-slate-700 shadow-2xs transition-colors hover:bg-indigo-50 hover:text-indigo-700 lg:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          <a
            href="#home"
            className="font-display group inline-flex items-center gap-2.5 text-base sm:text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-blue-600 to-pink-500 text-xs font-extrabold text-white shadow-md shadow-indigo-500/25 ring-1 ring-white/40 transition-transform duration-200 group-hover:scale-105">
              AM
            </span>
            <span className="flex flex-col leading-none">
              <span className="bg-gradient-to-r from-slate-950 via-indigo-950 to-violet-900 bg-clip-text text-transparent">
                AM Designs
              </span>
              <span className="hidden sm:block text-[10px] font-semibold tracking-wide text-slate-500">
                Punalvasal · Thanjavur
              </span>
            </span>
          </a>
        </div>

        {/* Zone 2 (Center): Frosted Pill Navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 rounded-2xl border border-indigo-200/60 bg-white/65 p-1 shadow-2xs backdrop-blur-md"
        >
          {navLinks.map((link) => {
            const isActive = activeHref === link.href;
            return (
              <a
                key={link.href}
                href={link.href}
                onClick={() => handleLinkClick(link.href)}
                className={`relative rounded-xl px-3.5 py-1.5 text-xs xl:text-sm font-semibold transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700 ${
                  isActive
                    ? 'bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-600 text-white shadow-sm shadow-indigo-500/25'
                    : 'text-slate-700 hover:bg-indigo-50/80 hover:text-violet-800'
                }`}
              >
                {link.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3 (Right): Compact Portal Switch/Login + Call CTA */}
        <div className="flex items-center gap-2 shrink-0">
          {isShopOwner ? (
            <>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => openLoginModal(isAdmin ? 'staff' : 'shop')}
                title="Switch between Shop, Staff, and Admin portals"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-white/90 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:border-violet-300 hover:bg-indigo-50/80 whitespace-nowrap shrink-0"
              >
                {isStaff ? (
                  <Lock className="h-3.5 w-3.5 shrink-0 text-violet-700" aria-hidden="true" />
                ) : (
                  <Briefcase className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {isStaff ? 'Admin Portal' : 'Switch Portal'}
                </span>
              </motion.button>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => void signOutAccount()}
                title={isAdmin ? 'Lock Admin Portal' : 'Sign Out of Staff Portal'}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap shrink-0 ${
                  isStaff
                    ? 'border-cyan-300 bg-cyan-50/90 text-cyan-900 hover:bg-cyan-100'
                    : 'border-orange-300 bg-orange-50/90 text-orange-950 hover:bg-orange-100'
                }`}
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {isStaff ? 'Exit Staff' : 'Lock Admin'}
                </span>
              </motion.button>
            </>
          ) : isCustomer ? (
            <>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => openLoginModal('staff')}
                title="Switch to Staff or Admin Portal"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-200/80 bg-white/90 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-indigo-50/80 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-violet-700" aria-hidden="true" />
                <span className="hidden sm:inline">Switch Portal</span>
              </motion.button>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white/90 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Sign Out</span>
              </motion.button>
            </>
          ) : (
            <>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => openLoginModal('login')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-violet-200/90 bg-violet-50/85 px-3 py-1.5 text-xs sm:text-sm font-semibold text-violet-800 shadow-2xs transition-colors hover:bg-violet-100/85 whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Login</span>
              </motion.button>
              <motion.button
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.97 }}
                type="button"
                onClick={() => openLoginModal('shop')}
                title="Admin Portal Login"
                className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:border-pink-300 hover:bg-pink-50/60 whitespace-nowrap shrink-0"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-pink-600" aria-hidden="true" />
                <span>Admin</span>
              </motion.button>
            </>
          )}

          <motion.a
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            href={BUSINESS_INFO.phones[0].telHref}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-pink-600 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition-all duration-200 hover:shadow-lg hover:shadow-pink-500/30 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
          >
            <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Call Now</span>
          </motion.a>
        </div>
      </div>

      {/* Animated mobile/tablet navigation drawer */}
      <AnimatePresence initial={false}>
        {mobileMenuOpen && (
          <motion.nav
            id="mobile-nav-drawer"
            aria-label="Mobile navigation"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-indigo-100 bg-white/95 backdrop-blur-xl lg:hidden"
          >
            <div className="flex flex-col gap-1 px-4 py-3">
              {navLinks.map((link) => {
                const isActive = activeHref === link.href;
                return (
                  <a
                    key={link.href}
                    href={link.href}
                    onClick={() => handleLinkClick(link.href)}
                    className={`flex min-h-[44px] items-center justify-between rounded-xl px-3.5 text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-violet-50 hover:text-violet-800'
                    }`}
                  >
                    <span>{link.label}</span>
                  </a>
                );
              })}
              {!isShopOwner && !isCustomer && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openLoginModal('shop');
                  }}
                  className="mt-1 flex min-h-[44px] items-center gap-2 rounded-xl border border-pink-200 bg-pink-50/70 px-3.5 text-left text-sm font-semibold text-pink-800 transition-colors hover:bg-pink-100/70"
                >
                  <Lock className="h-4 w-4 text-pink-600" aria-hidden="true" />
                  <span>Admin / Staff Portal Login</span>
                </button>
              )}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
