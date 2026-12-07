/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminStaffPayrollSection } from './components/AdminStaffPayrollSection';
import { ContactSection } from './components/ContactSection';
import { CustomerPortalSection } from './components/CustomerPortalSection';
import { DesignStudioSection } from './components/DesignStudioSection';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingWhatsApp } from './components/FloatingWhatsApp';
import { Footer } from './components/Footer';
import { HeroSection } from './components/HeroSection';
import { InteractiveBackground } from './components/InteractiveBackground';
import { LoginModal } from './components/LoginModal';
import { Navbar } from './components/Navbar';
import {
  OnlineBillingPaymentsSection,
  type BillLineItem,
} from './components/OnlineBillingPaymentsSection';
import { ReviewsSection } from './components/ReviewsSection';
import { ServicesSection } from './components/ServicesSection';
import { ServiceWorkflowSection } from './components/ServiceWorkflowSection';
import { StaffAttendancePayslipSection } from './components/StaffAttendancePayslipSection';
import { StocksAssetsSection } from './components/StocksAssetsSection';
import { NalavariyamTrackerSection } from './components/NalavariyamTrackerSection';
import { WorkspaceDock, type WorkspaceTabId } from './components/WorkspaceDock';
import { ShopAuthProvider, useShopAuth } from './context/ShopAuthContext';
import { ALL_BILLABLE_SERVICES } from './data/businessData';

const WORKSPACE_HASH_MAP: Record<string, WorkspaceTabId> = {
  '#staff-workspace': 'staff-workspace',
  '#staff-attendance-sheet': 'staff-workspace',
  '#staff-payslips': 'staff-payslips',
  '#services': 'services',
  '#billing': 'billing',
  '#staff-payroll': 'staff-payroll',
  '#stocks': 'stocks',
  '#nalavariyam-register': 'nalavariyam-register',
};

function AppContent() {
  const {
    authReady,
    isAdmin,
    isStaff,
    isShopOwner,
    isPasswordShopOwner,
    isCustomer,
    shopStaffFullName,
    shopAdminUsername,
    user,
    loginWelcome,
    dismissLoginWelcome,
  } = useShopAuth();
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTabId>('billing');
  const billSectionRef = useRef<HTMLElement | null>(null);
  const portalSectionRef = useRef<HTMLElement | null>(null);
  const [requestedService, setRequestedService] = useState(
    ALL_BILLABLE_SERVICES[0].items[0]
  );

  const [billItems, setBillItems] = useState<BillLineItem[]>([
    {
      id: 'initial-1',
      name: 'TNEB Electricity Bill Payment',
      qty: 1,
      rate: '',
    },
  ]);

  const isAdminSessionActive = (authReady || isPasswordShopOwner) && isAdmin;

  // Keep Admin strictly on one of the 5 dedicated single-page views (never 'all')
  useEffect(() => {
    if (isAdminSessionActive) {
      setWorkspaceTab((prev) =>
        prev === 'services' ||
        prev === 'billing' ||
        prev === 'staff-payroll' ||
        prev === 'stocks' ||
        prev === 'nalavariyam-register'
          ? prev
          : 'billing'
      );
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else if (isStaff) {
      setWorkspaceTab('all');
    }
  }, [isAdminSessionActive, isStaff]);

  useEffect(() => {
    const handleQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const focusWorkspaceHref = useCallback(
    (href: string) => {
      const mapped = WORKSPACE_HASH_MAP[href];
      if (!mapped) return;
      if (
        !isAdmin &&
        (mapped === 'billing' ||
          mapped === 'stocks' ||
          mapped === 'staff-payroll' ||
          mapped === 'nalavariyam-register')
      ) {
        return;
      }
      if (isAdmin) {
        setWorkspaceTab(mapped);
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      if (mapped === 'services') {
        setWorkspaceTab('all');
      } else {
        setWorkspaceTab((prev) => (prev === 'all' || prev === mapped ? prev : mapped));
      }
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          const el = document.querySelector(href);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
      });
    },
    [isAdmin]
  );

  useEffect(() => {
    const onWorkspaceFocus = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (typeof custom.detail === 'string') {
        focusWorkspaceHref(custom.detail);
      }
    };
    const onHashChange = () => {
      if (window.location.hash) {
        focusWorkspaceHref(window.location.hash);
      }
    };
    window.addEventListener('am-workspace-focus', onWorkspaceFocus);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('am-workspace-focus', onWorkspaceFocus);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [focusWorkspaceHref]);

  useEffect(() => {
    if (!loginWelcome?.visible) return;
    const timer = window.setTimeout(() => {
      dismissLoginWelcome();
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [loginWelcome?.visible, dismissLoginWelcome]);

  if (loginWelcome?.visible) {
    return (
      <div
        className="bg-mesh-aurora relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F7F8FF] px-4 py-10 text-slate-900"
      >
        <div
          aria-hidden="true"
          className="animate-orb-slow pointer-events-none absolute -top-20 -left-16 h-72 w-72 rounded-full bg-violet-500/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="animate-orb-reverse pointer-events-none absolute -right-16 -bottom-20 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl"
        />
        <div className="glass-apple relative w-full max-w-lg overflow-hidden rounded-3xl shadow-[0_24px_60px_-15px_rgba(79,70,229,0.28)] ring-1 ring-indigo-200/70">
          <div
            className="animate-gradient-flow h-2 w-full bg-gradient-to-r from-violet-600 via-blue-600 via-cyan-500 via-pink-500 to-orange-500"
            aria-hidden="true"
          />
          <div className="p-8 text-center sm:p-10">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 text-white shadow-lg shadow-indigo-500/30">
              <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
            </div>
            <p className="mt-5 text-xs font-bold tracking-wide text-violet-700">
              Login Success · {loginWelcome.roleLabel}
            </p>
            <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl [text-wrap:balance]">
              Welcome to{' '}
              <span className="bg-gradient-to-r from-violet-700 via-blue-600 via-pink-600 to-orange-500 bg-clip-text text-transparent">
                AM Design &amp; ONLINE SERVICES
              </span>
            </h1>
            <p className="mt-3 text-sm text-slate-600">
              Signed in as <strong className="text-slate-950">{loginWelcome.name}</strong>.
              Opening your services dashboard...
            </p>
            <button
              type="button"
              onClick={dismissLoginWelcome}
              className="mt-6 inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-pink-600 px-6 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-pink-500/25 whitespace-nowrap"
            >
              <span>Enter Services Now</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleAddServiceToBill = (serviceName: string) => {
    const trimmed = serviceName.trim();
    if (!trimmed) return;
    setBillItems((prev) => {
      const existing = prev.find(
        (row) => row.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        return prev.map((row) =>
          row.id === existing.id ? { ...row, qty: row.qty + 1 } : row
        );
      }
      return [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: trimmed,
          qty: 1,
          rate: '',
        },
      ];
    });
  };

  const handleAddCategoryToBill = (serviceNames: string[]) => {
    setBillItems((prev) => {
      const next = [...prev];
      for (const name of serviceNames) {
        if (!next.some((row) => row.name.toLowerCase() === name.toLowerCase())) {
          next.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            name,
            qty: 1,
            rate: '',
          });
        }
      }
      return next;
    });
    setWorkspaceTab('billing');
    if (isAdminSessionActive) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    } else {
      window.requestAnimationFrame(() => {
        if (billSectionRef.current) {
          billSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }
  };

  const handleRequestService = (serviceName: string) => {
    setRequestedService(serviceName);
    if (portalSectionRef.current) {
      portalSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      document.getElementById('contact')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }
  };

  const handleWorkspaceTabChange = (nextTab: WorkspaceTabId) => {
    if (isAdminSessionActive) {
      setWorkspaceTab(nextTab);
      window.scrollTo({ top: 0, behavior: 'auto' });
      return;
    }
    if (nextTab === 'services') {
      setWorkspaceTab('all');
      window.requestAnimationFrame(() => {
        document.getElementById('services')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
      return;
    }
    setWorkspaceTab(nextTab);
    if (nextTab !== 'all') {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          document.getElementById(nextTab)?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        });
      });
    }
  };

  const activeAdminHref =
    workspaceTab === 'services'
      ? '#services'
      : workspaceTab === 'staff-payroll'
        ? '#staff-payroll'
        : workspaceTab === 'stocks'
          ? '#stocks'
          : workspaceTab === 'nalavariyam-register'
            ? '#nalavariyam-register'
            : '#billing';

  const workspaceDisplayName =
    shopStaffFullName ||
    shopAdminUsername ||
    user?.displayName ||
    user?.email ||
    (isAdmin ? 'Admin Portal' : 'Counter Staff');

  return (
    <div className="relative min-h-screen bg-[#F7F8FF] text-slate-900">
      <InteractiveBackground variant="page" />
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <Navbar activeWorkspaceHref={isAdminSessionActive ? activeAdminHref : undefined} />

      <main className="relative z-10">
        {isAdminSessionActive ? (
          <>
            <WorkspaceDock
              activeTab={workspaceTab}
              onSelectTab={handleWorkspaceTabChange}
              isAdmin={isAdmin}
              isStaff={false}
              displayName={workspaceDisplayName}
            />
            <div className={workspaceTab === 'services' ? 'block' : 'hidden'}>
              <ServicesSection
                onAddServiceToBill={handleAddServiceToBill}
                onAddCategoryToBill={handleAddCategoryToBill}
                onRequestService={handleRequestService}
              />
            </div>
            <div className={workspaceTab === 'billing' ? 'block' : 'hidden'}>
              <OnlineBillingPaymentsSection
                billItems={billItems}
                setBillItems={setBillItems}
                billSectionRef={billSectionRef}
              />
            </div>
            <div className={workspaceTab === 'staff-payroll' ? 'block' : 'hidden'}>
              <AdminStaffPayrollSection />
            </div>
            <div className={workspaceTab === 'stocks' ? 'block' : 'hidden'}>
              <StocksAssetsSection />
            </div>
            <div className={workspaceTab === 'nalavariyam-register' ? 'block' : 'hidden'}>
              <NalavariyamTrackerSection />
            </div>
          </>
        ) : (
          <>
            {/* Top Hero with Embedded Colorful Login / Sign Up / Staff / Admin Portal */}
            <HeroSection />

            {/* All 17 Dedicated Online & Studio Counters */}
            <ServicesSection
              onAddServiceToBill={handleAddServiceToBill}
              onAddCategoryToBill={handleAddCategoryToBill}
              onRequestService={handleRequestService}
            />

            {/* Custom Print, Cards & Photo Lab Showcase */}
            <DesignStudioSection onRequestDesign={handleRequestService} />

            {/* Counter Process & Document Readiness Checklist */}
            <ServiceWorkflowSection />

            {/* Customer Portal: visible ONLY when a customer is signed in */}
            {authReady && isCustomer && (
              <CustomerPortalSection
                requestedService={requestedService}
                portalSectionRef={portalSectionRef}
              />
            )}

            {/* Private Staff Counter: visible ONLY when verified Staff is signed in */}
            {(authReady || isPasswordShopOwner) && isShopOwner && isStaff && (
              <>
                <WorkspaceDock
                  activeTab={workspaceTab}
                  onSelectTab={handleWorkspaceTabChange}
                  isAdmin={false}
                  isStaff={isStaff}
                  displayName={workspaceDisplayName}
                />
                <div
                  className={
                    workspaceTab === 'all' ||
                    workspaceTab === 'staff-workspace' ||
                    workspaceTab === 'staff-payslips'
                      ? 'block'
                      : 'hidden print:block'
                  }
                >
                  <StaffAttendancePayslipSection />
                </div>
              </>
            )}

            <ReviewsSection />
            <ContactSection />
          </>
        )}
      </main>

      {!isAdminSessionActive && <Footer />}
      {!isAdminSessionActive && <FloatingWhatsApp />}
      <LoginModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <ShopAuthProvider>
          <AppContent />
        </ShopAuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
