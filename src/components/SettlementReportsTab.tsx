import {
  Building2,
  Calendar,
  CalendarDays,
  Download,
  FileBarChart2,
  Printer,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatRupees,
  getCurrentYearMonth,
  getMonthlySettlementRows,
  round2,
  type ComputedDailySettlement,
  type DailySettlementRecord,
  type SettlementAccount,
  type SettlementExpenseEntry,
  type SettlementSaleEntry,
  type SettlementTransaction,
} from '../utils/settlementFirestore';
import {
  downloadSettlementReportPdf,
  printSettlementReportPdf,
  type SettlementReportPayload,
  type SettlementReportType,
} from '../utils/settlementReportPdf';

interface SettlementReportsTabProps {
  selectedDate: string;
  onChangeSelectedDate: (date: string) => void;
  dailySummary: ComputedDailySettlement;
  dailyMap: Record<string, DailySettlementRecord>;
  bankAccounts: SettlementAccount[];
  wallets: SettlementAccount[];
  sales: SettlementSaleEntry[];
  expenses: SettlementExpenseEntry[];
  transactions: SettlementTransaction[];
}

const REPORT_TABS: Array<{
  id: SettlementReportType;
  label: string;
  icon: typeof FileBarChart2;
}> = [
  { id: 'daily', label: 'Daily Settlement', icon: Calendar },
  { id: 'monthly', label: 'Monthly Settlement', icon: CalendarDays },
  { id: 'bank', label: 'Bank-wise', icon: Building2 },
  { id: 'wallet', label: 'Wallet-wise', icon: Wallet },
  { id: 'sales', label: 'Sales Report', icon: TrendingUp },
  { id: 'expense', label: 'Expense Report', icon: TrendingDown },
];

export function SettlementReportsTab({
  selectedDate,
  onChangeSelectedDate,
  dailySummary,
  dailyMap,
  bankAccounts,
  wallets,
  sales,
  expenses,
  transactions,
}: SettlementReportsTabProps) {
  const [reportType, setReportType] = useState<SettlementReportType>('daily');
  const [selectedMonth, setSelectedMonth] = useState<string>(
    selectedDate.slice(0, 7) || getCurrentYearMonth()
  );
  const [dateFrom, setDateFrom] = useState<string>(`${selectedDate.slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState<string>(selectedDate);

  const monthlyRows = useMemo(
    () => getMonthlySettlementRows(selectedMonth, sales, expenses, dailyMap),
    [selectedMonth, sales, expenses, dailyMap]
  );

  const daySales = useMemo(
    () => sales.filter((s) => s.date === selectedDate),
    [sales, selectedDate]
  );

  const dayExpenses = useMemo(
    () => expenses.filter((e) => e.date === selectedDate),
    [expenses, selectedDate]
  );

  const rangeSales = useMemo(
    () => sales.filter((s) => s.date >= dateFrom && s.date <= dateTo),
    [sales, dateFrom, dateTo]
  );

  const rangeExpenses = useMemo(
    () => expenses.filter((e) => e.date >= dateFrom && e.date <= dateTo),
    [expenses, dateFrom, dateTo]
  );

  const rangeBankTxs = useMemo(
    () =>
      transactions.filter(
        (t) => t.entityType === 'bank' && t.date >= dateFrom && t.date <= dateTo
      ),
    [transactions, dateFrom, dateTo]
  );

  const rangeWalletTxs = useMemo(
    () =>
      transactions.filter(
        (t) => t.entityType === 'wallet' && t.date >= dateFrom && t.date <= dateTo
      ),
    [transactions, dateFrom, dateTo]
  );

  const payload: SettlementReportPayload = useMemo(
    () => ({
      reportType,
      selectedDate,
      selectedMonth,
      dateFrom,
      dateTo,
      dailySummary,
      monthlyRows,
      bankAccounts,
      wallets,
      sales,
      expenses,
      transactions,
    }),
    [
      reportType,
      selectedDate,
      selectedMonth,
      dateFrom,
      dateTo,
      dailySummary,
      monthlyRows,
      bankAccounts,
      wallets,
      sales,
      expenses,
      transactions,
    ]
  );

  const totalBankBalance = useMemo(
    () => round2(bankAccounts.reduce((acc, a) => acc + a.currentBalance, 0)),
    [bankAccounts]
  );

  const totalWalletBalance = useMemo(
    () => round2(wallets.reduce((acc, w) => acc + w.currentBalance, 0)),
    [wallets]
  );

  return (
    <div className="space-y-5">
      {/* Report Selector + Date Filters + Export Actions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100 p-1">
            {REPORT_TABS.map((tab) => {
              const Icon = tab.icon;
              const active = reportType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReportType(tab.id)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => printSettlementReportPdf(payload)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="h-4 w-4 text-slate-600" aria-hidden="true" />
              <span>Print Report</span>
            </button>
            <button
              type="button"
              onClick={() => downloadSettlementReportPdf(payload)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-indigo-700 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Download PDF</span>
            </button>
          </div>
        </div>

        {/* Context-sensitive Date Filter Bar */}
        <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          {reportType === 'daily' && (
            <div>
              <label
                htmlFor="report-daily-date"
                className="block text-xs font-semibold text-slate-700"
              >
                Settlement Date
              </label>
              <input
                id="report-daily-date"
                type="date"
                value={selectedDate}
                onChange={(e) => onChangeSelectedDate(e.target.value)}
                className="mt-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
          )}

          {reportType === 'monthly' && (
            <div>
              <label
                htmlFor="report-month-picker"
                className="block text-xs font-semibold text-slate-700"
              >
                Select Month
              </label>
              <input
                id="report-month-picker"
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="mt-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
          )}

          {reportType !== 'daily' && reportType !== 'monthly' && (
            <>
              <div>
                <label
                  htmlFor="report-date-from"
                  className="block text-xs font-semibold text-slate-700"
                >
                  From Date
                </label>
                <input
                  id="report-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="report-date-to"
                  className="block text-xs font-semibold text-slate-700"
                >
                  To Date
                </label>
                <input
                  id="report-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setDateFrom(selectedDate);
                  setDateTo(selectedDate);
                }}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Selected Day Only
              </button>
              <button
                type="button"
                onClick={() => {
                  const ym = selectedDate.slice(0, 7);
                  setDateFrom(`${ym}-01`);
                  setDateTo(`${ym}-31`);
                }}
                className="min-h-[40px] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                Full Month
              </button>
            </>
          )}
        </div>
      </div>

      {/* Report Preview Content */}
      {reportType === 'daily' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-semibold text-amber-900">Previous Closing Balance</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-950">
                {formatRupees(dailySummary.previousClosingBalance)}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="text-xs font-semibold text-emerald-900">
                Today&apos;s Sales ({daySales.length})
              </p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-800">
                {formatRupees(dailySummary.todaySales)}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4">
              <p className="text-xs font-semibold text-rose-900">
                Today&apos;s Expenses ({dayExpenses.length})
              </p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-rose-800">
                {formatRupees(dailySummary.todayExpenses)}
              </p>
            </div>
            <div className="rounded-xl border border-cyan-200 bg-cyan-50/70 p-4">
              <p className="text-xs font-semibold text-cyan-900">Today&apos;s Closing Balance</p>
              <p className="mt-1 font-mono text-lg font-bold tabular-nums text-cyan-950">
                {formatRupees(dailySummary.todayClosingBalance)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Sales Breakdown · {selectedDate}
                </h4>
                <span className="font-mono text-xs font-bold tabular-nums text-emerald-700">
                  {formatRupees(dailySummary.todaySales)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Service</th>
                      <th className="px-3 py-2.5 font-semibold">Mode / Target</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {daySales.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                          No sales recorded on {selectedDate}.
                        </td>
                      </tr>
                    ) : (
                      daySales.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {s.serviceName}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {s.paymentMode}
                            {s.targetName ? ` · ${s.targetName}` : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-700">
                            {formatRupees(s.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <h4 className="text-sm font-bold text-slate-900">
                  Expense Breakdown · {selectedDate}
                </h4>
                <span className="font-mono text-xs font-bold tabular-nums text-rose-700">
                  {formatRupees(dailySummary.todayExpenses)}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Category / Description</th>
                      <th className="px-3 py-2.5 font-semibold">Mode</th>
                      <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {dayExpenses.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                          No expenses recorded on {selectedDate}.
                        </td>
                      </tr>
                    ) : (
                      dayExpenses.map((e) => (
                        <tr key={e.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-slate-900">{e.category}</p>
                            <p className="text-[11px] text-slate-500">{e.description}</p>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {e.paymentMode}
                            {e.targetName ? ` · ${e.targetName}` : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-700">
                            {formatRupees(e.amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {reportType === 'monthly' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Monthly Settlement Ledger · {selectedMonth}
            </h4>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span>
                Sales:{' '}
                <strong className="font-mono tabular-nums text-emerald-700">
                  {formatRupees(monthlyRows.reduce((a, r) => a + r.todaySales, 0))}
                </strong>
              </span>
              <span>·</span>
              <span>
                Expenses:{' '}
                <strong className="font-mono tabular-nums text-rose-700">
                  {formatRupees(monthlyRows.reduce((a, r) => a + r.todayExpenses, 0))}
                </strong>
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Opening Balance</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Sales</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Expenses</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Closing Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {monthlyRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No settlement records found for {selectedMonth}.
                    </td>
                  </tr>
                ) : (
                  monthlyRows.map((row) => (
                    <tr key={row.date} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        {row.date}
                        {row.openingBalanceOverridden && (
                          <span className="ml-2 font-sans text-[11px] font-medium text-amber-700">
                            · Edited Opening
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatRupees(row.previousClosingBalance)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-emerald-700">
                        {formatRupees(row.todaySales)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-rose-700">
                        {formatRupees(row.todayExpenses)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950">
                        {formatRupees(row.todayClosingBalance)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {reportType === 'bank' && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Bank Account Summary ({bankAccounts.length} Accounts)
              </h4>
              <span className="font-mono text-xs font-bold tabular-nums text-indigo-700">
                Total Account Balance: {formatRupees(totalBankBalance)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Bank Account</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Opening Balance</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Period Credits</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Period Debits</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Current Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {bankAccounts.map((acc) => {
                    const accTxs = rangeBankTxs.filter((t) => t.entityId === acc.id);
                    const cr = round2(
                      accTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
                    );
                    const dr = round2(
                      accTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
                    );
                    return (
                      <tr key={acc.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{acc.name}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatRupees(acc.openingBalance)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                          {formatRupees(cr)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-rose-700">
                          {formatRupees(dr)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-indigo-900">
                          {formatRupees(acc.currentBalance)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Bank Transactions ({dateFrom} to {dateTo}) · {rangeBankTxs.length} entries
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Bank</th>
                    <th className="px-3 py-2.5 font-semibold">Category</th>
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rangeBankTxs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No bank transactions in this date range.
                      </td>
                    </tr>
                  ) : (
                    rangeBankTxs.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-700">{t.date}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{t.entityName}</td>
                        <td className="px-3 py-2.5 capitalize text-slate-600">
                          {t.txType} · {t.category.replace('_', ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{t.remarks || '-'}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            t.txType === 'credit' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {t.txType === 'credit' ? '+' : '-'}
                          {formatRupees(t.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {formatRupees(t.balanceAfter)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {reportType === 'wallet' && (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Service Wallet Summary ({wallets.length} Wallets)
              </h4>
              <span className="font-mono text-xs font-bold tabular-nums text-violet-700">
                Total Wallet Balance: {formatRupees(totalWalletBalance)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Wallet Name</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Opening Balance</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Period Credits</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Period Debits</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Current Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {wallets.map((w) => {
                    const wTxs = rangeWalletTxs.filter((t) => t.entityId === w.id);
                    const cr = round2(
                      wTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
                    );
                    const dr = round2(
                      wTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
                    );
                    return (
                      <tr key={w.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{w.name}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600">
                          {formatRupees(w.openingBalance)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">
                          {formatRupees(cr)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-rose-700">
                          {formatRupees(dr)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-violet-900">
                          {formatRupees(w.currentBalance)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Wallet Transactions ({dateFrom} to {dateTo}) · {rangeWalletTxs.length} entries
              </h4>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 font-semibold">Wallet</th>
                    <th className="px-3 py-2.5 font-semibold">Category</th>
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rangeWalletTxs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                        No wallet transactions in this date range.
                      </td>
                    </tr>
                  ) : (
                    rangeWalletTxs.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono text-slate-700">{t.date}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">{t.entityName}</td>
                        <td className="px-3 py-2.5 capitalize text-slate-600">
                          {t.txType} · {t.category.replace('_', ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{t.remarks || '-'}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            t.txType === 'credit' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {t.txType === 'credit' ? '+' : '-'}
                          {formatRupees(t.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {formatRupees(t.balanceAfter)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {reportType === 'sales' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Sales Report ({dateFrom} to {dateTo}) · {rangeSales.length} entries
            </h4>
            <span className="font-mono text-xs font-bold tabular-nums text-emerald-700">
              Total Sales: {formatRupees(rangeSales.reduce((a, s) => a + s.amount, 0))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Service Name</th>
                  <th className="px-3 py-2.5 font-semibold">Payment Mode</th>
                  <th className="px-3 py-2.5 font-semibold">Bank / Wallet</th>
                  <th className="px-3 py-2.5 font-semibold">Remarks</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rangeSales.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No sales found between {dateFrom} and {dateTo}.
                    </td>
                  </tr>
                ) : (
                  rangeSales.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-700">{s.date}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">{s.serviceName}</td>
                      <td className="px-3 py-2.5 text-slate-700">{s.paymentMode}</td>
                      <td className="px-3 py-2.5 text-slate-600">{s.targetName || '-'}</td>
                      <td className="px-3 py-2.5 text-slate-600">{s.remarks || '-'}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-700">
                        {formatRupees(s.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {reportType === 'expense' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <h4 className="text-sm font-bold text-slate-900">
              Expense Report ({dateFrom} to {dateTo}) · {rangeExpenses.length} entries
            </h4>
            <span className="font-mono text-xs font-bold tabular-nums text-rose-700">
              Total Expenses: {formatRupees(rangeExpenses.reduce((a, e) => a + e.amount, 0))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Date</th>
                  <th className="px-3 py-2.5 font-semibold">Category</th>
                  <th className="px-3 py-2.5 font-semibold">Description</th>
                  <th className="px-3 py-2.5 font-semibold">Payment Mode</th>
                  <th className="px-3 py-2.5 font-semibold">Bank / Wallet</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rangeExpenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No expenses found between {dateFrom} and {dateTo}.
                    </td>
                  </tr>
                ) : (
                  rangeExpenses.map((e) => (
                    <tr key={e.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-700">{e.date}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900">{e.category}</td>
                      <td className="px-3 py-2.5 text-slate-700">{e.description}</td>
                      <td className="px-3 py-2.5 text-slate-700">{e.paymentMode}</td>
                      <td className="px-3 py-2.5 text-slate-600">{e.targetName || '-'}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                        {formatRupees(e.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
