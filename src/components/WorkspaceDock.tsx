import {
  Boxes,
  Briefcase,
  CalendarCheck2,
  ClipboardCheck,
  DatabaseBackup,
  FileSpreadsheet,
  KeyRound,
  Landmark,
  ReceiptText,
  Settings2,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo } from 'react';

export type WorkspaceTabId =
  | 'all'
  | 'staff-workspace'
  | 'staff-payslips'
  | 'services'
  | 'billing'
  | 'settlement'
  | 'staff-payroll'
  | 'stocks'
  | 'nalavariyam-register'
  | 'admin-settings'
  | 'data-protection';

interface WorkspaceDockProps {
  activeTab: WorkspaceTabId;
  onSelectTab: (tab: WorkspaceTabId) => void;
  isAdmin: boolean;
  isStaff: boolean;
  displayName: string;
}

interface WorkspaceTabDef {
  id: WorkspaceTabId;
  label: string;
  shortLabel: string;
  icon: LucideIcon;
  accentGradient: string;
}

export function WorkspaceDock({
  activeTab,
  onSelectTab,
  isAdmin,
  isStaff,
  displayName,
}: WorkspaceDockProps) {
  const tabs = useMemo<WorkspaceTabDef[]>(() => {
    const list: WorkspaceTabDef[] = [];

    if (isStaff && !isAdmin) {
      list.push(
        {
          id: 'staff-workspace',
          label: 'Attendance',
          shortLabel: 'Attendance',
          icon: CalendarCheck2,
          accentGradient: 'from-emerald-600 to-teal-500',
        },
        {
          id: 'staff-payslips',
          label: 'Pay Slips',
          shortLabel: 'Pay Slips',
          icon: FileSpreadsheet,
          accentGradient: 'from-violet-600 via-indigo-600 to-blue-500',
        }
      );
    }

    if (isAdmin) {
      list.push(
        {
          id: 'services',
          label: 'Services',
          shortLabel: 'Services',
          icon: Briefcase,
          accentGradient: 'from-pink-600 via-rose-500 to-orange-500',
        },
        {
          id: 'billing',
          label: 'Billing',
          shortLabel: 'Billing',
          icon: ReceiptText,
          accentGradient: 'from-violet-600 via-blue-600 to-cyan-500',
        },
        {
          id: 'settlement',
          label: 'Settlement',
          shortLabel: 'Settlement',
          icon: Landmark,
          accentGradient: 'from-indigo-600 via-violet-600 to-cyan-500',
        },
        {
          id: 'staff-payroll',
          label: 'Staff & Pay',
          shortLabel: 'Staff & Pay',
          icon: Users,
          accentGradient: 'from-purple-600 via-pink-500 to-orange-500',
        },
        {
          id: 'stocks',
          label: 'Stocks',
          shortLabel: 'Stocks',
          icon: Boxes,
          accentGradient: 'from-blue-600 to-cyan-500',
        },
        {
          id: 'nalavariyam-register',
          label: 'Nalavariyam',
          shortLabel: 'Nalavariyam',
          icon: ClipboardCheck,
          accentGradient: 'from-cyan-600 to-blue-600',
        },
        {
          id: 'admin-settings',
          label: 'Settings',
          shortLabel: 'Settings',
          icon: Settings2,
          accentGradient: 'from-slate-700 via-indigo-700 to-violet-600',
        },
        {
          id: 'data-protection',
          label: 'Backup & Vault',
          shortLabel: 'Vault',
          icon: DatabaseBackup,
          accentGradient: 'from-emerald-600 via-teal-600 to-cyan-600',
        }
      );
    }

    return list;
  }, [isAdmin, isStaff]);

  const roleLabel = isAdmin ? 'Admin Command Portal' : 'Staff Counter Workspace';

  return (
    <section
      aria-label="Shop workspace switcher"
      className="relative z-20 border-b border-indigo-200/70 bg-gradient-to-r from-[#F7F8FF] via-indigo-50/45 to-cyan-50/40 py-2.5 sm:py-3 print:hidden"
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <div className="glass-apple flex flex-col justify-between gap-2.5 rounded-2xl p-2.5 sm:p-3 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3 px-1">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow-sm ${
                isAdmin
                  ? 'bg-gradient-to-br from-violet-600 via-indigo-600 to-blue-600 shadow-indigo-500/25'
                  : 'bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-500 shadow-emerald-500/25'
              }`}
            >
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold tracking-wide uppercase">
                <span
                  className={`bg-clip-text text-transparent ${
                    isAdmin
                      ? 'bg-gradient-to-r from-violet-700 via-blue-600 to-cyan-600'
                      : 'bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600'
                  }`}
                >
                  {roleLabel}
                </span>
              </p>
              <p className="truncate font-display text-sm font-extrabold text-slate-950">
                {displayName}
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Shop dashboard views"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-2xl border border-indigo-100/90 bg-white/75 p-1 backdrop-blur-md"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSelectTab(tab.id)}
                  className={`relative inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    selected
                      ? 'text-white'
                      : 'text-slate-600 hover:bg-indigo-50/70 hover:text-slate-950'
                  }`}
                >
                  {selected && (
                    <motion.span
                      layoutId="workspace-dock-pill"
                      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                      className={`absolute inset-0 rounded-xl bg-gradient-to-r ${tab.accentGradient} shadow-sm`}
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="relative z-10 hidden sm:inline">{tab.label}</span>
                  <span className="relative z-10 sm:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  onSelectTab('staff-payroll');
                  window.setTimeout(() => {
                    window.dispatchEvent(new CustomEvent('am-open-admin-change-password'));
                  }, 60);
                }}
                title="Change Admin Username & Password"
                className="ml-1 inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/85 px-3 py-1.5 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100 whitespace-nowrap"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">Password</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
