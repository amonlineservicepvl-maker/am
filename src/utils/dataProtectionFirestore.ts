import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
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

export const AUDIT_LOGS_COLLECTION = 'audit_logs';
export const DATA_BACKUPS_COLLECTION = 'data_backups';

export interface ArchiveMetadata {
  isArchived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
  restoredAt?: string;
  restoredBy?: string;
  createdBy?: string;
  updatedBy?: string;
}

export type AuditActionType = 'create' | 'update' | 'archive' | 'restore' | 'backup';

export interface AuditLogRecord {
  id: string;
  action: AuditActionType;
  collectionName: string;
  recordId: string;
  recordLabel: string;
  actorEmail: string;
  actorName: string;
  actorRole: 'admin' | 'staff' | 'system';
  previousSummary: string;
  updatedSummary: string;
  reason: string;
  timestampLabel: string;
  createdAtMillis: number;
}

export type BackupTriggerType = 'daily_auto' | 'manual_export' | 'pre_restore';

export interface DataBackupRecord {
  id: string;
  backupType: BackupTriggerType;
  status: 'success' | 'failed';
  actorEmail: string;
  actorName: string;
  totalRecords: number;
  collectionCountsJson: string;
  checksum: string;
  fileName: string;
  errorMessage: string;
  createdAt: string;
  createdAtMillis: number;
}

export interface ProtectedCollectionMeta {
  name: string;
  label: string;
  archiveable: boolean;
  category: 'admin' | 'billing' | 'settlement' | 'operations' | 'staff' | 'customers';
}

export const PROTECTED_COLLECTIONS: ProtectedCollectionMeta[] = [
  { name: 'admin_settings', label: 'Admin Profile & Settings', archiveable: false, category: 'admin' },
  { name: 'bills', label: 'Bills & Estimates', archiveable: true, category: 'billing' },
  { name: 'bill_sequences', label: 'Bill Sequence Counter', archiveable: false, category: 'billing' },
  { name: 'bill_payments', label: 'Verified Bill Payments', archiveable: false, category: 'billing' },
  { name: 'customer_credits', label: 'Customer Ledgers', archiveable: true, category: 'customers' },
  { name: 'settlement_bank_accounts', label: 'Bank Accounts', archiveable: true, category: 'settlement' },
  { name: 'settlement_wallets', label: 'Service Wallets', archiveable: true, category: 'settlement' },
  { name: 'settlement_sales', label: 'Sales Entries', archiveable: true, category: 'settlement' },
  { name: 'settlement_expenses', label: 'Expense Entries', archiveable: true, category: 'settlement' },
  { name: 'settlement_transactions', label: 'Financial Transactions', archiveable: true, category: 'settlement' },
  { name: 'settlement_daily', label: 'Daily Closing Balances', archiveable: false, category: 'settlement' },
  { name: 'shop_services', label: 'Admin Services', archiveable: true, category: 'operations' },
  { name: 'shop_inventory', label: 'Stocks & Assets', archiveable: true, category: 'operations' },
  { name: 'nalavariyam_records', label: 'Nalavariyam Records', archiveable: true, category: 'operations' },
  { name: 'staff_attendance', label: 'Staff Attendance', archiveable: true, category: 'staff' },
  { name: 'staff_payslips', label: 'Staff Payslips', archiveable: true, category: 'staff' },
  { name: 'shop_staff_profiles', label: 'Staff Profiles & Directory', archiveable: true, category: 'staff' },
  { name: 'service_enquiries', label: 'Service Enquiries', archiveable: true, category: 'customers' },
  { name: 'service_requests', label: 'Customer Requests', archiveable: true, category: 'customers' },
  { name: 'users', label: 'Customer Accounts', archiveable: false, category: 'customers' },
  { name: 'reviews', label: 'Customer Reviews', archiveable: true, category: 'customers' },
];

export interface ArchivedRecordItem {
  collectionName: string;
  collectionLabel: string;
  category: ProtectedCollectionMeta['category'];
  docId: string;
  title: string;
  subtitle: string;
  amountLabel?: string;
  archivedAt: string;
  archivedBy: string;
  archiveReason: string;
  raw: Record<string, unknown>;
}

export function formatIstTimestamp(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZone: 'Asia/Kolkata',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export function getCurrentActorInfo(): {
  actorEmail: string;
  actorName: string;
  actorRole: 'admin' | 'staff' | 'system';
} {
  const user = auth.currentUser;
  const email = (user?.email ?? '').trim().toLowerCase();
  const isOwner = Boolean(email && email === SHOP_OWNER_EMAIL && user?.emailVerified === true);
  return {
    actorEmail: (email || SHOP_OWNER_EMAIL).slice(0, 120),
    actorName: (
      user?.displayName?.trim() ||
      (isOwner ? 'Shop Owner (Admin)' : email || 'Shop Admin')
    ).slice(0, 80),
    actorRole: isOwner ? 'admin' : email ? 'staff' : 'admin',
  };
}

export function buildArchivePatch(reason = 'Archived by Admin'): {
  isArchived: true;
  archivedAt: string;
  archivedBy: string;
  archiveReason: string;
  updatedBy: string;
  updatedAtTs: ReturnType<typeof serverTimestamp>;
} {
  const actor = getCurrentActorInfo();
  return {
    isArchived: true,
    archivedAt: formatIstTimestamp().slice(0, 64),
    archivedBy: actor.actorEmail.slice(0, 120),
    archiveReason: (reason.trim() || 'Archived by Admin').slice(0, 240),
    updatedBy: actor.actorEmail.slice(0, 120),
    updatedAtTs: serverTimestamp(),
  };
}

export function buildRestorePatch(): {
  isArchived: false;
  restoredAt: string;
  restoredBy: string;
  updatedBy: string;
  updatedAtTs: ReturnType<typeof serverTimestamp>;
} {
  const actor = getCurrentActorInfo();
  return {
    isArchived: false,
    restoredAt: formatIstTimestamp().slice(0, 64),
    restoredBy: actor.actorEmail.slice(0, 120),
    updatedBy: actor.actorEmail.slice(0, 120),
    updatedAtTs: serverTimestamp(),
  };
}

export function summarizeRecordForAudit(value: unknown, maxLen = 900): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim().slice(0, maxLen);
  try {
    const clean: Record<string, unknown> = {};
    if (typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (
          k === 'updatedAtTs' ||
          k === 'createdAtTs' ||
          k === 'photoDataUrl' ||
          k === 'bankProofFileDataUrl' ||
          k === 'aadhaarFileDataUrl' ||
          k === 'panFileDataUrl' ||
          v === undefined
        ) {
          continue;
        }
        if (typeof v === 'string' && v.length > 140) {
          clean[k] = `${v.slice(0, 137)}...`;
        } else if (Array.isArray(v)) {
          clean[k] = `[${v.length} items]`;
        } else {
          clean[k] = v;
        }
      }
      return JSON.stringify(clean).slice(0, maxLen);
    }
    return JSON.stringify(value).slice(0, maxLen);
  } catch {
    return String(value).slice(0, maxLen);
  }
}

export function generateAuditDocId(prefix = 'aud'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
}

export async function logAuditEvent(input: {
  action: AuditActionType;
  collectionName: string;
  recordId: string;
  recordLabel: string;
  previousValues?: unknown;
  updatedValues?: unknown;
  reason?: string;
  actorOverride?: { actorEmail?: string; actorName?: string; actorRole?: 'admin' | 'staff' | 'system' };
}): Promise<void> {
  // Only attempt Firestore audit write when a verified Firebase user is signed in
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    return;
  }

  const actor = getCurrentActorInfo();
  const id = generateAuditDocId('aud');
  const nowMillis = Date.now();
  const payload = {
    id,
    action: input.action,
    collectionName: input.collectionName.trim().slice(0, 64),
    recordId: input.recordId.trim().slice(0, 128),
    recordLabel: (input.recordLabel.trim() || input.recordId).slice(0, 160),
    actorEmail: (input.actorOverride?.actorEmail || actor.actorEmail).slice(0, 120),
    actorName: (input.actorOverride?.actorName || actor.actorName).slice(0, 80),
    actorRole: input.actorOverride?.actorRole || actor.actorRole,
    previousSummary: summarizeRecordForAudit(input.previousValues, 1000),
    updatedSummary: summarizeRecordForAudit(input.updatedValues, 1000),
    reason: (input.reason ?? '').trim().slice(0, 300),
    timestampLabel: formatIstTimestamp().slice(0, 64),
    createdAtMillis: nowMillis,
    createdAtTs: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, AUDIT_LOGS_COLLECTION, id), payload);
  } catch (err) {
    // Audit logging should not break the primary committed business transaction,
    // but we log it clearly for diagnostics.
    console.warn('[AuditLog] Could not write audit event:', err);
  }
}

export function subscribeToAuditLogs(
  onUpdate: (logs: AuditLogRecord[]) => void,
  limitCount = 200
): Unsubscribe {
  const q = query(
    collection(db, AUDIT_LOGS_COLLECTION),
    orderBy('createdAtMillis', 'desc'),
    limit(Math.min(500, Math.max(10, limitCount)))
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const logs: AuditLogRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const actionRaw = typeof d.action === 'string' ? d.action : 'update';
        const action: AuditActionType =
          actionRaw === 'create' ||
          actionRaw === 'update' ||
          actionRaw === 'archive' ||
          actionRaw === 'restore' ||
          actionRaw === 'backup'
            ? actionRaw
            : 'update';
        const roleRaw = typeof d.actorRole === 'string' ? d.actorRole : 'admin';
        const actorRole: 'admin' | 'staff' | 'system' =
          roleRaw === 'staff' || roleRaw === 'system' ? roleRaw : 'admin';
        return {
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          action,
          collectionName: typeof d.collectionName === 'string' ? d.collectionName : '',
          recordId: typeof d.recordId === 'string' ? d.recordId : '',
          recordLabel: typeof d.recordLabel === 'string' ? d.recordLabel : docSnap.id,
          actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : SHOP_OWNER_EMAIL,
          actorName: typeof d.actorName === 'string' ? d.actorName : 'Shop Admin',
          actorRole,
          previousSummary: typeof d.previousSummary === 'string' ? d.previousSummary : '',
          updatedSummary: typeof d.updatedSummary === 'string' ? d.updatedSummary : '',
          reason: typeof d.reason === 'string' ? d.reason : '',
          timestampLabel: typeof d.timestampLabel === 'string' ? d.timestampLabel : '',
          createdAtMillis:
            typeof d.createdAtMillis === 'number' && Number.isFinite(d.createdAtMillis)
              ? d.createdAtMillis
              : 0,
        };
      });
      onUpdate(logs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, AUDIT_LOGS_COLLECTION);
    }
  );
}

export function subscribeToDataBackups(
  onUpdate: (backups: DataBackupRecord[]) => void,
  limitCount = 40
): Unsubscribe {
  const q = query(
    collection(db, DATA_BACKUPS_COLLECTION),
    orderBy('createdAtMillis', 'desc'),
    limit(Math.min(100, Math.max(5, limitCount)))
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const backups: DataBackupRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const typeRaw = typeof d.backupType === 'string' ? d.backupType : 'manual_export';
        const backupType: BackupTriggerType =
          typeRaw === 'daily_auto' || typeRaw === 'pre_restore' ? typeRaw : 'manual_export';
        return {
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          backupType,
          status: d.status === 'failed' ? 'failed' : 'success',
          actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : SHOP_OWNER_EMAIL,
          actorName: typeof d.actorName === 'string' ? d.actorName : 'Shop Admin',
          totalRecords:
            typeof d.totalRecords === 'number' && Number.isFinite(d.totalRecords)
              ? Math.trunc(d.totalRecords)
              : 0,
          collectionCountsJson:
            typeof d.collectionCountsJson === 'string' ? d.collectionCountsJson : '{}',
          checksum: typeof d.checksum === 'string' ? d.checksum : '',
          fileName: typeof d.fileName === 'string' ? d.fileName : '',
          errorMessage: typeof d.errorMessage === 'string' ? d.errorMessage : '',
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          createdAtMillis:
            typeof d.createdAtMillis === 'number' && Number.isFinite(d.createdAtMillis)
              ? d.createdAtMillis
              : 0,
        };
      });
      onUpdate(backups);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, DATA_BACKUPS_COLLECTION);
    }
  );
}

function serializeFirestoreDocData(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && typeof (v as { toMillis?: unknown }).toMillis === 'function') {
      out[k] = (v as { toMillis: () => number }).toMillis();
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

async function computeIntegrityChecksum(content: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(content);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      const bytes = Array.from(new Uint8Array(hashBuffer));
      return bytes
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 32);
    }
  } catch {
    // Fallback to deterministic FNV-1a checksum
  }
  let hash = 2166136261;
  for (let i = 0; i < content.length; i += 1) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

function extractArchivedRecordSummary(
  meta: ProtectedCollectionMeta,
  docId: string,
  d: Record<string, unknown>
): ArchivedRecordItem {
  let title = docId;
  let subtitle = meta.label;
  let amountLabel: string | undefined;

  switch (meta.name) {
    case 'bills':
      title = `${String(d.billNo || docId)} · ${String(d.customerName || 'Walk-in Customer')}`;
      subtitle = `${String(d.date || '')} · ${String(d.paymentMode || '')} (${String(d.paymentStatus || 'Paid')})`;
      amountLabel = typeof d.netPayable === 'number' ? `₹${d.netPayable.toFixed(2)}` : undefined;
      break;
    case 'customer_credits':
      title = `${String(d.name || 'Customer')} (${String(d.phone || docId)})`;
      subtitle = `Bills: ${String(d.totalBillsCount ?? 0)} · Points: ${String(d.pointsBalance ?? 0)}`;
      amountLabel = typeof d.totalSpent === 'number' ? `₹${d.totalSpent.toFixed(2)}` : undefined;
      break;
    case 'settlement_bank_accounts':
    case 'settlement_wallets':
      title = String(d.name || docId);
      subtitle = `Opening: ₹${Number(d.openingBalance ?? 0).toFixed(2)}`;
      amountLabel = `₹${Number(d.currentBalance ?? 0).toFixed(2)}`;
      break;
    case 'settlement_sales':
      title = String(d.serviceName || docId);
      subtitle = `${String(d.date || '')} · ${String(d.paymentMode || '')}`;
      amountLabel = `₹${Number(d.amount ?? 0).toFixed(2)}`;
      break;
    case 'settlement_expenses':
      title = `${String(d.category || 'Expense')} · ${String(d.description || docId)}`;
      subtitle = `${String(d.date || '')} · ${String(d.paymentMode || '')}`;
      amountLabel = `₹${Number(d.amount ?? 0).toFixed(2)}`;
      break;
    case 'settlement_transactions':
      title = `${String(d.entityName || docId)} (${String(d.txType || '')})`;
      subtitle = `${String(d.date || '')} · ${String(d.remarks || d.category || '')}`;
      amountLabel = `₹${Number(d.amount ?? 0).toFixed(2)}`;
      break;
    case 'shop_services':
      title = String(d.name || docId);
      subtitle = String(d.category || 'Service');
      amountLabel = `₹${Number(d.price ?? 0).toFixed(2)}`;
      break;
    case 'shop_inventory':
      title = String(d.name || docId);
      subtitle = `${String(d.type || 'stock')} · Qty: ${String(d.quantity ?? 0)} ${String(d.unit || '')}`;
      break;
    case 'nalavariyam_records':
      title = `${String(d.customerName || docId)} (${String(d.mobileNo || '')})`;
      subtitle = `${String(d.boardType || '')} · ${String(d.status || '')}`;
      break;
    case 'staff_attendance':
      title = `${String(d.staffName || d.staffUsername || docId)} · ${String(d.date || '')}`;
      subtitle = `Status: ${String(d.status || '')} · ${String(d.notes || '')}`;
      break;
    case 'staff_payslips':
      title = `${String(d.payslipNo || docId)} · ${String(d.staffName || '')}`;
      subtitle = `Month: ${String(d.month || '')} · ${String(d.paymentStatus || '')}`;
      amountLabel = `₹${Number(d.netSalary ?? 0).toFixed(2)}`;
      break;
    case 'shop_staff_profiles':
      title = String(d.fullName || d.username || docId);
      subtitle = `${String(d.designation || 'Staff')} · ${String(d.phone || '')}`;
      break;
    case 'service_enquiries':
    case 'service_requests':
      title = `${String(d.customerName || 'Customer')} · ${String(d.serviceName || docId)}`;
      subtitle = `${String(d.customerPhone || '')} · Status: ${String(d.status || '')}`;
      break;
    case 'reviews':
      title = `${String(d.name || 'Reviewer')} (${String(d.rating ?? 5)}★)`;
      subtitle = String(d.service || '');
      break;
    default:
      title = docId;
  }

  return {
    collectionName: meta.name,
    collectionLabel: meta.label,
    category: meta.category,
    docId,
    title: title.slice(0, 140),
    subtitle: subtitle.slice(0, 180),
    amountLabel,
    archivedAt: typeof d.archivedAt === 'string' ? d.archivedAt : 'Archived',
    archivedBy: typeof d.archivedBy === 'string' ? d.archivedBy : SHOP_OWNER_EMAIL,
    archiveReason: typeof d.archiveReason === 'string' ? d.archiveReason : 'Archived by Admin',
    raw: d,
  };
}

export async function fetchAllArchivedRecordsFromFirestore(): Promise<ArchivedRecordItem[]> {
  const archiveableCollections = PROTECTED_COLLECTIONS.filter((c) => c.archiveable);
  const results = await Promise.all(
    archiveableCollections.map(async (meta) => {
      try {
        const snap = await getDocs(query(collection(db, meta.name), limit(400)));
        const items: ArchivedRecordItem[] = [];
        for (const docSnap of snap.docs) {
          const data = docSnap.data();
          if (data.isArchived === true) {
            items.push(extractArchivedRecordSummary(meta, docSnap.id, data));
          }
        }
        return items;
      } catch (err) {
        console.warn(`[ArchiveBrowser] Skipped ${meta.name}:`, err);
        return [] as ArchivedRecordItem[];
      }
    })
  );
  return results
    .flat()
    .sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

export async function restoreArchivedRecordInFirestore(
  item: ArchivedRecordItem,
  reason = 'Restored by Admin'
): Promise<void> {
  const path = `${item.collectionName}/${item.docId}`;
  const docRef = doc(db, item.collectionName, item.docId);
  const actor = getCurrentActorInfo();
  const restorePatch = buildRestorePatch();

  try {
    // For financial entries that affect a Bank/Wallet balance, restore atomically
    // and record an explicit balance restoration adjustment transaction.
    if (
      item.collectionName === 'settlement_sales' ||
      item.collectionName === 'settlement_expenses' ||
      item.collectionName === 'settlement_transactions'
    ) {
      await runTransaction(db, async (tx) => {
        const targetSnap = await tx.get(docRef);
        if (!targetSnap.exists()) {
          throw new Error('Archived record no longer exists.');
        }
        const d = targetSnap.data();
        if (d.isArchived !== true) {
          return;
        }

        let accountCollection: 'settlement_bank_accounts' | 'settlement_wallets' | null = null;
        let accountId = '';
        let delta = 0;

        if (item.collectionName === 'settlement_sales') {
          const targetType = d.targetType;
          accountId = typeof d.targetId === 'string' ? d.targetId : '';
          const amt = Number(d.amount ?? 0);
          if (accountId && amt > 0 && (targetType === 'bank' || targetType === 'wallet')) {
            accountCollection =
              targetType === 'bank' ? 'settlement_bank_accounts' : 'settlement_wallets';
            delta = amt;
          }
        } else if (item.collectionName === 'settlement_expenses') {
          const targetType = d.targetType;
          accountId = typeof d.targetId === 'string' ? d.targetId : '';
          const amt = Number(d.amount ?? 0);
          if (accountId && amt > 0 && (targetType === 'bank' || targetType === 'wallet')) {
            accountCollection =
              targetType === 'bank' ? 'settlement_bank_accounts' : 'settlement_wallets';
            delta = -amt;
          }
        } else if (item.collectionName === 'settlement_transactions') {
          const entityType = d.entityType;
          accountId = typeof d.entityId === 'string' ? d.entityId : '';
          const amt = Number(d.amount ?? 0);
          if (accountId && amt > 0 && (entityType === 'bank' || entityType === 'wallet')) {
            accountCollection =
              entityType === 'bank' ? 'settlement_bank_accounts' : 'settlement_wallets';
            delta = d.txType === 'credit' ? amt : -amt;
          }
        }

        if (accountCollection && accountId && delta !== 0) {
          const accRef = doc(db, accountCollection, accountId);
          const accSnap = await tx.get(accRef);
          if (accSnap.exists()) {
            const accData = accSnap.data();
            const currentBal =
              typeof accData.currentBalance === 'number' ? accData.currentBalance : 0;
            const nextBal = Number((currentBal + delta).toFixed(2));
            tx.update(accRef, {
              currentBalance: nextBal,
              updatedAt: formatIstTimestamp().slice(0, 64),
              updatedBy: actor.actorEmail,
              updatedAtTs: serverTimestamp(),
            });
            const restoreTxId = generateAuditDocId('txres');
            const todayIso = new Date().toISOString().slice(0, 10);
            const nowLabel = formatIstTimestamp().slice(0, 64);
            tx.set(doc(db, 'settlement_transactions', restoreTxId), {
              id: restoreTxId,
              date:
                typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date)
                  ? d.date
                  : todayIso,
              entityType: accountCollection === 'settlement_bank_accounts' ? 'bank' : 'wallet',
              entityId: accountId,
              entityName: String(accData.name || d.targetName || d.entityName || 'Account').slice(0, 120),
              txType: delta > 0 ? 'credit' : 'debit',
              category: 'reversal',
              amount: Number(Math.abs(delta).toFixed(2)),
              balanceAfter: nextBal,
              paymentMode:
                typeof d.paymentMode === 'string' && d.paymentMode.trim()
                  ? d.paymentMode.slice(0, 40)
                  : accountCollection === 'settlement_bank_accounts'
                    ? 'Bank'
                    : 'Wallet',
              remarks: `Restored archived ${item.collectionLabel}: ${item.title}`.slice(0, 300),
              refId: item.docId.slice(0, 128),
              createdAt: nowLabel,
              createdAtMillis: Date.now(),
              createdBy: actor.actorEmail,
              createdAtTs: serverTimestamp(),
              updatedAtTs: serverTimestamp(),
            });
          }
        }

        tx.update(docRef, restorePatch);
      });
    } else if (item.collectionName === 'shop_services') {
      await updateDoc(docRef, {
        ...restorePatch,
        enabled: true,
        updatedAt: formatIstTimestamp().slice(0, 64),
      });
    } else if (item.collectionName === 'shop_staff_profiles') {
      await updateDoc(docRef, {
        ...restorePatch,
        staffStatus: 'active',
      });
    } else {
      await updateDoc(docRef, restorePatch);
    }

    await logAuditEvent({
      action: 'restore',
      collectionName: item.collectionName,
      recordId: item.docId,
      recordLabel: item.title,
      previousValues: { isArchived: true, archivedAt: item.archivedAt, archiveReason: item.archiveReason },
      updatedValues: { isArchived: false, restoredAt: restorePatch.restoredAt },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface FullFirestoreBackupPayload {
  app: string;
  schemaVersion: number;
  projectId: string;
  exportedAt: string;
  exportedAtIst: string;
  actorEmail: string;
  checksum: string;
  totalRecords: number;
  collectionCounts: Record<string, number>;
  collections: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
}

export async function runVerifiedFirestoreBackup(options: {
  backupType: BackupTriggerType;
  triggerDownload?: boolean;
}): Promise<{
  ok: boolean;
  record?: DataBackupRecord;
  payload?: FullFirestoreBackupPayload;
  errorMessage?: string;
}> {
  const actor = getCurrentActorInfo();
  const backupId = generateAuditDocId('bkp');
  const nowMillis = Date.now();
  const nowIso = new Date().toISOString();
  const stamp = nowIso.slice(0, 10);
  const fileName = `am-designs-firestore-backup-${stamp}-${backupId.slice(-6)}.json`;

  try {
    const collectionsData: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
    const collectionCounts: Record<string, number> = {};
    let totalRecords = 0;

    for (const meta of PROTECTED_COLLECTIONS) {
      const snap = await getDocs(query(collection(db, meta.name), limit(2000)));
      const docs = snap.docs.map((docSnap) => ({
        id: docSnap.id,
        data: serializeFirestoreDocData(docSnap.data()),
      }));
      collectionsData[meta.name] = docs;
      collectionCounts[meta.name] = docs.length;
      totalRecords += docs.length;
    }

    const rawBodyForHash = JSON.stringify(collectionsData);
    const checksum = await computeIntegrityChecksum(rawBodyForHash);

    const payload: FullFirestoreBackupPayload = {
      app: 'AM Designs & Online Service Centre',
      schemaVersion: 2,
      projectId: 'gen-lang-client-0115776696',
      exportedAt: nowIso,
      exportedAtIst: formatIstTimestamp(),
      actorEmail: actor.actorEmail,
      checksum,
      totalRecords,
      collectionCounts,
      collections: collectionsData,
    };

    const backupRecord: DataBackupRecord = {
      id: backupId,
      backupType: options.backupType,
      status: 'success',
      actorEmail: actor.actorEmail,
      actorName: actor.actorName,
      totalRecords,
      collectionCountsJson: JSON.stringify(collectionCounts).slice(0, 2000),
      checksum,
      fileName,
      errorMessage: '',
      createdAt: formatIstTimestamp().slice(0, 64),
      createdAtMillis: nowMillis,
    };

    await setDoc(doc(db, DATA_BACKUPS_COLLECTION, backupId), {
      ...backupRecord,
      createdAtTs: serverTimestamp(),
    });

    await logAuditEvent({
      action: 'backup',
      collectionName: DATA_BACKUPS_COLLECTION,
      recordId: backupId,
      recordLabel: `${options.backupType === 'daily_auto' ? 'Daily Verified Backup' : options.backupType === 'pre_restore' ? 'Pre-Restore Backup' : 'Manual Full Backup'} (${totalRecords} records)`,
      updatedValues: { totalRecords, checksum, fileName, collectionCounts },
      reason: `Verified snapshot across ${PROTECTED_COLLECTIONS.length} Firestore collections`,
    });

    if (options.triggerDownload) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    }

    return { ok: true, record: backupRecord, payload };
  } catch (err) {
    const errorMessage =
      err instanceof Error ? err.message : 'Unknown error while running Firestore backup.';

    // Record failure in Firestore so Admin receives an explicit failure alert
    const failedRecord: DataBackupRecord = {
      id: backupId,
      backupType: options.backupType,
      status: 'failed',
      actorEmail: actor.actorEmail,
      actorName: actor.actorName,
      totalRecords: 0,
      collectionCountsJson: '{}',
      checksum: '',
      fileName,
      errorMessage: errorMessage.slice(0, 300),
      createdAt: formatIstTimestamp().slice(0, 64),
      createdAtMillis: nowMillis,
    };

    try {
      await setDoc(doc(db, DATA_BACKUPS_COLLECTION, backupId), {
        ...failedRecord,
        createdAtTs: serverTimestamp(),
      });
    } catch {
      // Ignore secondary failure if completely offline
    }

    return { ok: false, record: failedRecord, errorMessage };
  }
}

export async function checkAndRunDailyAutoBackup(): Promise<{
  status: 'already_fresh' | 'created' | 'failed';
  lastBackup?: DataBackupRecord;
  errorMessage?: string;
}> {
  if (!auth.currentUser || !auth.currentUser.emailVerified) {
    return { status: 'already_fresh' };
  }
  try {
    const snap = await getDocs(
      query(
        collection(db, DATA_BACKUPS_COLLECTION),
        orderBy('createdAtMillis', 'desc'),
        limit(5)
      )
    );
    const now = Date.now();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;

    for (const docSnap of snap.docs) {
      const d = docSnap.data();
      if (
        d.status === 'success' &&
        typeof d.createdAtMillis === 'number' &&
        now - d.createdAtMillis < twentyFourHoursMs
      ) {
        return { status: 'already_fresh' };
      }
    }

    const res = await runVerifiedFirestoreBackup({
      backupType: 'daily_auto',
      triggerDownload: false,
    });
    if (res.ok) {
      return { status: 'created', lastBackup: res.record };
    }
    return { status: 'failed', lastBackup: res.record, errorMessage: res.errorMessage };
  } catch (err) {
    return {
      status: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Daily backup verification failed.',
    };
  }
}

export async function restoreFromBackupJsonNonDestructive(rawJson: string): Promise<{
  restoredCount: number;
  skippedActiveCount: number;
  failedCount: number;
  details: string[];
}> {
  const parsed = JSON.parse(rawJson) as Partial<FullFirestoreBackupPayload>;
  if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
    throw new Error(
      'Invalid Firestore backup JSON format. Please upload a backup file generated from the Data Backup & Recovery console.'
    );
  }

  // First record a pre-restore backup snapshot for safety
  await runVerifiedFirestoreBackup({ backupType: 'pre_restore', triggerDownload: false });

  const allowedNames = new Set(
    PROTECTED_COLLECTIONS.filter((c) => c.name !== 'users').map((c) => c.name)
  );
  const actor = getCurrentActorInfo();
  let restoredCount = 0;
  let skippedActiveCount = 0;
  let failedCount = 0;
  const details: string[] = [];

  for (const [colName, docs] of Object.entries(parsed.collections)) {
    if (!allowedNames.has(colName) || !Array.isArray(docs)) continue;
    let colRestored = 0;

    for (const entry of docs) {
      if (!entry || typeof entry.id !== 'string' || !entry.data || typeof entry.data !== 'object') {
        continue;
      }
      const docRef = doc(db, colName, entry.id);
      try {
        const existingSnap = await getDoc(docRef);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data();
          if (existingData.isArchived === true) {
            await updateDoc(docRef, {
              ...buildRestorePatch(),
            });
            restoredCount += 1;
            colRestored += 1;
          } else {
            // Never overwrite active existing business records!
            skippedActiveCount += 1;
          }
        } else {
          // Restore missing document cleanly with fresh server timestamps
          const cleanDoc: Record<string, unknown> = { ...entry.data };
          delete cleanDoc.createdAtTs;
          delete cleanDoc.updatedAtTs;
          cleanDoc.updatedBy = actor.actorEmail;
          cleanDoc.restoredAt = formatIstTimestamp().slice(0, 64);
          cleanDoc.restoredBy = actor.actorEmail;
          if (colName === 'bills' || colName === 'settlement_transactions' || colName === 'settlement_sales' || colName === 'settlement_expenses') {
            cleanDoc.createdAtTs = serverTimestamp();
          }
          cleanDoc.updatedAtTs = serverTimestamp();
          await setDoc(docRef, cleanDoc);
          restoredCount += 1;
          colRestored += 1;
        }
      } catch {
        failedCount += 1;
      }
    }

    if (colRestored > 0) {
      details.push(`${colName}: restored ${colRestored}`);
    }
  }

  await logAuditEvent({
    action: 'restore',
    collectionName: DATA_BACKUPS_COLLECTION,
    recordId: parsed.checksum || 'json-restore',
    recordLabel: `Non-destructive JSON Backup Restore (${restoredCount} restored, ${skippedActiveCount} active preserved)`,
    updatedValues: { restoredCount, skippedActiveCount, failedCount },
    reason: 'Admin non-destructive restore from verified backup JSON',
  });

  return { restoredCount, skippedActiveCount, failedCount, details };
}
