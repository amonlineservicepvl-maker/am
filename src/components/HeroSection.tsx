import {
  ArrowDown,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  Phone,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { BUSINESS_INFO, getWhatsAppUrl, SERVICE_CATEGORIES } from '../data/businessData';
import { InteractiveBackground } from './InteractiveBackground';
import { PortalLoginCard } from './LoginGatewayPage';
import { AnimatedCounter, TiltCard } from './MotionPrimitives';
import { dispatchWorkspaceFocus } from './Navbar';

const HERO_EASE = [0.16, 1, 0.3, 1] as const;

const TOTAL_SERVICE_ITEMS = SERVICE_CATEGORIES.reduce(
  (sum, cat) => sum + cat.items.length,
  0
);

export function HeroSection() {
  const [imgFailed, setImgFailed] = useState(false);
  const {
    isAuthenticated,
    isAdmin,
    isStaff,
    isCustomer,
    shopAdminUsername,
    shopStaffFullName,
    mobileCustomer,
    customerProfile,
    user,
    openLoginModal,
    signOutAccount,
  } = useShopAuth();

  const activeAccountName = isAdmin
    ? shopAdminUsername || 'Shop Admin'
    : isStaff
      ? shopStaffFullName || shopAdminUsername || 'Counter Staff'
      : customerProfile?.name ||
        mobileCustomer?.name ||
        user?.displayName ||
        'Registered Member';

  const activeRoleTitle = isAdmin
    ? 'Admin Portal Active'
    : isStaff
      ? 'Staff Portal Active'
      : 'Customer Portal Active';

  const activePortalHref = isAdmin
    ? '#staff-payroll'
    : isStaff
      ? '#staff-workspace'
      : '#customer-portal';

  const activePortalButtonLabel = isAdmin
    ? 'Open Admin & Payroll'
    : isStaff
      ? 'Open Attendance & Payslip'
      : 'Open My Portal & Requests';

  return (
    <section
      id="home"
      className="bg-mesh-aurora relative overflow-hidden border-b border-indigo-200/70 bg-[#F7F8FF] pt-6 pb-12 sm:pt-8 sm:pb-14 lg:py-10 print:hidden"
    >
      {/* Interactive multi-layer constellation, cursor aurora, click ripples, grid beams & orbital geometry */}
      <InteractiveBackground variant="hero" />

      <div className="relative z-10 mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12 xl:gap-14">
          {/* Left Narrative + Real Punalvasal Studio Showcase */}
          <div className="flex flex-col lg:col-span-6">
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, ease: HERO_EASE }}
              className="text-xs font-bold tracking-wide"
            >
              <span className="text-violet-700">Punalvasal, Thanjavur</span>
              <span aria-hidden="true" className="mx-2 text-indigo-300">
                ·
              </span>
              <span className="text-cyan-700">Tamil Nadu</span>
              <span aria-hidden="true" className="mx-2 text-indigo-300">
                ·
              </span>
              <span className="text-pink-700">e-Sevai &amp; Design Studio</span>
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.52, delay: 0.06, ease: HERO_EASE }}
              style={{ fontSize: 'clamp(2.1rem, 4.1vw, 3.35rem)' }}
              className="font-display mt-3 font-extrabold leading-[1.05] tracking-tight text-slate-950 [text-wrap:balance]"
            >
              <span className="animate-gradient-flow bg-gradient-to-r from-violet-700 via-blue-600 via-cyan-600 to-pink-600 bg-clip-text text-transparent">
                AM Designs
              </span>{' '}
              &amp; Online Service Centre
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.12, ease: HERO_EASE }}
              className="mt-4 max-w-xl text-sm sm:text-base leading-relaxed text-slate-700"
            >
              Complete Tamil Nadu online government services, banking, land records,
              career applications, and custom printing under one roof. Browse all 17
              service counters below or sign in to submit requests, track staff
              attendance, and generate bills.
            </motion.p>

            {/* Primary Storefront CTAs */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.18, ease: HERO_EASE }}
              className="mt-6 flex flex-wrap items-center gap-3"
            >
              <motion.a
                whileHover={{ y: -2, scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                href="#services"
                className="group inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition-shadow duration-200 hover:shadow-xl hover:shadow-blue-500/30 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-700"
              >
                <span>Explore {TOTAL_SERVICE_ITEMS}+ Services</span>
                <ArrowDown
                  className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-y-0.5"
                  aria-hidden="true"
                />
              </motion.a>

              <motion.a
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                href={BUSINESS_INFO.phones[0].telHref}
                className="glass-surface inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-indigo-200/80 px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-xs transition-colors duration-200 hover:border-violet-300 hover:bg-white whitespace-nowrap shrink-0"
              >
                <Phone className="h-4 w-4 text-violet-700 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">Call {BUSINESS_INFO.phones[0].display}</span>
              </motion.a>

              <motion.a
                whileHover={{ y: -2, scale: 1.015 }}
                whileTap={{ scale: 0.98 }}
                href={getWhatsAppUrl(
                  'Hello AM Designs & Online Service Centre, I would like to enquire about a service.',
                  1
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 transition-shadow duration-200 hover:shadow-lg hover:shadow-cyan-500/25 whitespace-nowrap shrink-0"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">WhatsApp {BUSINESS_INFO.phones[1].display}</span>
              </motion.a>
            </motion.div>

            {/* Real Punalvasal Shop Front Photograph in 3D Tilt Apple-Glass Frame */}
            <TiltCard
              maxTilt={3.5}
              sheenColor="rgba(165, 180, 252, 0.25)"
              className="glass-apple mt-7 overflow-hidden rounded-3xl border border-white/85 p-2 ring-1 ring-indigo-200/70"
            >
              <div className="relative h-56 overflow-hidden rounded-2xl bg-slate-100 sm:h-64 lg:h-72 xl:h-80">
                {!imgFailed ? (
                  <>
                    <img
                      src="/assets/aistudio/am_designs_shop_front_enhanced.jpg"
                      alt="AM Designs and Online Service Centre shop front counter at Punalvasal, Thanjavur"
                      referrerPolicy="no-referrer"
                      onError={() => setImgFailed(true)}
                      className="h-full w-full object-cover object-center contrast-[1.04] saturate-[1.06] transition-transform duration-700 hover:scale-[1.03]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent"
                    />
                    <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 px-4 py-3.5 text-white">
                      <div>
                        <p className="font-display text-sm font-bold tracking-tight">
                          AM Designs &amp; Online Service Centre
                        </p>
                        <p className="text-[11px] font-medium text-slate-200">
                          Main Counter · Punalvasal, Thanjavur · Mon–Sat 9 AM – 8:30 PM
                        </p>
                      </div>
                      <a
                        href="#design-studio"
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/30 bg-white/15 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/25 whitespace-nowrap"
                      >
                        <span>Print Studio</span>
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-violet-50 via-white to-cyan-50 p-6 text-center">
                    <Sparkles className="h-8 w-8 text-violet-700" aria-hidden="true" />
                    <p className="font-display mt-2 text-base font-bold text-slate-900">
                      AM Designs &amp; Online Service Centre
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Punalvasal, Thanjavur · Digital &amp; Print Studio
                    </p>
                  </div>
                )}
              </div>
            </TiltCard>
          </div>

          {/* Right Top Column: Full Colorful Login / Sign Up / Staff / Admin Card when signed out,
              or Active Session Workspace Switcher when signed in */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.14, ease: HERO_EASE }}
            className="lg:col-span-6"
          >
            {!isAuthenticated ? (
              <PortalLoginCard />
            ) : (
              <div
                id="portal-login"
                className="glass-apple relative overflow-hidden rounded-3xl border border-white/85 ring-1 ring-indigo-200/75"
              >
                <div
                  className="animate-gradient-flow h-1.5 w-full bg-gradient-to-r from-violet-600 via-blue-600 via-cyan-500 to-pink-500"
                  aria-hidden="true"
                />
                <div className="p-6 sm:p-8">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 text-white shadow-md shadow-indigo-500/25">
                        {isAdmin ? (
                          <Lock className="h-6 w-6" aria-hidden="true" />
                        ) : isStaff ? (
                          <Briefcase className="h-6 w-6" aria-hidden="true" />
                        ) : (
                          <UserCheck className="h-6 w-6" aria-hidden="true" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-bold tracking-wide text-violet-700">
                          {activeRoleTitle}
                        </p>
                        <h2 className="font-display text-xl font-bold tracking-tight text-slate-950 sm:text-2xl">
                          Welcome, {activeAccountName}
                        </h2>
                      </div>
                    </div>

                    <CheckCircle2
                      className="h-6 w-6 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                  </div>

                  <p className="mt-4 text-sm leading-relaxed text-slate-600">
                    {isAdmin
                      ? 'Full Admin control unlocked: manage Staff IDs, monthly salaries, attendance logs, customer bills, stocks, and Nalavariyam records below.'
                      : isStaff
                        ? 'Staff workspace unlocked: mark daily attendance, view or print your monthly salary slip, and access all shop online service counters.'
                        : 'Your customer portal is active. Browse all 17 service counters below and send service requests directly to our Punalvasal desk.'}
                  </p>

                  <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <a
                      href={activePortalHref}
                      onClick={() => dispatchWorkspaceFocus(activePortalHref)}
                      className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/20 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md whitespace-nowrap"
                    >
                      <span>{activePortalButtonLabel}</span>
                      <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </a>

                    {isAdmin ? (
                      <a
                        href="#billing"
                        onClick={() => dispatchWorkspaceFocus('#billing')}
                        className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-pink-200 bg-gradient-to-r from-pink-50 to-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-950 transition-colors hover:from-pink-100 hover:to-violet-100 whitespace-nowrap"
                      >
                        <span>Counter Billing &amp; Print</span>
                        <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </a>
                    ) : (
                      <a
                        href="#services"
                        className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-indigo-50/70 whitespace-nowrap"
                      >
                        <span>Browse {TOTAL_SERVICE_ITEMS}+ Services</span>
                        <ArrowDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-200/80 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openLoginModal(isAdmin ? 'staff' : isCustomer ? 'staff' : 'shop')
                        }
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Lock className="h-3.5 w-3.5 text-violet-700" aria-hidden="true" />
                        <span>Switch Account / Portal</span>
                      </button>

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            dispatchWorkspaceFocus('#staff-payroll');
                            window.setTimeout(() => {
                              window.dispatchEvent(new CustomEvent('am-open-admin-change-password'));
                            }, 120);
                          }}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50/80 px-3.5 py-2 text-xs font-semibold text-rose-900 transition-colors hover:bg-rose-100 whitespace-nowrap"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-rose-700" aria-hidden="true" />
                          <span>Change Password</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void signOutAccount()}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100 whitespace-nowrap"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </div>

        {/* Clean 4-Column Apple-Glass Studio Metrics Strip with Animated Counters */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.26, ease: HERO_EASE }}
          className="glass-apple mt-10 grid grid-cols-2 overflow-hidden rounded-2xl border border-white/85 ring-1 ring-indigo-200/65 lg:grid-cols-4"
        >
          <div className="px-4 py-4 sm:px-6">
            <p className="font-display bg-gradient-to-r from-violet-700 to-indigo-600 bg-clip-text text-xl font-extrabold tracking-tight text-transparent sm:text-2xl">
              <AnimatedCounter value={SERVICE_CATEGORIES.length} />
            </p>
            <p className="mt-0.5 text-xs font-bold text-slate-900">Service Counters</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              e-Sevai, PAN, Aadhaar, Banking &amp; Print
            </p>
          </div>

          <div className="border-l border-indigo-100/80 px-4 py-4 sm:px-6">
            <p className="font-display bg-gradient-to-r from-blue-700 to-cyan-600 bg-clip-text text-xl font-extrabold tracking-tight text-transparent sm:text-2xl">
              <AnimatedCounter value={TOTAL_SERVICE_ITEMS} suffix="+" />
            </p>
            <p className="mt-0.5 text-xs font-bold text-slate-900">Online &amp; Studio Tasks</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              Every application handled end-to-end
            </p>
          </div>

          <div className="border-t border-indigo-100/80 px-4 py-4 sm:px-6 lg:border-t-0 lg:border-l">
            <p className="font-display bg-gradient-to-r from-pink-600 to-purple-600 bg-clip-text text-xl font-extrabold tracking-tight text-transparent sm:text-2xl">
              Same-Day
            </p>
            <p className="mt-0.5 text-xs font-bold text-slate-900">Print &amp; Bill Desk</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              PVC cards, Xerox, flex &amp; instant receipts
            </p>
          </div>

          <div className="border-t border-l border-indigo-100/80 px-4 py-4 sm:px-6 lg:border-t-0">
            <p className="font-display bg-gradient-to-r from-cyan-700 to-blue-700 bg-clip-text text-xl font-extrabold tracking-tight text-transparent sm:text-2xl">
              Mon–Sat
            </p>
            <p className="mt-0.5 text-xs font-bold text-slate-900">9:00 AM – 8:30 PM</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              Direct counter help in Punalvasal
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
