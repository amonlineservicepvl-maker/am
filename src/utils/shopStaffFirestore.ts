import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AttendanceStatus,
  StaffAttendanceRecord,
  StaffEmployeeProfile,
  StaffPayslipRecord,
} from './shopWorkspaceApi';

const ATTENDANCE_COLLECTION = 'staff_attendance';
const PAYSLIPS_COLLECTION = 'staff_payslips';
const STAFF_PROFILES_COLLECTION = 'shop_staff_profiles';

export function sanitizeFirestoreRecordId(raw: string, maxLen = 128): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen);
  return cleaned || `rec-${Date.now()}`;
}

export function subscribeToStaffAttendanceFirestore(
  onUpdate: (records: StaffAttendanceRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, ATTENDANCE_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const next: StaffAttendanceRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const status: AttendanceStatus =
          d.status === 'Absent' ||
          d.status === 'Half Day' ||
          d.status === 'Leave'
            ? d.status
            : 'Present';
        return {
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
        };
      });
      next.sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAtMillis - a.createdAtMillis
      );
      onUpdate(next);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, ATTENDANCE_COLLECTION);
    }
  );
}

export async function upsertStaffAttendanceInFirestore(
  record: StaffAttendanceRecord,
  alreadyExists: boolean
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(record.id);
  const path = `${ATTENDANCE_COLLECTION}/${safeId}`;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(record.date)
    ? record.date
    : new Date().toISOString().slice(0, 10);
  const mutableFields = {
    staffName: (record.staffName.trim() || record.staffUsername || 'Staff').slice(0, 100),
    date: validDate.slice(0, 20),
    checkInTime: (record.checkInTime || '').slice(0, 32),
    checkOutTime: (record.checkOutTime || '').slice(0, 32),
    status: record.status,
    notes: (record.notes || '').trim().slice(0, 300),
    markedBy: record.markedBy === 'admin' ? 'admin' : 'staff',
    updatedAt: (record.updatedAt || 'Today').slice(0, 64),
    updatedAtTs: serverTimestamp(),
  };

  try {
    if (alreadyExists) {
      await updateDoc(doc(db, ATTENDANCE_COLLECTION, safeId), mutableFields);
    } else {
      await setDoc(doc(db, ATTENDANCE_COLLECTION, safeId), {
        id: safeId,
        staffUsername: (record.staffUsername.trim() || 'staff').slice(0, 60),
        createdAtMillis: Math.max(0, Math.trunc(record.createdAtMillis || Date.now())),
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      alreadyExists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function deleteStaffAttendanceInFirestore(id: string): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(id);
  const path = `${ATTENDANCE_COLLECTION}/${safeId}`;
  try {
    await deleteDoc(doc(db, ATTENDANCE_COLLECTION, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToStaffPayslipsFirestore(
  onUpdate: (payslips: StaffPayslipRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, PAYSLIPS_COLLECTION), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      const next: StaffPayslipRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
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
        };
      });
      next.sort(
        (a, b) =>
          b.month.localeCompare(a.month) || b.createdAtMillis - a.createdAtMillis
      );
      onUpdate(next);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, PAYSLIPS_COLLECTION);
    }
  );
}

export async function upsertStaffPayslipInFirestore(
  payslip: StaffPayslipRecord,
  alreadyExists: boolean
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(payslip.id);
  const path = `${PAYSLIPS_COLLECTION}/${safeId}`;
  const validMonth = /^\d{4}-\d{2}$/.test(payslip.month)
    ? payslip.month
    : new Date().toISOString().slice(0, 7);
  const mutableFields = {
    staffName: (payslip.staffName.trim() || payslip.staffUsername || 'Staff').slice(0, 100),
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
    updatedAtTs: serverTimestamp(),
  };

  try {
    if (alreadyExists) {
      await updateDoc(doc(db, PAYSLIPS_COLLECTION, safeId), mutableFields);
    } else {
      await setDoc(doc(db, PAYSLIPS_COLLECTION, safeId), {
        id: safeId,
        payslipNo: (payslip.payslipNo || `PAY-${safeId}`).slice(0, 64),
        staffUsername: (payslip.staffUsername.trim() || 'staff').slice(0, 60),
        createdAtMillis: Math.max(0, Math.trunc(payslip.createdAtMillis || Date.now())),
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      alreadyExists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function deleteStaffPayslipInFirestore(id: string): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(id);
  const path = `${PAYSLIPS_COLLECTION}/${safeId}`;
  try {
    await deleteDoc(doc(db, PAYSLIPS_COLLECTION, safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToShopStaffProfilesFirestore(
  onUpdate: (profiles: Record<string, StaffEmployeeProfile>) => void
): Unsubscribe {
  const q = query(collection(db, STAFF_PROFILES_COLLECTION), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, StaffEmployeeProfile> = {};
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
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
          profileUpdatedAt:
            typeof d.profileUpdatedAt === 'string' ? d.profileUpdatedAt : '',
        };
      }
      onUpdate(map);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, STAFF_PROFILES_COLLECTION);
    }
  );
}

export async function upsertShopStaffProfileInFirestore(
  profile: StaffEmployeeProfile,
  alreadyExists: boolean
): Promise<void> {
  const safeId = sanitizeFirestoreRecordId(profile.username.toLowerCase());
  const path = `${STAFF_PROFILES_COLLECTION}/${safeId}`;
  const mutableFields = {
    fullName: (profile.fullName.trim() || profile.username || 'Staff').slice(0, 100),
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
    profileUpdatedAt: (profile.profileUpdatedAt || '').slice(0, 64),
    updatedAtTs: serverTimestamp(),
  };

  try {
    if (alreadyExists) {
      await updateDoc(doc(db, STAFF_PROFILES_COLLECTION, safeId), mutableFields);
    } else {
      await setDoc(doc(db, STAFF_PROFILES_COLLECTION, safeId), {
        docId: safeId,
        username: (profile.username.trim() || safeId).slice(0, 60),
        createdAtTs: serverTimestamp(),
        ...mutableFields,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      alreadyExists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}
