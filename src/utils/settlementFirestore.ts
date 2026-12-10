import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildArchivePatch,
  getCurrentActorInfo,
  logAuditEvent,
} from './dataProtectionFirestore';

export const SETTLEMENT_BANKS_COLLECTION = 'settlement_bank_accounts';
export const SETTLEMENT_WALLETS_COLLECTION = 'settlement_wallets';
export const SETTLEMENT_TX_COLLECTION = 'settlement_transactions';
export const SETTLEMENT_SALES_COLLECTION = 'settlement_sales';
export const SETTLEMENT_EXPENSES_COLLECTION = 'settlement_expenses';
export const SETTLEMENT_DAILY_COLLECTION = 'settlement_daily';
export const SETTLEMENT_META_COLLECTION = 'settlement_meta';

export type SettlementPaymentMode = 'Cash' | 'Bank' | 'Wallet' | 'UPI';
export type SettlementEntityType = 'bank' | 'wallet' | 'daily_cash';
export type SettlementTxType = 'credit' | 'debit';
export type SettlementTxCategory =
  | 'deposit'
  | 'withdrawal'
  | 'sale'
  | 'expense'
  | 'transfer'
  | 'opening_adjustment'
  | 'reversal';

export interface SettlementAccount {
  id: string;
  name: string;
  openingBalance: number;
  currentBalance: number;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SettlementTransaction {
  id: string;
  date: string;
  entityType: SettlementEntityType;
  entityId: string;
  entityName: string;
  txType: SettlementTxType;
  category: SettlementTxCategory;
  amount: number;
  balanceAfter: number;
  paymentMode: string;
  remarks: string;
  refId: string;
  createdAt: string;
  createdAtMillis: number;
}

export interface SettlementSaleEntry {
  id: string;
  date: string;
  serviceName: string;
  amount: number;
  paymentMode: SettlementPaymentMode;
  targetType: 'none' | 'bank' | 'wallet';
  targetId: string;
  targetName: string;
  remarks: string;
  linkedTxId: string;
  createdAt: string;
  createdAtMillis: number;
}

export interface SettlementExpenseEntry {
  id: string;
  date: string;
  category: string;
  description: string;
  amount: number;
  paymentMode: SettlementPaymentMode;
  targetType: 'none' | 'bank' | 'wallet';
  targetId: string;
  targetName: string;
  remarks: string;
  linkedTxId: string;
  createdAt: string;
  createdAtMillis: number;
}

export interface DailySettlementRecord {
  date: string;
  openingBalance: number;
  openingBalanceOverridden: boolean;
  overrideReason: string;
  totalSales: number;
  totalExpenses: number;
  closingBalance: number;
  updatedAt: string;
}

export interface ComputedDailySettlement {
  date: string;
  previousClosingBalance: number;
  openingBalanceOverridden: boolean;
  overrideReason: string;
  todaySales: number;
  todayExpenses: number;
  todayClosingBalance: number;
  salesCount: number;
  expensesCount: number;
  carriedFromDate: string | null;
}

export const DEFAULT_BANK_ACCOUNTS: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'bank-city-union-bank', name: 'City Union Bank' },
  { id: 'bank-indian-bank', name: 'Indian Bank' },
  { id: 'bank-axis-bank', name: 'Axis Bank' },
];

export const DEFAULT_WALLETS: ReadonlyArray<{ id: string; name: string }> = [
  { id: 'wallet-csc', name: 'CSC' },
  { id: 'wallet-rural-seva', name: 'Rural Seva' },
  { id: 'wallet-tpt-sevai', name: 'TPT Sevai' },
  { id: 'wallet-spice-money', name: 'Spice Money' },
  { id: 'wallet-vasantham-recharge', name: 'Vasantham Recharge' },
  { id: 'wallet-pay-nearby', name: 'Pay Nearby' },
];

export const DEFAULT_EXPENSE_CATEGORIES: readonly string[] = [
  'Paper & Printing Supplies',
  'Printer Toner / Ink',
  'Electricity / EB Bill',
  'Shop Rent',
  'Internet / Broadband',
  'Staff Salary / Advance',
  'System / Printer Service',
  'Portal / Commission Charge',
  'Stationery & Lamination',
  'Tea / Office Refreshments',
  'Travel / Conveyance',
  'Miscellaneous Expense',
];

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentYearMonth(): string {
  return getTodayIsoDate().slice(0, 7);
}

export function formatDisplayTimestamp(date = new Date()): string {
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatRupees(amount: number): string {
  const safe = round2(amount);
  const absFormatted = Math.abs(safe).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return safe < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

export function formatRupeesPdf(amount: number): string {
  const safe = round2(amount);
  const absFormatted = Math.abs(safe).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return safe < 0 ? `-Rs. ${absFormatted}` : `Rs. ${absFormatted}`;
}

function makeUniqueId(prefix: string): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${ts}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
}

function slugifyAccountId(prefix: 'bank' | 'wallet', name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${prefix}-${slug || 'account'}-${Date.now().toString(36).slice(-4)}`;
}

function isValidIsoDate(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
}

export function formatSettlementError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Firestore permission denied. Please sign in with your verified Shop Owner Google account (amonlineservicepvl@gmail.com) and try again.';
  }
  if (lower.includes('offline') || lower.includes('network') || lower.includes('unavailable')) {
    return 'Unable to reach Cloud Firestore right now. Please check your internet connection and retry.';
  }
  if (raw.startsWith('{') && raw.includes('"error"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string };
      if (parsed.error) return formatSettlementError(parsed.error);
    } catch {
      // fall through
    }
  }
  return raw || 'Could not save settlement record to Firestore. Please try again.';
}

function isTransientOfflineError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
  return (
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('failed to get document because the client is offline')
  );
}

/**
 * Idempotently initializes the 3 default Bank Accounts and 6 default Wallets
 * strictly once using a sentinel document so existing data is never overwritten
 * and deleted defaults are never resurrected.
 */
export async function ensureDefaultSettlementAccounts(): Promise<boolean> {
  const metaRef = doc(db, SETTLEMENT_META_COLLECTION, 'defaults');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const metaSnap = await getDoc(metaRef);
      if (metaSnap.exists() && metaSnap.data()?.defaultsInitialized === true) {
        return false;
      }

      const nowDisplay = formatDisplayTimestamp();
      const batch = writeBatch(db);
      let wroteAny = false;

      for (const bank of DEFAULT_BANK_ACCOUNTS) {
        const bankRef = doc(db, SETTLEMENT_BANKS_COLLECTION, bank.id);
        const snap = await getDoc(bankRef);
        if (!snap.exists()) {
          batch.set(bankRef, {
            id: bank.id,
            name: bank.name,
            openingBalance: 0,
            currentBalance: 0,
            isDefault: true,
            createdAt: nowDisplay,
            updatedAt: nowDisplay,
            createdAtTs: serverTimestamp(),
            updatedAtTs: serverTimestamp(),
          });
          wroteAny = true;
        }
      }

      for (const wallet of DEFAULT_WALLETS) {
        const walletRef = doc(db, SETTLEMENT_WALLETS_COLLECTION, wallet.id);
        const snap = await getDoc(walletRef);
        if (!snap.exists()) {
          batch.set(walletRef, {
            id: wallet.id,
            name: wallet.name,
            openingBalance: 0,
            currentBalance: 0,
            isDefault: true,
            createdAt: nowDisplay,
            updatedAt: nowDisplay,
            createdAtTs: serverTimestamp(),
            updatedAtTs: serverTimestamp(),
          });
          wroteAny = true;
        }
      }

      if (metaSnap.exists()) {
        batch.update(metaRef, {
          defaultsInitialized: true,
          initializedAt: nowDisplay,
          updatedAtTs: serverTimestamp(),
        });
      } else {
        batch.set(metaRef, {
          id: 'defaults',
          defaultsInitialized: true,
          initializedAt: nowDisplay,
          createdAtTs: serverTimestamp(),
          updatedAtTs: serverTimestamp(),
        });
      }

      await batch.commit();
      return wroteAny;
    } catch (error) {
      if (isTransientOfflineError(error)) {
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 1800));
          continue;
        }
        return false;
      }
      handleFirestoreError(error, OperationType.WRITE, `${SETTLEMENT_META_COLLECTION}/defaults`);
    }
  }
  return false;
}

export function subscribeToSettlementBankAccounts(
  onUpdate: (accounts: SettlementAccount[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_BANKS_COLLECTION), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SettlementAccount[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          name: typeof d.name === 'string' ? d.name : 'Bank Account',
          openingBalance: typeof d.openingBalance === 'number' ? round2(d.openingBalance) : 0,
          currentBalance: typeof d.currentBalance === 'number' ? round2(d.currentBalance) : 0,
          isDefault: Boolean(d.isDefault),
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
        });
      }
      list.sort((a, b) => {
        const defaultIdxA = DEFAULT_BANK_ACCOUNTS.findIndex((x) => x.id === a.id);
        const defaultIdxB = DEFAULT_BANK_ACCOUNTS.findIndex((x) => x.id === b.id);
        if (defaultIdxA !== -1 && defaultIdxB !== -1) return defaultIdxA - defaultIdxB;
        if (defaultIdxA !== -1) return -1;
        if (defaultIdxB !== -1) return 1;
        return a.name.localeCompare(b.name);
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_BANKS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToSettlementWallets(
  onUpdate: (wallets: SettlementAccount[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_WALLETS_COLLECTION), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SettlementAccount[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          name: typeof d.name === 'string' ? d.name : 'Wallet',
          openingBalance: typeof d.openingBalance === 'number' ? round2(d.openingBalance) : 0,
          currentBalance: typeof d.currentBalance === 'number' ? round2(d.currentBalance) : 0,
          isDefault: Boolean(d.isDefault),
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
        });
      }
      list.sort((a, b) => {
        const defaultIdxA = DEFAULT_WALLETS.findIndex((x) => x.id === a.id);
        const defaultIdxB = DEFAULT_WALLETS.findIndex((x) => x.id === b.id);
        if (defaultIdxA !== -1 && defaultIdxB !== -1) return defaultIdxA - defaultIdxB;
        if (defaultIdxA !== -1) return -1;
        if (defaultIdxB !== -1) return 1;
        return a.name.localeCompare(b.name);
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_WALLETS_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToSettlementTransactions(
  onUpdate: (txs: SettlementTransaction[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_TX_COLLECTION), limit(1500));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SettlementTransaction[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          date: typeof d.date === 'string' ? d.date : getTodayIsoDate(),
          entityType:
            d.entityType === 'bank' || d.entityType === 'wallet' || d.entityType === 'daily_cash'
              ? d.entityType
              : 'bank',
          entityId: typeof d.entityId === 'string' ? d.entityId : '',
          entityName: typeof d.entityName === 'string' ? d.entityName : '',
          txType: d.txType === 'debit' ? 'debit' : 'credit',
          category:
            d.category === 'deposit' ||
            d.category === 'withdrawal' ||
            d.category === 'sale' ||
            d.category === 'expense' ||
            d.category === 'transfer' ||
            d.category === 'opening_adjustment' ||
            d.category === 'reversal'
              ? d.category
              : 'deposit',
          amount: typeof d.amount === 'number' ? round2(d.amount) : 0,
          balanceAfter: typeof d.balanceAfter === 'number' ? round2(d.balanceAfter) : 0,
          paymentMode: typeof d.paymentMode === 'string' ? d.paymentMode : '',
          remarks: typeof d.remarks === 'string' ? d.remarks : '',
          refId: typeof d.refId === 'string' ? d.refId : '',
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          createdAtMillis: typeof d.createdAtMillis === 'number' ? d.createdAtMillis : 0,
        });
      }
      list.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.createdAtMillis - a.createdAtMillis;
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_TX_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToSettlementSales(
  onUpdate: (sales: SettlementSaleEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_SALES_COLLECTION), limit(1000));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SettlementSaleEntry[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          date: typeof d.date === 'string' ? d.date : getTodayIsoDate(),
          serviceName: typeof d.serviceName === 'string' ? d.serviceName : 'Service',
          amount: typeof d.amount === 'number' ? round2(d.amount) : 0,
          paymentMode:
            d.paymentMode === 'Bank' ||
            d.paymentMode === 'Wallet' ||
            d.paymentMode === 'UPI' ||
            d.paymentMode === 'Cash'
              ? d.paymentMode
              : 'Cash',
          targetType:
            d.targetType === 'bank' || d.targetType === 'wallet' ? d.targetType : 'none',
          targetId: typeof d.targetId === 'string' ? d.targetId : '',
          targetName: typeof d.targetName === 'string' ? d.targetName : '',
          remarks: typeof d.remarks === 'string' ? d.remarks : '',
          linkedTxId: typeof d.linkedTxId === 'string' ? d.linkedTxId : '',
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          createdAtMillis: typeof d.createdAtMillis === 'number' ? d.createdAtMillis : 0,
        });
      }
      list.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.createdAtMillis - a.createdAtMillis;
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_SALES_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToSettlementExpenses(
  onUpdate: (expenses: SettlementExpenseEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_EXPENSES_COLLECTION), limit(1000));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SettlementExpenseEntry[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        list.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          date: typeof d.date === 'string' ? d.date : getTodayIsoDate(),
          category: typeof d.category === 'string' ? d.category : 'Miscellaneous Expense',
          description: typeof d.description === 'string' ? d.description : '',
          amount: typeof d.amount === 'number' ? round2(d.amount) : 0,
          paymentMode:
            d.paymentMode === 'Bank' ||
            d.paymentMode === 'Wallet' ||
            d.paymentMode === 'UPI' ||
            d.paymentMode === 'Cash'
              ? d.paymentMode
              : 'Cash',
          targetType:
            d.targetType === 'bank' || d.targetType === 'wallet' ? d.targetType : 'none',
          targetId: typeof d.targetId === 'string' ? d.targetId : '',
          targetName: typeof d.targetName === 'string' ? d.targetName : '',
          remarks: typeof d.remarks === 'string' ? d.remarks : '',
          linkedTxId: typeof d.linkedTxId === 'string' ? d.linkedTxId : '',
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          createdAtMillis: typeof d.createdAtMillis === 'number' ? d.createdAtMillis : 0,
        });
      }
      list.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return b.createdAtMillis - a.createdAtMillis;
      });
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_EXPENSES_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeToDailySettlements(
  onUpdate: (dailyMap: Record<string, DailySettlementRecord>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, SETTLEMENT_DAILY_COLLECTION), limit(400));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, DailySettlementRecord> = {};
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        const dateKey = typeof d.date === 'string' ? d.date : docSnap.id;
        map[dateKey] = {
          date: dateKey,
          openingBalance: typeof d.openingBalance === 'number' ? round2(d.openingBalance) : 0,
          openingBalanceOverridden: Boolean(d.openingBalanceOverridden),
          overrideReason: typeof d.overrideReason === 'string' ? d.overrideReason : '',
          totalSales: typeof d.totalSales === 'number' ? round2(d.totalSales) : 0,
          totalExpenses: typeof d.totalExpenses === 'number' ? round2(d.totalExpenses) : 0,
          closingBalance: typeof d.closingBalance === 'number' ? round2(d.closingBalance) : 0,
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
        };
      }
      onUpdate(map);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, SETTLEMENT_DAILY_COLLECTION);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createSettlementAccountInFirestore(
  kind: 'bank' | 'wallet',
  name: string,
  openingBalance: number,
  date: string
): Promise<SettlementAccount> {
  const colName = kind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const trimmedName = name.trim().slice(0, 100);
  if (trimmedName.length < 2) {
    throw new Error('Please enter a valid account/wallet name (at least 2 characters).');
  }
  const safeOpening = round2(openingBalance);
  const safeDate = isValidIsoDate(date) ? date : getTodayIsoDate();
  const id = slugifyAccountId(kind, trimmedName);
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();

  const batch = writeBatch(db);
  const accRef = doc(db, colName, id);
  batch.set(accRef, {
    id,
    name: trimmedName,
    openingBalance: safeOpening,
    currentBalance: safeOpening,
    isDefault: false,
    createdAt: nowDisplay,
    updatedAt: nowDisplay,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  if (safeOpening !== 0) {
    const txId = makeUniqueId('tx-open');
    const txRef = doc(db, SETTLEMENT_TX_COLLECTION, txId);
    batch.set(txRef, {
      id: txId,
      date: safeDate,
      entityType: kind,
      entityId: id,
      entityName: trimmedName,
      txType: safeOpening >= 0 ? 'credit' : 'debit',
      category: 'opening_adjustment',
      amount: Math.abs(safeOpening),
      balanceAfter: safeOpening,
      paymentMode: kind === 'bank' ? 'Bank' : 'Wallet',
      remarks: 'Initial opening balance',
      refId: id,
      createdAt: nowDisplay,
      createdAtMillis: nowMillis,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return {
      id,
      name: trimmedName,
      openingBalance: safeOpening,
      currentBalance: safeOpening,
      isDefault: false,
      createdAt: nowDisplay,
      updatedAt: nowDisplay,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colName}/${id}`);
  }
}

export async function updateSettlementAccountInFirestore(
  kind: 'bank' | 'wallet',
  account: SettlementAccount,
  updates: { name: string; openingBalance: number; reason?: string; date?: string }
): Promise<void> {
  const colName = kind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const trimmedName = updates.name.trim().slice(0, 100);
  if (trimmedName.length < 2) {
    throw new Error('Account/Wallet name must be at least 2 characters.');
  }
  const safeOpening = round2(updates.openingBalance);
  const delta = round2(safeOpening - account.openingBalance);
  const nextCurrent = round2(account.currentBalance + delta);
  const safeDate =
    updates.date && isValidIsoDate(updates.date) ? updates.date : getTodayIsoDate();
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();

  const batch = writeBatch(db);
  const accRef = doc(db, colName, account.id);
  batch.update(accRef, {
    name: trimmedName,
    openingBalance: safeOpening,
    currentBalance: nextCurrent,
    updatedAt: nowDisplay,
    updatedAtTs: serverTimestamp(),
  });

  if (delta !== 0) {
    const txId = makeUniqueId('tx-adj');
    const txRef = doc(db, SETTLEMENT_TX_COLLECTION, txId);
    batch.set(txRef, {
      id: txId,
      date: safeDate,
      entityType: kind,
      entityId: account.id,
      entityName: trimmedName,
      txType: delta > 0 ? 'credit' : 'debit',
      category: 'opening_adjustment',
      amount: Math.abs(delta),
      balanceAfter: nextCurrent,
      paymentMode: kind === 'bank' ? 'Bank' : 'Wallet',
      remarks:
        (updates.reason || '').trim().slice(0, 300) ||
        `Opening balance updated from ${formatRupees(account.openingBalance)} to ${formatRupees(safeOpening)}`,
      refId: account.id,
      createdAt: nowDisplay,
      createdAtMillis: nowMillis,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colName}/${account.id}`);
  }
}

// Soft-archive bank account or wallet (permanent deletion disabled; balance & tx history preserved)
export async function deleteSettlementAccountInFirestore(
  kind: 'bank' | 'wallet',
  accountId: string,
  reason = 'Archived by Admin from Settlement'
): Promise<void> {
  const colName = kind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const docRef = doc(db, colName, accountId);
  const prevSnap = await getDoc(docRef);
  const prev = prevSnap.exists() ? prevSnap.data() : undefined;
  const batch = writeBatch(db);
  batch.update(docRef, {
    ...buildArchivePatch(reason),
    updatedAt: formatDisplayTimestamp(),
  });
  try {
    await batch.commit();
    void logAuditEvent({
      action: 'archive',
      collectionName: colName,
      recordId: accountId,
      recordLabel: `${String(prev?.name || accountId)} (${kind})`,
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colName}/${accountId}`);
  }
}

export async function recordAccountOrWalletEntry(params: {
  kind: 'bank' | 'wallet';
  account: SettlementAccount;
  txType: SettlementTxType;
  amount: number;
  date: string;
  remarks: string;
}): Promise<void> {
  const safeAmount = round2(params.amount);
  if (safeAmount <= 0) {
    throw new Error('Amount must be greater than 0.');
  }
  const safeDate = isValidIsoDate(params.date) ? params.date : getTodayIsoDate();
  const colName =
    params.kind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const accRef = doc(db, colName, params.account.id);
  const accSnap = await getDoc(accRef);
  if (!accSnap.exists()) {
    throw new Error(`${params.account.name} was not found in Firestore.`);
  }
  const liveBalance =
    typeof accSnap.data()?.currentBalance === 'number'
      ? round2(accSnap.data().currentBalance)
      : params.account.currentBalance;

  const nextBalance =
    params.txType === 'credit'
      ? round2(liveBalance + safeAmount)
      : round2(liveBalance - safeAmount);

  const txId = makeUniqueId(params.txType === 'credit' ? 'tx-cr' : 'tx-dr');
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();

  const batch = writeBatch(db);
  batch.update(accRef, {
    currentBalance: nextBalance,
    updatedAt: nowDisplay,
    updatedAtTs: serverTimestamp(),
  });
  batch.set(doc(db, SETTLEMENT_TX_COLLECTION, txId), {
    id: txId,
    date: safeDate,
    entityType: params.kind,
    entityId: params.account.id,
    entityName: params.account.name.slice(0, 120),
    txType: params.txType,
    category: params.txType === 'credit' ? 'deposit' : 'withdrawal',
    amount: safeAmount,
    balanceAfter: nextBalance,
    paymentMode: params.kind === 'bank' ? 'Bank' : 'Wallet',
    remarks: params.remarks.trim().slice(0, 300),
    refId: '',
    createdAt: nowDisplay,
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'create',
      collectionName: SETTLEMENT_TX_COLLECTION,
      recordId: txId,
      recordLabel: `${params.account.name} ${params.txType === 'credit' ? 'Deposit' : 'Withdrawal'} ₹${safeAmount.toFixed(2)}`,
      previousValues: { balance: liveBalance },
      updatedValues: { balance: nextBalance, amount: safeAmount, txType: params.txType, date: safeDate },
      reason: params.remarks.trim(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SETTLEMENT_TX_COLLECTION}/${txId}`);
  }
}

/**
 * Records an internal transfer between any Bank Account and/or Wallet.
 * Strictly NEVER creates a sale or expense entry (Requirement 11).
 */
export async function recordInternalTransferInFirestore(params: {
  fromKind: 'bank' | 'wallet';
  fromAccount: SettlementAccount;
  toKind: 'bank' | 'wallet';
  toAccount: SettlementAccount;
  amount: number;
  date: string;
  remarks: string;
}): Promise<void> {
  if (params.fromKind === params.toKind && params.fromAccount.id === params.toAccount.id) {
    throw new Error('Source and destination accounts cannot be the same.');
  }
  const safeAmount = round2(params.amount);
  if (safeAmount <= 0) {
    throw new Error('Transfer amount must be greater than 0.');
  }
  const safeDate = isValidIsoDate(params.date) ? params.date : getTodayIsoDate();

  const fromCol =
    params.fromKind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const toCol =
    params.toKind === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;

  const fromRef = doc(db, fromCol, params.fromAccount.id);
  const toRef = doc(db, toCol, params.toAccount.id);
  const [fromSnap, toSnap] = await Promise.all([getDoc(fromRef), getDoc(toRef)]);
  if (!fromSnap.exists() || !toSnap.exists()) {
    throw new Error('Selected source or destination account could not be found.');
  }

  const fromLive =
    typeof fromSnap.data()?.currentBalance === 'number'
      ? round2(fromSnap.data().currentBalance)
      : params.fromAccount.currentBalance;
  const toLive =
    typeof toSnap.data()?.currentBalance === 'number'
      ? round2(toSnap.data().currentBalance)
      : params.toAccount.currentBalance;

  const nextFromBalance = round2(fromLive - safeAmount);
  const nextToBalance = round2(toLive + safeAmount);
  const transferRefId = makeUniqueId('xfer');
  const debitTxId = makeUniqueId('tx-xdr');
  const creditTxId = makeUniqueId('tx-xcr');
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();
  const noteSuffix = params.remarks.trim() ? ` · ${params.remarks.trim()}` : '';

  const batch = writeBatch(db);
  batch.update(fromRef, {
    currentBalance: nextFromBalance,
    updatedAt: nowDisplay,
    updatedAtTs: serverTimestamp(),
  });
  batch.update(toRef, {
    currentBalance: nextToBalance,
    updatedAt: nowDisplay,
    updatedAtTs: serverTimestamp(),
  });
  batch.set(doc(db, SETTLEMENT_TX_COLLECTION, debitTxId), {
    id: debitTxId,
    date: safeDate,
    entityType: params.fromKind,
    entityId: params.fromAccount.id,
    entityName: params.fromAccount.name.slice(0, 120),
    txType: 'debit',
    category: 'transfer',
    amount: safeAmount,
    balanceAfter: nextFromBalance,
    paymentMode: 'Internal Transfer',
    remarks: `Transfer to ${params.toAccount.name}${noteSuffix}`.slice(0, 300),
    refId: transferRefId,
    createdAt: nowDisplay,
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });
  batch.set(doc(db, SETTLEMENT_TX_COLLECTION, creditTxId), {
    id: creditTxId,
    date: safeDate,
    entityType: params.toKind,
    entityId: params.toAccount.id,
    entityName: params.toAccount.name.slice(0, 120),
    txType: 'credit',
    category: 'transfer',
    amount: safeAmount,
    balanceAfter: nextToBalance,
    paymentMode: 'Internal Transfer',
    remarks: `Transfer from ${params.fromAccount.name}${noteSuffix}`.slice(0, 300),
    refId: transferRefId,
    createdAt: nowDisplay,
    createdAtMillis: nowMillis + 1,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'create',
      collectionName: SETTLEMENT_TX_COLLECTION,
      recordId: transferRefId,
      recordLabel: `Transfer ${params.fromAccount.name} → ${params.toAccount.name} (₹${safeAmount.toFixed(2)})`,
      updatedValues: { from: params.fromAccount.name, to: params.toAccount.name, amount: safeAmount, date: safeDate },
      reason: params.remarks.trim(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SETTLEMENT_TX_COLLECTION}/${transferRefId}`);
  }
}

export async function createSettlementSaleInFirestore(params: {
  date: string;
  serviceName: string;
  amount: number;
  paymentMode: SettlementPaymentMode;
  targetType: 'none' | 'bank' | 'wallet';
  targetAccount: SettlementAccount | null;
  remarks: string;
}): Promise<string> {
  const safeAmount = round2(params.amount);
  const trimmedService = params.serviceName.trim().slice(0, 160);
  if (!trimmedService) {
    throw new Error('Please enter a service name.');
  }
  if (safeAmount <= 0) {
    throw new Error('Sale amount must be greater than 0.');
  }
  const safeDate = isValidIsoDate(params.date) ? params.date : getTodayIsoDate();
  const saleId = makeUniqueId('sale');
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();

  let linkedTxId = '';
  const batch = writeBatch(db);

  if (params.targetType !== 'none' && params.targetAccount) {
    const colName =
      params.targetType === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
    const accRef = doc(db, colName, params.targetAccount.id);
    const accSnap = await getDoc(accRef);
    if (!accSnap.exists()) {
      throw new Error(`Selected ${params.targetType} account was not found in Firestore.`);
    }
    const liveBalance =
      typeof accSnap.data()?.currentBalance === 'number'
        ? round2(accSnap.data().currentBalance)
        : params.targetAccount.currentBalance;
    const nextBalance = round2(liveBalance + safeAmount);
    linkedTxId = makeUniqueId('tx-sale');

    batch.update(accRef, {
      currentBalance: nextBalance,
      updatedAt: nowDisplay,
      updatedAtTs: serverTimestamp(),
    });
    batch.set(doc(db, SETTLEMENT_TX_COLLECTION, linkedTxId), {
      id: linkedTxId,
      date: safeDate,
      entityType: params.targetType,
      entityId: params.targetAccount.id,
      entityName: params.targetAccount.name.slice(0, 120),
      txType: 'credit',
      category: 'sale',
      amount: safeAmount,
      balanceAfter: nextBalance,
      paymentMode: params.paymentMode,
      remarks: `Sale: ${trimmedService}${params.remarks.trim() ? ` · ${params.remarks.trim()}` : ''}`.slice(
        0,
        300
      ),
      refId: saleId,
      createdAt: nowDisplay,
      createdAtMillis: nowMillis,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  batch.set(doc(db, SETTLEMENT_SALES_COLLECTION, saleId), {
    id: saleId,
    date: safeDate,
    serviceName: trimmedService,
    amount: safeAmount,
    paymentMode: params.paymentMode,
    targetType: params.targetAccount ? params.targetType : 'none',
    targetId: params.targetAccount?.id ?? '',
    targetName: params.targetAccount?.name.slice(0, 120) ?? '',
    remarks: params.remarks.trim().slice(0, 300),
    linkedTxId,
    createdAt: nowDisplay,
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'create',
      collectionName: SETTLEMENT_SALES_COLLECTION,
      recordId: saleId,
      recordLabel: `Sale: ${trimmedService} (₹${safeAmount.toFixed(2)} · ${params.paymentMode})`,
      updatedValues: { date: safeDate, serviceName: trimmedService, amount: safeAmount, paymentMode: params.paymentMode, targetName: params.targetAccount?.name ?? '' },
    });
    return saleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${SETTLEMENT_SALES_COLLECTION}/${saleId}`);
  }
}

// Soft-archive sale entry and append a compensating reversal transaction (never permanently deletes financial records)
export async function deleteSettlementSaleInFirestore(
  sale: SettlementSaleEntry,
  reason = 'Archived sale entry by Admin'
): Promise<void> {
  const actor = getCurrentActorInfo();
  const archivePatch = buildArchivePatch(reason);
  const nowDisplay = formatDisplayTimestamp();
  const batch = writeBatch(db);
  batch.update(doc(db, SETTLEMENT_SALES_COLLECTION, sale.id), archivePatch);

  if (sale.linkedTxId) {
    batch.update(doc(db, SETTLEMENT_TX_COLLECTION, sale.linkedTxId), archivePatch);
  }

  if (sale.targetType !== 'none' && sale.targetId) {
    const colName =
      sale.targetType === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
    const accRef = doc(db, colName, sale.targetId);
    const accSnap = await getDoc(accRef);
    if (accSnap.exists()) {
      const liveBalance =
        typeof accSnap.data()?.currentBalance === 'number'
          ? round2(accSnap.data().currentBalance)
          : 0;
      const nextBalance = round2(liveBalance - sale.amount);
      batch.update(accRef, {
        currentBalance: nextBalance,
        updatedAt: nowDisplay,
        updatedBy: actor.actorEmail,
        updatedAtTs: serverTimestamp(),
      });
      const revTxId = makeUniqueId('tx-rev');
      batch.set(doc(db, SETTLEMENT_TX_COLLECTION, revTxId), {
        id: revTxId,
        date: sale.date || getTodayIsoDate(),
        entityType: sale.targetType,
        entityId: sale.targetId,
        entityName: (sale.targetName || String(accSnap.data()?.name || 'Account')).slice(0, 120),
        txType: 'debit',
        category: 'reversal',
        amount: round2(sale.amount),
        balanceAfter: nextBalance,
        paymentMode: sale.paymentMode,
        remarks: `Reversal for archived sale: ${sale.serviceName}`.slice(0, 300),
        refId: sale.id,
        createdAt: nowDisplay,
        createdAtMillis: Date.now(),
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        updatedAtTs: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'archive',
      collectionName: SETTLEMENT_SALES_COLLECTION,
      recordId: sale.id,
      recordLabel: `Sale: ${sale.serviceName} (₹${sale.amount.toFixed(2)})`,
      previousValues: sale,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SETTLEMENT_SALES_COLLECTION}/${sale.id}`);
  }
}

export async function createSettlementExpenseInFirestore(params: {
  date: string;
  category: string;
  description: string;
  amount: number;
  paymentMode: SettlementPaymentMode;
  targetType: 'none' | 'bank' | 'wallet';
  targetAccount: SettlementAccount | null;
  remarks: string;
}): Promise<string> {
  const safeAmount = round2(params.amount);
  const trimmedCategory = params.category.trim().slice(0, 100);
  const trimmedDesc = params.description.trim().slice(0, 200);
  if (!trimmedCategory) {
    throw new Error('Please select or enter an expense category.');
  }
  if (!trimmedDesc) {
    throw new Error('Please enter an expense description.');
  }
  if (safeAmount <= 0) {
    throw new Error('Expense amount must be greater than 0.');
  }
  const safeDate = isValidIsoDate(params.date) ? params.date : getTodayIsoDate();
  const expenseId = makeUniqueId('exp');
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();

  let linkedTxId = '';
  const batch = writeBatch(db);

  if (params.targetType !== 'none' && params.targetAccount) {
    const colName =
      params.targetType === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
    const accRef = doc(db, colName, params.targetAccount.id);
    const accSnap = await getDoc(accRef);
    if (!accSnap.exists()) {
      throw new Error(`Selected ${params.targetType} account was not found in Firestore.`);
    }
    const liveBalance =
      typeof accSnap.data()?.currentBalance === 'number'
        ? round2(accSnap.data().currentBalance)
        : params.targetAccount.currentBalance;
    const nextBalance = round2(liveBalance - safeAmount);
    linkedTxId = makeUniqueId('tx-exp');

    batch.update(accRef, {
      currentBalance: nextBalance,
      updatedAt: nowDisplay,
      updatedAtTs: serverTimestamp(),
    });
    batch.set(doc(db, SETTLEMENT_TX_COLLECTION, linkedTxId), {
      id: linkedTxId,
      date: safeDate,
      entityType: params.targetType,
      entityId: params.targetAccount.id,
      entityName: params.targetAccount.name.slice(0, 120),
      txType: 'debit',
      category: 'expense',
      amount: safeAmount,
      balanceAfter: nextBalance,
      paymentMode: params.paymentMode,
      remarks: `Expense (${trimmedCategory}): ${trimmedDesc}`.slice(0, 300),
      refId: expenseId,
      createdAt: nowDisplay,
      createdAtMillis: nowMillis,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  batch.set(doc(db, SETTLEMENT_EXPENSES_COLLECTION, expenseId), {
    id: expenseId,
    date: safeDate,
    category: trimmedCategory,
    description: trimmedDesc,
    amount: safeAmount,
    paymentMode: params.paymentMode,
    targetType: params.targetAccount ? params.targetType : 'none',
    targetId: params.targetAccount?.id ?? '',
    targetName: params.targetAccount?.name.slice(0, 120) ?? '',
    remarks: params.remarks.trim().slice(0, 300),
    linkedTxId,
    createdAt: nowDisplay,
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'create',
      collectionName: SETTLEMENT_EXPENSES_COLLECTION,
      recordId: expenseId,
      recordLabel: `Expense (${trimmedCategory}): ${trimmedDesc} (₹${safeAmount.toFixed(2)})`,
      updatedValues: { date: safeDate, category: trimmedCategory, description: trimmedDesc, amount: safeAmount, paymentMode: params.paymentMode },
    });
    return expenseId;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `${SETTLEMENT_EXPENSES_COLLECTION}/${expenseId}`
    );
  }
}

// Soft-archive expense entry and append a compensating reversal transaction (never permanently deletes financial records)
export async function deleteSettlementExpenseInFirestore(
  expense: SettlementExpenseEntry,
  reason = 'Archived expense entry by Admin'
): Promise<void> {
  const actor = getCurrentActorInfo();
  const archivePatch = buildArchivePatch(reason);
  const nowDisplay = formatDisplayTimestamp();
  const batch = writeBatch(db);
  batch.update(doc(db, SETTLEMENT_EXPENSES_COLLECTION, expense.id), archivePatch);

  if (expense.linkedTxId) {
    batch.update(doc(db, SETTLEMENT_TX_COLLECTION, expense.linkedTxId), archivePatch);
  }

  if (expense.targetType !== 'none' && expense.targetId) {
    const colName =
      expense.targetType === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
    const accRef = doc(db, colName, expense.targetId);
    const accSnap = await getDoc(accRef);
    if (accSnap.exists()) {
      const liveBalance =
        typeof accSnap.data()?.currentBalance === 'number'
          ? round2(accSnap.data().currentBalance)
          : 0;
      const nextBalance = round2(liveBalance + expense.amount);
      batch.update(accRef, {
        currentBalance: nextBalance,
        updatedAt: nowDisplay,
        updatedBy: actor.actorEmail,
        updatedAtTs: serverTimestamp(),
      });
      const revTxId = makeUniqueId('tx-rev');
      batch.set(doc(db, SETTLEMENT_TX_COLLECTION, revTxId), {
        id: revTxId,
        date: expense.date || getTodayIsoDate(),
        entityType: expense.targetType,
        entityId: expense.targetId,
        entityName: (expense.targetName || String(accSnap.data()?.name || 'Account')).slice(0, 120),
        txType: 'credit',
        category: 'reversal',
        amount: round2(expense.amount),
        balanceAfter: nextBalance,
        paymentMode: expense.paymentMode,
        remarks: `Reversal for archived expense: ${expense.description}`.slice(0, 300),
        refId: expense.id,
        createdAt: nowDisplay,
        createdAtMillis: Date.now(),
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        updatedAtTs: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'archive',
      collectionName: SETTLEMENT_EXPENSES_COLLECTION,
      recordId: expense.id,
      recordLabel: `Expense (${expense.category}): ${expense.description} (₹${expense.amount.toFixed(2)})`,
      previousValues: expense,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${SETTLEMENT_EXPENSES_COLLECTION}/${expense.id}`
    );
  }
}

// Soft-archive manual deposit/withdrawal transaction and append a compensating reversal entry
export async function deleteManualTransactionInFirestore(
  tx: SettlementTransaction,
  reason = 'Archived manual transaction by Admin'
): Promise<void> {
  if (tx.category !== 'deposit' && tx.category !== 'withdrawal') {
    throw new Error(
      'Linked sale, expense, transfer, or adjustment transactions cannot be archived directly from here.'
    );
  }
  if (tx.entityType !== 'bank' && tx.entityType !== 'wallet') {
    throw new Error('Only bank or wallet deposit/withdrawal entries can be reversed here.');
  }

  const colName =
    tx.entityType === 'bank' ? SETTLEMENT_BANKS_COLLECTION : SETTLEMENT_WALLETS_COLLECTION;
  const accRef = doc(db, colName, tx.entityId);
  const accSnap = await getDoc(accRef);
  const actor = getCurrentActorInfo();
  const nowDisplay = formatDisplayTimestamp();

  const batch = writeBatch(db);
  batch.update(doc(db, SETTLEMENT_TX_COLLECTION, tx.id), buildArchivePatch(reason));
  if (accSnap.exists()) {
    const liveBalance =
      typeof accSnap.data()?.currentBalance === 'number'
        ? round2(accSnap.data().currentBalance)
        : 0;
    const reversed =
      tx.txType === 'credit'
        ? round2(liveBalance - tx.amount)
        : round2(liveBalance + tx.amount);
    batch.update(accRef, {
      currentBalance: reversed,
      updatedAt: nowDisplay,
      updatedBy: actor.actorEmail,
      updatedAtTs: serverTimestamp(),
    });
    const revTxId = makeUniqueId('tx-rev');
    batch.set(doc(db, SETTLEMENT_TX_COLLECTION, revTxId), {
      id: revTxId,
      date: tx.date || getTodayIsoDate(),
      entityType: tx.entityType,
      entityId: tx.entityId,
      entityName: tx.entityName.slice(0, 120),
      txType: tx.txType === 'credit' ? 'debit' : 'credit',
      category: 'reversal',
      amount: round2(tx.amount),
      balanceAfter: reversed,
      paymentMode: tx.paymentMode || (tx.entityType === 'bank' ? 'Bank' : 'Wallet'),
      remarks: `Reversal for archived ${tx.category} (${tx.id})`.slice(0, 300),
      refId: tx.id,
      createdAt: nowDisplay,
      createdAtMillis: Date.now(),
      createdBy: actor.actorEmail,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'archive',
      collectionName: SETTLEMENT_TX_COLLECTION,
      recordId: tx.id,
      recordLabel: `${tx.entityName} ${tx.category} ₹${tx.amount.toFixed(2)}`,
      previousValues: tx,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${SETTLEMENT_TX_COLLECTION}/${tx.id}`);
  }
}

/**
 * Authorized Shop Owner edit for Daily Settlement Opening Balance with full audit log.
 */
export async function saveDailyOpeningBalanceOverride(params: {
  date: string;
  previousOpeningBalance: number;
  newOpeningBalance: number;
  totalSales: number;
  totalExpenses: number;
  reason: string;
}): Promise<void> {
  const safeDate = isValidIsoDate(params.date) ? params.date : getTodayIsoDate();
  const safeNewOpening = round2(params.newOpeningBalance);
  const safeSales = round2(params.totalSales);
  const safeExpenses = round2(params.totalExpenses);
  const closingBalance = round2(safeNewOpening + safeSales - safeExpenses);
  const delta = round2(safeNewOpening - params.previousOpeningBalance);
  const trimmedReason =
    params.reason.trim().slice(0, 300) ||
    `Opening balance edited by Shop Owner (${formatRupees(params.previousOpeningBalance)} -> ${formatRupees(safeNewOpening)})`;

  const dailyRef = doc(db, SETTLEMENT_DAILY_COLLECTION, safeDate);
  const existingSnap = await getDoc(dailyRef);
  const nowDisplay = formatDisplayTimestamp();
  const nowMillis = Date.now();
  const txId = makeUniqueId('tx-daily-open');

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    batch.update(dailyRef, {
      openingBalance: safeNewOpening,
      openingBalanceOverridden: true,
      overrideReason: trimmedReason,
      totalSales: safeSales,
      totalExpenses: safeExpenses,
      closingBalance,
      updatedAt: nowDisplay,
      updatedAtTs: serverTimestamp(),
    });
  } else {
    batch.set(dailyRef, {
      date: safeDate,
      openingBalance: safeNewOpening,
      openingBalanceOverridden: true,
      overrideReason: trimmedReason,
      totalSales: safeSales,
      totalExpenses: safeExpenses,
      closingBalance,
      updatedAt: nowDisplay,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  batch.set(doc(db, SETTLEMENT_TX_COLLECTION, txId), {
    id: txId,
    date: safeDate,
    entityType: 'daily_cash',
    entityId: safeDate,
    entityName: `Daily Settlement (${safeDate})`,
    txType: delta >= 0 ? 'credit' : 'debit',
    category: 'opening_adjustment',
    amount: Math.abs(delta),
    balanceAfter: safeNewOpening,
    paymentMode: 'Opening Balance Edit',
    remarks: trimmedReason,
    refId: safeDate,
    createdAt: nowDisplay,
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });

  try {
    await batch.commit();
    void logAuditEvent({
      action: 'update',
      collectionName: SETTLEMENT_DAILY_COLLECTION,
      recordId: safeDate,
      recordLabel: `Daily Opening Balance Override (${safeDate})`,
      previousValues: { openingBalance: params.previousOpeningBalance },
      updatedValues: { openingBalance: safeNewOpening, closingBalance },
      reason: trimmedReason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SETTLEMENT_DAILY_COLLECTION}/${safeDate}`);
  }
}

export async function saveDailySettlementSnapshot(
  computed: ComputedDailySettlement
): Promise<void> {
  const safeDate = isValidIsoDate(computed.date) ? computed.date : getTodayIsoDate();
  const dailyRef = doc(db, SETTLEMENT_DAILY_COLLECTION, safeDate);
  const existingSnap = await getDoc(dailyRef);
  const nowDisplay = formatDisplayTimestamp();

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    batch.update(dailyRef, {
      openingBalance: round2(computed.previousClosingBalance),
      openingBalanceOverridden: Boolean(computed.openingBalanceOverridden),
      overrideReason: computed.overrideReason.slice(0, 300),
      totalSales: round2(computed.todaySales),
      totalExpenses: round2(computed.todayExpenses),
      closingBalance: round2(computed.todayClosingBalance),
      updatedAt: nowDisplay,
      updatedAtTs: serverTimestamp(),
    });
  } else {
    batch.set(dailyRef, {
      date: safeDate,
      openingBalance: round2(computed.previousClosingBalance),
      openingBalanceOverridden: Boolean(computed.openingBalanceOverridden),
      overrideReason: computed.overrideReason.slice(0, 300),
      totalSales: round2(computed.todaySales),
      totalExpenses: round2(computed.todayExpenses),
      closingBalance: round2(computed.todayClosingBalance),
      updatedAt: nowDisplay,
      createdAtTs: serverTimestamp(),
      updatedAtTs: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SETTLEMENT_DAILY_COLLECTION}/${safeDate}`);
  }
}

/**
 * Deterministic Daily Carry-Forward Calculation Engine:
 * Walks every date chronologically up through targetDate so:
 *   Today's Closing Balance = Previous Closing Balance + Today's Sales - Today's Expenses
 * Automatically carries forward previous day's closing balance to next day's opening balance,
 * while honoring any Shop Owner authorized opening balance override on a specific date.
 */
export function computeDailySettlementChain(
  sales: SettlementSaleEntry[],
  expenses: SettlementExpenseEntry[],
  dailyMap: Record<string, DailySettlementRecord>,
  includeDates: string[] = []
): Record<string, ComputedDailySettlement> {
  const salesByDate = new Map<string, { sum: number; count: number }>();
  const expensesByDate = new Map<string, { sum: number; count: number }>();
  const allDatesSet = new Set<string>(includeDates.filter(isValidIsoDate));

  for (const s of sales) {
    if (!isValidIsoDate(s.date)) continue;
    allDatesSet.add(s.date);
    const cur = salesByDate.get(s.date) ?? { sum: 0, count: 0 };
    cur.sum = round2(cur.sum + s.amount);
    cur.count += 1;
    salesByDate.set(s.date, cur);
  }

  for (const e of expenses) {
    if (!isValidIsoDate(e.date)) continue;
    allDatesSet.add(e.date);
    const cur = expensesByDate.get(e.date) ?? { sum: 0, count: 0 };
    cur.sum = round2(cur.sum + e.amount);
    cur.count += 1;
    expensesByDate.set(e.date, cur);
  }

  for (const dateKey of Object.keys(dailyMap)) {
    if (isValidIsoDate(dateKey)) allDatesSet.add(dateKey);
  }

  const sortedDates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
  const result: Record<string, ComputedDailySettlement> = {};

  let runningClosing = 0;
  let lastDate: string | null = null;

  for (const dateKey of sortedDates) {
    const savedDaily = dailyMap[dateKey];
    const overridden = Boolean(savedDaily?.openingBalanceOverridden);
    const previousClosingBalance = overridden
      ? round2(savedDaily.openingBalance)
      : round2(runningClosing);
    const salesInfo = salesByDate.get(dateKey) ?? { sum: 0, count: 0 };
    const expensesInfo = expensesByDate.get(dateKey) ?? { sum: 0, count: 0 };
    const todayClosingBalance = round2(
      previousClosingBalance + salesInfo.sum - expensesInfo.sum
    );

    result[dateKey] = {
      date: dateKey,
      previousClosingBalance,
      openingBalanceOverridden: overridden,
      overrideReason: savedDaily?.overrideReason ?? '',
      todaySales: salesInfo.sum,
      todayExpenses: expensesInfo.sum,
      todayClosingBalance,
      salesCount: salesInfo.count,
      expensesCount: expensesInfo.count,
      carriedFromDate: overridden ? null : lastDate,
    };

    runningClosing = todayClosingBalance;
    lastDate = dateKey;
  }

  return result;
}

export function getComputedDailySettlement(
  targetDate: string,
  sales: SettlementSaleEntry[],
  expenses: SettlementExpenseEntry[],
  dailyMap: Record<string, DailySettlementRecord>
): ComputedDailySettlement {
  const safeDate = isValidIsoDate(targetDate) ? targetDate : getTodayIsoDate();
  const chain = computeDailySettlementChain(sales, expenses, dailyMap, [safeDate]);
  return (
    chain[safeDate] ?? {
      date: safeDate,
      previousClosingBalance: 0,
      openingBalanceOverridden: false,
      overrideReason: '',
      todaySales: 0,
      todayExpenses: 0,
      todayClosingBalance: 0,
      salesCount: 0,
      expensesCount: 0,
      carriedFromDate: null,
    }
  );
}

export function getMonthlySettlementRows(
  yearMonth: string,
  sales: SettlementSaleEntry[],
  expenses: SettlementExpenseEntry[],
  dailyMap: Record<string, DailySettlementRecord>
): ComputedDailySettlement[] {
  const chain = computeDailySettlementChain(sales, expenses, dailyMap);
  return Object.values(chain)
    .filter((row) => row.date.startsWith(yearMonth))
    .sort((a, b) => a.date.localeCompare(b.date));
}
