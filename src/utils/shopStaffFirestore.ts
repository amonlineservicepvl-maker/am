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
import type {
  AttendanceStatus,
  StaffAttendanceRecord,
  StaffEmployeeProfile,
  StaffPayslipRecord,
} from './shopWorkspaceApi';

const ATTENDANCE_COLLECTION = 'staff_attendance';
const PAYSLIPS_COLLECTION = 'staff_payslips';
const STAFF_PROFILES_COLLECTION = 'shop_staff_profiles';

export interface SnapshotSyncMeta {
  fromCache: boolean;
  allDocIds: Set<string>;
}

export interface UpsertFirestoreOptions {
  skipIfExists?: boolean;
}

export function sanitizeFirestoreRecordId(raw: string, maxLen = 128): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen);
  return cleaned || `rec-${Date.now()}`;
}

function isOfflineFirestoreError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
  return (
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network')
  );
}

export function subscribeToStaffAttendanceFirestore(
  onUpdate: (records: StaffAttendanceRecord[], meta: SnapshotSyncMeta) => void
): Unsubscribe {
  const q = query(collection(db, ATTENDANCE_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const next: StaffAttendanceRecord[] = [];
      const allDocIds = new Set<string>();
      for (const docSnap of snapshot.docs) {
        allDocIds.add(docSnap.id);
        const d = docSnap.data();
        if (typeof d.id === 'string' && d.id) allDocIds.add(d.id);
        if (d.isArchived === true) continue;
        const status: AttendanceStatus =
          d.status === 'Absent' ||
          d.status === 'Half Day' ||
          d.status === 'Leave'
            ? d.status
            : 'Present';
        const auditHistory = Array.isArray(d.auditHistory)
          ? d.auditHistory
              .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
              .slice(0, 50)
              .map((item) => ({
                correctedAt: typeof item.correctedAt === 'string' ? item.correctedAt : '',
                correctedBy: typeof item.correctedBy === 'string' ? item.correctedBy : 'admin',
                previousStatus:
                  item.previousStatus === 'Absent' ||
                  item.previousStatus === 'Half Day' ||
                  item.previousStatus === 'Leave'
                    ? (item.previousStatus as AttendanceStatus)
                    : ('Present' as AttendanceStatus),
                newStatus:
                  item.newStatus === 'Absent' ||
                  item.newStatus === 'Half Day' ||
                  item.newStatus === 'Leave'
                    ? (item.newStatus as AttendanceStatus)
                    : ('Present' as AttendanceStatus),
                previousCheckIn: typeof item.previousCheckIn === 'string' ? item.previousCheckIn : '',
                newCheckIn: typeof item.newCheckIn === 'string' ? item.newCheckIn : '',
                previousCheckOut: typeof item.previousCheckOut === 'string' ? item.previousCheckOut : '',
                newCheckOut: typeof item.newCheckOut === 'string' ? item.newCheckOut : '',
                reason: typeof item.reason === 'string' ? item.reason : '',
              }))
          : undefined;
        next.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          staffUsername: typeof d.staffUsername === 'string' ? d.staffUsername : '',
          staffName: typeof d.staffName === 'string' ? d.staffName : 'Staff',
          date: typeof d.date === 'string' ? d.date : '',
          checkInTime: typeof d.checkInTime === 'string' ? d.checkInTime : '',
          checkOutTime: typeof d.checkOutTime === 'string' ? d.checkOutTime : '',
          status,
          notes: typeof d.notes === 'string' ? d.notes : '',
          markedBy: d.markedBy === 'admin' ? 'admin' : 'staff',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
          createdAtMillis:
            typeof d.createdAtMillis === 'number' ? Math.trunc(d.createdAtMillis) : 0,
          locked: typeof d.locked === 'boolean' ? d.locked : true,
          ...(typeof d.correctionReason === 'string' && d.correctionReason
            ? { correctionReason: d.correctionReason }
            : {}),
          ...(typeof d.lastCorrectedBy === 'string' && d.lastCorrectedBy
            ? { lastCorrectedBy: d.lastCorrectedBy }
            : {}),
          ...(typeof d.lastCorrectedAt === 'string' && d.lastCorrectedAt
            ? { lastCorrectedAt: d.lastCorrectedAt }
            : {}),
          ...(auditHistory && auditHistory.length > 0 ? { auditHistory } : {}),
        });
      }
      next.sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAtMillis - a.createdAtMillis
      );
      onUpdate(next, {
        fromCache: snapshot.metadata.fromCache,
        allDocIds,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, ATTENDANCE_COLLECTION);
    }
  );
}

export async function upsertStaffAttendanceInFirestore(
  record: StaffAttendanceRecord,
  alreadyExists: boolean,
  options?: UpsertFirestoreOptions
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(record.id);
  const path = `${ATTENDANCE_COLLECTION}/${safeId}`;
  const docRef = doc(db, ATTENDANCE_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(record.date)
    ? record.date
    : new Date().toISOString().slice(0, 10);
  const safeStatus: AttendanceStatus =
    record.status === 'Absent' ||
    record.status === 'Half Day' ||
    record.status === 'Leave'
      ? record.status
      : 'Present';
  const rawUsername = (record.staffUsername || '').trim();
  const safeUsername = (rawUsername.length >= 2 ? rawUsername : 'staff').slice(0, 60);
  const safeCreatedAtMillis = Number.isFinite(record.createdAtMillis)
    ? Math.max(0, Math.trunc(record.createdAtMillis))
    : Date.now();
  const safeAuditHistory = Array.isArray(record.auditHistory)
    ? record.auditHistory.slice(0, 50).map((entry) => ({
        correctedAt: (entry.correctedAt || '').slice(0, 64),
        correctedBy: (entry.correctedBy || 'admin').slice(0, 80),
        previousStatus: entry.previousStatus,
        newStatus: entry.newStatus,
        previousCheckIn: (entry.previousCheckIn || '').slice(0, 32),
        newCheckIn: (entry.newCheckIn || '').slice(0, 32),
        previousCheckOut: (entry.previousCheckOut || '').slice(0, 32),
        newCheckOut: (entry.newCheckOut || '').slice(0, 32),
        reason: (entry.reason || '').slice(0, 240),
      }))
    : [];

  const mutableFields: Record<string, unknown> = {
    staffName: (record.staffName.trim() || safeUsername || 'Staff').slice(0, 100),
    date: validDate.slice(0, 20),
    checkInTime: (record.checkInTime || '').slice(0, 32),
    checkOutTime: (record.checkOutTime || '').slice(0, 32),
    status: safeStatus,
    notes: (record.notes || '').trim().slice(0, 300),
    markedBy: record.markedBy === 'admin' ? 'admin' : 'staff',
    updatedAt: (record.updatedAt || 'Today').slice(0, 64),
    locked: record.locked ?? true,
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  if (record.correctionReason) {
    mutableFields.correctionReason = record.correctionReason.trim().slice(0, 300);
  }
  if (record.lastCorrectedBy) {
    mutableFields.lastCorrectedBy = record.lastCorrectedBy.trim().slice(0, 80);
  }
  if (record.lastCorrectedAt) {
    mutableFields.lastCorrectedAt = record.lastCorrectedAt.trim().slice(0, 64);
  }
  if (safeAuditHistory.length > 0) {
    mutableFields.auditHistory = safeAuditHistory;
  }

  let existsInFirestore = alreadyExists;
  let prev: Record<string, unknown> | undefined;
  try {
    const prevSnap = await getDoc(docRef);
    existsInFirestore = prevSnap.exists();
    prev = existsInFirestore ? prevSnap.data() : undefined;
  } catch (error) {
    if (options?.skipIfExists && isOfflineFirestoreError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existsInFirestore && options?.skipIfExists) {
    return;
  }

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        id: safeId,
        staffUsername: safeUsername,
        createdAtMillis: safeCreatedAtMillis,
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
    void logAuditEvent({
      action: existsInFirestore ? 'update' : 'create',
      collectionName: ATTENDANCE_COLLECTION,
      recordId: safeId,
      recordLabel: `${String(mutableFields.staffName)} · ${validDate} (${safeStatus})`,
      previousValues: prev,
      updatedValues: mutableFields,
      reason: record.correctionReason || '',
    });
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

// Soft-archive staff attendance entry instead of permanent deletion
export async function deleteStaffAttendanceInFirestore(
  id: string,
  reason = 'Archived by Admin from Staff Attendance'
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(id);
  const path = `${ATTENDANCE_COLLECTION}/${safeId}`;
  const docRef = doc(db, ATTENDANCE_COLLECTION, safeId);
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: ATTENDANCE_COLLECTION,
      recordId: safeId,
      recordLabel: `${String(prev?.staffName || safeId)} · ${String(prev?.date || '')}`,
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToStaffPayslipsFirestore(
  onUpdate: (payslips: StaffPayslipRecord[], meta: SnapshotSyncMeta) => void
): Unsubscribe {
  const q = query(collection(db, PAYSLIPS_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const next: StaffPayslipRecord[] = [];
      const allDocIds = new Set<string>();
      for (const docSnap of snapshot.docs) {
        allDocIds.add(docSnap.id);
        const d = docSnap.data();
        if (typeof d.id === 'string' && d.id) allDocIds.add(d.id);
        if (d.isArchived === true) continue;
        next.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          payslipNo: typeof d.payslipNo === 'string' ? d.payslipNo : docSnap.id,
          staffUsername: typeof d.staffUsername === 'string' ? d.staffUsername : '',
          staffName: typeof d.staffName === 'string' ? d.staffName : 'Staff',
          designation: typeof d.designation === 'string' ? d.designation : 'Counter Staff',
          month: typeof d.month === 'string' ? d.month : '',
          workedDays: typeof d.workedDays === 'number' ? d.workedDays : 0,
          halfDays: typeof d.halfDays === 'number' ? Math.trunc(d.halfDays) : 0,
          leaveDays: typeof d.leaveDays === 'number' ? Math.trunc(d.leaveDays) : 0,
          totalWorkingDays:
            typeof d.totalWorkingDays === 'number' ? Math.trunc(d.totalWorkingDays) : 26,
          basicSalary: typeof d.basicSalary === 'number' ? d.basicSalary : 0,
          bonusAllowance: typeof d.bonusAllowance === 'number' ? d.bonusAllowance : 0,
          deductions: typeof d.deductions === 'number' ? d.deductions : 0,
          netSalary: typeof d.netSalary === 'number' ? d.netSalary : 0,
          paymentStatus: d.paymentStatus === 'Paid' ? 'Paid' : 'Pending',
          paymentMode: typeof d.paymentMode === 'string' ? d.paymentMode : 'Cash at Counter',
          paymentDate: typeof d.paymentDate === 'string' ? d.paymentDate : '',
          remarks: typeof d.remarks === 'string' ? d.remarks : '',
          issuedBy: typeof d.issuedBy === 'string' ? d.issuedBy : 'admin',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
          createdAtMillis:
            typeof d.createdAtMillis === 'number' ? Math.trunc(d.createdAtMillis) : 0,
        });
      }
      next.sort(
        (a, b) =>
          b.month.localeCompare(a.month) || b.createdAtMillis - a.createdAtMillis
      );
      onUpdate(next, {
        fromCache: snapshot.metadata.fromCache,
        allDocIds,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, PAYSLIPS_COLLECTION);
    }
  );
}

export async function upsertStaffPayslipInFirestore(
  payslip: StaffPayslipRecord,
  alreadyExists: boolean,
  options?: UpsertFirestoreOptions
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(payslip.id);
  const path = `${PAYSLIPS_COLLECTION}/${safeId}`;
  const docRef = doc(db, PAYSLIPS_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  const validMonth = /^\d{4}-\d{2}$/.test(payslip.month)
    ? payslip.month
    : new Date().toISOString().slice(0, 7);
  const rawUsername = (payslip.staffUsername || '').trim();
  const safeUsername = (rawUsername.length >= 2 ? rawUsername : 'staff').slice(0, 60);
  const safeCreatedAtMillis = Number.isFinite(payslip.createdAtMillis)
    ? Math.max(0, Math.trunc(payslip.createdAtMillis))
    : Date.now();
  const mutableFields = {
    staffName: (payslip.staffName.trim() || safeUsername || 'Staff').slice(0, 100),
    designation: (payslip.designation.trim() || 'Counter Staff').slice(0, 80),
    month: validMonth,
    workedDays: Math.min(31, Math.max(0, Number(payslip.workedDays) || 0)),
    halfDays: Math.min(31, Math.max(0, Math.trunc(payslip.halfDays || 0))),
    leaveDays: Math.min(31, Math.max(0, Math.trunc(payslip.leaveDays || 0))),
    totalWorkingDays: Math.min(31, Math.max(1, Math.trunc(payslip.totalWorkingDays || 26))),
    basicSalary: Math.max(0, Number(payslip.basicSalary) || 0),
    bonusAllowance: Math.max(0, Number(payslip.bonusAllowance) || 0),
    deductions: Math.max(0, Number(payslip.deductions) || 0),
    netSalary: Math.max(0, Number(payslip.netSalary) || 0),
    paymentStatus: payslip.paymentStatus === 'Paid' ? 'Paid' : 'Pending',
    paymentMode: (payslip.paymentMode || 'Cash at Counter').slice(0, 80),
    paymentDate: (payslip.paymentDate || '').slice(0, 32),
    remarks: (payslip.remarks || '').trim().slice(0, 300),
    issuedBy: (payslip.issuedBy || 'admin').slice(0, 80),
    updatedAt: (payslip.updatedAt || 'Today').slice(0, 64),
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  let existsInFirestore = alreadyExists;
  let prev: Record<string, unknown> | undefined;
  try {
    const prevSnap = await getDoc(docRef);
    existsInFirestore = prevSnap.exists();
    prev = existsInFirestore ? prevSnap.data() : undefined;
  } catch (error) {
    if (options?.skipIfExists && isOfflineFirestoreError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existsInFirestore && options?.skipIfExists) {
    return;
  }

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        id: safeId,
        payslipNo: (payslip.payslipNo || `PAY-${safeId}`).slice(0, 64),
        staffUsername: safeUsername,
        createdAtMillis: safeCreatedAtMillis,
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
    void logAuditEvent({
      action: existsInFirestore ? 'update' : 'create',
      collectionName: PAYSLIPS_COLLECTION,
      recordId: safeId,
      recordLabel: `${payslip.payslipNo || safeId} · ${mutableFields.staffName} (₹${mutableFields.netSalary})`,
      previousValues: prev,
      updatedValues: mutableFields,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

// Soft-archive staff payslip instead of permanent deletion
export async function deleteStaffPayslipInFirestore(
  id: string,
  reason = 'Archived by Admin from Staff Payslips'
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(id);
  const path = `${PAYSLIPS_COLLECTION}/${safeId}`;
  const docRef = doc(db, PAYSLIPS_COLLECTION, safeId);
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: PAYSLIPS_COLLECTION,
      recordId: safeId,
      recordLabel: `${String(prev?.payslipNo || safeId)} · ${String(prev?.staffName || '')}`,
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeToShopStaffProfilesFirestore(
  onUpdate: (profiles: Record<string, StaffEmployeeProfile>, meta: SnapshotSyncMeta) => void
): Unsubscribe {
  const q = query(collection(db, STAFF_PROFILES_COLLECTION), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, StaffEmployeeProfile> = {};
      const allDocIds = new Set<string>();
      for (const docSnap of snapshot.docs) {
        allDocIds.add(docSnap.id);
        const d = docSnap.data();
        if (typeof d.username === 'string' && d.username) {
          allDocIds.add(d.username.toLowerCase());
        }
        if (d.isArchived === true) continue;
        const username =
          typeof d.username === 'string' && d.username ? d.username : docSnap.id;
        map[username.toLowerCase()] = {
          username,
          fullName: typeof d.fullName === 'string' ? d.fullName : username,
          phone: typeof d.phone === 'string' ? d.phone : '',
          designation:
            typeof d.designation === 'string' ? d.designation : 'Counter Staff',
          email: typeof d.email === 'string' ? d.email : '',
          dateOfBirth: typeof d.dateOfBirth === 'string' ? d.dateOfBirth : '',
          joiningDate: typeof d.joiningDate === 'string' ? d.joiningDate : '',
          bloodGroup: typeof d.bloodGroup === 'string' ? d.bloodGroup : '',
          address: typeof d.address === 'string' ? d.address : '',
          emergencyContact:
            typeof d.emergencyContact === 'string' ? d.emergencyContact : '',
          qualification: typeof d.qualification === 'string' ? d.qualification : '',
          bio: typeof d.bio === 'string' ? d.bio : '',
          photoDataUrl: typeof d.photoDataUrl === 'string' ? d.photoDataUrl : '',
          bankAccountHolderName:
            typeof d.bankAccountHolderName === 'string' ? d.bankAccountHolderName : '',
          bankName: typeof d.bankName === 'string' ? d.bankName : '',
          bankAccountNumber:
            typeof d.bankAccountNumber === 'string' ? d.bankAccountNumber : '',
          bankIfscCode: typeof d.bankIfscCode === 'string' ? d.bankIfscCode : '',
          bankBranchName: typeof d.bankBranchName === 'string' ? d.bankBranchName : '',
          bankProofFileDataUrl:
            typeof d.bankProofFileDataUrl === 'string' ? d.bankProofFileDataUrl : '',
          bankProofFileName:
            typeof d.bankProofFileName === 'string' ? d.bankProofFileName : '',
          aadhaarNumber: typeof d.aadhaarNumber === 'string' ? d.aadhaarNumber : '',
          aadhaarFileDataUrl:
            typeof d.aadhaarFileDataUrl === 'string' ? d.aadhaarFileDataUrl : '',
          aadhaarFileName:
            typeof d.aadhaarFileName === 'string' ? d.aadhaarFileName : '',
          panNumber: typeof d.panNumber === 'string' ? d.panNumber : '',
          panFileDataUrl:
            typeof d.panFileDataUrl === 'string' ? d.panFileDataUrl : '',
          panFileName: typeof d.panFileName === 'string' ? d.panFileName : '',
          staffStatus: d.staffStatus === 'inactive' ? 'inactive' : 'active',
          baseSalary:
            typeof d.baseSalary === 'number' && Number.isFinite(d.baseSalary)
              ? d.baseSalary
              : undefined,
          loginConfigured:
            typeof d.loginConfigured === 'boolean' ? d.loginConfigured : true,
          lastPasswordChangedAt:
            typeof d.lastPasswordChangedAt === 'string'
              ? d.lastPasswordChangedAt
              : undefined,
          profileUpdatedAt:
            typeof d.profileUpdatedAt === 'string' ? d.profileUpdatedAt : '',
        };
      }
      onUpdate(map, {
        fromCache: snapshot.metadata.fromCache,
        allDocIds,
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, STAFF_PROFILES_COLLECTION);
    }
  );
}

export async function upsertShopStaffProfileInFirestore(
  profile: StaffEmployeeProfile,
  alreadyExists: boolean,
  options?: UpsertFirestoreOptions
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(profile.username.toLowerCase());
  const path = `${STAFF_PROFILES_COLLECTION}/${safeId}`;
  const docRef = doc(db, STAFF_PROFILES_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  const rawUsername = (profile.username || safeId).trim();
  const safeUsername = (rawUsername.length >= 2 ? rawUsername : safeId).slice(0, 60);
  const mutableFields = {
    fullName: (profile.fullName.trim() || safeUsername || 'Staff').slice(0, 100),
    phone: (profile.phone || '').slice(0, 20),
    designation: (profile.designation.trim() || 'Counter Staff').slice(0, 80),
    email: (profile.email || '').slice(0, 160),
    dateOfBirth: (profile.dateOfBirth || '').slice(0, 20),
    joiningDate: (profile.joiningDate || '').slice(0, 20),
    bloodGroup: (profile.bloodGroup || '').slice(0, 10),
    address: (profile.address || '').slice(0, 300),
    emergencyContact: (profile.emergencyContact || '').slice(0, 20),
    qualification: (profile.qualification || '').slice(0, 120),
    bio: (profile.bio || '').slice(0, 300),
    photoDataUrl: (profile.photoDataUrl || '').slice(0, 300000),
    bankAccountHolderName: (profile.bankAccountHolderName || '').slice(0, 100),
    bankName: (profile.bankName || '').slice(0, 100),
    bankAccountNumber: (profile.bankAccountNumber || '').slice(0, 30),
    bankIfscCode: (profile.bankIfscCode || '').slice(0, 15),
    bankBranchName: (profile.bankBranchName || '').slice(0, 100),
    bankProofFileDataUrl: (profile.bankProofFileDataUrl || '').slice(0, 220000),
    bankProofFileName: (profile.bankProofFileName || '').slice(0, 120),
    aadhaarNumber: (profile.aadhaarNumber || '').slice(0, 20),
    aadhaarFileDataUrl: (profile.aadhaarFileDataUrl || '').slice(0, 220000),
    aadhaarFileName: (profile.aadhaarFileName || '').slice(0, 120),
    panNumber: (profile.panNumber || '').slice(0, 15),
    panFileDataUrl: (profile.panFileDataUrl || '').slice(0, 220000),
    panFileName: (profile.panFileName || '').slice(0, 120),
    staffStatus: profile.staffStatus === 'inactive' ? 'inactive' : 'active',
    ...(typeof profile.baseSalary === 'number' &&
    Number.isFinite(profile.baseSalary) &&
    profile.baseSalary >= 0
      ? { baseSalary: Math.min(10000000, Number(profile.baseSalary)) }
      : {}),
    ...(typeof profile.loginConfigured === 'boolean'
      ? { loginConfigured: profile.loginConfigured }
      : {}),
    ...(profile.lastPasswordChangedAt
      ? { lastPasswordChangedAt: profile.lastPasswordChangedAt.slice(0, 64) }
      : {}),
    profileUpdatedAt: (profile.profileUpdatedAt || '').slice(0, 64),
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  let existsInFirestore = alreadyExists;
  let prev: Record<string, unknown> | undefined;
  try {
    const prevSnap = await getDoc(docRef);
    existsInFirestore = prevSnap.exists();
    prev = existsInFirestore ? prevSnap.data() : undefined;
  } catch (error) {
    if (options?.skipIfExists && isOfflineFirestoreError(error)) {
      return;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (existsInFirestore && options?.skipIfExists) {
    return;
  }

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        docId: safeId,
        username: safeUsername,
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
    void logAuditEvent({
      action: existsInFirestore ? 'update' : 'create',
      collectionName: STAFF_PROFILES_COLLECTION,
      recordId: safeId,
      recordLabel: `${mutableFields.fullName} (@${safeUsername})`,
      previousValues: prev,
      updatedValues: mutableFields,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

// Soft-archive staff profile in Firestore (permanent deletion disabled)
export async function archiveShopStaffProfileInFirestore(
  username: string,
  reason = 'Archived by Admin from Staff Accounts'
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(username.toLowerCase());
  const path = `${STAFF_PROFILES_COLLECTION}/${safeId}`;
  const docRef = doc(db, STAFF_PROFILES_COLLECTION, safeId);
  try {
    const prevSnap = await getDoc(docRef);
    if (!prevSnap.exists()) return;
    const prev = prevSnap.data();
    await updateDoc(docRef, {
      ...buildArchivePatch(reason),
      staffStatus: 'inactive',
      loginConfigured: false,
    });
    void logAuditEvent({
      action: 'archive',
      collectionName: STAFF_PROFILES_COLLECTION,
      recordId: safeId,
      recordLabel: `${String(prev?.fullName || username)} (@${username})`,
      previousValues: prev,
      updatedValues: { isArchived: true, staffStatus: 'inactive', loginConfigured: false },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
