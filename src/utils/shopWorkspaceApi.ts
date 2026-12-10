import { apiUrl } from './apiBase';
import type { CustomerCreditRecord, SavedBillRecord } from './customerCredits';
import type { NalavariyamRecord } from './nalavariyamRecords';
import type { ShopInventoryItem } from './shopInventory';

export interface ShopWorkspaceSnapshot {
  credits: Record<string, CustomerCreditRecord>;
  bills: SavedBillRecord[];
  inventory: ShopInventoryItem[];
  nalavariyam: NalavariyamRecord[];
}

function authHeaders(token: string): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchShopWorkspace(
  token: string
): Promise<ShopWorkspaceSnapshot> {
  const res = await fetch(apiUrl('/api/shop-data/workspace'), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Unable to load shop workspace data.');
  }
  const data = (await res.json()) as Partial<ShopWorkspaceSnapshot>;
  const bills = Array.isArray(data.bills) ? data.bills : [];
  bills.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));
  const inventory = Array.isArray(data.inventory) ? data.inventory : [];
  inventory.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));
  const nalavariyam = Array.isArray(data.nalavariyam) ? data.nalavariyam : [];
  nalavariyam.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));

  return {
    credits: data.credits && typeof data.credits === 'object' ? data.credits : {},
    bills,
    inventory,
    nalavariyam,
  };
}

export async function saveShopCreditOnServer(
  token: string,
  record: CustomerCreditRecord
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/shop-data/credits/${encodeURIComponent(record.phone)}`),
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify(record),
    }
  );
  if (!res.ok) throw new Error('Failed to save credit.');
}

export async function deleteShopCreditOnServer(
  token: string,
  phone: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/shop-data/credits/${encodeURIComponent(phone)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Failed to delete credit.');
}

export async function saveShopBillOnServer(
  token: string,
  bill: SavedBillRecord
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/shop-data/bills/${encodeURIComponent(bill.billNo)}`),
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({
        ...bill,
        createdAtMillis: bill.createdAtMillis ?? Date.now(),
      }),
    }
  );
  if (!res.ok) throw new Error('Failed to save bill.');
}

export async function deleteShopBillOnServer(
  token: string,
  billNo: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/shop-data/bills/${encodeURIComponent(billNo)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error || 'Failed to delete saved bill.');
  }
}

export async function restoreWorkspaceSnapshotOnServer(
  token: string,
  snapshot: {
    credits?: Record<string, CustomerCreditRecord>;
    bills?: SavedBillRecord[];
    inventory?: ShopInventoryItem[];
    nalavariyam?: NalavariyamRecord[];
    attendance?: StaffAttendanceRecord[];
    payslips?: StaffPayslipRecord[];
    staffProfiles?: Record<string, StaffEmployeeProfile>;
  }
): Promise<{ totalRestored: number }> {
  const res = await fetch(apiUrl('/api/shop-data/restore-snapshot'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(snapshot),
  });
  if (!res.ok) {
    throw new Error('Unable to restore backup snapshot to server.');
  }
  const data = (await res.json()) as { totalRestored?: number };
  return { totalRestored: Number(data.totalRestored ?? 0) };
}

export async function exportFullShopBackupFromServer(
  token: string
): Promise<{
  credits: Record<string, CustomerCreditRecord>;
  bills: SavedBillRecord[];
  inventory: ShopInventoryItem[];
  nalavariyam: NalavariyamRecord[];
  attendance: StaffAttendanceRecord[];
  payslips: StaffPayslipRecord[];
  staffProfiles: Record<string, StaffEmployeeProfile>;
}> {
  const res = await fetch(apiUrl('/api/shop-data/export-backup'), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to export shop backup from server.');
  }
  const data = (await res.json()) as {
    credits?: Record<string, CustomerCreditRecord>;
    bills?: SavedBillRecord[];
    inventory?: ShopInventoryItem[];
    nalavariyam?: NalavariyamRecord[];
    attendance?: StaffAttendanceRecord[];
    payslips?: StaffPayslipRecord[];
    staffProfiles?: Record<string, StaffEmployeeProfile>;
  };
  return {
    credits: data.credits && typeof data.credits === 'object' ? data.credits : {},
    bills: Array.isArray(data.bills) ? data.bills : [],
    inventory: Array.isArray(data.inventory) ? data.inventory : [],
    nalavariyam: Array.isArray(data.nalavariyam) ? data.nalavariyam : [],
    attendance: Array.isArray(data.attendance) ? data.attendance : [],
    payslips: Array.isArray(data.payslips) ? data.payslips : [],
    staffProfiles:
      data.staffProfiles && typeof data.staffProfiles === 'object'
        ? data.staffProfiles
        : {},
  };
}

export async function saveShopInventoryOnServer(
  token: string,
  item: ShopInventoryItem
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/shop-data/inventory/${encodeURIComponent(item.id)}`),
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({
        ...item,
        createdAtMillis: item.createdAtMillis ?? Date.now(),
      }),
    }
  );
  if (!res.ok) throw new Error('Failed to save inventory item.');
}

export async function deleteShopInventoryOnServer(
  token: string,
  id: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/shop-data/inventory/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Failed to delete inventory item.');
}

export async function saveNalavariyamOnServer(
  token: string,
  record: NalavariyamRecord
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/shop-data/nalavariyam/${encodeURIComponent(record.id)}`),
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify({
        ...record,
        createdAtMillis: record.createdAtMillis ?? Date.now(),
      }),
    }
  );
  if (!res.ok) throw new Error('Failed to save Nalavariyam record.');
}

export async function deleteNalavariyamOnServer(
  token: string,
  id: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/shop-data/nalavariyam/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('Failed to delete Nalavariyam record.');
}

export interface StaffEmployeeProfile {
  username: string;
  fullName: string;
  phone: string;
  designation: string;
  email: string;
  dateOfBirth: string;
  joiningDate: string;
  bloodGroup: string;
  address: string;
  emergencyContact: string;
  qualification: string;
  bio: string;
  photoDataUrl: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  bankBranchName?: string;
  bankProofFileDataUrl?: string;
  bankProofFileName?: string;
  aadhaarNumber?: string;
  aadhaarFileDataUrl?: string;
  aadhaarFileName?: string;
  panNumber?: string;
  panFileDataUrl?: string;
  panFileName?: string;
  profileUpdatedAt: string;
  baseSalary?: number;
  staffStatus?: 'active' | 'inactive';
  loginConfigured?: boolean;
  lastPasswordChangedAt?: string;
}

export interface StaffAccountSummary {
  username: string;
  fullName: string;
  phone?: string;
  designation?: string;
  baseSalary?: number;
  staffStatus?: 'active' | 'inactive';
  loginConfigured?: boolean;
  lastPasswordChangedAt?: string;
  email?: string;
  dateOfBirth?: string;
  joiningDate?: string;
  bloodGroup?: string;
  address?: string;
  emergencyContact?: string;
  qualification?: string;
  bio?: string;
  photoDataUrl?: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  bankBranchName?: string;
  bankProofFileDataUrl?: string;
  bankProofFileName?: string;
  aadhaarNumber?: string;
  aadhaarFileDataUrl?: string;
  aadhaarFileName?: string;
  panNumber?: string;
  panFileDataUrl?: string;
  panFileName?: string;
  profileUpdatedAt?: string;
  createdAt: string;
}

export type AttendanceStatus = 'Present' | 'Half Day' | 'Leave' | 'Absent';

export interface AttendanceAuditEntry {
  correctedAt: string;
  correctedBy: string;
  previousStatus: AttendanceStatus;
  newStatus: AttendanceStatus;
  previousCheckIn: string;
  newCheckIn: string;
  previousCheckOut: string;
  newCheckOut: string;
  reason: string;
}

export interface StaffAttendanceRecord {
  id: string;
  staffUsername: string;
  staffName: string;
  date: string;
  checkInTime: string;
  checkOutTime: string;
  status: AttendanceStatus;
  notes: string;
  markedBy: 'staff' | 'admin';
  updatedAt: string;
  createdAtMillis: number;
  locked?: boolean;
  correctionReason?: string;
  lastCorrectedBy?: string;
  lastCorrectedAt?: string;
  auditHistory?: AttendanceAuditEntry[];
}

export interface StaffPayslipRecord {
  id: string;
  payslipNo: string;
  staffUsername: string;
  staffName: string;
  designation: string;
  month: string;
  workedDays: number;
  halfDays: number;
  leaveDays: number;
  totalWorkingDays: number;
  basicSalary: number;
  bonusAllowance: number;
  deductions: number;
  netSalary: number;
  paymentStatus: 'Paid' | 'Pending';
  paymentMode: string;
  paymentDate: string;
  remarks: string;
  issuedBy: string;
  updatedAt: string;
  createdAtMillis: number;
}

export async function fetchStaffAccounts(
  token: string
): Promise<{ accounts: StaffAccountSummary[]; envStaffUsername: string | null }> {
  const res = await fetch(apiUrl('/api/shop-auth/staff-accounts'), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to load staff accounts.');
  }
  const data = (await res.json()) as {
    accounts?: StaffAccountSummary[];
    envStaffUsername?: string | null;
  };
  return {
    accounts: Array.isArray(data.accounts) ? data.accounts : [],
    envStaffUsername:
      typeof data.envStaffUsername === 'string' ? data.envStaffUsername : null,
  };
}

export async function saveStaffAccount(
  token: string,
  input: {
    username: string;
    previousUsername?: string;
    fullName: string;
    phone?: string;
    password?: string;
    designation?: string;
    baseSalary?: number;
  }
): Promise<{ account: StaffAccountSummary; smsDelivery: 'sent' | 'manual' | 'unchanged' }> {
  const res = await fetch(apiUrl('/api/shop-auth/staff-accounts'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    account?: StaffAccountSummary;
    smsDelivery?: 'sent' | 'manual' | 'unchanged';
    error?: string;
  };
  if (!res.ok || !data.account) {
    throw new Error(data.error || 'Could not save staff account.');
  }
  return {
    account: data.account,
    smsDelivery: data.smsDelivery ?? 'manual',
  };
}

export async function deleteStaffAccount(
  token: string,
  username: string
): Promise<void> {
  const res = await fetch(
    apiUrl(`/api/shop-auth/staff-accounts/${encodeURIComponent(username)}`),
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  if (!res.ok) {
    throw new Error('Could not delete staff account.');
  }
}

export async function fetchStaffPortalData(token: string): Promise<{
  todayIst: string;
  staffProfile: StaffEmployeeProfile;
  attendance: StaffAttendanceRecord[];
  payslips: StaffPayslipRecord[];
}> {
  const res = await fetch(apiUrl('/api/staff/portal-data'), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to load staff portal attendance and payslips.');
  }
  const data = (await res.json()) as {
    todayIst: string;
    staffProfile: StaffEmployeeProfile;
    attendance?: StaffAttendanceRecord[];
    payslips?: StaffPayslipRecord[];
  };
  return {
    todayIst: data.todayIst,
    staffProfile: data.staffProfile,
    attendance: Array.isArray(data.attendance) ? data.attendance : [],
    payslips: Array.isArray(data.payslips) ? data.payslips : [],
  };
}

export interface StaffProfileUpdateInput {
  fullName: string;
  phone: string;
  designation: string;
  email: string;
  dateOfBirth: string;
  joiningDate: string;
  bloodGroup: string;
  address: string;
  emergencyContact: string;
  qualification: string;
  bio: string;
  photoDataUrl: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  bankBranchName?: string;
  bankProofFileDataUrl?: string;
  bankProofFileName?: string;
  aadhaarNumber?: string;
  aadhaarFileDataUrl?: string;
  aadhaarFileName?: string;
  panNumber?: string;
  panFileDataUrl?: string;
  panFileName?: string;
}

export async function saveStaffEmployeeProfile(
  token: string,
  input: StaffProfileUpdateInput
): Promise<StaffEmployeeProfile> {
  const res = await fetch(apiUrl('/api/staff/profile'), {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    profile?: StaffEmployeeProfile;
    error?: string;
  };
  if (!res.ok || !data.profile) {
    throw new Error(data.error || 'Unable to save employee profile.');
  }
  return data.profile;
}

export async function saveAdminStaffEmployeeProfile(
  token: string,
  username: string,
  input: StaffProfileUpdateInput
): Promise<StaffEmployeeProfile> {
  const res = await fetch(
    apiUrl(`/api/admin/staff-profile/${encodeURIComponent(username)}`),
    {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify(input),
    }
  );
  const data = (await res.json().catch(() => ({}))) as {
    profile?: StaffEmployeeProfile;
    error?: string;
  };
  if (!res.ok || !data.profile) {
    throw new Error(data.error || 'Unable to update staff employee profile.');
  }
  return data.profile;
}

export async function staffMarkCheckIn(
  token: string,
  input: { status: AttendanceStatus; notes?: string; date?: string }
): Promise<StaffAttendanceRecord> {
  const res = await fetch(apiUrl('/api/staff/attendance/check-in'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    record?: StaffAttendanceRecord;
    error?: string;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error || 'Unable to mark attendance check-in.');
  }
  return data.record;
}

export async function staffMarkCheckOut(
  token: string,
  input: { notes?: string }
): Promise<StaffAttendanceRecord> {
  const res = await fetch(apiUrl('/api/staff/attendance/check-out'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(input),
  });
  const data = (await res.json().catch(() => ({}))) as {
    record?: StaffAttendanceRecord;
    error?: string;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error || 'Unable to mark attendance check-out.');
  }
  return data.record;
}

export async function fetchAdminPayrollOverview(token: string): Promise<{
  todayIst: string;
  staffAccounts: StaffAccountSummary[];
  envStaffUsername: string | null;
  envStaffProfile: StaffEmployeeProfile | null;
  attendance: StaffAttendanceRecord[];
  payslips: StaffPayslipRecord[];
}> {
  const res = await fetch(apiUrl('/api/admin/payroll-overview'), {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error('Unable to load admin staff & payroll overview.');
  }
  const data = (await res.json()) as {
    todayIst: string;
    staffAccounts?: StaffAccountSummary[];
    envStaffUsername?: string | null;
    envStaffProfile?: StaffEmployeeProfile | null;
    attendance?: StaffAttendanceRecord[];
    payslips?: StaffPayslipRecord[];
  };
  return {
    todayIst: data.todayIst,
    staffAccounts: Array.isArray(data.staffAccounts) ? data.staffAccounts : [],
    envStaffUsername:
      typeof data.envStaffUsername === 'string' ? data.envStaffUsername : null,
    envStaffProfile: data.envStaffProfile ?? null,
    attendance: Array.isArray(data.attendance) ? data.attendance : [],
    payslips: Array.isArray(data.payslips) ? data.payslips : [],
  };
}

export async function saveAdminAttendanceRecord(
  token: string,
  record: {
    id: string;
    staffUsername: string;
    staffName: string;
    date: string;
    checkInTime: string;
    checkOutTime: string;
    status: AttendanceStatus;
    notes: string;
    correctionReason?: string;
  }
): Promise<StaffAttendanceRecord> {
  const res = await fetch(apiUrl(`/api/admin/attendance/${encodeURIComponent(record.id)}`), {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(record),
  });
  const data = (await res.json().catch(() => ({}))) as {
    record?: StaffAttendanceRecord;
    error?: string;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error || 'Unable to save attendance record.');
  }
  return data.record;
}

export async function deleteAdminAttendanceRecord(
  token: string,
  id: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/admin/attendance/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Unable to delete attendance record.');
  }
}

export async function saveAdminPayslipRecord(
  token: string,
  payslip: Omit<StaffPayslipRecord, 'issuedBy' | 'updatedAt' | 'createdAtMillis'>
): Promise<StaffPayslipRecord> {
  const res = await fetch(apiUrl(`/api/admin/payslips/${encodeURIComponent(payslip.id)}`), {
    method: 'PUT',
    headers: authHeaders(token),
    body: JSON.stringify(payslip),
  });
  const data = (await res.json().catch(() => ({}))) as {
    record?: StaffPayslipRecord;
    error?: string;
  };
  if (!res.ok || !data.record) {
    throw new Error(data.error || 'Unable to save salary payslip.');
  }
  return data.record;
}

export async function deleteAdminPayslipRecord(
  token: string,
  id: string
): Promise<void> {
  const res = await fetch(apiUrl(`/api/admin/payslips/${encodeURIComponent(id)}`), {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Unable to delete salary payslip.');
  }
}

export interface UpiGatewayConfigResponse {
  gatewayConfigured: boolean;
  webhookConfigured: boolean;
  provider: 'razorpay' | 'none';
  webhookPath: string;
}

export interface UpiGatewayQrResponse {
  gatewayConfigured: boolean;
  provider: 'razorpay' | 'none';
  billNo: string;
  qrId?: string;
  imageUrl?: string;
  amount?: number;
  status: 'PENDING' | 'PAID';
  message?: string;
}

export interface UpiPaymentStatusResponse {
  billNo: string;
  verified: boolean;
  gatewayConfigured: boolean;
  paymentStatus: 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED';
  paidAmount?: number;
  transactionId?: string;
  utr?: string;
  paymentDate?: string;
  verificationSource?: 'razorpay_webhook' | 'razorpay_api' | 'admin_manual';
  provider?: 'razorpay' | 'manual';
  gatewayOrderId?: string;
  hasGatewayQr?: boolean;
  qrId?: string;
  imageUrl?: string;
}

export interface AdminManualPaymentConfirmResponse {
  ok: boolean;
  duplicateIdempotent?: boolean;
  payment: {
    billNo: string;
    paymentStatus: 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED';
    paidAmount: number;
    billTotal: number;
    transactionId: string;
    utr: string;
    paymentDate: string;
    verifiedAt: string;
    verificationSource: 'admin_manual';
    provider: 'manual';
  };
}

export async function fetchUpiGatewayConfig(
  token: string
): Promise<UpiGatewayConfigResponse> {
  const res = await fetch(apiUrl('/api/upi-payments/config'), {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<UpiGatewayConfigResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to check UPI payment gateway configuration.');
  }
  return {
    gatewayConfigured: Boolean(data.gatewayConfigured),
    webhookConfigured: Boolean(data.webhookConfigured),
    provider: data.provider === 'razorpay' ? 'razorpay' : 'none',
    webhookPath: data.webhookPath || '/api/upi-payments/webhook/razorpay',
  };
}

export async function createGatewayUpiQr(
  token: string,
  payload: {
    billNo: string;
    amount: number;
    customerName: string;
    customerPhone: string;
  }
): Promise<UpiGatewayQrResponse> {
  const res = await fetch(apiUrl('/api/upi-payments/create-qr'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<UpiGatewayQrResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to create verified UPI QR code.');
  }
  return {
    gatewayConfigured: Boolean(data.gatewayConfigured),
    provider: data.provider === 'razorpay' ? 'razorpay' : 'none',
    billNo: data.billNo || payload.billNo,
    qrId: data.qrId,
    imageUrl: data.imageUrl,
    amount: data.amount ?? payload.amount,
    status: data.status === 'PAID' ? 'PAID' : 'PENDING',
    message: data.message,
  };
}

export async function checkUpiPaymentStatus(
  token: string,
  billNo: string
): Promise<UpiPaymentStatusResponse> {
  const res = await fetch(
    apiUrl(`/api/upi-payments/status/${encodeURIComponent(billNo)}`),
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  const data = (await res.json().catch(() => ({}))) as Partial<UpiPaymentStatusResponse> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to check UPI payment verification status.');
  }
  return {
    billNo: data.billNo || billNo,
    verified: Boolean(data.verified),
    gatewayConfigured: Boolean(data.gatewayConfigured),
    paymentStatus: data.paymentStatus || 'PENDING',
    paidAmount: data.paidAmount,
    transactionId: data.transactionId,
    utr: data.utr,
    paymentDate: data.paymentDate,
    verificationSource: data.verificationSource,
    provider: data.provider,
    gatewayOrderId: data.gatewayOrderId,
    hasGatewayQr: Boolean(data.hasGatewayQr),
    qrId: data.qrId,
    imageUrl: data.imageUrl,
  };
}

export async function submitAdminManualPaymentConfirmation(
  token: string,
  payload: {
    billNo: string;
    amount: number;
    billTotal: number;
    utr: string;
    transactionId?: string;
  }
): Promise<AdminManualPaymentConfirmResponse> {
  const res = await fetch(apiUrl('/api/upi-payments/manual-confirm'), {
    method: 'POST',
    headers: authHeaders(token),
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminManualPaymentConfirmResponse> & {
    error?: string;
  };
  if (!res.ok || !data.payment) {
    throw new Error(data.error || 'Unable to confirm payment.');
  }
  return {
    ok: Boolean(data.ok),
    duplicateIdempotent: Boolean(data.duplicateIdempotent),
    payment: data.payment,
  };
}


