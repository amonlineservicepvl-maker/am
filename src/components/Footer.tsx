import {
  ArrowUpRight,
  Instagram,
  Lock,
  LogOut,
  MapPin,
  Megaphone,
  MessageCircle,
  Phone,
  UserPlus,
} from 'lucide-react';
import { useShopAuth } from '../context/ShopAuthContext';
import { BUSINESS_INFO, getWhatsAppUrl } from '../data/businessData';
import { dispatchWorkspaceFocus } from './Navbar';

export function Footer() {
  const year = new Date().getFullYear();
  const {
    user,
    isShopOwner,
    isCustomer,
    authError,
    openLoginModal,
    signOutAccount,
  } = useShopAuth();

  return (
    <footer className="relative overflow-hidden border-t border-slate-800 bg-slate-950 text-slate-300 print:hidden">
      <div
        className="h-1.5 w-full bg-gradient-to-r from-violet-600 via-blue-500 via-cyan-400 via-pink-500 to-orange-500 animate-gradient-flow"
        aria-hidden="true"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/4 h-72 w-72 rounded-full bg-violet-600/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 right-1/5 h-72 w-72 rounded-full bg-cyan-500/10 blur-3xl"
      />

      <div className="relative mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-10 xl:px-12 2xl:px-16">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <div className="md:col-span-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 font-display text-sm font-extrabold text-white shadow-md shadow-violet-600/30">
                AM
              </div>
              <p className="font-display text-lg font-extrabold tracking-tight text-white">
                {BUSINESS_INFO.name}
              </p>
            </div>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-400">
              Online government &amp; utility services, PAN, Aadhaar, Ration &amp;
              Passport help, wedding invitations, and studio printing.
            </p>
            <p className="mt-4 flex items-center gap-2 text-sm text-slate-200">
              <MapPin className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
              <span>{BUSINESS_INFO.location}</span>
            </p>
          </div>

          <div className="md:col-span-3">
            <h2 className="text-xs font-bold tracking-wide uppercase text-slate-400">
              Navigation
            </h2>
            <ul className="mt-3.5 space-y-2.5 text-sm">
              <li>
                <a href="#home" className="transition-colors hover:text-cyan-300">
                  Home
                </a>
              </li>
              <li>
                <a href="#services" className="transition-colors hover:text-cyan-300">
                  All Services
                </a>
              </li>
              {isCustomer && (
                <li>
                  <a href="#customer-portal" className="transition-colors hover:text-cyan-300">
                    My Customer Portal
                  </a>
                </li>
              )}
              {isShopOwner && (
                <>
                  <li>
                    <a
                      href="#billing"
                      onClick={() => dispatchWorkspaceFocus('#billing')}
                      className="transition-colors hover:text-cyan-300"
                    >
                      Billing &amp; Credits
                    </a>
                  </li>
                  <li>
                    <a
                      href="#stocks"
                      onClick={() => dispatchWorkspaceFocus('#stocks')}
                      className="transition-colors hover:text-cyan-300"
                    >
                      Stocks &amp; Assets
                    </a>
                  </li>
                  <li>
                    <a
                      href="#nalavariyam-register"
                      onClick={() => dispatchWorkspaceFocus('#nalavariyam-register')}
                      className="transition-colors hover:text-cyan-300"
                    >
                      Nalavariyam Register
                    </a>
                  </li>
                </>
              )}
              <li>
                <a href="#reviews" className="transition-colors hover:text-cyan-300">
                  Reviews &amp; Rating
                </a>
              </li>
              <li>
                <a href="#contact" className="transition-colors hover:text-cyan-300">
                  Contact
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4">
            <h2 className="text-xs font-bold tracking-wide uppercase text-slate-400">
              Call, WhatsApp &amp; Channels
            </h2>
            <div className="mt-3.5 space-y-3 text-sm">
              {BUSINESS_INFO.phones.map((phone, index) => (
                <div key={phone.raw} className="flex flex-wrap items-center gap-3">
                  <a
                    href={phone.telHref}
                    className="inline-flex items-center gap-2 font-bold tabular-nums text-white transition-colors hover:text-cyan-300"
                  >
                    <Phone className="h-4 w-4 text-blue-400" aria-hidden="true" />
                    <span>{phone.display}</span>
                  </a>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <a
                    href={getWhatsAppUrl(undefined, index as 0 | 1)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                </div>
              ))}

              <div className="space-y-2.5 border-t border-slate-800/80 pt-3.5">
                <a
                  href={BUSINESS_INFO.whatsappChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
                >
                  <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Join WhatsApp Community Channel</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
                <a
                  href={BUSINESS_INFO.instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-xs font-semibold text-pink-400 transition-colors hover:text-pink-300"
                >
                  <Instagram className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Instagram: {BUSINESS_INFO.instagramHandle}</span>
                  <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>

        {authError && (
          <div
            role="alert"
            className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-700/70 bg-amber-950/60 px-4 py-2.5 text-xs text-amber-200"
          >
            <span>{authError}</span>
            {user && (
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="font-semibold text-white underline hover:text-amber-200"
              >
                Sign out
              </button>
            )}
          </div>
        )}

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-slate-800/90 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
          <p>
            © {year} {BUSINESS_INFO.name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="mr-2">Serving Punalvasal &amp; Thanjavur, Tamil Nadu</span>
            {isShopOwner ? (
              <button
                type="button"
                onClick={() => void signOutAccount()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-700 bg-white/5 px-3 py-1 text-xs font-semibold text-amber-300 backdrop-blur-sm transition-colors hover:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lock Shop Counter</span>
              </button>
            ) : isCustomer ? (
              <>
                <button
                  type="button"
                  onClick={() => void signOutAccount()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-700 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200 backdrop-blur-sm transition-colors hover:bg-white/10"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out Customer</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLoginModal('shop')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-800 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 backdrop-blur-sm transition-colors hover:border-slate-600 hover:text-white"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Admin Portal</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openLoginModal('login')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-cyan-300 backdrop-blur-sm transition-colors hover:bg-blue-500/20 hover:text-white"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Up / Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => openLoginModal('shop')}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-800 bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 backdrop-blur-sm transition-colors hover:border-slate-600 hover:text-white"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Admin Portal</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
