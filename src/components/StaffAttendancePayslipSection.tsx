import {
  AlertCircle,
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Droplets,
  FileText,
  GraduationCap,
  History,
  Landmark,
  Lock,
  Mail,
  MapPin,
  Paperclip,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  UserCircle2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  downloadPrintablePayslipHtml,
  formatInr,
  formatMonthLabel,
} from '../utils/payslipDocument';
import {
  loadPermanentVault,
  mergeByIdPreserveAll,
  saveVaultSectionPatch,
} from '../utils/permanentVault';
import {
  fetchStaffPortalData,
  restoreWorkspaceSnapshotOnServer,
  saveStaffEmployeeProfile,
  staffMarkCheckIn,
  type AttendanceStatus,
  type StaffAttendanceRecord,
  type StaffEmployeeProfile,
  type StaffPayslipRecord,
} from '../utils/shopWorkspaceApi';
import {
  formatAadhaarDisplay,
  processStaffDocumentFile,
} from '../utils/staffDocumentAttachment';
import {
  MonthlyAttendanceCalendar,
  computeCalendarMonthStats,
} from './MonthlyAttendanceCalendar';
import { PayslipPrintModal } from './PayslipPrintModal';
import {
  StaffDocumentPreviewModal,
  StaffDocumentUploadCard,
  type StaffPreviewDocument,
} from './StaffDocumentUploadCard';

const BLOOD_GROUPS = ['', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'] as const;

async function compressProfilePhotoFile(file: File): Promise<string> {
  if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read the selected image file.'));
      image.src = objectUrl;
    });
    const maxDim = 360;
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas unavailable for image resize.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    if (dataUrl.length > 250000) {
      return canvas.toDataURL('image/jpeg', 0.68);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

function getStatusBadgeClasses(status: AttendanceStatus): string {
  if (status === 'Present') {
    return 'bg-emerald-600 text-white';
  }
  if (status === 'Absent') {
    return 'bg-rose-600 text-white';
  }
  if (status === 'Half Day') {
    return 'bg-amber-500 text-white';
  }
  return 'bg-purple-600 text-white';
}

function getStatusBoxSurfaceClasses(status: AttendanceStatus): string {
  if (status === 'Present') {
    return 'border-emerald-400 bg-emerald-50/90 text-emerald-950';
  }
  if (status === 'Absent') {
    return 'border-rose-400 bg-rose-50/90 text-rose-950';
  }
  if (status === 'Half Day') {
    return 'border-amber-400 bg-amber-50/90 text-amber-950';
  }
  return 'border-purple-400 bg-purple-50/90 text-purple-950';
}

function formatAuditTimestamp(iso: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return iso;
  }
}

export function StaffAttendancePayslipSection() {
  const { isStaff, shopBearerToken, shopAdminUsername, shopStaffFullName } =
    useShopAuth();

  const [todayIst, setTodayIst] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [selectedMonth, setSelectedMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [staffProfile, setStaffProfile] = useState<StaffEmployeeProfile | null>(null);
  const [attendance, setAttendance] = useState<StaffAttendanceRecord[]>([]);
  const [payslips, setPayslips] = useState<StaffPayslipRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submittingDate, setSubmittingDate] = useState<string | null>(null);
  const [dutyNotes, setDutyNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewPayslip, setPreviewPayslip] = useState<StaffPayslipRecord | null>(null);

  // Employee Profile Editor states
  const [profileEditorOpen, setProfileEditorOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [profFullName, setProfFullName] = useState('');
  const [profDesignation, setProfDesignation] = useState('Counter Staff');
  const [profPhone, setProfPhone] = useState('');
  const [profEmail, setProfEmail] = useState('');
  const [profDob, setProfDob] = useState('');
  const [profJoiningDate, setProfJoiningDate] = useState('');
  const [profBloodGroup, setProfBloodGroup] = useState('');
  const [profQualification, setProfQualification] = useState('');
  const [profEmergencyContact, setProfEmergencyContact] = useState('');
  const [profAddress, setProfAddress] = useState('');
  const [profBio, setProfBio] = useState('');
  const [profPhotoDataUrl, setProfPhotoDataUrl] = useState('');
  const [profBankHolderName, setProfBankHolderName] = useState('');
  const [profBankName, setProfBankName] = useState('');
  const [profBankAccountNumber, setProfBankAccountNumber] = useState('');
  const [profBankIfscCode, setProfBankIfscCode] = useState('');
  const [profBankBranchName, setProfBankBranchName] = useState('');
  const [profBankProofDataUrl, setProfBankProofDataUrl] = useState('');
  const [profBankProofFileName, setProfBankProofFileName] = useState('');
  const [profAadhaarNumber, setProfAadhaarNumber] = useState('');
  const [profAadhaarFileDataUrl, setProfAadhaarFileDataUrl] = useState('');
  const [profAadhaarFileName, setProfAadhaarFileName] = useState('');
  const [profPanNumber, setProfPanNumber] = useState('');
  const [profPanFileDataUrl, setProfPanFileDataUrl] = useState('');
  const [profPanFileName, setProfPanFileName] = useState('');
  const [processingDocType, setProcessingDocType] = useState<'bank' | 'aadhaar' | 'pan' | null>(
    null
  );
  const [previewDoc, setPreviewDoc] = useState<StaffPreviewDocument | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const syncProfileForm = useCallback((profile: StaffEmployeeProfile) => {
    setProfFullName(profile.fullName || '');
    setProfDesignation(profile.designation || 'Counter Staff');
    setProfPhone(profile.phone || '');
    setProfEmail(profile.email || '');
    setProfDob(profile.dateOfBirth || '');
    setProfJoiningDate(profile.joiningDate || '');
    setProfBloodGroup(profile.bloodGroup || '');
    setProfQualification(profile.qualification || '');
    setProfEmergencyContact(profile.emergencyContact || '');
    setProfAddress(profile.address || '');
    setProfBio(profile.bio || '');
    setProfPhotoDataUrl(profile.photoDataUrl || '');
    setProfBankHolderName(profile.bankAccountHolderName || '');
    setProfBankName(profile.bankName || '');
    setProfBankAccountNumber(profile.bankAccountNumber || '');
    setProfBankIfscCode(profile.bankIfscCode || '');
    setProfBankBranchName(profile.bankBranchName || '');
    setProfBankProofDataUrl(profile.bankProofFileDataUrl || '');
    setProfBankProofFileName(profile.bankProofFileName || '');
    setProfAadhaarNumber(profile.aadhaarNumber || '');
    setProfAadhaarFileDataUrl(profile.aadhaarFileDataUrl || '');
    setProfAadhaarFileName(profile.aadhaarFileName || '');
    setProfPanNumber(profile.panNumber || '');
    setProfPanFileDataUrl(profile.panFileDataUrl || '');
    setProfPanFileName(profile.panFileName || '');
  }, []);

  const loadPortalData = useCallback(async () => {
    if (!shopBearerToken) return;
    setLoading(true);
    setError(null);
    const vault = loadPermanentVault();
    try {
      const data = await fetchStaffPortalData(shopBearerToken);
      setTodayIst(data.todayIst);
      setSelectedDate((prev) =>
        !prev || prev > data.todayIst ? data.todayIst : prev
      );

      const staffKey = (data.staffProfile.username || shopAdminUsername || '').toLowerCase();
      const vaultProfile = staffKey ? vault.staffProfiles[staffKey] : undefined;
      const serverProfileHasData = Boolean(
        data.staffProfile.profileUpdatedAt ||
          data.staffProfile.photoDataUrl ||
          data.staffProfile.bankAccountNumber ||
          data.staffProfile.aadhaarNumber ||
          data.staffProfile.panNumber
      );
      const effectiveProfile: StaffEmployeeProfile =
        !serverProfileHasData && vaultProfile?.profileUpdatedAt
          ? { ...data.staffProfile, ...vaultProfile }
          : {
              ...data.staffProfile,
              photoDataUrl:
                data.staffProfile.photoDataUrl || vaultProfile?.photoDataUrl || '',
              bankProofFileDataUrl:
                data.staffProfile.bankProofFileDataUrl ||
                vaultProfile?.bankProofFileDataUrl ||
                '',
              bankProofFileName:
                data.staffProfile.bankProofFileName ||
                vaultProfile?.bankProofFileName ||
                '',
              aadhaarFileDataUrl:
                data.staffProfile.aadhaarFileDataUrl ||
                vaultProfile?.aadhaarFileDataUrl ||
                '',
              aadhaarFileName:
                data.staffProfile.aadhaarFileName ||
                vaultProfile?.aadhaarFileName ||
                '',
              panFileDataUrl:
                data.staffProfile.panFileDataUrl || vaultProfile?.panFileDataUrl || '',
              panFileName:
                data.staffProfile.panFileName || vaultProfile?.panFileName || '',
            };

      const vaultMyAttendance = vault.attendance.filter(
        (r) => r.staffUsername.toLowerCase() === staffKey
      );
      const serverAttIds = new Set(data.attendance.map((r) => r.id));
      const missingAtt = vaultMyAttendance.filter((r) => !serverAttIds.has(r.id));

      const vaultMyPayslips = vault.payslips.filter(
        (p) => p.staffUsername.toLowerCase() === staffKey
      );
      const serverPayIds = new Set(data.payslips.map((p) => p.id));
      const missingPay = vaultMyPayslips.filter((p) => !serverPayIds.has(p.id));

      if (
        missingAtt.length > 0 ||
        missingPay.length > 0 ||
        (!serverProfileHasData && vaultProfile?.profileUpdatedAt)
      ) {
        void restoreWorkspaceSnapshotOnServer(shopBearerToken, {
          attendance: missingAtt,
          payslips: missingPay,
          ...(staffKey && !serverProfileHasData && vaultProfile?.profileUpdatedAt
            ? { staffProfiles: { [staffKey]: effectiveProfile } }
            : {}),
        }).catch(() => {});
      }

      const myAttendance = mergeByIdPreserveAll(data.attendance, vaultMyAttendance).sort(
        (a, b) => b.date.localeCompare(a.date)
      );
      const myPayslips = mergeByIdPreserveAll(data.payslips, vaultMyPayslips).sort((a, b) =>
        b.month.localeCompare(a.month)
      );

      setStaffProfile(effectiveProfile);
      syncProfileForm(effectiveProfile);
      setAttendance(myAttendance);
      setPayslips(myPayslips);

      saveVaultSectionPatch({
        attendance: mergeByIdPreserveAll(myAttendance, vault.attendance),
        payslips: mergeByIdPreserveAll(myPayslips, vault.payslips),
        staffProfiles: staffKey
          ? { ...vault.staffProfiles, [staffKey]: effectiveProfile }
          : vault.staffProfiles,
      });

      if (data.todayIst) {
        setSelectedMonth((prev) => prev || data.todayIst.slice(0, 7));
      }
    } catch (err) {
      const staffKey = (shopAdminUsername || '').toLowerCase();
      if (staffKey) {
        const myAtt = vault.attendance.filter(
          (r) => r.staffUsername.toLowerCase() === staffKey
        );
        const myPay = vault.payslips.filter(
          (p) => p.staffUsername.toLowerCase() === staffKey
        );
        if (myAtt.length > 0) setAttendance(myAtt);
        if (myPay.length > 0) setPayslips(myPay);
        if (vault.staffProfiles[staffKey]) {
          setStaffProfile(vault.staffProfiles[staffKey]);
          syncProfileForm(vault.staffProfiles[staffKey]);
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to load staff data.');
    } finally {
      setLoading(false);
    }
  }, [shopBearerToken, shopAdminUsername, syncProfileForm]);

  useEffect(() => {
    if (isStaff && shopBearerToken) {
      void loadPortalData();
    }
  }, [isStaff, shopBearerToken, loadPortalData]);

  const activeDate = selectedDate || todayIst;

  const selectedDateRecord = useMemo(() => {
    if (!activeDate) return null;
    return attendance.find((rec) => rec.date === activeDate) ?? null;
  }, [attendance, activeDate]);

  const attendanceByDate = useMemo(() => {
    const map = new Map<string, StaffAttendanceRecord>();
    for (const rec of attendance) {
      map.set(rec.date, rec);
    }
    return map;
  }, [attendance]);

  const monthAttendance = useMemo(
    () => attendance.filter((rec) => rec.date.startsWith(`${selectedMonth}-`)),
    [attendance, selectedMonth]
  );

  const monthStats = useMemo(
    () => computeCalendarMonthStats(attendance, selectedMonth, todayIst),
    [attendance, selectedMonth, todayIst]
  );

  if (!isStaff || !shopBearerToken) return null;

  const handleMarkDateStatus = async (
    targetDate: string,
    statusToMark: AttendanceStatus
  ) => {
    if (!targetDate) return;
    if (attendanceByDate.has(targetDate)) {
      setError(
        `Attendance for ${targetDate} is already submitted and permanently locked. Only Admin can edit or correct it.`
      );
      return;
    }
    setSelectedDate(targetDate);
    setSubmittingDate(targetDate);
    setError(null);
    setFeedback(null);
    try {
      const record = await staffMarkCheckIn(shopBearerToken, {
        status: statusToMark,
        notes: targetDate === activeDate ? dutyNotes.trim() : '',
        date: targetDate,
      });
      setAttendance((prev) => {
        const filtered = prev.filter((item) => item.id !== record.id);
        return [record, ...filtered].sort((a, b) => b.date.localeCompare(a.date));
      });
      const vault = loadPermanentVault();
      saveVaultSectionPatch({
        attendance: mergeByIdPreserveAll([record], vault.attendance),
      });
      setFeedback(
        record.status === 'Absent'
          ? `Marked ABSENT for ${record.date} and permanently locked. Synced to Admin Portal.`
          : `Marked ${record.status.toUpperCase()} for ${record.date}${
              record.checkInTime ? ` (${record.checkInTime})` : ''
            } and permanently locked. Synced to Admin Portal.`
      );
      if (targetDate === activeDate) {
        setDutyNotes('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save attendance.');
    } finally {
      setSubmittingDate(null);
    }
  };



  const handlePhotoSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingPhoto(true);
    setError(null);
    try {
      const compressed = await compressProfilePhotoFile(file);
      setProfPhotoDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process profile photo.');
    } finally {
      setProcessingPhoto(false);
      e.target.value = '';
    }
  };

  const handleDocumentFileSelect = async (
    docType: 'bank' | 'aadhaar' | 'pan',
    file: File
  ) => {
    setProcessingDocType(docType);
    setError(null);
    try {
      const fallbackBase =
        docType === 'bank'
          ? 'bank-passbook'
          : docType === 'aadhaar'
            ? 'aadhaar-card'
            : 'pan-card';
      const processed = await processStaffDocumentFile(file, fallbackBase);
      if (docType === 'bank') {
        setProfBankProofDataUrl(processed.dataUrl);
        setProfBankProofFileName(processed.fileName);
      } else if (docType === 'aadhaar') {
        setProfAadhaarFileDataUrl(processed.dataUrl);
        setProfAadhaarFileName(processed.fileName);
      } else {
        setProfPanFileDataUrl(processed.dataUrl);
        setProfPanFileName(processed.fileName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not attach the selected file.');
    } finally {
      setProcessingDocType(null);
    }
  };

  const handleSaveProfileSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shopBearerToken) return;
    if (profFullName.trim().length < 2) {
      setError('Please enter your Full Name (at least 2 letters).');
      return;
    }

    const cleanedAccNo = profBankAccountNumber.replace(/\s+/g, '').trim();
    if (cleanedAccNo && !/^\d{9,20}$/.test(cleanedAccNo)) {
      setError('Bank Account Number must contain 9 to 20 digits.');
      return;
    }
    const cleanedIfsc = profBankIfscCode.replace(/\s+/g, '').trim().toUpperCase();
    if (cleanedIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanedIfsc)) {
      setError('Please enter a valid 11-character Bank IFSC Code (e.g., CIUB0000123).');
      return;
    }
    const cleanedAadhaar = profAadhaarNumber.replace(/[\s-]+/g, '').trim();
    if (cleanedAadhaar && !/^\d{12}$/.test(cleanedAadhaar)) {
      setError('Aadhaar Card Number must be exactly 12 digits.');
      return;
    }
    const cleanedPan = profPanNumber.replace(/\s+/g, '').trim().toUpperCase();
    if (cleanedPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanedPan)) {
      setError('PAN Card Number must be 10 characters (e.g., ABCDE1234F).');
      return;
    }

    setSavingProfile(true);
    setError(null);
    setFeedback(null);
    try {
      const saved = await saveStaffEmployeeProfile(shopBearerToken, {
        fullName: profFullName.trim(),
        phone: profPhone.trim(),
        designation: profDesignation.trim() || 'Counter Staff',
        email: profEmail.trim(),
        dateOfBirth: profDob.trim(),
        joiningDate: profJoiningDate.trim(),
        bloodGroup: profBloodGroup.trim(),
        address: profAddress.trim(),
        emergencyContact: profEmergencyContact.trim(),
        qualification: profQualification.trim(),
        bio: profBio.trim(),
        photoDataUrl: profPhotoDataUrl,
        bankAccountHolderName: profBankHolderName.trim(),
        bankName: profBankName.trim(),
        bankAccountNumber: cleanedAccNo,
        bankIfscCode: cleanedIfsc,
        bankBranchName: profBankBranchName.trim(),
        bankProofFileDataUrl: profBankProofDataUrl,
        bankProofFileName: profBankProofDataUrl ? profBankProofFileName.trim() : '',
        aadhaarNumber: cleanedAadhaar,
        aadhaarFileDataUrl: profAadhaarFileDataUrl,
        aadhaarFileName: profAadhaarFileDataUrl ? profAadhaarFileName.trim() : '',
        panNumber: cleanedPan,
        panFileDataUrl: profPanFileDataUrl,
        panFileName: profPanFileDataUrl ? profPanFileName.trim() : '',
      });
      setStaffProfile(saved);
      syncProfileForm(saved);
      const vault = loadPermanentVault();
      saveVaultSectionPatch({
        staffProfiles: {
          ...vault.staffProfiles,
          [saved.username.toLowerCase()]: saved,
        },
      });
      setProfileEditorOpen(false);
      setFeedback(
        'Employee profile, bank details & KYC documents saved! Admin can now view and download them in Admin Portal.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save employee profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const displayName =
    staffProfile?.fullName || shopStaffFullName || shopAdminUsername || 'Staff';
  const hasSavedProfile = Boolean(
    staffProfile?.photoDataUrl ||
      staffProfile?.profileUpdatedAt ||
      staffProfile?.email ||
      staffProfile?.address ||
      staffProfile?.joiningDate ||
      staffProfile?.bankAccountNumber ||
      staffProfile?.aadhaarNumber ||
      staffProfile?.panNumber
  );
  const attachedDocsCount = [
    staffProfile?.bankProofFileDataUrl,
    staffProfile?.aadhaarFileDataUrl,
    staffProfile?.panFileDataUrl,
  ].filter(Boolean).length;

  return (
    <section
      id="staff-workspace"
      data-payslip-active={previewPayslip ? 'true' : 'false'}
      className="relative overflow-hidden border-b border-indigo-200/70 bg-gradient-to-b from-emerald-50/40 via-[#F7F8FF] to-indigo-50/35 py-14 sm:py-16 print:overflow-visible print:border-none print:bg-white print:py-0"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-gradient-to-br from-emerald-400/20 via-cyan-300/15 to-blue-400/15 blur-3xl print:hidden"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 -left-24 h-72 w-72 rounded-full bg-gradient-to-tr from-violet-400/15 via-pink-300/15 to-orange-300/10 blur-3xl print:hidden"
      />

      <div
        className={`relative mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8 ${
          previewPayslip ? 'print:hidden' : ''
        }`}
      >
        {/* Header Strip */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-indigo-200/70 pb-6">
          <div>
            <p className="text-xs font-bold tracking-wide uppercase">
              <span className="bg-gradient-to-r from-emerald-700 via-teal-600 to-cyan-600 bg-clip-text text-transparent">
                Staff Workspace
              </span>
              <span aria-hidden="true" className="mx-2 text-slate-300">
                ·
              </span>
              <span className="text-slate-600 normal-case">
                {staffProfile?.designation || 'Counter Staff'}
              </span>
            </p>
            <h2 className="font-display mt-1.5 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              {displayName} — Attendance &amp; Pay Slips
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Mark <strong className="text-emerald-700">Present</strong> or{' '}
              <strong className="text-rose-700">Absent</strong> once per day on the monthly calendar.
              Submitted attendance locks immediately — only Admin can edit or record corrections.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-xs font-bold tabular-nums text-indigo-900">
              {formatMonthLabel(selectedMonth)} · {monthStats.attendancePercent}%
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadPortalData()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-slate-800 shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-50/50 disabled:opacity-60 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Staff Quick Workspace Bar: Attendance + Pay Slips */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <a
            href="#staff-attendance-sheet"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-600 hover:text-white whitespace-nowrap"
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Attendance Calendar ({formatMonthLabel(selectedMonth)})</span>
          </a>
          <a
            href="#staff-payslips"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/90 px-3.5 py-1.5 text-xs font-bold text-blue-900 transition-colors hover:bg-blue-600 hover:text-white whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Pay Slips ({payslips.length})</span>
          </a>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs font-medium text-red-900"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {feedback && (
          <div className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs font-medium text-emerald-950">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Employee Profile Card & Photo Editor */}
        <div className="glass-apple mt-8 overflow-hidden rounded-3xl shadow-[0_18px_40px_-20px_rgba(16,185,129,0.22)]">
          <div
            className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-cyan-500 to-blue-600"
            aria-hidden="true"
          />
          <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center gap-4">
              {staffProfile?.photoDataUrl ? (
                <img
                  src={staffProfile.photoDataUrl}
                  alt={`${staffProfile?.fullName || displayName} profile photo`}
                  className="h-20 w-20 rounded-2xl border-2 border-emerald-300 object-cover ring-4 ring-emerald-100/70 shadow-sm"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-dashed border-emerald-300 bg-gradient-to-br from-emerald-50 to-cyan-50 font-display text-xl font-extrabold text-emerald-800">
                  {getInitials(displayName)}
                </div>
              )}

              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-extrabold text-slate-950">
                    {displayName}
                  </h3>
                  <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                    @{staffProfile?.username || shopAdminUsername}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      hasSavedProfile && staffProfile?.photoDataUrl
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {hasSavedProfile && staffProfile?.photoDataUrl
                      ? 'Profile & Photo Shared with Admin'
                      : 'Complete Employee Profile & Photo'}
                  </span>
                </div>

                <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                  <span>{staffProfile?.designation || 'Counter Staff'}</span>
                  {staffProfile?.qualification && (
                    <span className="inline-flex items-center gap-1 text-slate-500">
                      <GraduationCap className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      {staffProfile.qualification}
                    </span>
                  )}
                </p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs text-slate-600">
                  {staffProfile?.phone && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Phone className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      +91 {staffProfile.phone}
                    </span>
                  )}
                  {staffProfile?.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                      {staffProfile.email}
                    </span>
                  )}
                  {staffProfile?.bloodGroup && (
                    <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                      <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                      {staffProfile.bloodGroup}
                    </span>
                  )}
                  {staffProfile?.joiningDate && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <CalendarDays className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Joined: {staffProfile.joiningDate}
                    </span>
                  )}
                  {staffProfile?.address && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      {staffProfile.address}
                    </span>
                  )}
                </div>

                {/* Bank, Aadhaar & PAN Summary Strip */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                      staffProfile?.bankAccountNumber
                        ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    <Landmark className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      {staffProfile?.bankAccountNumber
                        ? `${staffProfile.bankName || 'Bank'} · A/C ${staffProfile.bankAccountNumber}`
                        : 'Bank A/C Pending'}
                    </span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                      staffProfile?.aadhaarNumber
                        ? 'bg-blue-50 text-blue-900 border border-blue-200'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="tabular-nums">
                      {staffProfile?.aadhaarNumber
                        ? `Aadhaar: ${formatAadhaarDisplay(staffProfile.aadhaarNumber)}`
                        : 'Aadhaar Pending'}
                    </span>
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-semibold ${
                      staffProfile?.panNumber
                        ? 'bg-violet-50 text-violet-900 border border-violet-200'
                        : 'bg-slate-100 text-slate-500 border border-slate-200'
                    }`}
                  >
                    <CreditCard className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="font-mono">
                      {staffProfile?.panNumber ? `PAN: ${staffProfile.panNumber}` : 'PAN Pending'}
                    </span>
                  </span>
                  {attachedDocsCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-900">
                      <Paperclip className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        {attachedDocsCount} File{attachedDocsCount > 1 ? 's' : ''} Attached
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (staffProfile && !profileEditorOpen) {
                  syncProfileForm(staffProfile);
                }
                setProfileEditorOpen((prev) => !prev);
                setError(null);
              }}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:from-emerald-700 hover:to-teal-800 whitespace-nowrap"
            >
              {profileEditorOpen ? (
                <>
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Close Profile Editor</span>
                </>
              ) : (
                <>
                  <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {hasSavedProfile
                      ? 'Edit Profile, Bank & KYC'
                      : 'Complete Profile, Bank & KYC'}
                  </span>
                </>
              )}
            </button>
          </div>

          {profileEditorOpen && (
            <form
              onSubmit={(e) => void handleSaveProfileSubmit(e)}
              noValidate
              className="border-t border-slate-200 bg-white p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-display text-base font-bold text-slate-950">
                    Employee Profile Details
                  </h4>
                  <p className="text-xs text-slate-600">
                    Upload your photo and fill in your employee details. Admin will see this profile immediately in Admin Portal.
                  </p>
                </div>
              </div>

              {/* Photo Upload Row */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                {profPhotoDataUrl ? (
                  <img
                    src={profPhotoDataUrl}
                    alt="Employee preview"
                    className="h-24 w-24 rounded-2xl border-2 border-emerald-300 object-cover shadow-xs"
                  />
                ) : (
                  <div className="flex h-24 w-24 items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white text-slate-400">
                    <UserCircle2 className="h-10 w-10" aria-hidden="true" />
                  </div>
                )}

                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-900">
                    Employee Passport / Profile Photo
                  </p>
                  <p className="text-[11px] text-slate-600">
                    JPG, PNG, or WebP. Automatically resized cleanly for instant loading.
                  </p>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handlePhotoSelect(e)}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {processingPhoto
                          ? 'Processing Photo...'
                          : profPhotoDataUrl
                            ? 'Change Photo'
                            : 'Upload Photo'}
                      </span>
                    </button>

                    {profPhotoDataUrl && (
                      <button
                        type="button"
                        onClick={() => setProfPhotoDataUrl('')}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove Photo</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label
                    htmlFor="staff-prof-name"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Full Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="staff-prof-name"
                    type="text"
                    value={profFullName}
                    onChange={(e) => setProfFullName(e.target.value)}
                    placeholder="Enter your full name"
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-designation"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Job Role / Designation
                  </label>
                  <input
                    id="staff-prof-designation"
                    type="text"
                    value={profDesignation}
                    onChange={(e) => setProfDesignation(e.target.value)}
                    placeholder="e.g., e-Sevai & DTP Operator"
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-phone"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Mobile Number
                  </label>
                  <div className="mt-1 flex">
                    <span className="inline-flex items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold tabular-nums text-slate-700">
                      +91
                    </span>
                    <input
                      id="staff-prof-phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={12}
                      value={profPhone}
                      onChange={(e) => setProfPhone(e.target.value)}
                      placeholder="9876543210"
                      className="block min-h-[42px] w-full rounded-r-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-email"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Email ID
                  </label>
                  <input
                    id="staff-prof-email"
                    type="email"
                    value={profEmail}
                    onChange={(e) => setProfEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-dob"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Date of Birth
                  </label>
                  <input
                    id="staff-prof-dob"
                    type="date"
                    max={todayIst}
                    value={profDob}
                    onChange={(e) => setProfDob(e.target.value)}
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-joining"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Joining Date
                  </label>
                  <input
                    id="staff-prof-joining"
                    type="date"
                    max={todayIst}
                    value={profJoiningDate}
                    onChange={(e) => setProfJoiningDate(e.target.value)}
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-blood"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Blood Group
                  </label>
                  <select
                    id="staff-prof-blood"
                    value={profBloodGroup}
                    onChange={(e) => setProfBloodGroup(e.target.value)}
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  >
                    <option value="">Select blood group</option>
                    {BLOOD_GROUPS.filter(Boolean).map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-qual"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Qualification / Skills
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="staff-prof-qual"
                      type="text"
                      value={profQualification}
                      onChange={(e) => setProfQualification(e.target.value)}
                      placeholder="e.g., B.Sc CS, Photoshop & CorelDRAW"
                      className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-emergency"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Emergency Contact Number
                  </label>
                  <input
                    id="staff-prof-emergency"
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    value={profEmergencyContact}
                    onChange={(e) => setProfEmergencyContact(e.target.value)}
                    placeholder="Family contact number"
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="staff-prof-address"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Residential Address
                  </label>
                  <input
                    id="staff-prof-address"
                    type="text"
                    value={profAddress}
                    onChange={(e) => setProfAddress(e.target.value)}
                    placeholder="Village / Town, District"
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="staff-prof-bio"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    About / Work Notes (Optional)
                  </label>
                  <input
                    id="staff-prof-bio"
                    type="text"
                    value={profBio}
                    onChange={(e) => setProfBio(e.target.value)}
                    placeholder="Shift timing, counter specialty, etc."
                    className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                  />
                </div>
              </div>

              {/* Bank Account Details & Passbook / Cheque Attachment */}
              <div className="space-y-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/35 p-4 sm:p-5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
                    <Landmark className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div>
                    <h5 className="font-display text-sm font-bold text-slate-950">
                      Bank Account Details
                    </h5>
                    <p className="text-[11px] text-slate-600">
                      Enter your salary bank account details and attach Passbook front page or Cancelled Cheque.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label
                      htmlFor="staff-bank-holder"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Account Holder Name
                    </label>
                    <input
                      id="staff-bank-holder"
                      type="text"
                      value={profBankHolderName}
                      onChange={(e) => setProfBankHolderName(e.target.value)}
                      placeholder="Name as in bank passbook"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="staff-bank-name"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Bank Name
                    </label>
                    <input
                      id="staff-bank-name"
                      type="text"
                      value={profBankName}
                      onChange={(e) => setProfBankName(e.target.value)}
                      placeholder="e.g., Indian Bank, SBI, CUB"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="staff-bank-acc"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Account Number
                    </label>
                    <input
                      id="staff-bank-acc"
                      type="text"
                      inputMode="numeric"
                      maxLength={22}
                      value={profBankAccountNumber}
                      onChange={(e) =>
                        setProfBankAccountNumber(e.target.value.replace(/[^\d\s]/g, ''))
                      }
                      placeholder="Enter 9–20 digit A/C number"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="staff-bank-ifsc"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      IFSC Code
                    </label>
                    <input
                      id="staff-bank-ifsc"
                      type="text"
                      maxLength={11}
                      value={profBankIfscCode}
                      onChange={(e) =>
                        setProfBankIfscCode(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                        )
                      }
                      placeholder="e.g., IDIB000P045"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="staff-bank-branch"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Branch Name
                    </label>
                    <input
                      id="staff-bank-branch"
                      type="text"
                      value={profBankBranchName}
                      onChange={(e) => setProfBankBranchName(e.target.value)}
                      placeholder="e.g., Pavoorchatram Branch"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none"
                    />
                  </div>
                </div>

                <StaffDocumentUploadCard
                  label="Bank Passbook / Cancelled Cheque File"
                  helperText="Attach JPG, PNG, WebP photo or PDF (max 160 KB)"
                  dataUrl={profBankProofDataUrl}
                  fileName={profBankProofFileName}
                  busy={processingDocType === 'bank'}
                  accent="emerald"
                  onFileSelected={(file) => void handleDocumentFileSelect('bank', file)}
                  onRemove={() => {
                    setProfBankProofDataUrl('');
                    setProfBankProofFileName('');
                  }}
                  onPreview={(doc) => setPreviewDoc(doc)}
                />
              </div>

              {/* Aadhaar Card & PAN Card Details + File Attachments */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Aadhaar Card */}
                <div className="space-y-3.5 rounded-2xl border border-blue-200/80 bg-blue-50/35 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h5 className="font-display text-sm font-bold text-slate-950">
                        Aadhaar Card Details
                      </h5>
                      <p className="text-[11px] text-slate-600">
                        Enter 12-digit Aadhaar number and attach Aadhaar card copy.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="staff-aadhaar-no"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Aadhaar Card Number (12 Digits)
                    </label>
                    <input
                      id="staff-aadhaar-no"
                      type="text"
                      inputMode="numeric"
                      maxLength={14}
                      value={profAadhaarNumber}
                      onChange={(e) =>
                        setProfAadhaarNumber(e.target.value.replace(/[^\d\s-]/g, ''))
                      }
                      placeholder="XXXX XXXX XXXX"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>

                  <StaffDocumentUploadCard
                    label="Aadhaar Card File Attachment"
                    helperText="Attach Aadhaar photo (JPG/PNG/WebP) or PDF"
                    dataUrl={profAadhaarFileDataUrl}
                    fileName={profAadhaarFileName}
                    busy={processingDocType === 'aadhaar'}
                    accent="blue"
                    onFileSelected={(file) => void handleDocumentFileSelect('aadhaar', file)}
                    onRemove={() => {
                      setProfAadhaarFileDataUrl('');
                      setProfAadhaarFileName('');
                    }}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>

                {/* PAN Card */}
                <div className="space-y-3.5 rounded-2xl border border-violet-200/80 bg-violet-50/35 p-4 sm:p-5">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white">
                      <CreditCard className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div>
                      <h5 className="font-display text-sm font-bold text-slate-950">
                        PAN Card Details
                      </h5>
                      <p className="text-[11px] text-slate-600">
                        Enter 10-character PAN number and attach PAN card copy.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="staff-pan-no"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      PAN Card Number (10 Characters)
                    </label>
                    <input
                      id="staff-pan-no"
                      type="text"
                      maxLength={10}
                      value={profPanNumber}
                      onChange={(e) =>
                        setProfPanNumber(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                        )
                      }
                      placeholder="ABCDE1234F"
                      className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm uppercase text-slate-900 focus:border-violet-700 focus:outline-none"
                    />
                  </div>

                  <StaffDocumentUploadCard
                    label="PAN Card File Attachment"
                    helperText="Attach PAN card photo (JPG/PNG/WebP) or PDF"
                    dataUrl={profPanFileDataUrl}
                    fileName={profPanFileName}
                    busy={processingDocType === 'pan'}
                    accent="violet"
                    onFileSelected={(file) => void handleDocumentFileSelect('pan', file)}
                    onRemove={() => {
                      setProfPanFileDataUrl('');
                      setProfPanFileName('');
                    }}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <button
                  type="button"
                  onClick={() => setProfileEditorOpen(false)}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || processingDocType !== null}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {savingProfile ? 'Saving Profile & Documents...' : 'Save Employee Profile & KYC'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Row 1: Modern Monthly Attendance Calendar + Daily Submission / Lock & Audit Inspector */}
        <div
          id="staff-attendance-sheet"
          className="mt-8 scroll-mt-24 grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          {/* Left 8 Cols: Modern Monthly Calendar */}
          <div className="glass-apple overflow-hidden rounded-3xl shadow-sm lg:col-span-8">
            <div
              className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-indigo-600"
              aria-hidden="true"
            />
            <div className="p-5 sm:p-6">
              <MonthlyAttendanceCalendar
                mode="staff"
                yearMonth={selectedMonth}
                onChangeYearMonth={(nextMonth) => {
                  setSelectedMonth(nextMonth);
                  if (nextMonth === todayIst.slice(0, 7)) {
                    setSelectedDate(todayIst);
                  } else {
                    setSelectedDate(`${nextMonth}-01`);
                  }
                }}
                records={attendance}
                todayIst={todayIst}
                selectedDate={activeDate}
                onSelectDate={(dateStr) => {
                  setSelectedDate(dateStr);
                  setError(null);
                }}
                busyDate={submittingDate}
              />
            </div>
          </div>

          {/* Right 4 Cols: Selected Day Action, Permanent Lock & Admin Correction History */}
          <div className="glass-apple overflow-hidden rounded-3xl shadow-sm lg:col-span-4">
            <div
              className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600"
              aria-hidden="true"
            />
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-base font-extrabold text-slate-950">
                      Daily Attendance
                    </h3>
                    <p className="font-mono text-xs font-bold tabular-nums text-indigo-700">
                      {activeDate}
                      {activeDate === todayIst ? ' · Today' : ''}
                    </p>
                  </div>
                </div>

                {activeDate !== todayIst && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(todayIst);
                      setSelectedMonth(todayIst.slice(0, 7));
                    }}
                    className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 text-[11px] font-bold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                  >
                    Jump to Today
                  </button>
                )}
              </div>

              {selectedDateRecord ? (
                <div className="mt-4 space-y-3.5">
                  <div
                    className={`rounded-2xl border p-4 text-xs ${getStatusBoxSurfaceClasses(
                      selectedDateRecord.status
                    )}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-extrabold ${getStatusBadgeClasses(
                          selectedDateRecord.status
                        )}`}
                      >
                        {selectedDateRecord.status === 'Present' ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : selectedDateRecord.status === 'Absent' ? (
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : null}
                        <span>{selectedDateRecord.status.toUpperCase()}</span>
                      </span>
                      <span className="font-semibold">
                        {selectedDateRecord.markedBy === 'admin'
                          ? 'Updated by Admin'
                          : 'Submitted by Staff'}
                      </span>
                    </div>

                    {(selectedDateRecord.checkInTime || selectedDateRecord.checkOutTime) && (
                      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-current/15 pt-2.5">
                        <div>
                          <span className="block text-[10px] font-semibold opacity-75">
                            Check-In
                          </span>
                          <span className="font-mono font-bold tabular-nums">
                            {selectedDateRecord.checkInTime || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] font-semibold opacity-75">
                            Check-Out
                          </span>
                          <span className="font-mono font-bold tabular-nums">
                            {selectedDateRecord.checkOutTime || '—'}
                          </span>
                        </div>
                      </div>
                    )}

                    {selectedDateRecord.notes && (
                      <p className="mt-2.5 border-t border-current/15 pt-2 text-[11px] font-medium">
                        Note: {selectedDateRecord.notes}
                      </p>
                    )}
                  </div>

                  {/* Permanent Staff Lock Banner */}
                  <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/95 px-3.5 py-3 text-xs text-amber-950">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                    <div>
                      <p className="font-bold text-amber-950">
                        Attendance Locked for {activeDate}
                      </p>
                      <p className="mt-0.5 text-[11px] text-amber-900">
                        Staff can submit attendance only once per day. Contact Admin if any correction is required.
                      </p>
                    </div>
                  </div>

                  {/* Admin Correction Audit History */}
                  {selectedDateRecord.auditHistory &&
                    selectedDateRecord.auditHistory.length > 0 && (
                      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-3.5">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950">
                          <History className="h-3.5 w-3.5 text-indigo-700" aria-hidden="true" />
                          <span>
                            Admin Correction History ({selectedDateRecord.auditHistory.length})
                          </span>
                        </div>
                        <div className="mt-2.5 space-y-2">
                          {selectedDateRecord.auditHistory
                            .slice()
                            .reverse()
                            .map((entry, idx) => (
                              <div
                                key={`${entry.correctedAt}-${idx}`}
                                className="rounded-xl border border-indigo-200/80 bg-white px-3 py-2 text-[11px]"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-1 font-bold text-slate-900">
                                  <span>
                                    {entry.previousStatus} →{' '}
                                    <span className="text-indigo-700">{entry.newStatus}</span>
                                  </span>
                                  <span className="font-mono text-[10px] font-semibold text-slate-500">
                                    {formatAuditTimestamp(entry.correctedAt)}
                                  </span>
                                </div>
                                <p className="mt-0.5 text-slate-600">
                                  By <strong className="text-slate-800">{entry.correctedBy}</strong>
                                  {entry.reason ? ` · ${entry.reason}` : ''}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                </div>
              ) : activeDate > todayIst ? (
                <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  <p className="font-bold text-slate-900">Upcoming Date ({activeDate})</p>
                  <p className="mt-1">
                    Attendance cannot be marked for future dates. Select today ({todayIst}) or an unmarked date to submit.
                  </p>
                </div>
              ) : (
                <div className="mt-4 space-y-3.5">
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 text-xs text-slate-700">
                    <p className="font-bold text-slate-900">
                      Not Marked for <span className="font-mono tabular-nums">{activeDate}</span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Choose <strong>Present</strong> or <strong>Absent</strong> once. After submission, this date is permanently locked.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="staff-duty-notes"
                      className="block text-[11px] font-bold text-slate-700"
                    >
                      Shift / Leave Note (Optional)
                    </label>
                    <input
                      id="staff-duty-notes"
                      type="text"
                      value={dutyNotes}
                      onChange={(e) => setDutyNotes(e.target.value)}
                      placeholder="e.g., Morning shift or leave reason"
                      className="mt-1 block min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={submittingDate === activeDate}
                      onClick={() => void handleMarkDateStatus(activeDate, 'Present')}
                      className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mark Present</span>
                    </button>

                    <button
                      type="button"
                      disabled={submittingDate === activeDate}
                      onClick={() => void handleMarkDateStatus(activeDate, 'Absent')}
                      className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-rose-700 disabled:opacity-60 whitespace-nowrap"
                    >
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Mark Absent</span>
                    </button>
                  </div>

                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>One-time submission per date. Only Admin can edit later.</span>
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Monthly Recorded Attendance Log + My Salary & Pay Slips */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Monthly Recorded Attendance Log */}
          <div className="glass-apple overflow-hidden rounded-3xl shadow-sm lg:col-span-6">
            <div
              className="h-1.5 w-full bg-gradient-to-r from-teal-500 via-cyan-500 to-blue-600"
              aria-hidden="true"
            />
            <div className="p-5 sm:p-6">
              <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      {formatMonthLabel(selectedMonth)} Attendance Log
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Saved permanently in Firestore with lock &amp; Admin audit trail.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold tabular-nums text-slate-600">
                  {monthAttendance.length} records
                </span>
              </div>

              {monthAttendance.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                  <CalendarDays className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-800">
                    No attendance recorded in {formatMonthLabel(selectedMonth)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Click any date on the calendar above to mark Present or Absent.
                  </p>
                </div>
              ) : (
                <div className="mt-4 max-h-[340px] overflow-y-auto pr-1">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-2 font-semibold">Date</th>
                        <th className="py-2 px-2 font-semibold">Status</th>
                        <th className="py-2 px-2 font-semibold">In / Out</th>
                        <th className="py-2 pl-2 font-semibold">Source / Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {monthAttendance.map((rec) => {
                        const auditCount = rec.auditHistory?.length ?? 0;
                        return (
                          <tr
                            key={rec.id}
                            onClick={() => setSelectedDate(rec.date)}
                            className={`cursor-pointer hover:bg-indigo-50/50 ${
                              rec.date === activeDate ? 'bg-indigo-50/70' : ''
                            }`}
                          >
                            <td className="py-2.5 pr-2 font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                              {rec.date}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${getStatusBadgeClasses(
                                  rec.status
                                )}`}
                              >
                                {rec.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {rec.checkInTime || '—'} / {rec.checkOutTime || '—'}
                            </td>
                            <td className="py-2.5 pl-2 text-slate-600">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span>
                                  {rec.notes ||
                                    (rec.markedBy === 'admin' ? 'Admin entry' : 'Staff submitted')}
                                </span>
                                {auditCount > 0 && (
                                  <span className="inline-flex items-center gap-0.5 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 whitespace-nowrap">
                                    <History className="h-2.5 w-2.5" aria-hidden="true" />
                                    {auditCount} edit{auditCount > 1 ? 's' : ''}
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Right: Salary & Downloadable Pay Slips */}
          <div
            id="staff-payslips"
            className="glass-apple scroll-mt-24 overflow-hidden rounded-3xl shadow-sm lg:col-span-6"
          >
            <div
              className="h-1.5 w-full bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500"
              aria-hidden="true"
            />
            <div className="p-5 sm:p-6">
              <div className="flex items-center justify-between border-b border-slate-200/80 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-4.5 w-4.5 text-blue-700" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      My Salary &amp; Pay Slips
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Download monthly pay slips issued by Admin.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-semibold tabular-nums text-slate-500">
                  {payslips.length} {payslips.length === 1 ? 'slip' : 'slips'}
                </span>
              </div>

              {loading ? (
                <div className="mt-4 space-y-3">
                  <div className="h-24 rounded-xl bg-slate-100" />
                  <div className="h-24 rounded-xl bg-slate-100" />
                </div>
              ) : payslips.length === 0 ? (
                <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                  <Briefcase
                    className="mx-auto h-7 w-7 text-slate-400"
                    aria-hidden="true"
                  />
                  <p className="mt-2.5 text-sm font-semibold text-slate-800">
                    No salary pay slips issued yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Once Admin enters your salary in the Admin Portal, your printable pay
                    slip will appear right here for download.
                  </p>
                </div>
              ) : (
                <div className="mt-4 max-h-[340px] space-y-3.5 overflow-y-auto pr-1">
                  {payslips.map((slip) => (
                    <div
                      key={slip.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/60 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-blue-700">
                            {formatMonthLabel(slip.month)} · #{slip.payslipNo}
                          </p>
                          <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-950">
                            ₹{formatInr(slip.netSalary)}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-bold ${
                            slip.paymentStatus === 'Paid'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {slip.paymentStatus} · {slip.paymentDate}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-600">
                        <div>
                          <span className="block text-slate-400">Basic + Bonus</span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            ₹{formatInr(slip.basicSalary + slip.bonusAllowance)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">Deductions</span>
                          <span className="font-semibold tabular-nums text-rose-700">
                            - ₹{formatInr(slip.deductions)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-slate-400">Worked Days</span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {slip.workedDays} / {slip.totalWorkingDays}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3.5 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewPayslip(slip)}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                        >
                          <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>View &amp; Print</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadPrintablePayslipHtml(slip)}
                          className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Download Pay Slip</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <PayslipPrintModal
        payslip={previewPayslip}
        onClose={() => setPreviewPayslip(null)}
      />

      <StaffDocumentPreviewModal
        doc={previewDoc}
        onClose={() => setPreviewDoc(null)}
      />
    </section>
  );
}
