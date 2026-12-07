import {
  AlertCircle,
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Droplets,
  FileText,
  GraduationCap,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  Save,
  Trash2,
  UserCircle2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  formatDayBoxParts,
  getAttendanceCycleRange,
  getCycleMonthForDate,
  isDateInAttendanceCycle,
} from '../utils/attendanceCycle';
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
  staffMarkCheckOut,
  type AttendanceStatus,
  type StaffAttendanceRecord,
  type StaffEmployeeProfile,
  type StaffPayslipRecord,
} from '../utils/shopWorkspaceApi';
import { PayslipPrintModal } from './PayslipPrintModal';
import { AnimatedCounter } from './MotionPrimitives';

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

interface MonthBoxDay {
  dateStr: string;
  dayNum: string;
  monthShort: string;
  weekdayLabel: string;
}

function buildCycleBoxDays(cycleMonth: string): MonthBoxDay[] {
  const { days } = getAttendanceCycleRange(cycleMonth);
  return days.map((dateStr) => {
    const parts = formatDayBoxParts(dateStr);
    return {
      dateStr,
      dayNum: parts.dayNum,
      monthShort: parts.monthShort,
      weekdayLabel: parts.weekdayShort,
    };
  });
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

export function StaffAttendancePayslipSection() {
  const { isStaff, shopBearerToken, shopAdminUsername, shopStaffFullName } =
    useShopAuth();

  const [todayIst, setTodayIst] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [selectedMonth, setSelectedMonth] = useState(() =>
    getCycleMonthForDate(new Date().toISOString().slice(0, 10))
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
        data.staffProfile.profileUpdatedAt || data.staffProfile.photoDataUrl
      );
      const effectiveProfile =
        !serverProfileHasData && vaultProfile?.profileUpdatedAt
          ? { ...data.staffProfile, ...vaultProfile }
          : {
              ...data.staffProfile,
              photoDataUrl:
                data.staffProfile.photoDataUrl || vaultProfile?.photoDataUrl || '',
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
        setSelectedMonth((prev) => prev || getCycleMonthForDate(data.todayIst));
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

  const cycleRange = useMemo(
    () => getAttendanceCycleRange(selectedMonth),
    [selectedMonth]
  );

  const monthBoxDays = useMemo(
    () => buildCycleBoxDays(selectedMonth),
    [selectedMonth]
  );

  const monthAttendance = useMemo(
    () => attendance.filter((rec) => isDateInAttendanceCycle(rec.date, selectedMonth)),
    [attendance, selectedMonth]
  );

  const monthStats = useMemo(() => {
    let present = 0;
    let halfDay = 0;
    let absent = 0;
    let leave = 0;
    for (const rec of monthAttendance) {
      if (rec.status === 'Present') present += 1;
      else if (rec.status === 'Half Day') halfDay += 1;
      else if (rec.status === 'Absent') absent += 1;
      else leave += 1;
    }
    const effectivePresent = present + halfDay * 0.5;
    const total = monthAttendance.length;
    const rate = total > 0 ? Math.round((effectivePresent / total) * 100) : 0;
    return {
      present,
      halfDay,
      absent,
      leave,
      total,
      rate,
    };
  }, [monthAttendance]);

  if (!isStaff || !shopBearerToken) return null;

  const handleMarkDateStatus = async (
    targetDate: string,
    statusToMark: AttendanceStatus
  ) => {
    if (!targetDate) return;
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
          ? `Marked ABSENT for ${record.date}. Synced to Admin Portal.`
          : `Marked ${record.status.toUpperCase()} for ${record.date}${
              record.checkInTime ? ` (${record.checkInTime})` : ''
            }. Synced to Admin Portal.`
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

  const handleCycleDayBox = (
    targetDate: string,
    currentRec?: StaffAttendanceRecord
  ) => {
    if (targetDate > todayIst || currentRec?.markedBy === 'admin') return;
    const nextStatus: AttendanceStatus = !currentRec
      ? 'Present'
      : currentRec.status === 'Present'
        ? 'Absent'
        : currentRec.status === 'Absent'
          ? 'Half Day'
          : 'Present';
    void handleMarkDateStatus(targetDate, nextStatus);
  };

  const handleCheckOut = async () => {
    setSubmittingDate(todayIst);
    setError(null);
    setFeedback(null);
    try {
      const record = await staffMarkCheckOut(shopBearerToken, {
        notes: dutyNotes.trim(),
      });
      setAttendance((prev) =>
        prev.map((item) => (item.id === record.id ? record : item))
      );
      const vault = loadPermanentVault();
      saveVaultSectionPatch({
        attendance: mergeByIdPreserveAll([record], vault.attendance),
      });
      setFeedback(`Check-Out saved at ${record.checkOutTime} (${record.date}).`);
      setDutyNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not mark check-out.');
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

  const handleSaveProfileSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!shopBearerToken) return;
    if (profFullName.trim().length < 2) {
      setError('Please enter your Full Name (at least 2 letters).');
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
      setFeedback('Employee profile & photo saved! Admin can now view your profile in Admin Portal.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save employee profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const displayName =
    staffProfile?.fullName || shopStaffFullName || shopAdminUsername || 'Staff';
  const lockedByAdmin = selectedDateRecord?.markedBy === 'admin';
  const canCheckOutToday =
    activeDate === todayIst &&
    selectedDateRecord &&
    (selectedDateRecord.status === 'Present' ||
      selectedDateRecord.status === 'Half Day');
  const hasSavedProfile = Boolean(
    staffProfile?.photoDataUrl ||
      staffProfile?.profileUpdatedAt ||
      staffProfile?.email ||
      staffProfile?.address ||
      staffProfile?.joiningDate
  );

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
        className={`relative mx-auto w-full max-w-[1920px] px-4 sm:px-6 lg:px-10 xl:px-12 2xl:px-16 ${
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
              {displayName} — Attendance, Pay Slips &amp; Services
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Attendance month cycle:{' '}
              <strong className="font-semibold text-blue-800">{cycleRange.rangeLabel}</strong>{' '}
              (20th to 20th · {cycleRange.totalDays} days). Click any date box below to mark{' '}
              <strong className="text-emerald-700">Present</strong> or{' '}
              <strong className="text-rose-700">Absent</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label
              htmlFor="staff-month-filter"
              className="text-xs font-bold text-slate-600"
            >
              Cycle Month
            </label>
            <input
              id="staff-month-filter"
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[40px] rounded-xl border border-slate-200 bg-white/90 px-3 py-1.5 text-xs font-bold tabular-nums text-slate-900 shadow-2xs focus:border-violet-600 focus:outline-none focus:ring-2 focus:ring-violet-100"
            />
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

        {/* Staff Quick Workspace Bar: Attendance + Pay Slips + Services */}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <a
            href="#staff-attendance-sheet"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-1.5 text-xs font-bold text-emerald-900 transition-colors hover:bg-emerald-600 hover:text-white whitespace-nowrap"
          >
            <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Attendance ({cycleRange.shortRangeLabel})</span>
          </a>
          <a
            href="#staff-payslips"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/90 px-3.5 py-1.5 text-xs font-bold text-blue-900 transition-colors hover:bg-blue-600 hover:text-white whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Pay Slips ({payslips.length})</span>
          </a>
          <a
            href="#services"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50/90 px-3.5 py-1.5 text-xs font-bold text-violet-900 transition-colors hover:bg-violet-600 hover:text-white whitespace-nowrap"
          >
            <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Shop Services</span>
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
                    {hasSavedProfile ? 'Edit Employee Profile & Photo' : 'Create Employee Profile & Photo'}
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
                  disabled={savingProfile}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{savingProfile ? 'Saving Profile...' : 'Save Employee Profile'}</span>
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Row 1: Today Quick Attendance Box + Salary Pay Slips */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Today's Quick Box Card */}
          <div className="glass-apple overflow-hidden rounded-3xl shadow-sm lg:col-span-6">
            <div
              className="h-1.5 w-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500"
              aria-hidden="true"
            />
            <div className="p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  Selected Day Box · {activeDate}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                <input
                  aria-label="Attendance date"
                  type="date"
                  max={todayIst}
                  value={activeDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedDate(val);
                    if (val) setSelectedMonth(getCycleMonthForDate(val));
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                />
                {activeDate !== todayIst && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(todayIst);
                      setSelectedMonth(getCycleMonthForDate(todayIst));
                    }}
                    className="min-h-[36px] rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                  >
                    Today
                  </button>
                )}
              </div>
            </div>

            {selectedDateRecord ? (
              <div
                className={`mt-4 rounded-xl border p-4 text-xs ${getStatusBoxSurfaceClasses(
                  selectedDateRecord.status
                )}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-bold ${getStatusBadgeClasses(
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
                    <span className="font-mono font-bold tabular-nums">
                      {selectedDateRecord.date}
                    </span>
                  </div>
                  <span className="font-semibold">
                    {selectedDateRecord.markedBy === 'admin'
                      ? 'Finalized by Admin'
                      : 'Saved by Staff'}
                  </span>
                </div>

                {(selectedDateRecord.status === 'Present' ||
                  selectedDateRecord.status === 'Half Day') && (
                  <div className="mt-3 grid grid-cols-2 gap-3 border-t border-current/15 pt-2.5">
                    <div>
                      <span className="block text-[11px] opacity-75">Check-In</span>
                      <span className="font-mono font-bold tabular-nums">
                        {selectedDateRecord.checkInTime || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] opacity-75">Check-Out</span>
                      <span className="font-mono font-bold tabular-nums">
                        {selectedDateRecord.checkOutTime || 'Not checked out'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-3.5 text-xs text-slate-600">
                No entry marked yet for{' '}
                <strong className="font-mono tabular-nums text-slate-900">
                  {activeDate}
                </strong>
                . Click the <strong className="text-emerald-700">Present</strong> or{' '}
                <strong className="text-rose-700">Absent</strong> box below.
              </div>
            )}

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="staff-duty-notes"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Shift / Leave Note (Optional)
                </label>
                <input
                  id="staff-duty-notes"
                  type="text"
                  disabled={lockedByAdmin}
                  value={dutyNotes}
                  onChange={(e) => setDutyNotes(e.target.value)}
                  placeholder="e.g., Morning counter shift OR Leave reason"
                  className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
                />
              </div>

              {lockedByAdmin ? (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                  Attendance for {activeDate} was finalized by Admin and cannot be
                  changed here.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    disabled={submittingDate === activeDate}
                    onClick={() => void handleMarkDateStatus(activeDate, 'Present')}
                    className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-bold transition-all disabled:opacity-60 whitespace-nowrap ${
                      selectedDateRecord?.status === 'Present'
                        ? 'border-emerald-700 bg-emerald-600 text-white shadow-sm'
                        : 'border-emerald-500 bg-emerald-50 text-emerald-900 hover:bg-emerald-600 hover:text-white'
                    }`}
                  >
                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Present</span>
                  </button>

                  <button
                    type="button"
                    disabled={submittingDate === activeDate}
                    onClick={() => void handleMarkDateStatus(activeDate, 'Absent')}
                    className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-bold transition-all disabled:opacity-60 whitespace-nowrap ${
                      selectedDateRecord?.status === 'Absent'
                        ? 'border-rose-700 bg-rose-600 text-white shadow-sm'
                        : 'border-rose-500 bg-rose-50 text-rose-900 hover:bg-rose-600 hover:text-white'
                    }`}
                  >
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Absent</span>
                  </button>

                  <button
                    type="button"
                    disabled={submittingDate === activeDate}
                    onClick={() => void handleMarkDateStatus(activeDate, 'Half Day')}
                    className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs sm:text-sm font-bold transition-all disabled:opacity-60 whitespace-nowrap ${
                      selectedDateRecord?.status === 'Half Day'
                        ? 'border-amber-600 bg-amber-500 text-white shadow-sm'
                        : 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-500 hover:text-white'
                    }`}
                  >
                    <span>Half Day</span>
                  </button>
                </div>
              )}

              {canCheckOutToday && (
                <button
                  type="button"
                  disabled={submittingDate === todayIst}
                  onClick={() => void handleCheckOut()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {selectedDateRecord.checkOutTime
                      ? `Update Check-Out (${selectedDateRecord.checkOutTime})`
                      : 'Mark End-of-Shift Check-Out'}
                  </span>
                </button>
              )}
            </div>
            </div>
          </div>

          {/* Right: Salary & Downloadable Pay Slips */}
          <div id="staff-payslips" className="glass-apple scroll-mt-24 overflow-hidden rounded-3xl shadow-sm lg:col-span-6">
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
              <div className="mt-4 max-h-[320px] space-y-3.5 overflow-y-auto pr-1">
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

        {/* Row 2: Full-Width Box-by-Box Monthly Attendance Sheet (20th Prev Month to 20th Current Month) */}
        <div id="staff-attendance-sheet" className="glass-apple mt-8 scroll-mt-24 overflow-hidden rounded-3xl shadow-sm">
          <div
            className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-violet-600 via-pink-500 to-orange-500"
            aria-hidden="true"
          />
          <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4">
            <div className="flex items-center gap-2.5">
              <CalendarDays className="h-5 w-5 text-blue-700" aria-hidden="true" />
              <div>
                <h3 className="font-display text-lg font-bold text-slate-950">
                  Attendance Box Sheet · {formatMonthLabel(selectedMonth)}
                </h3>
                <p className="text-xs text-slate-600">
                  Cycle: <strong className="text-blue-800">{cycleRange.rangeLabel}</strong>{' '}
                  (20th to 20th). Click <strong>P</strong> (Green = Present),{' '}
                  <strong>A</strong> (Red = Absent), or <strong>H</strong> (Half Day) inside any day box.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-bold tabular-nums">
              <span className="text-emerald-700">{monthStats.present} Present</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-rose-700">{monthStats.absent} Absent</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-amber-700">{monthStats.halfDay} Half</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-blue-800">{monthStats.rate}% Rate</span>
            </div>
          </div>

          {/* 4 Box Summary Tiles */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 to-white p-3.5 shadow-2xs">
              <p className="text-[11px] font-semibold text-emerald-900">
                Present Boxes (Green)
              </p>
              <p className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-emerald-700">
                <AnimatedCounter value={monthStats.present} />
              </p>
            </div>
            <div className="rounded-2xl border border-rose-200/90 bg-gradient-to-br from-rose-50/90 to-white p-3.5 shadow-2xs">
              <p className="text-[11px] font-semibold text-rose-900">
                Absent Boxes (Red)
              </p>
              <p className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-rose-700">
                <AnimatedCounter value={monthStats.absent} />
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-white p-3.5 shadow-2xs">
              <p className="text-[11px] font-semibold text-amber-900">
                Half Day Boxes (Amber)
              </p>
              <p className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-amber-700">
                <AnimatedCounter value={monthStats.halfDay} />
              </p>
            </div>
            <div className="rounded-2xl border border-purple-200/90 bg-gradient-to-br from-purple-50/90 to-white p-3.5 shadow-2xs">
              <p className="text-[11px] font-semibold text-purple-900">Leave Days</p>
              <p className="mt-0.5 font-display text-2xl font-extrabold tabular-nums text-purple-700">
                <AnimatedCounter value={monthStats.leave} />
              </p>
            </div>
          </div>

          {/* Box-by-Box Day Grid */}
          <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7">
            {monthBoxDays.map((day) => {
              const rec = attendanceByDate.get(day.dateStr);
              const isFuture = day.dateStr > todayIst;
              const isToday = day.dateStr === todayIst;
              const isSelected = day.dateStr === activeDate;
              const isAdminLocked = rec?.markedBy === 'admin';
              const isBusy = submittingDate === day.dateStr;

              const boxStyle = rec
                ? getStatusBoxSurfaceClasses(rec.status)
                : isFuture
                  ? 'border-slate-200/70 bg-slate-50/70 text-slate-400'
                  : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300';

              return (
                <div
                  key={day.dateStr}
                  className={`flex flex-col justify-between rounded-xl border-2 p-2.5 transition-all ${boxStyle} ${
                    isSelected ? 'ring-2 ring-blue-600 ring-offset-1' : ''
                  }`}
                >
                  {/* Clickable Top Day Header (cycles Present <-> Absent) */}
                  <button
                    type="button"
                    disabled={isFuture || isAdminLocked || isBusy}
                    onClick={() => handleCycleDayBox(day.dateStr, rec)}
                    title={
                      isFuture
                        ? 'Future date'
                        : isAdminLocked
                          ? 'Locked by Admin'
                          : `Click to toggle Present / Absent for ${day.dateStr}`
                    }
                    className="flex w-full items-center justify-between gap-1 text-left disabled:cursor-default"
                  >
                    <span className="font-mono text-xs font-bold tabular-nums">
                      {day.dayNum} {day.monthShort} · {day.weekdayLabel}
                    </span>
                    {isAdminLocked ? (
                      <Lock className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />
                    ) : isToday ? (
                      <span className="text-[10px] font-bold text-blue-700">Today</span>
                    ) : null}
                  </button>

                  {/* Status Readout */}
                  <div className="my-2 min-h-[20px]">
                    {rec ? (
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-bold ${getStatusBadgeClasses(
                            rec.status
                          )}`}
                        >
                          {rec.status}
                        </span>
                        {rec.checkInTime && (
                          <span className="font-mono text-[10px] font-semibold tabular-nums opacity-75">
                            {rec.checkInTime.replace(' AM', 'a').replace(' PM', 'p')}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[11px] font-medium opacity-65">
                        {isFuture ? 'Upcoming' : 'Not marked'}
                      </span>
                    )}
                  </div>

                  {/* Direct Clickable P / A / H Boxes inside each Day Box */}
                  {!isFuture && !isAdminLocked && (
                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleMarkDateStatus(day.dateStr, 'Present')}
                        aria-label={`Mark ${day.dateStr} Present`}
                        className={`min-h-[30px] rounded-md border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                          rec?.status === 'Present'
                            ? 'border-emerald-700 bg-emerald-600 text-white'
                            : 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-600 hover:text-white'
                        }`}
                      >
                        P
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleMarkDateStatus(day.dateStr, 'Absent')}
                        aria-label={`Mark ${day.dateStr} Absent`}
                        className={`min-h-[30px] rounded-md border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                          rec?.status === 'Absent'
                            ? 'border-rose-700 bg-rose-600 text-white'
                            : 'border-rose-300 bg-white text-rose-800 hover:bg-rose-600 hover:text-white'
                        }`}
                      >
                        A
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleMarkDateStatus(day.dateStr, 'Half Day')}
                        aria-label={`Mark ${day.dateStr} Half Day`}
                        className={`min-h-[30px] rounded-md border text-[11px] font-bold transition-colors disabled:opacity-50 ${
                          rec?.status === 'Half Day'
                            ? 'border-amber-600 bg-amber-500 text-white'
                            : 'border-amber-300 bg-white text-amber-800 hover:bg-amber-500 hover:text-white'
                        }`}
                      >
                        H
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Recorded Attendance Log Table */}
          {monthAttendance.length > 0 && (
            <div className="mt-6 overflow-x-auto border-t border-slate-200 pt-4">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-2 font-semibold">Date</th>
                    <th className="py-2 px-2 font-semibold">Status</th>
                    <th className="py-2 px-2 font-semibold">In / Out</th>
                    <th className="py-2 pl-2 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthAttendance.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 pr-2 font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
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
                        {rec.notes || (rec.markedBy === 'admin' ? 'Admin entry' : '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </div>
      </div>

      <PayslipPrintModal
        payslip={previewPayslip}
        onClose={() => setPreviewPayslip(null)}
      />
    </section>
  );
}
