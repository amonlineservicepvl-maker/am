import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  SHOP_OWNER_EMAIL,
} from '../firebase';
import {
  buildArchivePatch,
  getCurrentActorInfo,
  logAuditEvent,
} from './dataProtectionFirestore';

export interface BillLineItem {
  id: string;
  name: string;
  qty: number;
  rate: string;
}

export interface CustomerCreditRecord {
  phone: string;
  name: string;
  pointsBalance: number;
  storeCreditBalance: number; // positive = advance credit, negative = due balance
  totalBillsCount: number;
  totalSpent: number;
  lastBillNo: string;
  lastUpdated: string;
  isArchived?: boolean;
}

export interface SavedBillRecord {
  billNo: string;
  docType?: 'bill' | 'estimate';
  date: string;
  customerUid?: string;
  customerPhone: string;
  customerName: string;
  paymentMode: string;
  paymentStatus: string;
  subtotal?: number;
  discountAmount: string;
  gstRate?: number;
  gstAmount?: number;
  redeemCreditsInput: string;
  notes: string;
  items: BillLineItem[];
  itemCount: number;
  netPayable: number;
  totalAmount?: number;
  pointsEarned: number;
  pointsRedeemed: number;
  createdAtMillis?: number;
  isArchived?: boolean;
}

export class DuplicateBillError extends Error {
  readonly code = 'DUPLICATE_BILL';
  readonly billNo: string;

  constructor(billNo: string) {
    super(
      `Bill ${billNo} is already saved in Firestore. To prevent duplicate or overwritten bills, generate a new Bill Number or click Edit on the existing bill in Saved Bills History.`
    );
    this.name = 'DuplicateBillError';
    this.billNo = billNo;
  }
}

export function formatFriendlyFirestoreBillError(error: unknown): {
  message: string;
  isDuplicate: boolean;
  duplicateBillNo?: string;
  needsOwnerAuth: boolean;
} {
  if (error instanceof DuplicateBillError) {
    return {
      message: error.message,
      isDuplicate: true,
      duplicateBillNo: error.billNo,
      needsOwnerAuth: false,
    };
  }

  let rawMessage = error instanceof Error ? error.message : String(error ?? '');
  try {
    const parsed = JSON.parse(rawMessage) as {
      error?: string;
      authInfo?: { email?: string | null; emailVerified?: boolean | null; userId?: string | null };
    };
    if (parsed && typeof parsed.error === 'string') {
      const innerLower = parsed.error.toLowerCase();
      if (
        innerLower.includes('permission') ||
        innerLower.includes('insufficient') ||
        innerLower.includes('unauthenticated')
      ) {
        if (!parsed.authInfo?.userId) {
          return {
            message: `Firestore requires Shop Owner sign-in (${SHOP_OWNER_EMAIL}). Please connect with Shop Owner Email/Password or Google Sign-in above, then click Save Bill again.`,
            isDuplicate: false,
            needsOwnerAuth: true,
          };
        }
        if (parsed.authInfo.email?.toLowerCase() !== SHOP_OWNER_EMAIL) {
          return {
            message: `Signed in as ${parsed.authInfo.email ?? 'another account'}. Only ${SHOP_OWNER_EMAIL} is authorized to save bills to Firestore.`,
            isDuplicate: false,
            needsOwnerAuth: true,
          };
        }
        if (parsed.authInfo.emailVerified !== true) {
          return {
            message: `Shop Owner email (${SHOP_OWNER_EMAIL}) is not verified in Firebase yet. Verify your email or sign in with Google to save bills to Firestore.`,
            isDuplicate: false,
            needsOwnerAuth: true,
          };
        }
        return {
          message: `Firestore rejected this bill write due to security validation (${parsed.error}). Check bill fields and try again.`,
          isDuplicate: false,
          needsOwnerAuth: false,
        };
      }
      rawMessage = parsed.error;
    }
  } catch {
    // Not a JSON-wrapped Firestore error
  }

  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('offline') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('failed to fetch')
  ) {
    return {
      message:
        'Cannot reach Firebase Firestore right now (offline or network interrupted). Please check your internet connection and click Save Bill again.',
      isDuplicate: false,
      needsOwnerAuth: false,
    };
  }

  if (lower.includes('permission') || lower.includes('insufficient')) {
    return {
      message: `Firestore permission denied. Please ensure you are signed in as verified Shop Owner (${SHOP_OWNER_EMAIL}) and try again.`,
      isDuplicate: false,
      needsOwnerAuth: true,
    };
  }

  return {
    message: rawMessage
      ? `Could not save bill to Firestore: ${rawMessage}`
      : 'Could not save bill to Firestore. Please check your connection and Shop Owner sign-in.',
    isDuplicate: false,
    needsOwnerAuth: !auth.currentUser,
  };
}

const CUSTOMERS_COLLECTION = 'customer_credits';
const BILLS_COLLECTION = 'bills';
const CUSTOMERS_STORAGE_KEY = 'am_designs_customer_credits_v1';
const BILLS_STORAGE_KEY = 'am_designs_recent_bills_v1';

export function sanitizeBillDocId(billNo: string): string {
  const cleaned = billNo.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  return cleaned || `AM-${Date.now()}`;
}

function computeItemsSubtotal(items: BillLineItem[]): number {
  let sum = 0;
  for (const item of items) {
    const rate = Number.parseFloat(item.rate);
    if (!Number.isNaN(rate) && rate > 0) {
      sum += Math.max(1, Math.trunc(item.qty || 1)) * rate;
    }
  }
  return Number(sum.toFixed(2));
}

export function subscribeToCustomerCredits(
  onUpdate: (records: Record<string, CustomerCreditRecord>) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, CUSTOMERS_COLLECTION), limit(1000)),
    (snapshot) => {
      const map: Record<string, CustomerCreditRecord> = {};
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        const phone = typeof d.phone === 'string' ? d.phone : docSnap.id;
        map[phone] = {
          phone,
          name: typeof d.name === 'string' ? d.name : 'Customer',
          pointsBalance: typeof d.pointsBalance === 'number' ? Math.trunc(d.pointsBalance) : 0,
          storeCreditBalance:
            typeof d.storeCreditBalance === 'number' ? d.storeCreditBalance : 0,
          totalBillsCount:
            typeof d.totalBillsCount === 'number' ? Math.trunc(d.totalBillsCount) : 0,
          totalSpent: typeof d.totalSpent === 'number' ? d.totalSpent : 0,
          lastBillNo: typeof d.lastBillNo === 'string' ? d.lastBillNo : '',
          lastUpdated: typeof d.lastUpdated === 'string' ? d.lastUpdated : '',
        };
      }
      onUpdate(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, CUSTOMERS_COLLECTION);
    }
  );
}

export async function upsertCustomerCreditInFirestore(
  record: CustomerCreditRecord,
  _alreadyExists?: boolean
): Promise<void> {
  const cleanPhone = record.phone.replace(/\D/g, '').slice(0, 15);
  if (cleanPhone.length < 10) return;
  const path = `${CUSTOMERS_COLLECTION}/${cleanPhone}`;
  const docRef = doc(db, CUSTOMERS_COLLECTION, cleanPhone);
  const actor = getCurrentActorInfo();

  let existsInFirestore = false;
  let previousData: Record<string, unknown> | undefined;
  try {
    const existingSnap = await getDoc(docRef);
    existsInFirestore = existingSnap.exists();
    previousData = existingSnap.exists() ? existingSnap.data() : undefined;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const mutablePayload = {
    name: (record.name.trim() || 'Customer').slice(0, 100),
    pointsBalance: Math.max(0, Math.trunc(record.pointsBalance)),
    storeCreditBalance: Number(record.storeCreditBalance.toFixed(2)),
    totalBillsCount: Math.max(0, Math.trunc(record.totalBillsCount)),
    totalSpent: Math.max(0, Number(record.totalSpent.toFixed(2))),
    lastBillNo: sanitizeBillDocId(record.lastBillNo),
    lastUpdated: (record.lastUpdated || 'Today').slice(0, 64),
    isArchived: false,
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutablePayload);
    } else {
      await setDoc(docRef, {
        phone: cleanPhone,
        createdBy: actor.actorEmail,
        ...mutablePayload,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }

  void logAuditEvent({
    action: existsInFirestore ? 'update' : 'create',
    collectionName: CUSTOMERS_COLLECTION,
    recordId: cleanPhone,
    recordLabel: `${mutablePayload.name} (${cleanPhone})`,
    previousValues: previousData,
    updatedValues: mutablePayload,
  });
}

// Soft-archive customer credit ledger (permanent deletion disabled)
export async function deleteCustomerCreditInFirestore(
  phone: string,
  reason = 'Archived by Admin from Customer Credits'
): Promise<void> {
  const cleanPhone = phone.replace(/\D/g, '').slice(0, 15);
  if (!cleanPhone) return;
  const path = `${CUSTOMERS_COLLECTION}/${cleanPhone}`;
  const docRef = doc(db, CUSTOMERS_COLLECTION, cleanPhone);
  try {
    const existingSnap = await getDoc(docRef);
    const prev = existingSnap.exists() ? existingSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: CUSTOMERS_COLLECTION,
      recordId: cleanPhone,
      recordLabel: `${String(prev?.name || 'Customer')} (${cleanPhone})`,
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToSavedBills(
  onUpdate: (bills: SavedBillRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, BILLS_COLLECTION), limit(1000)),
    (snapshot) => {
      const next: SavedBillRecord[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        const tsMillis =
          d.updatedAtTs && typeof d.updatedAtTs.toMillis === 'function'
            ? d.updatedAtTs.toMillis()
            : d.createdAtTs && typeof d.createdAtTs.toMillis === 'function'
              ? d.createdAtTs.toMillis()
              : 0;
        const items: BillLineItem[] = Array.isArray(d.items)
          ? d.items.map((item: Record<string, unknown>, idx: number) => ({
              id: typeof item.id === 'string' ? item.id : `item-${idx}`,
              name: typeof item.name === 'string' ? item.name : 'Service',
              qty: typeof item.qty === 'number' ? Math.max(1, Math.trunc(item.qty)) : 1,
              rate: typeof item.rate === 'string' ? item.rate : '',
            }))
          : [];
        const netPayable = typeof d.netPayable === 'number' ? d.netPayable : 0;
        const computedSub = computeItemsSubtotal(items);
        const subtotal =
          typeof d.subtotal === 'number' && Number.isFinite(d.subtotal)
            ? d.subtotal
            : computedSub > 0
              ? computedSub
              : netPayable;
        const gstRate =
          typeof d.gstRate === 'number' && Number.isFinite(d.gstRate) ? d.gstRate : 0;
        const gstAmount =
          typeof d.gstAmount === 'number' && Number.isFinite(d.gstAmount) ? d.gstAmount : 0;
        const totalAmount =
          typeof d.totalAmount === 'number' && Number.isFinite(d.totalAmount)
            ? d.totalAmount
            : netPayable;

        next.push({
          billNo: typeof d.billNo === 'string' ? d.billNo : docSnap.id,
          docType: d.docType === 'estimate' ? 'estimate' : 'bill',
          date: typeof d.date === 'string' ? d.date : '',
          customerUid: typeof d.customerUid === 'string' ? d.customerUid : '',
          customerPhone: typeof d.customerPhone === 'string' ? d.customerPhone : '',
          customerName:
            typeof d.customerName === 'string' ? d.customerName : 'Walk-in Customer',
          paymentMode:
            typeof d.paymentMode === 'string'
              ? d.paymentMode
              : 'UPI (GPay / PhonePe / Paytm)',
          paymentStatus: d.paymentStatus === 'To Be Paid' ? 'To Be Paid' : 'Paid',
          subtotal,
          discountAmount:
            typeof d.discountAmount === 'string' ? d.discountAmount : '',
          gstRate,
          gstAmount,
          redeemCreditsInput:
            typeof d.redeemCreditsInput === 'string' ? d.redeemCreditsInput : '',
          notes: typeof d.notes === 'string' ? d.notes : '',
          items,
          itemCount:
            typeof d.itemCount === 'number' ? Math.trunc(d.itemCount) : items.length,
          netPayable,
          totalAmount,
          pointsEarned:
            typeof d.pointsEarned === 'number' ? Math.trunc(d.pointsEarned) : 0,
          pointsRedeemed:
            typeof d.pointsRedeemed === 'number' ? Math.trunc(d.pointsRedeemed) : 0,
          createdAtMillis: tsMillis,
        });
      }
      next.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));
      onUpdate(next);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, BILLS_COLLECTION);
    }
  );
}

export async function upsertSavedBillInFirestore(
  bill: SavedBillRecord,
  allowOverwriteOrExists: boolean | { allowOverwrite: boolean } = false
): Promise<{ billNo: string; updated: boolean }> {
  const allowOverwrite =
    typeof allowOverwriteOrExists === 'boolean'
      ? allowOverwriteOrExists
      : allowOverwriteOrExists.allowOverwrite;

  const cleanBillNo = sanitizeBillDocId(bill.billNo);
  const path = `${BILLS_COLLECTION}/${cleanBillNo}`;
  const docRef = doc(db, BILLS_COLLECTION, cleanBillNo);
  const actor = getCurrentActorInfo();

  const cleanItems = bill.items.slice(0, 50).map((item, idx) => ({
    id: (item.id || `row-${idx}`).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64),
    name: (item.name.trim() || 'Service').slice(0, 140),
    qty: Math.min(10000, Math.max(1, Math.trunc(item.qty || 1))),
    rate: String(item.rate ?? '').slice(0, 20),
  }));

  if (cleanItems.length === 0) {
    throw new Error('At least one bill item is required before saving to Firestore.');
  }

  let existsInFirestore = false;
  let previousData: Record<string, unknown> | undefined;
  try {
    const existingSnap = await getDoc(docRef);
    existsInFirestore = existingSnap.exists();
    previousData = existingSnap.exists() ? existingSnap.data() : undefined;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existsInFirestore && !allowOverwrite) {
    throw new DuplicateBillError(cleanBillNo);
  }

  const safeNetPayable = Math.max(0, Number((bill.netPayable || 0).toFixed(2)));
  const safeSubtotal =
    typeof bill.subtotal === 'number' && Number.isFinite(bill.subtotal) && bill.subtotal >= 0
      ? Number(bill.subtotal.toFixed(2))
      : computeItemsSubtotal(cleanItems);
  const safeGstRate =
    typeof bill.gstRate === 'number' && Number.isFinite(bill.gstRate)
      ? Math.min(100, Math.max(0, Number(bill.gstRate.toFixed(2))))
      : 0;
  const safeGstAmount =
    typeof bill.gstAmount === 'number' && Number.isFinite(bill.gstAmount)
      ? Math.max(0, Number(bill.gstAmount.toFixed(2)))
      : 0;
  const safeTotalAmount =
    typeof bill.totalAmount === 'number' &&
    Number.isFinite(bill.totalAmount) &&
    bill.totalAmount >= 0
      ? Number(bill.totalAmount.toFixed(2))
      : safeNetPayable;

  const mutablePayload = {
    docType: bill.docType === 'estimate' ? 'estimate' : 'bill',
    date: (bill.date.trim() || 'Today').slice(0, 64),
    customerUid: (bill.customerUid ?? '').trim().slice(0, 128),
    customerPhone: bill.customerPhone.slice(0, 20),
    customerName: (bill.customerName.trim() || 'Walk-in Customer').slice(0, 100),
    paymentMode: (bill.paymentMode.trim() || 'UPI (GPay / PhonePe / Paytm)').slice(0, 80),
    paymentStatus: bill.paymentStatus === 'To Be Paid' ? 'To Be Paid' : 'Paid',
    subtotal: safeSubtotal,
    discountAmount: String(bill.discountAmount ?? '').slice(0, 20),
    gstRate: safeGstRate,
    gstAmount: safeGstAmount,
    redeemCreditsInput: String(bill.redeemCreditsInput ?? '').slice(0, 20),
    notes: bill.notes.trim().slice(0, 300),
    items: cleanItems,
    itemCount: cleanItems.length,
    netPayable: safeNetPayable,
    totalAmount: safeTotalAmount,
    pointsEarned: Math.max(0, Math.trunc(bill.pointsEarned || 0)),
    pointsRedeemed: Math.max(0, Math.trunc(bill.pointsRedeemed || 0)),
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutablePayload);
    } else {
      await setDoc(docRef, {
        billNo: cleanBillNo,
        createdBy: actor.actorEmail,
        ...mutablePayload,
        createdAtTs: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }

  void logAuditEvent({
    action: existsInFirestore ? 'update' : 'create',
    collectionName: BILLS_COLLECTION,
    recordId: cleanBillNo,
    recordLabel: `${cleanBillNo} · ${mutablePayload.customerName} (₹${safeNetPayable.toFixed(2)})`,
    previousValues: previousData,
    updatedValues: mutablePayload,
  });

  return { billNo: cleanBillNo, updated: existsInFirestore };
}

// Soft-archive saved bill (permanent deletion disabled; remains permanently stored in Firestore)
export async function deleteSavedBillInFirestore(
  billNo: string,
  reason = 'Archived by Admin from Saved Bills History'
): Promise<void> {
  const cleanBillNo = sanitizeBillDocId(billNo);
  const path = `${BILLS_COLLECTION}/${cleanBillNo}`;
  const docRef = doc(db, BILLS_COLLECTION, cleanBillNo);
  try {
    const existingSnap = await getDoc(docRef);
    const prev = existingSnap.exists() ? existingSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: BILLS_COLLECTION,
      recordId: cleanBillNo,
      recordLabel: `${cleanBillNo} · ${String(prev?.customerName || 'Customer')}`,
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function loadLegacyLocalCreditsAndBills(): {
  credits: Record<string, CustomerCreditRecord>;
  bills: SavedBillRecord[];
} {
  let credits: Record<string, CustomerCreditRecord> = {};
  let bills: SavedBillRecord[] = [];
  try {
    const rawC = localStorage.getItem(CUSTOMERS_STORAGE_KEY);
    if (rawC) {
      const parsed = JSON.parse(rawC) as Record<string, CustomerCreditRecord>;
      if (parsed && typeof parsed === 'object') credits = parsed;
    }
    const rawB = localStorage.getItem(BILLS_STORAGE_KEY);
    if (rawB) {
      const parsedB = JSON.parse(rawB) as SavedBillRecord[];
      if (Array.isArray(parsedB)) bills = parsedB;
    }
  } catch {
    // Ignore localStorage read errors
  }
  return { credits, bills };
}

export function clearLegacyLocalCreditsAndBills(): void {
  try {
    localStorage.removeItem(CUSTOMERS_STORAGE_KEY);
    localStorage.removeItem(BILLS_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
