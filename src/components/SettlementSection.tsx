import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Building2,
  Calendar,
  CheckCircle2,
  Cloud,
  Edit3,
  FileBarChart2,
  History,
  Landmark,
  Plus,
  Save,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { ALL_BILLABLE_SERVICES } from '../data/businessData';
import { SHOP_OWNER_EMAIL } from '../firebase';
import {
  computeDailySettlementChain,
  createSettlementAccountInFirestore,
  createSettlementExpenseInFirestore,
  createSettlementSaleInFirestore,
  DEFAULT_EXPENSE_CATEGORIES,
  deleteManualTransactionInFirestore,
  deleteSettlementAccountInFirestore,
  deleteSettlementExpenseInFirestore,
  deleteSettlementSaleInFirestore,
  ensureDefaultSettlementAccounts,
  formatRupees,
  formatSettlementError,
  getComputedDailySettlement,
  getTodayIsoDate,
  recordAccountOrWalletEntry,
  recordInternalTransferInFirestore,
  round2,
  saveDailyOpeningBalanceOverride,
  saveDailySettlementSnapshot,
  subscribeToDailySettlements,
  subscribeToSettlementBankAccounts,
  subscribeToSettlementExpenses,
  subscribeToSettlementSales,
  subscribeToSettlementTransactions,
  subscribeToSettlementWallets,
  updateSettlementAccountInFirestore,
  type DailySettlementRecord,
  type SettlementAccount,
  type SettlementExpenseEntry,
  type SettlementPaymentMode,
  type SettlementSaleEntry,
  type SettlementTransaction,
  type SettlementTxType,
} from '../utils/settlementFirestore';
import { SettlementReportsTab } from './SettlementReportsTab';

type SettlementSubTab =
  | 'daily'
  | 'accounts'
  | 'wallets'
  | 'sales'
  | 'expenses'
  | 'reports';

const PAYMENT_MODES: SettlementPaymentMode[] = ['Cash', 'Bank', 'Wallet', 'UPI'];

export function SettlementSection() {
  const {
    isAdmin,
    isFirebaseShopOwner,
    connectCloudOwnerSync,
    signingIn,
  } = useShopAuth();

  const [subTab, setSubTab] = useState<SettlementSubTab>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIsoDate());

  // Live Firestore state
  const [bankAccounts, setBankAccounts] = useState<SettlementAccount[]>([]);
  const [wallets, setWallets] = useState<SettlementAccount[]>([]);
  const [transactions, setTransactions] = useState<SettlementTransaction[]>([]);
  const [sales, setSales] = useState<SettlementSaleEntry[]>([]);
  const [expenses, setExpenses] = useState<SettlementExpenseEntry[]>([]);
  const [dailyMap, setDailyMap] = useState<Record<string, DailySettlementRecord>>({});
  const [loadingData, setLoadingData] = useState(false);

  // Feedback & busy states
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [busyAction, setBusyAction] = useState(false);
  const saveLockRef = useRef(false);
  const seededOnceRef = useRef(false);

  // Sales entry form state
  const [saleDate, setSaleDate] = useState<string>(getTodayIsoDate());
  const [saleServiceName, setSaleServiceName] = useState('');
  const [saleAmount, setSaleAmount] = useState('');
  const [salePaymentMode, setSalePaymentMode] = useState<SettlementPaymentMode>('Cash');
  const [saleTargetId, setSaleTargetId] = useState('');
  const [saleRemarks, setSaleRemarks] = useState('');
  const [salesSearch, setSalesSearch] = useState('');

  // Expense entry form state
  const [expenseDate, setExpenseDate] = useState<string>(getTodayIsoDate());
  const [expenseCategory, setExpenseCategory] = useState<string>(DEFAULT_EXPENSE_CATEGORIES[0]);
  const [expenseCustomCategory, setExpenseCustomCategory] = useState('');
  const [expenseDescription, setExpenseDescription] = useState('');
  const [expenseAmount, setExpenseAmount] = useState('');
  const [expensePaymentMode, setExpensePaymentMode] = useState<SettlementPaymentMode>('Cash');
  const [expenseTargetId, setExpenseTargetId] = useState('');
  const [expenseRemarks, setExpenseRemarks] = useState('');
  const [expenseSearch, setExpenseSearch] = useState('');

  // Account / Wallet add-edit modal
  const [accountModal, setAccountModal] = useState<{
    mode: 'add' | 'edit';
    kind: 'bank' | 'wallet';
    account?: SettlementAccount;
  } | null>(null);
  const [accNameInput, setAccNameInput] = useState('');
  const [accOpeningInput, setAccOpeningInput] = useState('0');
  const [accEditReason, setAccEditReason] = useState('');

  // Credit / Debit entry modal
  const [txModal, setTxModal] = useState<{
    kind: 'bank' | 'wallet';
    account: SettlementAccount;
    txType: SettlementTxType;
  } | null>(null);
  const [txAmountInput, setTxAmountInput] = useState('');
  const [txDateInput, setTxDateInput] = useState<string>(getTodayIsoDate());
  const [txRemarksInput, setTxRemarksInput] = useState('');

  // Internal Transfer modal (Bank <-> Bank, Bank <-> Wallet, Wallet <-> Wallet)
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferFromKind, setTransferFromKind] = useState<'bank' | 'wallet'>('bank');
  const [transferFromId, setTransferFromId] = useState('');
  const [transferToKind, setTransferToKind] = useState<'bank' | 'wallet'>('wallet');
  const [transferToId, setTransferToId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState<string>(getTodayIsoDate());
  const [transferRemarks, setTransferRemarks] = useState('');

  // History viewer modal
  const [historyModal, setHistoryModal] = useState<{
    kind: 'bank' | 'wallet' | 'daily_cash';
    entityId?: string;
    title: string;
  } | null>(null);

  // Opening Balance Override modal
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingValueInput, setOpeningValueInput] = useState('');
  const [openingReasonInput, setOpeningReasonInput] = useState('');

  // Confirmation modal (no window.confirm)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const flatServiceSuggestions = useMemo(() => {
    const names = new Set<string>();
    for (const cat of ALL_BILLABLE_SERVICES) {
      for (const item of cat.items) {
        names.add(item);
      }
    }
    return Array.from(names);
  }, []);

  // Sync entry form dates when global selectedDate changes
  useEffect(() => {
    setSaleDate(selectedDate);
    setExpenseDate(selectedDate);
    setTxDateInput(selectedDate);
    setTransferDate(selectedDate);
  }, [selectedDate]);

  // Subscribe to all Settlement Firestore collections when verified Shop Owner is connected
  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner) {
      return;
    }

    setLoadingData(true);
    let active = true;

    const onSubError = (err: Error) => {
      if (!active) return;
      setFeedback({ type: 'error', text: formatSettlementError(err) });
      setLoadingData(false);
    };

    const unsubBanks = subscribeToSettlementBankAccounts((list) => {
      if (!active) return;
      setBankAccounts(list);
      setLoadingData(false);
      if (!seededOnceRef.current) {
        seededOnceRef.current = true;
        void ensureDefaultSettlementAccounts().catch((err) => {
          if (active) {
            seededOnceRef.current = false;
            setFeedback({ type: 'error', text: formatSettlementError(err) });
          }
        });
      }
    }, onSubError);
    const unsubWallets = subscribeToSettlementWallets((list) => {
      if (!active) return;
      setWallets(list);
    }, onSubError);
    const unsubTx = subscribeToSettlementTransactions((list) => {
      if (!active) return;
      setTransactions(list);
    }, onSubError);
    const unsubSales = subscribeToSettlementSales((list) => {
      if (!active) return;
      setSales(list);
    }, onSubError);
    const unsubExpenses = subscribeToSettlementExpenses((list) => {
      if (!active) return;
      setExpenses(list);
    }, onSubError);
    const unsubDaily = subscribeToDailySettlements((map) => {
      if (!active) return;
      setDailyMap(map);
    }, onSubError);

    return () => {
      active = false;
      unsubBanks();
      unsubWallets();
      unsubTx();
      unsubSales();
      unsubExpenses();
      unsubDaily();
    };
  }, [isAdmin, isFirebaseShopOwner]);

  // Strict Financial Totals (NEVER mix Bank Accounts and Wallets!)
  const totalAccountBalance = useMemo(
    () => round2(bankAccounts.reduce((acc, a) => acc + a.currentBalance, 0)),
    [bankAccounts]
  );

  const totalWalletBalance = useMemo(
    () => round2(wallets.reduce((acc, w) => acc + w.currentBalance, 0)),
    [wallets]
  );

  const dailySummary = useMemo(
    () => getComputedDailySettlement(selectedDate, sales, expenses, dailyMap),
    [selectedDate, sales, expenses, dailyMap]
  );

  // Automatic debounced Firebase Cloud sync (2s) for Daily Settlement Closing — skips no-op writes
  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner || loadingData) return;
    const existingStored = dailyMap[selectedDate];
    const hasDayActivity =
      dailySummary.todaySales > 0 ||
      dailySummary.todayExpenses > 0 ||
      dailySummary.openingBalanceOverridden ||
      Boolean(existingStored);
    if (!hasDayActivity) return;

    const alreadySynced =
      Boolean(existingStored) &&
      round2(existingStored.openingBalance) === round2(dailySummary.previousClosingBalance) &&
      round2(existingStored.totalSales) === round2(dailySummary.todaySales) &&
      round2(existingStored.totalExpenses) === round2(dailySummary.todayExpenses) &&
      round2(existingStored.closingBalance) === round2(dailySummary.todayClosingBalance) &&
      existingStored.openingBalanceOverridden === dailySummary.openingBalanceOverridden &&
      (existingStored.overrideReason ?? '') === (dailySummary.overrideReason ?? '');
    if (alreadySynced) return;

    const timer = window.setTimeout(() => {
      if (saveLockRef.current) return;
      void saveDailySettlementSnapshot(dailySummary).catch(() => {
        // Non-blocking auto-sync; manual Save Daily Closing button remains available
      });
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [isAdmin, isFirebaseShopOwner, loadingData, selectedDate, dailySummary, dailyMap]);

  const recentDailyHistory = useMemo(() => {
    const chain = computeDailySettlementChain(sales, expenses, dailyMap, [selectedDate]);
    return Object.values(chain)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 14);
  }, [sales, expenses, dailyMap, selectedDate]);

  const selectedDateSales = useMemo(
    () => sales.filter((s) => s.date === selectedDate),
    [sales, selectedDate]
  );

  const selectedDateExpenses = useMemo(
    () => expenses.filter((e) => e.date === selectedDate),
    [expenses, selectedDate]
  );

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    return selectedDateSales.filter((s) => {
      if (!q) return true;
      return (
        s.serviceName.toLowerCase().includes(q) ||
        s.paymentMode.toLowerCase().includes(q) ||
        s.targetName.toLowerCase().includes(q) ||
        s.remarks.toLowerCase().includes(q)
      );
    });
  }, [selectedDateSales, salesSearch]);

  const filteredExpenses = useMemo(() => {
    const q = expenseSearch.trim().toLowerCase();
    return selectedDateExpenses.filter((e) => {
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        e.description.toLowerCase().includes(q) ||
        e.paymentMode.toLowerCase().includes(q) ||
        e.targetName.toLowerCase().includes(q) ||
        e.remarks.toLowerCase().includes(q)
      );
    });
  }, [selectedDateExpenses, expenseSearch]);

  const historyTransactions = useMemo(() => {
    if (!historyModal) return [];
    return transactions.filter((t) => {
      if (t.entityType !== historyModal.kind) return false;
      if (historyModal.entityId && t.entityId !== historyModal.entityId) return false;
      return true;
    });
  }, [transactions, historyModal]);

  const showSuccess = (text: string) => setFeedback({ type: 'success', text });
  const showError = (text: string) => setFeedback({ type: 'error', text });

  const requireCloudOwner = (): boolean => {
    if (!isFirebaseShopOwner) {
      showError(
        `Connect Firebase Owner Cloud (${SHOP_OWNER_EMAIL}) first using the Google Sign-in button above to save permanently to Firestore.`
      );
      return false;
    }
    return true;
  };

  // Handlers
  const openAddAccountModal = (kind: 'bank' | 'wallet') => {
    setAccountModal({ mode: 'add', kind });
    setAccNameInput('');
    setAccOpeningInput('0');
    setAccEditReason('');
  };

  const openEditAccountModal = (kind: 'bank' | 'wallet', account: SettlementAccount) => {
    setAccountModal({ mode: 'edit', kind, account });
    setAccNameInput(account.name);
    setAccOpeningInput(String(account.openingBalance));
    setAccEditReason('');
  };

  const handleSaveAccountModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!accountModal || !requireCloudOwner() || saveLockRef.current) return;

    const trimmed = accNameInput.trim();
    const opening = Number(accOpeningInput || '0');
    if (trimmed.length < 2) {
      showError('Please enter an account/wallet name (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(opening)) {
      showError('Please enter a valid numeric opening balance.');
      return;
    }

    const existingList = accountModal.kind === 'bank' ? bankAccounts : wallets;
    const duplicate = existingList.some(
      (item) =>
        item.name.trim().toLowerCase() === trimmed.toLowerCase() &&
        item.id !== accountModal.account?.id
    );
    if (duplicate) {
      showError(
        `A ${accountModal.kind === 'bank' ? 'bank account' : 'wallet'} named "${trimmed}" already exists.`
      );
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      if (accountModal.mode === 'add') {
        await createSettlementAccountInFirestore(accountModal.kind, trimmed, opening, selectedDate);
        showSuccess(
          `${accountModal.kind === 'bank' ? 'Bank account' : 'Wallet'} "${trimmed}" added and saved to Firestore.`
        );
      } else if (accountModal.account) {
        await updateSettlementAccountInFirestore(accountModal.kind, accountModal.account, {
          name: trimmed,
          openingBalance: opening,
          reason: accEditReason,
          date: selectedDate,
        });
        showSuccess(`"${trimmed}" updated permanently in Firestore.`);
      }
      setAccountModal(null);
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const openTxModal = (
    kind: 'bank' | 'wallet',
    account: SettlementAccount,
    txType: SettlementTxType
  ) => {
    setTxModal({ kind, account, txType });
    setTxAmountInput('');
    setTxDateInput(selectedDate);
    setTxRemarksInput('');
  };

  const handleSaveTxModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!txModal || !requireCloudOwner() || saveLockRef.current) return;

    const amt = Number(txAmountInput);
    if (!Number.isFinite(amt) || amt <= 0) {
      showError('Please enter a valid amount greater than 0.');
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await recordAccountOrWalletEntry({
        kind: txModal.kind,
        account: txModal.account,
        txType: txModal.txType,
        amount: amt,
        date: txDateInput,
        remarks: txRemarksInput,
      });
      showSuccess(
        `${txModal.txType === 'credit' ? 'Credit / Deposit' : 'Debit / Withdrawal'} of ${formatRupees(amt)} saved for ${txModal.account.name}.`
      );
      setTxModal(null);
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const openTransferModal = () => {
    setTransferFromKind('bank');
    setTransferFromId(bankAccounts[0]?.id ?? '');
    setTransferToKind('wallet');
    setTransferToId(wallets[0]?.id ?? '');
    setTransferAmount('');
    setTransferDate(selectedDate);
    setTransferRemarks('');
    setTransferModalOpen(true);
  };

  const handleSaveTransfer = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireCloudOwner() || saveLockRef.current) return;

    const fromList = transferFromKind === 'bank' ? bankAccounts : wallets;
    const toList = transferToKind === 'bank' ? bankAccounts : wallets;
    const fromAcc = fromList.find((a) => a.id === transferFromId);
    const toAcc = toList.find((a) => a.id === transferToId);
    const amt = Number(transferAmount);

    if (!fromAcc || !toAcc) {
      showError('Please select both source and destination accounts.');
      return;
    }
    if (transferFromKind === transferToKind && fromAcc.id === toAcc.id) {
      showError('Source and destination must be different accounts.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      showError('Please enter a valid transfer amount greater than 0.');
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await recordInternalTransferInFirestore({
        fromKind: transferFromKind,
        fromAccount: fromAcc,
        toKind: transferToKind,
        toAccount: toAcc,
        amount: amt,
        date: transferDate,
        remarks: transferRemarks,
      });
      showSuccess(
        `Transferred ${formatRupees(amt)} from ${fromAcc.name} to ${toAcc.name} (not counted as sales or expense).`
      );
      setTransferModalOpen(false);
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const handleAddSale = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireCloudOwner() || saveLockRef.current) return;

    const trimmedService = saleServiceName.trim();
    const amt = Number(saleAmount);
    if (!trimmedService) {
      showError('Please enter the Service Name.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      showError('Please enter a valid Sale Amount greater than 0.');
      return;
    }

    let targetType: 'none' | 'bank' | 'wallet' = 'none';
    let targetAccount: SettlementAccount | null = null;
    if (salePaymentMode === 'Bank' || salePaymentMode === 'UPI') {
      if (saleTargetId) {
        targetAccount = bankAccounts.find((b) => b.id === saleTargetId) ?? null;
        if (targetAccount) targetType = 'bank';
      } else if (salePaymentMode === 'Bank') {
        showError('Please select a Bank Account for Bank payment mode.');
        return;
      }
    } else if (salePaymentMode === 'Wallet') {
      targetAccount = wallets.find((w) => w.id === saleTargetId) ?? null;
      if (!targetAccount) {
        showError('Please select a Wallet for Wallet payment mode.');
        return;
      }
      targetType = 'wallet';
    }

    // Duplicate prevention: reject identical entry submitted within the last 15 seconds
    const nowMs = Date.now();
    const recentDup = sales.find(
      (s) =>
        s.date === saleDate &&
        s.serviceName.toLowerCase() === trimmedService.toLowerCase() &&
        round2(s.amount) === round2(amt) &&
        s.paymentMode === salePaymentMode &&
        s.targetId === (targetAccount?.id ?? '') &&
        Math.abs(nowMs - s.createdAtMillis) < 15_000
    );
    if (recentDup) {
      showError('Duplicate entry prevented: an identical sale was just saved seconds ago.');
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await createSettlementSaleInFirestore({
        date: saleDate,
        serviceName: trimmedService,
        amount: amt,
        paymentMode: salePaymentMode,
        targetType,
        targetAccount,
        remarks: saleRemarks,
      });
      setSelectedDate(saleDate);
      setSaleServiceName('');
      setSaleAmount('');
      setSaleRemarks('');
      showSuccess(
        `Sale of ${formatRupees(amt)} (${trimmedService}) saved permanently to Firestore.`
      );
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const handleAddExpense = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireCloudOwner() || saveLockRef.current) return;

    const finalCategory =
      expenseCategory === '__custom__' ? expenseCustomCategory.trim() : expenseCategory.trim();
    const trimmedDesc = expenseDescription.trim();
    const amt = Number(expenseAmount);

    if (!finalCategory) {
      showError('Please select or enter an Expense Category.');
      return;
    }
    if (!trimmedDesc) {
      showError('Please enter an Expense Description.');
      return;
    }
    if (!Number.isFinite(amt) || amt <= 0) {
      showError('Please enter a valid Expense Amount greater than 0.');
      return;
    }

    let targetType: 'none' | 'bank' | 'wallet' = 'none';
    let targetAccount: SettlementAccount | null = null;
    if (expensePaymentMode === 'Bank' || expensePaymentMode === 'UPI') {
      if (expenseTargetId) {
        targetAccount = bankAccounts.find((b) => b.id === expenseTargetId) ?? null;
        if (targetAccount) targetType = 'bank';
      } else if (expensePaymentMode === 'Bank') {
        showError('Please select a Bank Account for Bank payment mode.');
        return;
      }
    } else if (expensePaymentMode === 'Wallet') {
      targetAccount = wallets.find((w) => w.id === expenseTargetId) ?? null;
      if (!targetAccount) {
        showError('Please select a Wallet for Wallet payment mode.');
        return;
      }
      targetType = 'wallet';
    }

    const nowMs = Date.now();
    const recentDup = expenses.find(
      (ex) =>
        ex.date === expenseDate &&
        ex.category.toLowerCase() === finalCategory.toLowerCase() &&
        ex.description.toLowerCase() === trimmedDesc.toLowerCase() &&
        round2(ex.amount) === round2(amt) &&
        ex.paymentMode === expensePaymentMode &&
        Math.abs(nowMs - ex.createdAtMillis) < 15_000
    );
    if (recentDup) {
      showError('Duplicate entry prevented: an identical expense was just saved seconds ago.');
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await createSettlementExpenseInFirestore({
        date: expenseDate,
        category: finalCategory,
        description: trimmedDesc,
        amount: amt,
        paymentMode: expensePaymentMode,
        targetType,
        targetAccount,
        remarks: expenseRemarks,
      });
      setSelectedDate(expenseDate);
      setExpenseDescription('');
      setExpenseAmount('');
      setExpenseRemarks('');
      showSuccess(
        `Expense of ${formatRupees(amt)} (${finalCategory}) saved permanently to Firestore.`
      );
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const handleSaveOpeningOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!requireCloudOwner() || saveLockRef.current) return;

    const newVal = Number(openingValueInput);
    if (!Number.isFinite(newVal)) {
      showError('Please enter a valid numeric opening balance.');
      return;
    }
    if (!openingReasonInput.trim()) {
      showError('Please enter a brief reason for editing the opening balance.');
      return;
    }

    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await saveDailyOpeningBalanceOverride({
        date: selectedDate,
        previousOpeningBalance: dailySummary.previousClosingBalance,
        newOpeningBalance: newVal,
        totalSales: dailySummary.todaySales,
        totalExpenses: dailySummary.todayExpenses,
        reason: openingReasonInput,
      });
      setOpeningModalOpen(false);
      showSuccess(
        `Opening balance for ${selectedDate} updated to ${formatRupees(newVal)} and logged in Transaction History.`
      );
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  const handleSaveDailySnapshot = async () => {
    if (!requireCloudOwner() || saveLockRef.current) return;
    saveLockRef.current = true;
    setBusyAction(true);
    try {
      await saveDailySettlementSnapshot(dailySummary);
      showSuccess(
        `Daily Settlement for ${selectedDate} (Closing: ${formatRupees(dailySummary.todayClosingBalance)}) saved permanently to Firestore.`
      );
    } catch (err) {
      showError(formatSettlementError(err));
    } finally {
      setBusyAction(false);
      saveLockRef.current = false;
    }
  };

  if (!isAdmin) return null;

  return (
    <section
      id="settlement"
      aria-label="Admin Settlement Module"
      className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8"
    >
      {/* Top Header Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold text-indigo-700">
            Admin Portal · Financial Settlement &amp; Ledger
          </p>
          <h2 className="mt-0.5 font-display text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
            Settlement Management Dashboard
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Separate Bank Accounts &amp; Service Wallets · Daily Sales, Expenses &amp; Automatic
            Carry-Forward Closing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
            <Calendar className="h-4 w-4 text-indigo-600 shrink-0" aria-hidden="true" />
            <label htmlFor="settlement-global-date" className="text-xs font-semibold text-slate-700">
              Date
            </label>
            <input
              id="settlement-global-date"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-transparent font-mono text-xs font-bold text-slate-950 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openTransferModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 transition-colors hover:bg-indigo-100 whitespace-nowrap"
          >
            <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Bank / Wallet Transfer</span>
          </button>

          <button
            type="button"
            disabled={busyAction}
            onClick={() => void handleSaveDailySnapshot()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-all hover:from-indigo-700 hover:to-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Save Daily Settlement</span>
          </button>
        </div>
      </div>

      {/* Firebase Owner Cloud Sync Gate (if logged in via local password only) */}
      {!isFirebaseShopOwner && (
        <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Cloud className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-amber-950">
                Connect Shop Owner Firebase Cloud ({SHOP_OWNER_EMAIL})
              </p>
              <p className="mt-0.5 text-xs text-amber-900">
                Sign in with your verified Shop Owner Google account to permanently store and sync
                Bank Accounts, Wallets, Sales, Expenses, and Daily Settlements in Cloud Firestore.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void connectCloudOwnerSync()}
            className="inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{signingIn ? 'Connecting...' : 'Sign in with Google'}</span>
          </button>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : 'border-rose-200 bg-rose-50 text-rose-950'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="rounded-lg p-1 text-slate-500 hover:bg-white/70 hover:text-slate-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 6 Colorful KPI Summary Cards (Requirement 7) */}
      <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-600 to-blue-600 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-indigo-100">Total Account Balance</span>
            <Landmark className="h-4 w-4 text-indigo-200" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(totalAccountBalance)}
          </p>
          <p className="mt-1 text-[11px] text-indigo-100">
            {bankAccounts.length} Bank Accounts Only
          </p>
        </div>

        <div className="rounded-2xl border border-violet-200/80 bg-gradient-to-br from-violet-600 to-purple-600 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-violet-100">Total Wallet Balance</span>
            <Wallet className="h-4 w-4 text-violet-200" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(totalWalletBalance)}
          </p>
          <p className="mt-1 text-[11px] text-violet-100">{wallets.length} Wallets Only</p>
        </div>

        <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-emerald-600 to-teal-600 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-100">Total Sales Today</span>
            <TrendingUp className="h-4 w-4 text-emerald-200" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(dailySummary.todaySales)}
          </p>
          <p className="mt-1 text-[11px] text-emerald-100">
            {dailySummary.salesCount} entries · {selectedDate}
          </p>
        </div>

        <div className="rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-600 to-pink-600 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-rose-100">Total Expenses Today</span>
            <TrendingDown className="h-4 w-4 text-rose-200" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(dailySummary.todayExpenses)}
          </p>
          <p className="mt-1 text-[11px] text-rose-100">
            {dailySummary.expensesCount} entries · {selectedDate}
          </p>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-500 to-orange-500 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-50">Previous Closing Bal</span>
            <button
              type="button"
              onClick={() => {
                setOpeningValueInput(String(dailySummary.previousClosingBalance));
                setOpeningReasonInput(dailySummary.overrideReason || '');
                setOpeningModalOpen(true);
              }}
              title="Edit Opening Balance"
              className="rounded-lg bg-white/20 p-1 text-white transition-colors hover:bg-white/30"
            >
              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(dailySummary.previousClosingBalance)}
          </p>
          <p className="mt-1 text-[11px] text-amber-50">
            {dailySummary.openingBalanceOverridden
              ? 'Owner Edited Opening'
              : dailySummary.carriedFromDate
                ? `Carried from ${dailySummary.carriedFromDate}`
                : 'Auto Carry-Forward'}
          </p>
        </div>

        <div className="rounded-2xl border border-cyan-200/80 bg-gradient-to-br from-cyan-600 to-sky-600 p-4 text-white shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-cyan-100">Today&apos;s Closing Bal</span>
            <CheckCircle2 className="h-4 w-4 text-cyan-200" aria-hidden="true" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold tabular-nums">
            {formatRupees(dailySummary.todayClosingBalance)}
          </p>
          <p className="mt-1 text-[11px] text-cyan-100">Opening + Sales - Expenses</p>
        </div>
      </div>

      {/* Sub-Module Navigation Bar */}
      <div
        role="tablist"
        aria-label="Settlement sections"
        className="mt-5 flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs"
      >
        {(
          [
            { id: 'daily', label: 'Daily Settlement', icon: Calendar },
            { id: 'accounts', label: `Bank Accounts (${bankAccounts.length})`, icon: Building2 },
            { id: 'wallets', label: `Wallets (${wallets.length})`, icon: Wallet },
            { id: 'sales', label: `Sales (${selectedDateSales.length})`, icon: TrendingUp },
            {
              id: 'expenses',
              label: `Expenses (${selectedDateExpenses.length})`,
              icon: TrendingDown,
            },
            { id: 'reports', label: 'Reports & PDF', icon: FileBarChart2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-slate-950 text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Loading Indicator */}
      {loadingData && isFirebaseShopOwner && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-center text-xs text-slate-600">
          Syncing live Settlement data from Cloud Firestore...
        </div>
      )}

      {/* TAB 1: DAILY SETTLEMENT DASHBOARD */}
      {subTab === 'daily' && (
        <div className="mt-5 space-y-5">
          {/* Equation Breakdown Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Daily Settlement Calculation · {selectedDate}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  Today&apos;s Closing Balance = Previous Closing Balance + Today&apos;s Sales -
                  Today&apos;s Expenses
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOpeningValueInput(String(dailySummary.previousClosingBalance));
                    setOpeningReasonInput(dailySummary.overrideReason || '');
                    setOpeningModalOpen(true);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit Opening Balance</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setHistoryModal({
                      kind: 'daily_cash',
                      title: 'Opening Balance Edit Audit History',
                    })
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Audit History</span>
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                <p className="text-xs font-semibold text-amber-900">1. Previous Closing Balance</p>
                <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-950">
                  {formatRupees(dailySummary.previousClosingBalance)}
                </p>
                <p className="mt-1 text-[11px] text-slate-600">
                  {dailySummary.openingBalanceOverridden
                    ? `Edited: ${dailySummary.overrideReason || 'Shop Owner override'}`
                    : dailySummary.carriedFromDate
                      ? `Auto carried from ${dailySummary.carriedFromDate}`
                      : 'Starting opening balance'}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <p className="text-xs font-semibold text-emerald-900">
                  2. + Today&apos;s Sales ({dailySummary.salesCount})
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                  +{formatRupees(dailySummary.todaySales)}
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('sales')}
                  className="mt-1 text-[11px] font-semibold text-emerald-800 underline"
                >
                  Add / View Sales Entries →
                </button>
              </div>

              <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
                <p className="text-xs font-semibold text-rose-900">
                  3. − Today&apos;s Expenses ({dailySummary.expensesCount})
                </p>
                <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-rose-700">
                  -{formatRupees(dailySummary.todayExpenses)}
                </p>
                <button
                  type="button"
                  onClick={() => setSubTab('expenses')}
                  className="mt-1 text-[11px] font-semibold text-rose-800 underline"
                >
                  Add / View Expense Entries →
                </button>
              </div>

              <div className="rounded-xl border border-cyan-300 bg-cyan-50/80 p-4">
                <p className="text-xs font-semibold text-cyan-950">4. = Today&apos;s Closing Balance</p>
                <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-cyan-900">
                  {formatRupees(dailySummary.todayClosingBalance)}
                </p>
                <p className="mt-1 text-[11px] text-cyan-900">
                  Auto carries forward to next day&apos;s opening
                </p>
              </div>
            </div>
          </div>

          {/* Separate Bank vs Wallet Quick Snapshot + Recent Daily Ledger */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Bank Accounts Quick Table */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                  <h4 className="text-sm font-bold text-slate-900">Bank Accounts (Separate)</h4>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-indigo-700">
                  {formatRupees(totalAccountBalance)}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {bankAccounts.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">
                    Connect Firebase Owner Cloud to load default bank accounts.
                  </p>
                ) : (
                  bankAccounts.map((acc) => (
                    <div
                      key={acc.id}
                      className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-slate-50"
                    >
                      <span className="font-semibold text-slate-900">{acc.name}</span>
                      <span className="font-mono font-bold tabular-nums text-indigo-900">
                        {formatRupees(acc.currentBalance)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Wallets Quick Table */}
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-violet-600" aria-hidden="true" />
                  <h4 className="text-sm font-bold text-slate-900">Service Wallets (Separate)</h4>
                </div>
                <span className="font-mono text-xs font-bold tabular-nums text-violet-700">
                  {formatRupees(totalWalletBalance)}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {wallets.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">
                    Connect Firebase Owner Cloud to load default wallets.
                  </p>
                ) : (
                  wallets.map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between px-4 py-2.5 text-xs hover:bg-slate-50"
                    >
                      <span className="font-semibold text-slate-900">{w.name}</span>
                      <span className="font-mono font-bold tabular-nums text-violet-900">
                        {formatRupees(w.currentBalance)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Carry-Forward Daily Settlement History */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <h4 className="text-sm font-bold text-slate-900">
                Daily Carry-Forward Settlement History
              </h4>
              <span className="text-xs text-slate-500">Click any date row to open</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Date</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Opening Balance</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total Sales</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Total Expenses</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Closing Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentDailyHistory.map((row) => (
                    <tr
                      key={row.date}
                      onClick={() => setSelectedDate(row.date)}
                      className={`cursor-pointer transition-colors ${
                        row.date === selectedDate ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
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
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BANK ACCOUNT MANAGEMENT */}
      {subTab === 'accounts' && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-950">
                Bank Account Management
              </h3>
              <p className="text-xs text-slate-600">
                Total Account Balance:{' '}
                <strong className="font-mono text-sm tabular-nums text-indigo-700">
                  {formatRupees(totalAccountBalance)}
                </strong>{' '}
                · {bankAccounts.length} Bank Accounts (separate from Wallets)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openTransferModal}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                <span>Transfer Funds</span>
              </button>
              <button
                type="button"
                onClick={() => openAddAccountModal('bank')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-indigo-700 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add New Bank</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {bankAccounts.map((acc) => {
              const accTxCount = transactions.filter(
                (t) => t.entityType === 'bank' && t.entityId === acc.id
              ).length;
              return (
                <div
                  key={acc.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-indigo-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                          <Landmark className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div>
                          <h4 className="font-display text-base font-bold text-slate-950">
                            {acc.name}
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Opening: {formatRupees(acc.openingBalance)} · {accTxCount} txns
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditAccountModal('bank', acc)}
                          title="Edit Bank Account"
                          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-700"
                        >
                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: `Archive ${acc.name}?`,
                              description:
                                'Permanent deletion is disabled. This archives the bank account card while keeping the account and all past transactions safely stored in Firestore (restorable in Backup & Vault).',
                              confirmLabel: 'Archive Bank',
                              onConfirm: async () => {
                                await deleteSettlementAccountInFirestore('bank', acc.id);
                                showSuccess(
                                  `Bank account "${acc.name}" archived safely (restorable in Backup & Vault).`
                                );
                              },
                            })
                          }
                          title="Archive Bank Account"
                          className="rounded-lg p-2 text-slate-500 hover:bg-amber-50 hover:text-amber-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-3">
                      <p className="text-[11px] font-semibold text-slate-500">Current Balance</p>
                      <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-indigo-950">
                        {formatRupees(acc.currentBalance)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => openTxModal('bank', acc, 'credit')}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Credit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openTxModal('bank', acc, 'debit')}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Debit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setHistoryModal({
                          kind: 'bank',
                          entityId: acc.id,
                          title: `${acc.name} — Transaction History`,
                        })
                      }
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>History</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: WALLET MANAGEMENT */}
      {subTab === 'wallets' && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-950">
                Service Wallet Management
              </h3>
              <p className="text-xs text-slate-600">
                Total Wallet Balance:{' '}
                <strong className="font-mono text-sm tabular-nums text-violet-700">
                  {formatRupees(totalWalletBalance)}
                </strong>{' '}
                · {wallets.length} Wallets (separate from Bank Accounts)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openTransferModal}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-bold text-violet-800 hover:bg-violet-100 whitespace-nowrap"
              >
                <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                <span>Load / Transfer</span>
              </button>
              <button
                type="button"
                onClick={() => openAddAccountModal('wallet')}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-violet-700 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add New Wallet</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {wallets.map((w) => {
              const wTxCount = transactions.filter(
                (t) => t.entityType === 'wallet' && t.entityId === w.id
              ).length;
              return (
                <div
                  key={w.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-colors hover:border-violet-300"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
                          <Wallet className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <div>
                          <h4 className="font-display text-base font-bold text-slate-950">
                            {w.name}
                          </h4>
                          <p className="text-[11px] text-slate-500">
                            Opening: {formatRupees(w.openingBalance)} · {wTxCount} txns
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditAccountModal('wallet', w)}
                          title="Edit Wallet"
                          className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-violet-700"
                        >
                          <Edit3 className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmDialog({
                              title: `Archive ${w.name}?`,
                              description:
                                'Permanent deletion is disabled. This archives the wallet card while keeping the wallet and all past transactions safely stored in Firestore (restorable in Backup & Vault).',
                              confirmLabel: 'Archive Wallet',
                              onConfirm: async () => {
                                await deleteSettlementAccountInFirestore('wallet', w.id);
                                showSuccess(
                                  `Wallet "${w.name}" archived safely (restorable in Backup & Vault).`
                                );
                              },
                            })
                          }
                          title="Archive Wallet"
                          className="rounded-lg p-2 text-slate-500 hover:bg-amber-50 hover:text-amber-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl bg-slate-50 px-3.5 py-3">
                      <p className="text-[11px] font-semibold text-slate-500">Current Balance</p>
                      <p className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-violet-950">
                        {formatRupees(w.currentBalance)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => openTxModal('wallet', w, 'credit')}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 whitespace-nowrap"
                    >
                      <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Credit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openTxModal('wallet', w, 'debit')}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 whitespace-nowrap"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Debit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setHistoryModal({
                          kind: 'wallet',
                          entityId: w.id,
                          title: `${w.name} — Wallet Transaction History`,
                        })
                      }
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>History</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: SALES MANAGEMENT */}
      {subTab === 'sales' && (
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleAddSale(e)}
            className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4"
          >
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-950">
                Add Sales Entry
              </h3>
              <p className="text-xs text-slate-500">
                Automatically adds to Daily Sales &amp; credits linked Bank/Wallet once.
              </p>
            </div>

            <div>
              <label htmlFor="sale-date" className="block text-xs font-semibold text-slate-700">
                Date <span className="text-rose-600">*</span>
              </label>
              <input
                id="sale-date"
                type="date"
                required
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sale-service" className="block text-xs font-semibold text-slate-700">
                Service Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="sale-service"
                type="text"
                list="settlement-service-suggestions"
                required
                value={saleServiceName}
                onChange={(e) => setSaleServiceName(e.target.value)}
                placeholder="e.g., PAN Card Apply, EB Bill, Flex Print"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <datalist id="settlement-service-suggestions">
                {flatServiceSuggestions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div>
              <label htmlFor="sale-amount" className="block text-xs font-semibold text-slate-700">
                Amount (₹) <span className="text-rose-600">*</span>
              </label>
              <input
                id="sale-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={saleAmount}
                onChange={(e) => setSaleAmount(e.target.value)}
                placeholder="0.00"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-950 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sale-mode" className="block text-xs font-semibold text-slate-700">
                Payment Mode <span className="text-rose-600">*</span>
              </label>
              <select
                id="sale-mode"
                value={salePaymentMode}
                onChange={(e) => {
                  const nextMode = e.target.value as SettlementPaymentMode;
                  setSalePaymentMode(nextMode);
                  if (nextMode === 'Bank' || nextMode === 'UPI') {
                    setSaleTargetId(bankAccounts[0]?.id ?? '');
                  } else if (nextMode === 'Wallet') {
                    setSaleTargetId(wallets[0]?.id ?? '');
                  } else {
                    setSaleTargetId('');
                  }
                }}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:outline-none"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {(salePaymentMode === 'Bank' || salePaymentMode === 'UPI') && (
              <div>
                <label htmlFor="sale-bank" className="block text-xs font-semibold text-slate-700">
                  Select Bank Account{' '}
                  {salePaymentMode === 'Bank' ? (
                    <span className="text-rose-600">*</span>
                  ) : (
                    '(Optional — credits Bank)'
                  )}
                </label>
                <select
                  id="sale-bank"
                  value={saleTargetId}
                  onChange={(e) => setSaleTargetId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  {salePaymentMode === 'UPI' && <option value="">None (UPI Counter Only)</option>}
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({formatRupees(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {salePaymentMode === 'Wallet' && (
              <div>
                <label htmlFor="sale-wallet" className="block text-xs font-semibold text-slate-700">
                  Select Wallet <span className="text-rose-600">*</span>
                </label>
                <select
                  id="sale-wallet"
                  value={saleTargetId}
                  onChange={(e) => setSaleTargetId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({formatRupees(w.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="sale-remarks" className="block text-xs font-semibold text-slate-700">
                Remarks
              </label>
              <input
                id="sale-remarks"
                type="text"
                value={saleRemarks}
                onChange={(e) => setSaleRemarks(e.target.value)}
                placeholder="Customer name / reference note"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busyAction}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction ? 'Saving Sale...' : 'Save Sales Entry'}</span>
            </button>
          </form>

          {/* Sales List for Selected Date */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white lg:col-span-8">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:items-center">
              <div>
                <h3 className="font-display text-sm font-extrabold text-slate-950">
                  Sales Register · {selectedDate}
                </h3>
                <p className="text-xs text-slate-600">
                  Total Sales for {selectedDate}:{' '}
                  <strong className="font-mono text-sm tabular-nums text-emerald-700">
                    {formatRupees(dailySummary.todaySales)}
                  </strong>{' '}
                  ({selectedDateSales.length} entries)
                </p>
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={salesSearch}
                  onChange={(e) => setSalesSearch(e.target.value)}
                  placeholder="Search sales..."
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none sm:w-52"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Service Name</th>
                    <th className="px-3 py-2.5 font-semibold">Payment Mode</th>
                    <th className="px-3 py-2.5 font-semibold">Bank / Wallet</th>
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSales.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No sales entries recorded for {selectedDate}. Use the form on the left to
                        record a sale.
                      </td>
                    </tr>
                  ) : (
                    filteredSales.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{s.serviceName}</p>
                          <p className="text-[11px] text-slate-400">{s.createdAt}</p>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-700">{s.paymentMode}</td>
                        <td className="px-3 py-2.5 text-slate-600">{s.targetName || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{s.remarks || '-'}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-emerald-700">
                          {formatRupees(s.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Archive Sales Entry?',
                                description: `Archive "${s.serviceName}" (${formatRupees(s.amount)})? Any linked Bank/Wallet credit will be reversed with an audit entry, and the original sale remains safely stored in Backup & Vault.`,
                                confirmLabel: 'Archive Sale',
                                onConfirm: async () => {
                                  await deleteSettlementSaleInFirestore(s);
                                  showSuccess(
                                    'Sales entry archived and reversal recorded (restorable in Backup & Vault).'
                                  );
                                },
                              })
                            }
                            aria-label={`Archive sale ${s.serviceName}`}
                            title="Archive sale (restorable in Backup & Vault)"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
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

      {/* TAB 5: EXPENSE MANAGEMENT */}
      {subTab === 'expenses' && (
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleAddExpense(e)}
            className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4"
          >
            <div>
              <h3 className="font-display text-base font-extrabold text-slate-950">
                Add Expense Entry
              </h3>
              <p className="text-xs text-slate-500">
                Automatically deducts from Daily Closing &amp; linked Bank/Wallet.
              </p>
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-xs font-semibold text-slate-700">
                Date <span className="text-rose-600">*</span>
              </label>
              <input
                id="exp-date"
                type="date"
                required
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="exp-category" className="block text-xs font-semibold text-slate-700">
                Expense Category <span className="text-rose-600">*</span>
              </label>
              <select
                id="exp-category"
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-rose-600 focus:outline-none"
              >
                {DEFAULT_EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__custom__">Other (Type Custom Category)</option>
              </select>
            </div>

            {expenseCategory === '__custom__' && (
              <div>
                <label
                  htmlFor="exp-custom-cat"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Custom Category <span className="text-rose-600">*</span>
                </label>
                <input
                  id="exp-custom-cat"
                  type="text"
                  required
                  value={expenseCustomCategory}
                  onChange={(e) => setExpenseCustomCategory(e.target.value)}
                  placeholder="Enter expense category"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="exp-desc" className="block text-xs font-semibold text-slate-700">
                Description <span className="text-rose-600">*</span>
              </label>
              <input
                id="exp-desc"
                type="text"
                required
                value={expenseDescription}
                onChange={(e) => setExpenseDescription(e.target.value)}
                placeholder="e.g., A4 Paper 2 Reams, EB Monthly Bill"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="exp-amount" className="block text-xs font-semibold text-slate-700">
                Amount (₹) <span className="text-rose-600">*</span>
              </label>
              <input
                id="exp-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                placeholder="0.00"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-950 focus:border-rose-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="exp-mode" className="block text-xs font-semibold text-slate-700">
                Payment Mode <span className="text-rose-600">*</span>
              </label>
              <select
                id="exp-mode"
                value={expensePaymentMode}
                onChange={(e) => {
                  const nextMode = e.target.value as SettlementPaymentMode;
                  setExpensePaymentMode(nextMode);
                  if (nextMode === 'Bank' || nextMode === 'UPI') {
                    setExpenseTargetId(bankAccounts[0]?.id ?? '');
                  } else if (nextMode === 'Wallet') {
                    setExpenseTargetId(wallets[0]?.id ?? '');
                  } else {
                    setExpenseTargetId('');
                  }
                }}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-rose-600 focus:outline-none"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            {(expensePaymentMode === 'Bank' || expensePaymentMode === 'UPI') && (
              <div>
                <label htmlFor="exp-bank" className="block text-xs font-semibold text-slate-700">
                  Select Bank Account{' '}
                  {expensePaymentMode === 'Bank' ? (
                    <span className="text-rose-600">*</span>
                  ) : (
                    '(Optional — debits Bank)'
                  )}
                </label>
                <select
                  id="exp-bank"
                  value={expenseTargetId}
                  onChange={(e) => setExpenseTargetId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                >
                  {expensePaymentMode === 'UPI' && <option value="">None (UPI Direct)</option>}
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({formatRupees(b.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {expensePaymentMode === 'Wallet' && (
              <div>
                <label htmlFor="exp-wallet" className="block text-xs font-semibold text-slate-700">
                  Select Wallet <span className="text-rose-600">*</span>
                </label>
                <select
                  id="exp-wallet"
                  value={expenseTargetId}
                  onChange={(e) => setExpenseTargetId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({formatRupees(w.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="exp-remarks" className="block text-xs font-semibold text-slate-700">
                Remarks
              </label>
              <input
                id="exp-remarks"
                type="text"
                value={expenseRemarks}
                onChange={(e) => setExpenseRemarks(e.target.value)}
                placeholder="Bill reference / vendor note"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-rose-600 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={busyAction}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{busyAction ? 'Saving Expense...' : 'Save Expense Entry'}</span>
            </button>
          </form>

          {/* Expense Register for Selected Date */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white lg:col-span-8">
            <div className="flex flex-col justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:flex-row sm:items-center">
              <div>
                <h3 className="font-display text-sm font-extrabold text-slate-950">
                  Expense Register · {selectedDate}
                </h3>
                <p className="text-xs text-slate-600">
                  Total Expenses for {selectedDate}:{' '}
                  <strong className="font-mono text-sm tabular-nums text-rose-700">
                    {formatRupees(dailySummary.todayExpenses)}
                  </strong>{' '}
                  ({selectedDateExpenses.length} entries)
                </p>
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={expenseSearch}
                  onChange={(e) => setExpenseSearch(e.target.value)}
                  placeholder="Search expenses..."
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 focus:border-rose-600 focus:outline-none sm:w-52"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Category &amp; Description</th>
                    <th className="px-3 py-2.5 font-semibold">Payment Mode</th>
                    <th className="px-3 py-2.5 font-semibold">Bank / Wallet</th>
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredExpenses.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No expenses recorded for {selectedDate}. Use the form on the left to log an
                        expense.
                      </td>
                    </tr>
                  ) : (
                    filteredExpenses.map((ex) => (
                      <tr key={ex.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{ex.category}</p>
                          <p className="text-[11px] text-slate-600">{ex.description}</p>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-700">{ex.paymentMode}</td>
                        <td className="px-3 py-2.5 text-slate-600">{ex.targetName || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-600">{ex.remarks || '-'}</td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-rose-700">
                          {formatRupees(ex.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmDialog({
                                title: 'Archive Expense Entry?',
                                description: `Archive "${ex.category} — ${ex.description}" (${formatRupees(ex.amount)})? Any linked Bank/Wallet debit will be reversed with an audit entry, and the original expense stays safely stored in Backup & Vault.`,
                                confirmLabel: 'Archive Expense',
                                onConfirm: async () => {
                                  await deleteSettlementExpenseInFirestore(ex);
                                  showSuccess(
                                    'Expense entry archived and reversal recorded (restorable in Backup & Vault).'
                                  );
                                },
                              })
                            }
                            aria-label={`Archive expense ${ex.description}`}
                            title="Archive expense (restorable in Backup & Vault)"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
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

      {/* TAB 6: REPORTS & PDF */}
      {subTab === 'reports' && (
        <div className="mt-5">
          <SettlementReportsTab
            selectedDate={selectedDate}
            onChangeSelectedDate={setSelectedDate}
            dailySummary={dailySummary}
            dailyMap={dailyMap}
            bankAccounts={bankAccounts}
            wallets={wallets}
            sales={sales}
            expenses={expenses}
            transactions={transactions}
          />
        </div>
      )}

      {/* MODAL 1: ADD / EDIT BANK OR WALLET */}
      {accountModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-extrabold text-slate-950">
                {accountModal.mode === 'add' ? 'Add New' : 'Edit'}{' '}
                {accountModal.kind === 'bank' ? 'Bank Account' : 'Service Wallet'}
              </h3>
              <button
                type="button"
                onClick={() => setAccountModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveAccountModal(e)} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700">
                  {accountModal.kind === 'bank' ? 'Bank Name' : 'Wallet Name'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  id="acc-name"
                  type="text"
                  required
                  value={accNameInput}
                  onChange={(e) => setAccNameInput(e.target.value)}
                  placeholder={
                    accountModal.kind === 'bank' ? 'e.g., SBI, HDFC Bank' : 'e.g., Airtel Payments'
                  }
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="acc-opening" className="block text-xs font-semibold text-slate-700">
                  Opening Balance (₹)
                </label>
                <input
                  id="acc-opening"
                  type="number"
                  step="0.01"
                  value={accOpeningInput}
                  onChange={(e) => setAccOpeningInput(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-950 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              {accountModal.mode === 'edit' && (
                <div>
                  <label htmlFor="acc-reason" className="block text-xs font-semibold text-slate-700">
                    Reason for Change (logged if Opening Balance changes)
                  </label>
                  <input
                    id="acc-reason"
                    type="text"
                    value={accEditReason}
                    onChange={(e) => setAccEditReason(e.target.value)}
                    placeholder="e.g., Bank passbook reconciliation"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAccountModal(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="min-h-[40px] rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {busyAction ? 'Saving...' : 'Save Permanently'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 2: CREDIT / DEBIT ENTRY */}
      {txModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  {txModal.txType === 'credit' ? 'Credit / Deposit Entry' : 'Debit / Withdrawal Entry'}
                </h3>
                <p className="text-xs text-slate-600">
                  {txModal.account.name} · Current: {formatRupees(txModal.account.currentBalance)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTxModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveTxModal(e)} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="tx-date" className="block text-xs font-semibold text-slate-700">
                  Date <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tx-date"
                  type="date"
                  required
                  value={txDateInput}
                  onChange={(e) => setTxDateInput(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-amount" className="block text-xs font-semibold text-slate-700">
                  Amount (₹) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="tx-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={txAmountInput}
                  onChange={(e) => setTxAmountInput(e.target.value)}
                  placeholder="0.00"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-base font-bold text-slate-950 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="tx-remarks" className="block text-xs font-semibold text-slate-700">
                  Remarks
                </label>
                <input
                  id="tx-remarks"
                  type="text"
                  value={txRemarksInput}
                  onChange={(e) => setTxRemarksInput(e.target.value)}
                  placeholder="Cash deposit / ATM withdrawal / reference"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
              </div>
              <p className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Direct bank/wallet deposits and withdrawals update this account balance only and
                will not duplicate Daily Sales or Expenses.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTxModal(null)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className={`min-h-[40px] rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-60 ${
                    txModal.txType === 'credit'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-rose-600 hover:bg-rose-700'
                  }`}
                >
                  {busyAction
                    ? 'Saving...'
                    : txModal.txType === 'credit'
                      ? 'Save Credit Entry'
                      : 'Save Debit Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: INTERNAL TRANSFER (NON-SALE, NON-EXPENSE) */}
      {transferModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Internal Bank / Wallet Transfer
                </h3>
                <p className="text-xs text-slate-600">
                  Moves funds between accounts without creating new sales or expenses.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveTransfer(e)} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">From Type</label>
                  <select
                    value={transferFromKind}
                    onChange={(e) => {
                      const k = e.target.value as 'bank' | 'wallet';
                      setTransferFromKind(k);
                      setTransferFromId((k === 'bank' ? bankAccounts : wallets)[0]?.id ?? '');
                    }}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                  >
                    <option value="bank">Bank Account</option>
                    <option value="wallet">Service Wallet</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">From Account</label>
                  <select
                    value={transferFromId}
                    onChange={(e) => setTransferFromId(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  >
                    {(transferFromKind === 'bank' ? bankAccounts : wallets).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatRupees(a.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">To Type</label>
                  <select
                    value={transferToKind}
                    onChange={(e) => {
                      const k = e.target.value as 'bank' | 'wallet';
                      setTransferToKind(k);
                      setTransferToId((k === 'bank' ? bankAccounts : wallets)[0]?.id ?? '');
                    }}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                  >
                    <option value="wallet">Service Wallet</option>
                    <option value="bank">Bank Account</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">To Account</label>
                  <select
                    value={transferToId}
                    onChange={(e) => setTransferToId(e.target.value)}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
                  >
                    {(transferToKind === 'bank' ? bankAccounts : wallets).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({formatRupees(a.currentBalance)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Transfer Amount (₹) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Date</label>
                  <input
                    type="date"
                    required
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Remarks</label>
                <input
                  type="text"
                  value={transferRemarks}
                  onChange={(e) => setTransferRemarks(e.target.value)}
                  placeholder="e.g., Wallet top-up from City Union Bank"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="min-h-[40px] rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {busyAction ? 'Transferring...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 4: EDIT DAILY OPENING BALANCE */}
      {openingModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Edit Opening Balance · {selectedDate}
                </h3>
                <p className="text-xs text-slate-600">
                  Authorized Shop Owner adjustment logged permanently in Transaction History.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpeningModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveOpeningOverride(e)} className="mt-4 space-y-3.5">
              <div>
                <label
                  htmlFor="opening-bal-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  New Opening Balance (₹) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="opening-bal-input"
                  type="number"
                  step="0.01"
                  required
                  value={openingValueInput}
                  onChange={(e) => setOpeningValueInput(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-base font-bold text-slate-950 focus:border-amber-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="opening-reason-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Audit Reason <span className="text-rose-600">*</span>
                </label>
                <input
                  id="opening-reason-input"
                  type="text"
                  required
                  value={openingReasonInput}
                  onChange={(e) => setOpeningReasonInput(e.target.value)}
                  placeholder="e.g., Physical cash drawer verification"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setOpeningModalOpen(false)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="min-h-[40px] rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                >
                  {busyAction ? 'Updating...' : 'Save Opening Balance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 5: TRANSACTION HISTORY */}
      {historyModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  {historyModal.title}
                </h3>
                <p className="text-xs text-slate-500">
                  {historyTransactions.length} recorded transactions in Firestore
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Date &amp; Time</th>
                    <th className="px-3 py-2.5 font-semibold">Category</th>
                    <th className="px-3 py-2.5 font-semibold">Remarks</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Balance After</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                        No transactions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    historyTransactions.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <p className="font-mono font-semibold text-slate-900">{t.date}</p>
                          <p className="text-[11px] text-slate-400">{t.createdAt}</p>
                        </td>
                        <td className="px-3 py-2.5 capitalize text-slate-700">
                          {t.txType} · {t.category.replace('_', ' ')}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{t.remarks || '-'}</td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums ${
                            t.txType === 'credit' ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {t.txType === 'credit' ? '+' : '-'}
                          {formatRupees(t.amount)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                          {formatRupees(t.balanceAfter)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {t.category === 'deposit' || t.category === 'withdrawal' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDialog({
                                  title: 'Reverse & Archive Transaction?',
                                  description: `Archive this ${t.txType} entry of ${formatRupees(t.amount)} and restore ${t.entityName}'s balance? A compensating reversal entry is logged and the original record remains permanently stored in Backup & Vault.`,
                                  confirmLabel: 'Reverse & Archive',
                                  onConfirm: async () => {
                                    await deleteManualTransactionInFirestore(t);
                                    showSuccess(
                                      'Transaction archived with audit reversal and balance restored.'
                                    );
                                  },
                                })
                              }
                              title="Reverse & archive manual entry"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-700"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Audited</span>
                          )}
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

      {/* MODAL 6: CONFIRMATION DIALOG */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <h3 className="font-display text-base font-extrabold text-slate-950">
              {confirmDialog.title}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              {confirmDialog.description}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction}
                onClick={async () => {
                  if (saveLockRef.current) return;
                  saveLockRef.current = true;
                  setBusyAction(true);
                  try {
                    await confirmDialog.onConfirm();
                    setConfirmDialog(null);
                  } catch (err) {
                    showError(formatSettlementError(err));
                  } finally {
                    setBusyAction(false);
                    saveLockRef.current = false;
                  }
                }}
                className="min-h-[38px] rounded-xl bg-rose-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {busyAction ? 'Processing...' : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
