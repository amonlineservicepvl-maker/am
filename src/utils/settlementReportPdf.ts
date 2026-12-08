import { jsPDF } from 'jspdf';
import { BUSINESS_INFO } from '../data/businessData';
import {
  formatRupeesPdf,
  round2,
  type ComputedDailySettlement,
  type SettlementAccount,
  type SettlementExpenseEntry,
  type SettlementSaleEntry,
  type SettlementTransaction,
} from './settlementFirestore';

export type SettlementReportType =
  | 'daily'
  | 'monthly'
  | 'bank'
  | 'wallet'
  | 'sales'
  | 'expense';

export interface SettlementReportPayload {
  reportType: SettlementReportType;
  selectedDate: string;
  selectedMonth: string;
  dateFrom: string;
  dateTo: string;
  dailySummary: ComputedDailySettlement;
  monthlyRows: ComputedDailySettlement[];
  bankAccounts: SettlementAccount[];
  wallets: SettlementAccount[];
  sales: SettlementSaleEntry[];
  expenses: SettlementExpenseEntry[];
  transactions: SettlementTransaction[];
}

function formatDateRangeLabel(payload: SettlementReportPayload): string {
  switch (payload.reportType) {
    case 'daily':
      return `Settlement Date: ${payload.selectedDate}`;
    case 'monthly':
      return `Settlement Month: ${payload.selectedMonth}`;
    default:
      return `Date Range: ${payload.dateFrom} to ${payload.dateTo}`;
  }
}

function getReportTitle(reportType: SettlementReportType): string {
  switch (reportType) {
    case 'daily':
      return 'DAILY SETTLEMENT REPORT';
    case 'monthly':
      return 'MONTHLY SETTLEMENT REPORT';
    case 'bank':
      return 'BANK-WISE ACCOUNT REPORT';
    case 'wallet':
      return 'WALLET-WISE BALANCE REPORT';
    case 'sales':
      return 'SALES REGISTER REPORT';
    case 'expense':
      return 'EXPENSE REGISTER REPORT';
  }
}

function drawHeader(doc: jsPDF, title: string, subtitle: string): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  // Header banner
  doc.setFillColor(30, 27, 75);
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(BUSINESS_INFO.name, 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `${BUSINESS_INFO.location}  |  Ph: ${BUSINESS_INFO.phones[0].display}, ${BUSINESS_INFO.phones[1].display}`,
    14,
    17
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(title, pageWidth - 14, 11, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(subtitle, pageWidth - 14, 17, { align: 'right' });

  doc.setFontSize(7.5);
  doc.text(
    `Generated: ${new Date().toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })}`,
    pageWidth - 14,
    23,
    { align: 'right' }
  );

  doc.setTextColor(15, 23, 42);
  return 35;
}

function ensureSpace(doc: jsPDF, y: number, needed = 16): number {
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + needed > pageHeight - 16) {
    doc.addPage();
    return 18;
  }
  return y;
}

function drawSummaryRow(
  doc: jsPDF,
  y: number,
  cards: Array<{ label: string; value: string; accent: [number, number, number] }>
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const gap = 4;
  const usable = pageWidth - margin * 2 - gap * (cards.length - 1);
  const cardW = usable / cards.length;
  const cardH = 18;

  cards.forEach((card, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');

    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(x, y, cardW, 2, 'F');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(card.label, x + 3, y + 7.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 3, y + 14.5);
  });

  doc.setTextColor(15, 23, 42);
  return y + cardH + 7;
}

function drawSectionHeading(doc: jsPDF, y: number, text: string): number {
  const nextY = ensureSpace(doc, y, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(text, 14, nextY);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, nextY + 2, doc.internal.pageSize.getWidth() - 14, nextY + 2);
  doc.setTextColor(15, 23, 42);
  return nextY + 7;
}

interface TableColumn {
  label: string;
  width: number;
  align?: 'left' | 'right';
}

function drawTable(
  doc: jsPDF,
  startY: number,
  columns: TableColumn[],
  rows: string[][],
  emptyText: string
): number {
  let y = ensureSpace(doc, startY, 18);
  const startX = 14;
  const totalWidth = columns.reduce((acc, c) => acc + c.width, 0);

  const renderHeader = (curY: number) => {
    doc.setFillColor(241, 245, 249);
    doc.rect(startX, curY - 4.5, totalWidth, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    let x = startX;
    for (const col of columns) {
      const textX = col.align === 'right' ? x + col.width - 2 : x + 2;
      doc.text(col.label, textX, curY, { align: col.align ?? 'left' });
      x += col.width;
    }
    doc.setDrawColor(203, 213, 225);
    doc.line(startX, curY + 2.5, startX + totalWidth, curY + 2.5);
    return curY + 7;
  };

  y = renderHeader(y);

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(emptyText, startX + 2, y);
    return y + 8;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);

  rows.forEach((row, rIdx) => {
    if (y > doc.internal.pageSize.getHeight() - 16) {
      doc.addPage();
      y = renderHeader(18);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(250, 251, 253);
      doc.rect(startX, y - 4, totalWidth, 6.2, 'F');
    }

    let x = startX;
    columns.forEach((col, cIdx) => {
      const rawText = row[cIdx] ?? '';
      const maxChars = Math.max(6, Math.floor(col.width / 1.9));
      const clipped =
        rawText.length > maxChars ? `${rawText.slice(0, maxChars - 1)}…` : rawText;
      const textX = col.align === 'right' ? x + col.width - 2 : x + 2;
      doc.text(clipped, textX, y, { align: col.align ?? 'left' });
      x += col.width;
    });

    y += 6.2;
  });

  doc.setDrawColor(226, 232, 240);
  doc.line(startX, y - 2, startX + totalWidth, y - 2);
  return y + 5;
}

function addPageFooters(doc: jsPDF): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${BUSINESS_INFO.name} · Admin Settlement Ledger`,
      14,
      pageHeight - 8
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 8, {
      align: 'right',
    });
  }
}

export function buildSettlementReportPdf(payload: SettlementReportPayload): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const title = getReportTitle(payload.reportType);
  const subtitle = formatDateRangeLabel(payload);
  let y = drawHeader(doc, title, subtitle);

  const totalBankBalance = round2(
    payload.bankAccounts.reduce((acc, a) => acc + a.currentBalance, 0)
  );
  const totalWalletBalance = round2(
    payload.wallets.reduce((acc, w) => acc + w.currentBalance, 0)
  );

  if (payload.reportType === 'daily') {
    const d = payload.dailySummary;
    y = drawSummaryRow(doc, y, [
      {
        label: 'Previous Closing Balance',
        value: formatRupeesPdf(d.previousClosingBalance),
        accent: [217, 119, 6],
      },
      {
        label: "Today's Sales",
        value: formatRupeesPdf(d.todaySales),
        accent: [22, 163, 74],
      },
      {
        label: "Today's Expenses",
        value: formatRupeesPdf(d.todayExpenses),
        accent: [220, 38, 38],
      },
      {
        label: "Today's Closing Balance",
        value: formatRupeesPdf(d.todayClosingBalance),
        accent: [2, 132, 199],
      },
    ]);

    y = drawSummaryRow(doc, y, [
      {
        label: 'Total Bank Account Balance',
        value: formatRupeesPdf(totalBankBalance),
        accent: [79, 70, 229],
      },
      {
        label: 'Total Wallet Balance',
        value: formatRupeesPdf(totalWalletBalance),
        accent: [147, 51, 234],
      },
    ]);

    const daySales = payload.sales.filter((s) => s.date === payload.selectedDate);
    y = drawSectionHeading(
      doc,
      y,
      `Sales Entries (${payload.selectedDate}) — ${daySales.length} entries · Total ${formatRupeesPdf(d.todaySales)}`
    );
    y = drawTable(
      doc,
      y,
      [
        { label: 'Service Name', width: 64 },
        { label: 'Mode', width: 22 },
        { label: 'Bank / Wallet', width: 38 },
        { label: 'Remarks', width: 34 },
        { label: 'Amount', width: 24, align: 'right' },
      ],
      daySales.map((s) => [
        s.serviceName,
        s.paymentMode,
        s.targetName || '-',
        s.remarks || '-',
        formatRupeesPdf(s.amount),
      ]),
      'No sales recorded for this date.'
    );

    const dayExpenses = payload.expenses.filter((e) => e.date === payload.selectedDate);
    y = drawSectionHeading(
      doc,
      y,
      `Expense Entries (${payload.selectedDate}) — ${dayExpenses.length} entries · Total ${formatRupeesPdf(d.todayExpenses)}`
    );
    y = drawTable(
      doc,
      y,
      [
        { label: 'Category', width: 42 },
        { label: 'Description', width: 58 },
        { label: 'Mode', width: 22 },
        { label: 'Bank / Wallet', width: 36 },
        { label: 'Amount', width: 24, align: 'right' },
      ],
      dayExpenses.map((e) => [
        e.category,
        e.description,
        e.paymentMode,
        e.targetName || '-',
        formatRupeesPdf(e.amount),
      ]),
      'No expenses recorded for this date.'
    );
  } else if (payload.reportType === 'monthly') {
    const monthSales = round2(payload.monthlyRows.reduce((a, r) => a + r.todaySales, 0));
    const monthExpenses = round2(payload.monthlyRows.reduce((a, r) => a + r.todayExpenses, 0));
    const firstOpening =
      payload.monthlyRows.length > 0 ? payload.monthlyRows[0].previousClosingBalance : 0;
    const lastClosing =
      payload.monthlyRows.length > 0
        ? payload.monthlyRows[payload.monthlyRows.length - 1].todayClosingBalance
        : 0;

    y = drawSummaryRow(doc, y, [
      { label: 'Month Opening', value: formatRupeesPdf(firstOpening), accent: [217, 119, 6] },
      { label: 'Total Month Sales', value: formatRupeesPdf(monthSales), accent: [22, 163, 74] },
      { label: 'Total Month Expenses', value: formatRupeesPdf(monthExpenses), accent: [220, 38, 38] },
      { label: 'Month Closing', value: formatRupeesPdf(lastClosing), accent: [2, 132, 199] },
    ]);

    y = drawSectionHeading(doc, y, `Day-by-Day Settlement Summary (${payload.selectedMonth})`);
    y = drawTable(
      doc,
      y,
      [
        { label: 'Date', width: 28 },
        { label: 'Opening Bal', width: 36, align: 'right' },
        { label: 'Sales', width: 34, align: 'right' },
        { label: 'Expenses', width: 34, align: 'right' },
        { label: 'Closing Bal', width: 36, align: 'right' },
        { label: 'Note', width: 14 },
      ],
      payload.monthlyRows.map((r) => [
        r.date,
        formatRupeesPdf(r.previousClosingBalance),
        formatRupeesPdf(r.todaySales),
        formatRupeesPdf(r.todayExpenses),
        formatRupeesPdf(r.todayClosingBalance),
        r.openingBalanceOverridden ? 'Edited' : 'Auto',
      ]),
      'No settlement activity found for this month.'
    );
  } else if (payload.reportType === 'bank') {
    const bankTxs = payload.transactions.filter(
      (t) =>
        t.entityType === 'bank' &&
        t.date >= payload.dateFrom &&
        t.date <= payload.dateTo
    );
    const totalCredits = round2(
      bankTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
    );
    const totalDebits = round2(
      bankTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
    );

    y = drawSummaryRow(doc, y, [
      { label: 'Bank Accounts', value: String(payload.bankAccounts.length), accent: [79, 70, 229] },
      { label: 'Period Credits', value: formatRupeesPdf(totalCredits), accent: [22, 163, 74] },
      { label: 'Period Debits', value: formatRupeesPdf(totalDebits), accent: [220, 38, 38] },
      { label: 'Total Account Balance', value: formatRupeesPdf(totalBankBalance), accent: [2, 132, 199] },
    ]);

    y = drawSectionHeading(doc, y, 'Bank Account Balances');
    y = drawTable(
      doc,
      y,
      [
        { label: 'Bank Name', width: 58 },
        { label: 'Opening Bal', width: 31, align: 'right' },
        { label: 'Period Credit', width: 31, align: 'right' },
        { label: 'Period Debit', width: 31, align: 'right' },
        { label: 'Current Bal', width: 31, align: 'right' },
      ],
      payload.bankAccounts.map((acc) => {
        const accTxs = bankTxs.filter((t) => t.entityId === acc.id);
        const cr = round2(
          accTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
        );
        const dr = round2(
          accTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
        );
        return [
          acc.name,
          formatRupeesPdf(acc.openingBalance),
          formatRupeesPdf(cr),
          formatRupeesPdf(dr),
          formatRupeesPdf(acc.currentBalance),
        ];
      }),
      'No bank accounts configured.'
    );

    y = drawSectionHeading(doc, y, `Bank Transactions (${payload.dateFrom} to ${payload.dateTo})`);
    y = drawTable(
      doc,
      y,
      [
        { label: 'Date', width: 24 },
        { label: 'Bank', width: 38 },
        { label: 'Type', width: 22 },
        { label: 'Remarks', width: 50 },
        { label: 'Amount', width: 24, align: 'right' },
        { label: 'Bal After', width: 24, align: 'right' },
      ],
      bankTxs.map((t) => [
        t.date,
        t.entityName,
        `${t.txType.toUpperCase()} (${t.category})`,
        t.remarks || '-',
        formatRupeesPdf(t.amount),
        formatRupeesPdf(t.balanceAfter),
      ]),
      'No bank transactions in selected date range.'
    );
  } else if (payload.reportType === 'wallet') {
    const walletTxs = payload.transactions.filter(
      (t) =>
        t.entityType === 'wallet' &&
        t.date >= payload.dateFrom &&
        t.date <= payload.dateTo
    );
    const totalCredits = round2(
      walletTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
    );
    const totalDebits = round2(
      walletTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
    );

    y = drawSummaryRow(doc, y, [
      { label: 'Service Wallets', value: String(payload.wallets.length), accent: [147, 51, 234] },
      { label: 'Period Credits', value: formatRupeesPdf(totalCredits), accent: [22, 163, 74] },
      { label: 'Period Debits', value: formatRupeesPdf(totalDebits), accent: [220, 38, 38] },
      { label: 'Total Wallet Balance', value: formatRupeesPdf(totalWalletBalance), accent: [79, 70, 229] },
    ]);

    y = drawSectionHeading(doc, y, 'Service Wallet Balances');
    y = drawTable(
      doc,
      y,
      [
        { label: 'Wallet Name', width: 58 },
        { label: 'Opening Bal', width: 31, align: 'right' },
        { label: 'Period Credit', width: 31, align: 'right' },
        { label: 'Period Debit', width: 31, align: 'right' },
        { label: 'Current Bal', width: 31, align: 'right' },
      ],
      payload.wallets.map((w) => {
        const wTxs = walletTxs.filter((t) => t.entityId === w.id);
        const cr = round2(
          wTxs.filter((t) => t.txType === 'credit').reduce((a, t) => a + t.amount, 0)
        );
        const dr = round2(
          wTxs.filter((t) => t.txType === 'debit').reduce((a, t) => a + t.amount, 0)
        );
        return [
          w.name,
          formatRupeesPdf(w.openingBalance),
          formatRupeesPdf(cr),
          formatRupeesPdf(dr),
          formatRupeesPdf(w.currentBalance),
        ];
      }),
      'No wallets configured.'
    );

    y = drawSectionHeading(doc, y, `Wallet Transactions (${payload.dateFrom} to ${payload.dateTo})`);
    y = drawTable(
      doc,
      y,
      [
        { label: 'Date', width: 24 },
        { label: 'Wallet', width: 38 },
        { label: 'Type', width: 22 },
        { label: 'Remarks', width: 50 },
        { label: 'Amount', width: 24, align: 'right' },
        { label: 'Bal After', width: 24, align: 'right' },
      ],
      walletTxs.map((t) => [
        t.date,
        t.entityName,
        `${t.txType.toUpperCase()} (${t.category})`,
        t.remarks || '-',
        formatRupeesPdf(t.amount),
        formatRupeesPdf(t.balanceAfter),
      ]),
      'No wallet transactions in selected date range.'
    );
  } else if (payload.reportType === 'sales') {
    const rangeSales = payload.sales.filter(
      (s) => s.date >= payload.dateFrom && s.date <= payload.dateTo
    );
    const grandTotal = round2(rangeSales.reduce((a, s) => a + s.amount, 0));
    const cashTotal = round2(
      rangeSales.filter((s) => s.paymentMode === 'Cash').reduce((a, s) => a + s.amount, 0)
    );
    const bankUpiTotal = round2(
      rangeSales
        .filter((s) => s.paymentMode === 'Bank' || s.paymentMode === 'UPI')
        .reduce((a, s) => a + s.amount, 0)
    );
    const walletTotal = round2(
      rangeSales.filter((s) => s.paymentMode === 'Wallet').reduce((a, s) => a + s.amount, 0)
    );

    y = drawSummaryRow(doc, y, [
      { label: 'Total Sales', value: formatRupeesPdf(grandTotal), accent: [22, 163, 74] },
      { label: 'Cash Sales', value: formatRupeesPdf(cashTotal), accent: [217, 119, 6] },
      { label: 'Bank / UPI Sales', value: formatRupeesPdf(bankUpiTotal), accent: [79, 70, 229] },
      { label: 'Wallet Sales', value: formatRupeesPdf(walletTotal), accent: [147, 51, 234] },
    ]);

    y = drawSectionHeading(
      doc,
      y,
      `Sales Register (${rangeSales.length} entries · ${payload.dateFrom} to ${payload.dateTo})`
    );
    y = drawTable(
      doc,
      y,
      [
        { label: 'Date', width: 24 },
        { label: 'Service Name', width: 56 },
        { label: 'Mode', width: 18 },
        { label: 'Bank / Wallet', width: 32 },
        { label: 'Remarks', width: 28 },
        { label: 'Amount', width: 24, align: 'right' },
      ],
      rangeSales.map((s) => [
        s.date,
        s.serviceName,
        s.paymentMode,
        s.targetName || '-',
        s.remarks || '-',
        formatRupeesPdf(s.amount),
      ]),
      'No sales entries found for the selected date range.'
    );
  } else if (payload.reportType === 'expense') {
    const rangeExpenses = payload.expenses.filter(
      (e) => e.date >= payload.dateFrom && e.date <= payload.dateTo
    );
    const grandTotal = round2(rangeExpenses.reduce((a, e) => a + e.amount, 0));
    const cashTotal = round2(
      rangeExpenses.filter((e) => e.paymentMode === 'Cash').reduce((a, e) => a + e.amount, 0)
    );
    const bankUpiTotal = round2(
      rangeExpenses
        .filter((e) => e.paymentMode === 'Bank' || e.paymentMode === 'UPI')
        .reduce((a, e) => a + e.amount, 0)
    );
    const walletTotal = round2(
      rangeExpenses.filter((e) => e.paymentMode === 'Wallet').reduce((a, e) => a + e.amount, 0)
    );

    y = drawSummaryRow(doc, y, [
      { label: 'Total Expenses', value: formatRupeesPdf(grandTotal), accent: [220, 38, 38] },
      { label: 'Cash Expenses', value: formatRupeesPdf(cashTotal), accent: [217, 119, 6] },
      { label: 'Bank / UPI Expenses', value: formatRupeesPdf(bankUpiTotal), accent: [79, 70, 229] },
      { label: 'Wallet Expenses', value: formatRupeesPdf(walletTotal), accent: [147, 51, 234] },
    ]);

    y = drawSectionHeading(
      doc,
      y,
      `Expense Register (${rangeExpenses.length} entries · ${payload.dateFrom} to ${payload.dateTo})`
    );
    y = drawTable(
      doc,
      y,
      [
        { label: 'Date', width: 24 },
        { label: 'Category', width: 34 },
        { label: 'Description', width: 48 },
        { label: 'Mode', width: 18 },
        { label: 'Bank / Wallet', width: 34 },
        { label: 'Amount', width: 24, align: 'right' },
      ],
      rangeExpenses.map((e) => [
        e.date,
        e.category,
        e.description,
        e.paymentMode,
        e.targetName || '-',
        formatRupeesPdf(e.amount),
      ]),
      'No expense entries found for the selected date range.'
    );
  }

  addPageFooters(doc);
  return doc;
}

export function downloadSettlementReportPdf(payload: SettlementReportPayload): void {
  const doc = buildSettlementReportPdf(payload);
  const stamp =
    payload.reportType === 'daily'
      ? payload.selectedDate
      : payload.reportType === 'monthly'
        ? payload.selectedMonth
        : `${payload.dateFrom}_to_${payload.dateTo}`;
  doc.save(`AM-Designs-${payload.reportType}-report-${stamp}.pdf`);
}

/**
 * Prints the exact PDF report via an embedded hidden iframe (safe inside AI Studio iframes,
 * avoids blocked window.open popups).
 */
export function printSettlementReportPdf(payload: SettlementReportPayload): void {
  const doc = buildSettlementReportPdf(payload);
  doc.autoPrint();
  const blobUrl = doc.output('bloburl');
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.src = String(blobUrl);
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.print();
    }
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
      URL.revokeObjectURL(String(blobUrl));
    }, 60_000);
  };
}
