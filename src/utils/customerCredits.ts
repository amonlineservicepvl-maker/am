import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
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
  formatIstTimestamp,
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

export type BillPaymentStatus = 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED';

export type PaymentVerificationSource =
  | 'razorpay_webhook'
  | 'razorpay_api'
  | 'admin_manual'
  | 'none';

export const BILL_PAYMENT_STATUSES: readonly BillPaymentStatus[] = [
  'PENDING',
  'PAID',
  'PARTIALLY PAID',
  'CANCELLED',
] as const;

export function normalizePaymentStatus(raw: unknown): BillPaymentStatus {
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'PAID') return 'PAID';
  if (s === 'PARTIALLY PAID' || s === 'PARTIAL') return 'PARTIALLY PAID';
  if (s === 'CANCELLED' || s === 'CANCELED') return 'CANCELLED';
  if (s === 'PENDING' || s === 'TO BE PAID' || s === 'UNPAID') return 'PENDING';
  return 'PENDING';
}

export interface SavedBillRecord {
  billNo: string;
  docType?: 'bill' | 'estimate';
  date: string;
  customerUid?: string;
  customerPhone: string;
  customerName: string;
  paymentMode: string;
  paymentStatus: BillPaymentStatus | string;
  paidAmount?: number;
  paymentVerified?: boolean;
  paymentVerificationSource?: PaymentVerificationSource;
  paymentTransactionId?: string;
  paymentUtr?: string;
  paymentDate?: string;
  paymentGatewayOrderId?: string;
  paymentGatewayProvider?: string;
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
  pdfFileName?: string;
  pdfPaperSize?: string;
  pdfGeneratedAt?: string;
  createdAtMillis?: number;
  isArchived?: boolean;
}

export interface BillPaymentConfirmationInput {
  billNo: string;
  amount: number;
  paymentMode: string;
  transactionId: string;
  utr: string;
  paymentDate?: string;
  verificationSource: Exclude<PaymentVerificationSource, 'none'>;
  customerName?: string;
  customerPhone?: string;
  gatewayProvider?: string;
  gatewayOrderId?: string;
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

export class DuplicatePaymentError extends Error {
  readonly code = 'DUPLICATE_PAYMENT';

  constructor(message: string) {
    super(message);
    this.name = 'DuplicatePaymentError';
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
const BILL_SEQUENCES_COLLECTION = 'bill_sequences';
const BILL_SEQUENCE_DOC_ID = 'invoice_counter';
const BILL_PAYMENTS_COLLECTION = 'bill_payments';
const BILL_SEQUENCE_PREFIX = 'AM-';
export const BILL_SEQUENCE_START_NUMBER = 2901;
const CUSTOMERS_STORAGE_KEY = 'am_designs_customer_credits_v1';
const BILLS_STORAGE_KEY = 'am_designs_recent_bills_v1';

export function sanitizeBillDocId(billNo: string): string {
  const cleaned = billNo.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  return cleaned || `AM-${BILL_SEQUENCE_START_NUMBER}`;
}

export function extractHighestSequentialBillNumber(bills: SavedBillRecord[] = []): number {
  let highest = BILL_SEQUENCE_START_NUMBER - 1;
  for (const bill of bills) {
    const match = /^AM-(\d+)$/i.exec((bill.billNo || '').trim());
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      // Ignore old timestamp-based 5+ digit numbers like AM-2026-xxxxx (which have two dashes anyway)
      if (Number.isFinite(parsed) && parsed >= BILL_SEQUENCE_START_NUMBER && parsed < 10000000) {
        if (parsed > highest) highest = parsed;
      }
    }
  }
  return highest;
}

export async function peekNextBillNumberFromFirestore(
  existingBills: SavedBillRecord[] = []
): Promise<string> {
  const floorNext = Math.max(
    BILL_SEQUENCE_START_NUMBER,
    extractHighestSequentialBillNumber(existingBills) + 1
  );
  try {
    const seqSnap = await getDoc(doc(db, BILL_SEQUENCES_COLLECTION, BILL_SEQUENCE_DOC_ID));
    if (seqSnap.exists()) {
      const data = seqSnap.data();
      const storedNext =
        typeof data.nextNumber === 'number' && Number.isFinite(data.nextNumber)
          ? Math.trunc(data.nextNumber)
          : BILL_SEQUENCE_START_NUMBER;
      return `${BILL_SEQUENCE_PREFIX}${Math.max(floorNext, storedNext)}`;
    }
  } catch {
    // Fallback to floorNext preview if offline or not signed in yet
  }
  return `${BILL_SEQUENCE_PREFIX}${floorNext}`;
}

export async function allocateSequentialBillNumberInFirestore(
  existingBills: SavedBillRecord[] = []
): Promise<string> {
  const seqRef = doc(db, BILL_SEQUENCES_COLLECTION, BILL_SEQUENCE_DOC_ID);
  const actor = getCurrentActorInfo();
  const floorNext = Math.max(
    BILL_SEQUENCE_START_NUMBER,
    extractHighestSequentialBillNumber(existingBills) + 1
  );

  try {
    return await runTransaction(db, async (tx) => {
      const seqSnap = await tx.get(seqRef);
      let candidate = floorNext;
      const existed = seqSnap.exists();
      if (existed) {
        const d = seqSnap.data();
        if (typeof d.nextNumber === 'number' && Number.isFinite(d.nextNumber)) {
          candidate = Math.max(candidate, Math.trunc(d.nextNumber));
        }
      }

      // Guarantee zero collision even if a bill doc already exists at this ID
      for (let guard = 0; guard < 10; guard += 1) {
        const probeNo = `${BILL_SEQUENCE_PREFIX}${candidate}`;
        const existingBillSnap = await tx.get(doc(db, BILLS_COLLECTION, probeNo));
        if (!existingBillSnap.exists()) {
          break;
        }
        candidate += 1;
      }

      const issuedBillNo = `${BILL_SEQUENCE_PREFIX}${candidate}`;
      const nowLabel = formatIstTimestamp().slice(0, 64);

      if (existed) {
        tx.update(seqRef, {
          nextNumber: candidate + 1,
          lastIssuedBillNo: issuedBillNo,
          updatedAt: nowLabel,
          updatedBy: actor.actorEmail,
          updatedAtTs: serverTimestamp(),
        });
      } else {
        tx.set(seqRef, {
          id: BILL_SEQUENCE_DOC_ID,
          prefix: BILL_SEQUENCE_PREFIX,
          nextNumber: candidate + 1,
          lastIssuedBillNo: issuedBillNo,
          updatedAt: nowLabel,
          updatedBy: actor.actorEmail,
          createdAtTs: serverTimestamp(),
          updatedAtTs: serverTimestamp(),
        });
      }

      return issuedBillNo;
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `${BILL_SEQUENCES_COLLECTION}/${BILL_SEQUENCE_DOC_ID}`
    );
  }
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

        const normalizedStatus = normalizePaymentStatus(d.paymentStatus);
        const verificationSourceRaw = d.paymentVerificationSource;
        const paymentVerificationSource: PaymentVerificationSource =
          verificationSourceRaw === 'razorpay_webhook' ||
          verificationSourceRaw === 'razorpay_api' ||
          verificationSourceRaw === 'admin_manual'
            ? verificationSourceRaw
            : 'none';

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
          paymentStatus: normalizedStatus,
          paidAmount:
            typeof d.paidAmount === 'number' && Number.isFinite(d.paidAmount)
              ? d.paidAmount
              : normalizedStatus === 'PAID'
                ? netPayable
                : 0,
          paymentVerified: d.paymentVerified === true,
          paymentVerificationSource,
          paymentTransactionId:
            typeof d.paymentTransactionId === 'string' ? d.paymentTransactionId : '',
          paymentUtr: typeof d.paymentUtr === 'string' ? d.paymentUtr : '',
          paymentDate: typeof d.paymentDate === 'string' ? d.paymentDate : '',
          paymentGatewayOrderId:
            typeof d.paymentGatewayOrderId === 'string' ? d.paymentGatewayOrderId : '',
          paymentGatewayProvider:
            typeof d.paymentGatewayProvider === 'string' ? d.paymentGatewayProvider : '',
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
          pdfFileName: typeof d.pdfFileName === 'string' ? d.pdfFileName : undefined,
          pdfPaperSize: typeof d.pdfPaperSize === 'string' ? d.pdfPaperSize : undefined,
          pdfGeneratedAt:
            typeof d.pdfGeneratedAt === 'string' ? d.pdfGeneratedAt : undefined,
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

  const normalizedStatus = normalizePaymentStatus(bill.paymentStatus);
  const safePaidAmount =
    typeof bill.paidAmount === 'number' && Number.isFinite(bill.paidAmount) && bill.paidAmount >= 0
      ? Number(bill.paidAmount.toFixed(2))
      : normalizedStatus === 'PAID'
        ? safeNetPayable
        : 0;
  const verificationSource: PaymentVerificationSource =
    bill.paymentVerificationSource === 'razorpay_webhook' ||
    bill.paymentVerificationSource === 'razorpay_api' ||
    bill.paymentVerificationSource === 'admin_manual'
      ? bill.paymentVerificationSource
      : 'none';

  const mutablePayload = {
    docType: bill.docType === 'estimate' ? 'estimate' : 'bill',
    date: (bill.date.trim() || 'Today').slice(0, 64),
    customerUid: (bill.customerUid ?? '').trim().slice(0, 128),
    customerPhone: bill.customerPhone.slice(0, 20),
    customerName: (bill.customerName.trim() || 'Walk-in Customer').slice(0, 100),
    paymentMode: (bill.paymentMode.trim() || 'UPI (GPay / PhonePe / Paytm)').slice(0, 80),
    paymentStatus: normalizedStatus,
    paidAmount: safePaidAmount,
    paymentVerified: bill.paymentVerified === true,
    paymentVerificationSource: verificationSource,
    paymentTransactionId: String(bill.paymentTransactionId ?? '').trim().slice(0, 128),
    paymentUtr: String(bill.paymentUtr ?? '').trim().slice(0, 128),
    paymentDate: String(bill.paymentDate ?? '').trim().slice(0, 64),
    paymentGatewayOrderId: String(bill.paymentGatewayOrderId ?? '').trim().slice(0, 128),
    paymentGatewayProvider: String(bill.paymentGatewayProvider ?? '').trim().slice(0, 40),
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
    ...(bill.pdfFileName
      ? { pdfFileName: String(bill.pdfFileName).trim().slice(0, 160) }
      : {}),
    ...(bill.pdfPaperSize
      ? { pdfPaperSize: String(bill.pdfPaperSize).trim().slice(0, 24) }
      : {}),
    ...(bill.pdfGeneratedAt
      ? { pdfGeneratedAt: String(bill.pdfGeneratedAt).trim().slice(0, 64) }
      : {}),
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

// Atomically allocates the next sequential bill number (AM-2901, AM-2902...) AND creates the bill
// inside a single Firestore transaction so simultaneous bill creations NEVER collide or reuse numbers.
export async function createBillWithAtomicSequenceInFirestore(
  billDraft: Omit<SavedBillRecord, 'billNo'> & { billNo?: string },
  existingBills: SavedBillRecord[] = []
): Promise<{ billNo: string; updated: false }> {
  const cleanItems = billDraft.items.slice(0, 50).map((item, idx) => ({
    id: (item.id || `row-${idx}`).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64),
    name: (item.name.trim() || 'Service').slice(0, 140),
    qty: Math.min(10000, Math.max(1, Math.trunc(item.qty || 1))),
    rate: String(item.rate ?? '').slice(0, 20),
  }));

  if (cleanItems.length === 0) {
    throw new Error('At least one bill item is required before saving to Firestore.');
  }

  const seqRef = doc(db, BILL_SEQUENCES_COLLECTION, BILL_SEQUENCE_DOC_ID);
  const actor = getCurrentActorInfo();
  const floorNext = Math.max(
    BILL_SEQUENCE_START_NUMBER,
    extractHighestSequentialBillNumber(existingBills) + 1
  );

  const safeNetPayable = Math.max(0, Number((billDraft.netPayable || 0).toFixed(2)));
  const safeSubtotal =
    typeof billDraft.subtotal === 'number' && Number.isFinite(billDraft.subtotal) && billDraft.subtotal >= 0
      ? Number(billDraft.subtotal.toFixed(2))
      : computeItemsSubtotal(cleanItems);
  const safeGstRate =
    typeof billDraft.gstRate === 'number' && Number.isFinite(billDraft.gstRate)
      ? Math.min(100, Math.max(0, Number(billDraft.gstRate.toFixed(2))))
      : 0;
  const safeGstAmount =
    typeof billDraft.gstAmount === 'number' && Number.isFinite(billDraft.gstAmount)
      ? Math.max(0, Number(billDraft.gstAmount.toFixed(2)))
      : 0;
  const safeTotalAmount =
    typeof billDraft.totalAmount === 'number' &&
    Number.isFinite(billDraft.totalAmount) &&
    billDraft.totalAmount >= 0
      ? Number(billDraft.totalAmount.toFixed(2))
      : safeNetPayable;

  const normalizedStatus = normalizePaymentStatus(billDraft.paymentStatus);
  const safePaidAmount =
    typeof billDraft.paidAmount === 'number' && Number.isFinite(billDraft.paidAmount) && billDraft.paidAmount >= 0
      ? Number(billDraft.paidAmount.toFixed(2))
      : normalizedStatus === 'PAID'
        ? safeNetPayable
        : 0;
  const verificationSource: PaymentVerificationSource =
    billDraft.paymentVerificationSource === 'razorpay_webhook' ||
    billDraft.paymentVerificationSource === 'razorpay_api' ||
    billDraft.paymentVerificationSource === 'admin_manual'
      ? billDraft.paymentVerificationSource
      : 'none';

  let issuedBillNo = '';
  try {
    issuedBillNo = await runTransaction(db, async (tx) => {
      const seqSnap = await tx.get(seqRef);
      let candidate = floorNext;
      const existed = seqSnap.exists();
      if (existed) {
        const d = seqSnap.data();
        if (typeof d.nextNumber === 'number' && Number.isFinite(d.nextNumber)) {
          candidate = Math.max(candidate, Math.trunc(d.nextNumber));
        }
      }

      for (let guard = 0; guard < 10; guard += 1) {
        const probeNo = `${BILL_SEQUENCE_PREFIX}${candidate}`;
        const existingBillSnap = await tx.get(doc(db, BILLS_COLLECTION, probeNo));
        if (!existingBillSnap.exists()) {
          break;
        }
        candidate += 1;
      }

      const assignedNo = `${BILL_SEQUENCE_PREFIX}${candidate}`;
      const nowLabel = formatIstTimestamp().slice(0, 64);

      if (existed) {
        tx.update(seqRef, {
          nextNumber: candidate + 1,
          lastIssuedBillNo: assignedNo,
          updatedAt: nowLabel,
          updatedBy: actor.actorEmail,
          updatedAtTs: serverTimestamp(),
        });
      } else {
        tx.set(seqRef, {
          id: BILL_SEQUENCE_DOC_ID,
          prefix: BILL_SEQUENCE_PREFIX,
          nextNumber: candidate + 1,
          lastIssuedBillNo: assignedNo,
          updatedAt: nowLabel,
          updatedBy: actor.actorEmail,
          createdAtTs: serverTimestamp(),
          updatedAtTs: serverTimestamp(),
        });
      }

      tx.set(doc(db, BILLS_COLLECTION, assignedNo), {
        billNo: assignedNo,
        docType: billDraft.docType === 'estimate' ? 'estimate' : 'bill',
        date: (billDraft.date.trim() || nowLabel).slice(0, 64),
        customerUid: (billDraft.customerUid ?? '').trim().slice(0, 128),
        customerPhone: billDraft.customerPhone.slice(0, 20),
        customerName: (billDraft.customerName.trim() || 'Walk-in Customer').slice(0, 100),
        paymentMode: (billDraft.paymentMode.trim() || 'UPI (GPay / PhonePe / Paytm)').slice(0, 80),
        paymentStatus: normalizedStatus,
        paidAmount: safePaidAmount,
        paymentVerified: billDraft.paymentVerified === true,
        paymentVerificationSource: verificationSource,
        paymentTransactionId: String(billDraft.paymentTransactionId ?? '').trim().slice(0, 128),
        paymentUtr: String(billDraft.paymentUtr ?? '').trim().slice(0, 128),
        paymentDate: String(billDraft.paymentDate ?? '').trim().slice(0, 64),
        paymentGatewayOrderId: String(billDraft.paymentGatewayOrderId ?? '').trim().slice(0, 128),
        paymentGatewayProvider: String(billDraft.paymentGatewayProvider ?? '').trim().slice(0, 40),
        subtotal: safeSubtotal,
        discountAmount: String(billDraft.discountAmount ?? '').slice(0, 20),
        gstRate: safeGstRate,
        gstAmount: safeGstAmount,
        redeemCreditsInput: String(billDraft.redeemCreditsInput ?? '').slice(0, 20),
        notes: billDraft.notes.trim().slice(0, 300),
        items: cleanItems,
        itemCount: cleanItems.length,
        netPayable: safeNetPayable,
        totalAmount: safeTotalAmount,
        pointsEarned: Math.max(0, Math.trunc(billDraft.pointsEarned || 0)),
        pointsRedeemed: Math.max(0, Math.trunc(billDraft.pointsRedeemed || 0)),
        createdBy: actor.actorEmail,
        updatedBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        updatedAtTs: serverTimestamp(),
      });

      return assignedNo;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${BILLS_COLLECTION}/atomic-sequence`);
  }

  void logAuditEvent({
    action: 'create',
    collectionName: BILLS_COLLECTION,
    recordId: issuedBillNo,
    recordLabel: `${issuedBillNo} · ${billDraft.customerName || 'Walk-in Customer'} (₹${safeNetPayable.toFixed(2)})`,
    updatedValues: {
      billNo: issuedBillNo,
      paymentStatus: normalizedStatus,
      netPayable: safeNetPayable,
      paymentMode: billDraft.paymentMode,
    },
    reason: 'Sequential bill generated atomically via Firestore bill_sequences',
  });

  return { billNo: issuedBillNo, updated: false };
}

// Atomically confirms verified UPI/counter payment, stores permanent record in /bill_payments,
// updates /bills/{billNo}, and blocks duplicate payment confirmations by bill status & UTR/txn ID.
export async function confirmBillPaymentInFirestore(
  input: BillPaymentConfirmationInput
): Promise<{
  billNo: string;
  paymentStatus: 'PAID' | 'PARTIALLY PAID';
  paidAmount: number;
  transactionId: string;
  utr: string;
  paymentDate: string;
  paymentDocId: string;
}> {
  const cleanBillNo = sanitizeBillDocId(input.billNo);
  const cleanTxn = input.transactionId.trim().slice(0, 128);
  const cleanUtr = input.utr.trim().slice(0, 128);
  const safeAmount = Number((input.amount || 0).toFixed(2));
  if (!cleanTxn || !cleanUtr) {
    throw new Error('Verified Transaction ID and UTR / Reference Number are required.');
  }
  if (!Number.isFinite(safeAmount) || safeAmount <= 0) {
    throw new Error('Verified payment amount must be greater than zero.');
  }

  // Deterministic document ID derived from UTR/Transaction prevents duplicate confirmation replay
  const cleanKey = (cleanUtr || cleanTxn).replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 96);
  const paymentDocId = `PAY_${cleanKey}`;
  const billRef = doc(db, BILLS_COLLECTION, cleanBillNo);
  const payRef = doc(db, BILL_PAYMENTS_COLLECTION, paymentDocId);
  const actor = getCurrentActorInfo();
  const paymentDate = (input.paymentDate?.trim() || formatIstTimestamp()).slice(0, 64);

  try {
    const result = await runTransaction(db, async (tx) => {
      const [billSnap, paySnap] = await Promise.all([tx.get(billRef), tx.get(payRef)]);
      if (!billSnap.exists()) {
        throw new Error(`Bill ${cleanBillNo} must be saved before confirming payment.`);
      }
      if (paySnap.exists()) {
        const existingPay = paySnap.data();
        throw new DuplicatePaymentError(
          `Duplicate payment blocked: Reference/UTR "${cleanUtr}" was already confirmed on bill ${String(
            existingPay.billNo || cleanBillNo
          )}.`
        );
      }

      const billData = billSnap.data();
      const prevStatus = normalizePaymentStatus(billData.paymentStatus);
      if (prevStatus === 'PAID' && billData.paymentVerified === true) {
        throw new DuplicatePaymentError(
          `Bill ${cleanBillNo} is already marked PAID and verified (UTR: ${String(
            billData.paymentUtr || 'recorded'
          )}). Duplicate payment confirmation prevented.`
        );
      }
      if (prevStatus === 'CANCELLED') {
        throw new Error(`Bill ${cleanBillNo} is CANCELLED and cannot accept payment confirmation.`);
      }

      const netPayable =
        typeof billData.netPayable === 'number' && Number.isFinite(billData.netPayable)
          ? billData.netPayable
          : safeAmount;
      const prevPaid =
        typeof billData.paidAmount === 'number' && Number.isFinite(billData.paidAmount)
          ? billData.paidAmount
          : 0;
      const nextPaidAmount = Number((prevPaid + safeAmount).toFixed(2));
      const finalStatus: 'PAID' | 'PARTIALLY PAID' =
        nextPaidAmount + 0.01 >= netPayable ? 'PAID' : 'PARTIALLY PAID';

      tx.set(payRef, {
        id: paymentDocId,
        billNo: cleanBillNo,
        amount: safeAmount,
        paymentMode: (input.paymentMode || String(billData.paymentMode || 'UPI')).slice(0, 80),
        paymentStatus: finalStatus,
        transactionId: cleanTxn,
        utr: cleanUtr,
        paymentDate,
        verificationSource: input.verificationSource,
        verifiedBy: actor.actorEmail,
        customerName: String(input.customerName || billData.customerName || 'Walk-in Customer').slice(0, 100),
        customerPhone: String(input.customerPhone || billData.customerPhone || '').slice(0, 20),
        createdAtMillis: Date.now(),
        createdAtTs: serverTimestamp(),
      });

      tx.update(billRef, {
        paymentStatus: finalStatus,
        paidAmount: nextPaidAmount,
        paymentVerified: true,
        paymentVerificationSource: input.verificationSource,
        paymentTransactionId: cleanTxn,
        paymentUtr: cleanUtr,
        paymentDate,
        ...(input.gatewayProvider
          ? { paymentGatewayProvider: input.gatewayProvider.trim().slice(0, 40) }
          : {}),
        ...(input.gatewayOrderId
          ? { paymentGatewayOrderId: input.gatewayOrderId.trim().slice(0, 128) }
          : {}),
        updatedBy: actor.actorEmail,
        updatedAtTs: serverTimestamp(),
      });

      return { finalStatus, nextPaidAmount };
    });

    void logAuditEvent({
      action: 'update',
      collectionName: BILLS_COLLECTION,
      recordId: cleanBillNo,
      recordLabel: `Payment Confirmed (${result.finalStatus}): ${cleanBillNo} · ₹${safeAmount.toFixed(2)}`,
      updatedValues: {
        paymentStatus: result.finalStatus,
        paidAmount: result.nextPaidAmount,
        transactionId: cleanTxn,
        utr: cleanUtr,
        verificationSource: input.verificationSource,
      },
      reason: `Verified payment confirmation (${input.verificationSource})`,
    });

    return {
      billNo: cleanBillNo,
      paymentStatus: result.finalStatus,
      paidAmount: result.nextPaidAmount,
      transactionId: cleanTxn,
      utr: cleanUtr,
      paymentDate,
      paymentDocId,
    };
  } catch (error) {
    if (error instanceof DuplicatePaymentError) throw error;
    handleFirestoreError(error, OperationType.UPDATE, `${BILLS_COLLECTION}/${cleanBillNo}`);
  }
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

// Records the generated PDF filename, paper size, and timestamp directly on /bills/{billNo}
export async function recordBillPdfReferenceInFirestore(
  billNo: string,
  meta: { pdfFileName: string; pdfPaperSize: string }
): Promise<{ pdfFileName: string; pdfPaperSize: string; pdfGeneratedAt: string }> {
  const cleanBillNo = sanitizeBillDocId(billNo);
  const path = `${BILLS_COLLECTION}/${cleanBillNo}`;
  const docRef = doc(db, BILLS_COLLECTION, cleanBillNo);
  const actor = getCurrentActorInfo();
  const pdfFileName = meta.pdfFileName.trim().slice(0, 160);
  const pdfPaperSize = meta.pdfPaperSize.trim().slice(0, 24);
  const pdfGeneratedAt = formatIstTimestamp().slice(0, 64);

  try {
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) {
      return { pdfFileName, pdfPaperSize, pdfGeneratedAt };
    }
    await updateDoc(docRef, {
      pdfFileName,
      pdfPaperSize,
      pdfGeneratedAt,
      updatedBy: actor.actorEmail,
      updatedAtTs: serverTimestamp(),
    });
    void logAuditEvent({
      action: 'update',
      collectionName: BILLS_COLLECTION,
      recordId: cleanBillNo,
      recordLabel: `PDF Exported: ${cleanBillNo} (${pdfPaperSize})`,
      updatedValues: { pdfFileName, pdfPaperSize, pdfGeneratedAt },
      reason: 'Recorded bill PDF export reference in Firestore',
    });
    return { pdfFileName, pdfPaperSize, pdfGeneratedAt };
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
