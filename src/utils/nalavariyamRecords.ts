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
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildArchivePatch,
  getCurrentActorInfo,
  logAuditEvent,
} from './dataProtectionFirestore';

export type NalavariyamStatus =
  | 'Pending'
  | 'Success'
  | 'Applied'
  | 'Under Verification'
  | 'Approved / Active'
  | 'Renewal Due'
  | 'Rejected / Hold';

export interface NalavariyamRecord {
  id: string;
  customerName: string;
  mobileNo: string;
  boardType: string;
  serviceType: string;
  applicationNo: string;
  registrationNo: string;
  appliedDate: string;
  renewalDate: string;
  status: NalavariyamStatus;
  notes: string;
  updatedAt: string;
  createdAtMillis?: number;
  isArchived?: boolean;
}

const NALAVARIYAM_COLLECTION = 'nalavariyam_records';

export const NALAVARIYAM_BOARDS: string[] = [
  'Construction Workers (Kattumanam)',
  'Unorganised Workers (Amaippu Sara)',
  'Agricultural Labourers (Vivasaya)',
  'Auto & Drivers Welfare Board',
  'Tailoring & Artisan Board',
  'Street Vendors / Domestic',
  'School Students Scholarship Welfare',
  'Other Welfare Board',
];

export const NALAVARIYAM_SERVICES: string[] = [
  'School Students Scholarship',
  'New Nalavariyam ID Card Registration',
  'Nalavariyam Card Renewal',
  'Marriage Assistance (Thirumana Uthavi)',
  'Children Education Scholarship Claim',
  'Maternity Assistance Scheme Filing',
  'Monthly Pension & Family Aid Apply',
  'Natural / Accidental Death Relief Claim',
  'Spec / Hearing Aid / Welfare Tool Kit',
];

export const NALAVARIYAM_STATUSES: NalavariyamStatus[] = [
  'Pending',
  'Success',
  'Applied',
  'Under Verification',
  'Approved / Active',
  'Renewal Due',
  'Rejected / Hold',
];

export function isSchoolScholarshipRecord(
  rec: Pick<NalavariyamRecord, 'serviceType' | 'boardType'>
): boolean {
  const s = `${rec.serviceType} ${rec.boardType}`.toLowerCase();
  return s.includes('scholarship') || s.includes('school student');
}

export function sanitizeNalavariyamId(id: string): string {
  const cleaned = id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `nal-${Date.now()}`;
}

export function normalizeMobileDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.slice(0, 15);
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addYearsToIsoDate(baseIso: string, years: number): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(baseIso)
    ? new Date(`${baseIso}T00:00:00`)
    : new Date();
  if (Number.isNaN(parsed.getTime())) return getTodayIsoDate();
  parsed.setFullYear(parsed.getFullYear() + years);
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoDateDisplay(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

export function getRenewalBadgeInfo(
  renewalDate: string,
  status: NalavariyamStatus
): { isUrgent: boolean; label: string } {
  if (status === 'Renewal Due') {
    return {
      isUrgent: true,
      label: renewalDate ? `Renewal Due (${formatIsoDateDisplay(renewalDate)})` : 'Renewal Due',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(renewalDate)) {
    return { isUrgent: false, label: 'Not set' };
  }

  const today = new Date(`${getTodayIsoDate()}T00:00:00`);
  const due = new Date(`${renewalDate}T00:00:00`);
  const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return {
      isUrgent: true,
      label: `Overdue ${Math.abs(diffDays)}d`,
    };
  }
  if (diffDays === 0) {
    return {
      isUrgent: true,
      label: 'Due Today',
    };
  }
  if (diffDays <= 30) {
    return {
      isUrgent: true,
      label: `Due in ${diffDays}d`,
    };
  }
  return {
    isUrgent: false,
    label: formatIsoDateDisplay(renewalDate),
  };
}

export function subscribeToNalavariyamRecords(
  onUpdate: (records: NalavariyamRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, NALAVARIYAM_COLLECTION), limit(800)),
    (snapshot) => {
      const next: NalavariyamRecord[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        const tsMillis =
          d.createdAtTs && typeof d.createdAtTs.toMillis === 'function'
            ? d.createdAtTs.toMillis()
            : 0;
        const rawStatus = d.status;
        const status: NalavariyamStatus = NALAVARIYAM_STATUSES.includes(rawStatus)
          ? rawStatus
          : 'Applied';

        next.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          customerName: typeof d.customerName === 'string' ? d.customerName : 'Customer',
          mobileNo: typeof d.mobileNo === 'string' ? d.mobileNo : '',
          boardType: typeof d.boardType === 'string' ? d.boardType : NALAVARIYAM_BOARDS[0],
          serviceType: typeof d.serviceType === 'string' ? d.serviceType : NALAVARIYAM_SERVICES[0],
          applicationNo: typeof d.applicationNo === 'string' ? d.applicationNo : '',
          registrationNo: typeof d.registrationNo === 'string' ? d.registrationNo : '',
          appliedDate: typeof d.appliedDate === 'string' ? d.appliedDate : '',
          renewalDate: typeof d.renewalDate === 'string' ? d.renewalDate : '',
          status,
          notes: typeof d.notes === 'string' ? d.notes : '',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
          createdAtMillis: tsMillis,
        });
      }
      next.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));
      onUpdate(next);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, NALAVARIYAM_COLLECTION);
    }
  );
}

export async function createNalavariyamRecordInFirestore(
  record: Omit<NalavariyamRecord, 'createdAtMillis'>,
  options?: { skipIfExists?: boolean }
): Promise<void> {
  const safeId = sanitizeNalavariyamId(record.id);
  const path = `${NALAVARIYAM_COLLECTION}/${safeId}`;
  const docRef = doc(db, NALAVARIYAM_COLLECTION, safeId);
  const cleanPhone = normalizeMobileDigits(record.mobileNo);
  const actor = getCurrentActorInfo();
  const payload = {
    id: safeId,
    customerName: (record.customerName.trim() || 'Customer').slice(0, 100),
    mobileNo: cleanPhone,
    boardType: (record.boardType.trim() || NALAVARIYAM_BOARDS[0]).slice(0, 80),
    serviceType: (record.serviceType.trim() || NALAVARIYAM_SERVICES[0]).slice(0, 120),
    applicationNo: record.applicationNo.trim().slice(0, 64),
    registrationNo: record.registrationNo.trim().slice(0, 64),
    appliedDate: record.appliedDate.trim().slice(0, 20),
    renewalDate: record.renewalDate.trim().slice(0, 20),
    status: record.status,
    notes: record.notes.trim().slice(0, 300),
    updatedAt: (record.updatedAt.trim() || 'Today').slice(0, 64),
    createdBy: actor.actorEmail,
    updatedBy: actor.actorEmail,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  };
  if (options?.skipIfExists) {
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) return;
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
      if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  }
  try {
    await setDoc(docRef, payload);
    void logAuditEvent({
      action: 'create',
      collectionName: NALAVARIYAM_COLLECTION,
      recordId: safeId,
      recordLabel: `${payload.customerName} (${payload.boardType})`,
      updatedValues: payload,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateNalavariyamRecordInFirestore(
  record: Omit<NalavariyamRecord, 'createdAtMillis'>
): Promise<void> {
  const safeId = sanitizeNalavariyamId(record.id);
  const path = `${NALAVARIYAM_COLLECTION}/${safeId}`;
  const docRef = doc(db, NALAVARIYAM_COLLECTION, safeId);
  const cleanPhone = normalizeMobileDigits(record.mobileNo);
  const actor = getCurrentActorInfo();
  const payload = {
    customerName: record.customerName.trim().slice(0, 100),
    mobileNo: cleanPhone,
    boardType: (record.boardType.trim() || NALAVARIYAM_BOARDS[0]).slice(0, 80),
    serviceType: (record.serviceType.trim() || NALAVARIYAM_SERVICES[0]).slice(0, 120),
    applicationNo: record.applicationNo.trim().slice(0, 64),
    registrationNo: record.registrationNo.trim().slice(0, 64),
    appliedDate: record.appliedDate.trim().slice(0, 20),
    renewalDate: record.renewalDate.trim().slice(0, 20),
    status: record.status,
    notes: record.notes.trim().slice(0, 300),
    updatedAt: (record.updatedAt.trim() || 'Today').slice(0, 64),
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, payload);
    void logAuditEvent({
      action: 'update',
      collectionName: NALAVARIYAM_COLLECTION,
      recordId: safeId,
      recordLabel: `${payload.customerName} (${payload.status})`,
      previousValues: prev,
      updatedValues: payload,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Soft-archive Nalavariyam record instead of permanent deletion
export async function deleteNalavariyamRecordInFirestore(
  id: string,
  reason = 'Archived by Admin from Nalavariyam Tracker'
): Promise<void> {
  const safeId = sanitizeNalavariyamId(id);
  const path = `${NALAVARIYAM_COLLECTION}/${safeId}`;
  const docRef = doc(db, NALAVARIYAM_COLLECTION, safeId);
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: NALAVARIYAM_COLLECTION,
      recordId: safeId,
      recordLabel: String(prev?.customerName || safeId),
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
