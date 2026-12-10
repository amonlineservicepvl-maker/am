import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { AnimatedCounter } from './MotionPrimitives';
import {
  addYearsToIsoDate,
  createNalavariyamRecordInFirestore,
  deleteNalavariyamRecordInFirestore,
  formatIsoDateDisplay,
  getRenewalBadgeInfo,
  getTodayIsoDate,
  isSchoolScholarshipRecord,
  NALAVARIYAM_BOARDS,
  NALAVARIYAM_SERVICES,
  NALAVARIYAM_STATUSES,
  normalizeMobileDigits,
  subscribeToNalavariyamRecords,
  updateNalavariyamRecordInFirestore,
  type NalavariyamRecord,
  type NalavariyamStatus,
} from '../utils/nalavariyamRecords';
import {
  loadPermanentVault,
  mergeByIdPreserveAll,
  saveVaultSectionPatch,
} from '../utils/permanentVault';
import {
  deleteNalavariyamOnServer,
  fetchShopWorkspace,
  restoreWorkspaceSnapshotOnServer,
  saveNalavariyamOnServer,
} from '../utils/shopWorkspaceApi';

type RecordFilter = 'all' | 'scholarship' | 'pending' | 'success' | 'renewal';

function formatTimestamp(): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
}

function getStatusTextClass(status: NalavariyamStatus): string {
  switch (status) {
    case 'Success':
    case 'Approved / Active':
      return 'text-emerald-700';
    case 'Pending':
      return 'text-amber-700';
    case 'Renewal Due':
      return 'text-orange-700';
    case 'Rejected / Hold':
      return 'text-red-700';
    case 'Under Verification':
      return 'text-indigo-700';
    default:
      return 'text-blue-700';
  }
}

export function NalavariyamTrackerSection() {
  const { isAdmin, isFirebaseShopOwner, shopBearerToken } = useShopAuth();
  const [records, setRecords] = useState<NalavariyamRecord[]>([]);
  const [filter, setFilter] = useState<RecordFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const reconciledCloudRef = useRef(false);

  useEffect(() => {
    if (isFirebaseShopOwner) {
      let latestCloud: NalavariyamRecord[] = [];
      let cloudLoaded = false;

      const tryReconcile = async () => {
        if (reconciledCloudRef.current || !cloudLoaded) return;
        reconciledCloudRef.current = true;
        const vault = loadPermanentVault();
        let serverRecords: NalavariyamRecord[] = [];
        if (shopBearerToken) {
          try {
            const ws = await fetchShopWorkspace(shopBearerToken);
            serverRecords = ws.nalavariyam;
          } catch {
            // Ignore offline server error
          }
        }
        const cloudSet = new Set(latestCloud.map((r) => r.id));
        const localAndServer = mergeByIdPreserveAll(serverRecords, vault.nalavariyam);
        const missingInCloud = localAndServer.filter((r) => !cloudSet.has(r.id));
        if (missingInCloud.length > 0) {
          await Promise.allSettled(
            missingInCloud.map((rec) =>
              createNalavariyamRecordInFirestore(rec, { skipIfExists: true })
            )
          );
        }
        if (shopBearerToken && latestCloud.length > 0) {
          await restoreWorkspaceSnapshotOnServer(shopBearerToken, {
            nalavariyam: latestCloud,
          }).catch(() => {});
        }
      };

      const unsubscribe = subscribeToNalavariyamRecords((nextRecords) => {
        latestCloud = nextRecords;
        cloudLoaded = true;
        setRecords(nextRecords);
        saveVaultSectionPatch({ nalavariyam: nextRecords });
        void tryReconcile();
      });
      return () => unsubscribe();
    }

    if (shopBearerToken) {
      let active = true;
      const vault = loadPermanentVault();
      if (vault.nalavariyam.length > 0) {
        setRecords(vault.nalavariyam);
      }
      fetchShopWorkspace(shopBearerToken)
        .then((ws) => {
          if (!active) return;
          const serverIds = new Set(ws.nalavariyam.map((r) => r.id));
          const missingOnServer = vault.nalavariyam.filter((r) => !serverIds.has(r.id));
          if (missingOnServer.length > 0) {
            void restoreWorkspaceSnapshotOnServer(shopBearerToken, {
              nalavariyam: missingOnServer,
            }).catch(() => {});
          }
          const merged = mergeByIdPreserveAll(ws.nalavariyam, vault.nalavariyam);
          setRecords(merged);
          saveVaultSectionPatch({ nalavariyam: merged });
        })
        .catch(() => {
          if (active && vault.nalavariyam.length > 0) {
            setRecords(vault.nalavariyam);
          }
        });
      return () => {
        active = false;
      };
    }

    const vault = loadPermanentVault();
    if (vault.nalavariyam.length > 0) {
      setRecords(vault.nalavariyam);
    }
    return undefined;
  }, [isFirebaseShopOwner, shopBearerToken]);

  // Add entry form state
  const [customerName, setCustomerName] = useState('');
  const [mobileNo, setMobileNo] = useState('');
  const [boardType, setBoardType] = useState(NALAVARIYAM_BOARDS[0]);
  const [serviceType, setServiceType] = useState(NALAVARIYAM_SERVICES[0]);
  const [applicationNo, setApplicationNo] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [appliedDate, setAppliedDate] = useState(getTodayIsoDate);
  const [renewalDate, setRenewalDate] = useState(() =>
    addYearsToIsoDate(getTodayIsoDate(), 5)
  );
  const [status, setStatus] = useState<NalavariyamStatus>('Pending');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Inline row edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Omit<
    NalavariyamRecord,
    'updatedAt' | 'createdAtMillis'
  > | null>(null);

  const handleAddRecord = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    if (!isFirebaseShopOwner) {
      setFormError(
        'Connect Firebase Cloud Database (click Connect Firebase Cloud in the top banner) before saving Nalavariyam records.'
      );
      return;
    }
    const cleanName = customerName.trim();
    const cleanPhone = normalizeMobileDigits(mobileNo);

    if (cleanName.length < 2) {
      setFormError('Please enter customer name (at least 2 characters).');
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanPhone)) {
      setFormError('Please enter a valid 10-digit customer mobile number.');
      return;
    }

    const newRecord: Omit<NalavariyamRecord, 'createdAtMillis'> = {
      id: `nal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      customerName: cleanName,
      mobileNo: cleanPhone,
      boardType,
      serviceType,
      applicationNo: applicationNo.trim(),
      registrationNo: registrationNo.trim(),
      appliedDate,
      renewalDate,
      status,
      notes: notes.trim(),
      updatedAt: formatTimestamp(),
    };

    setSaving(true);
    try {
      const withTs: NalavariyamRecord = { ...newRecord, createdAtMillis: Date.now() };
      // Confirm permanent Firebase Firestore save BEFORE updating state or showing success
      await createNalavariyamRecordInFirestore(withTs);
      if (shopBearerToken) {
        await saveNalavariyamOnServer(shopBearerToken, withTs).catch(() => {});
      }
      const nextList = mergeByIdPreserveAll([withTs], records);
      saveVaultSectionPatch({ nalavariyam: nextList });
      setRecords(nextList);
      setFormError(null);
      setFormSuccess(`Saved Nalavariyam entry for "${cleanName}" permanently to Firebase Cloud.`);
      setCustomerName('');
      setMobileNo('');
      setApplicationNo('');
      setRegistrationNo('');
      setNotes('');
      setAppliedDate(getTodayIsoDate());
      setRenewalDate(addYearsToIsoDate(getTodayIsoDate(), 5));
      setStatus('Pending');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save Nalavariyam customer record to Firebase Cloud.'
      );
    } finally {
      setSaving(false);
    }
  };

  const startEditingRow = (rec: NalavariyamRecord) => {
    setEditingId(rec.id);
    setEditDraft({
      id: rec.id,
      customerName: rec.customerName,
      mobileNo: rec.mobileNo,
      boardType: rec.boardType,
      serviceType: rec.serviceType,
      applicationNo: rec.applicationNo,
      registrationNo: rec.registrationNo,
      appliedDate: rec.appliedDate,
      renewalDate: rec.renewalDate,
      status: rec.status,
      notes: rec.notes,
    });
  };

  const saveRowEdit = async () => {
    if (!editDraft) return;
    setFormError(null);
    setFormSuccess(null);
    if (!isFirebaseShopOwner) {
      setFormError(
        'Connect Firebase Cloud Database (click Connect Firebase Cloud in the top banner) before updating Nalavariyam records.'
      );
      return;
    }
    const cleanPhone = normalizeMobileDigits(editDraft.mobileNo);
    if (editDraft.customerName.trim().length < 2) {
      setFormError('Customer name must be at least 2 characters.');
      return;
    }
    if (!/^[0-9]{10,15}$/.test(cleanPhone)) {
      setFormError('Mobile number must be 10 digits.');
      return;
    }

    const existing = records.find((r) => r.id === editDraft.id);
    const updatedRecord: NalavariyamRecord = {
      ...editDraft,
      customerName: editDraft.customerName.trim(),
      mobileNo: cleanPhone,
      updatedAt: formatTimestamp(),
      createdAtMillis: existing?.createdAtMillis,
    };

    try {
      await updateNalavariyamRecordInFirestore(updatedRecord);
      if (shopBearerToken) {
        await saveNalavariyamOnServer(shopBearerToken, updatedRecord).catch(() => {});
      }
      const nextList = records.map((row) =>
        row.id === updatedRecord.id ? updatedRecord : row
      );
      saveVaultSectionPatch({ nalavariyam: nextList });
      setRecords(nextList);
      setFormError(null);
      setFormSuccess(`Updated "${updatedRecord.customerName}" in Firebase Cloud.`);
      setEditingId(null);
      setEditDraft(null);
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not update customer Nalavariyam record in Firebase Cloud.'
      );
    }
  };

  const handleDeleteRow = async (id: string) => {
    setFormError(null);
    setFormSuccess(null);
    if (!isFirebaseShopOwner) {
      setFormError(
        'Connect Firebase Cloud Database (click Connect Firebase Cloud in the top banner) before archiving Nalavariyam records.'
      );
      return;
    }
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      return;
    }
    try {
      await deleteNalavariyamRecordInFirestore(id);
      if (shopBearerToken) {
        await deleteNalavariyamOnServer(shopBearerToken, id).catch(() => {});
      }
      const nextList = records.filter((row) => row.id !== id);
      saveVaultSectionPatch({ nalavariyam: nextList });
      setRecords(nextList);
      setConfirmDeleteId(null);
      if (editingId === id) {
        setEditingId(null);
        setEditDraft(null);
      }
      setFormSuccess(
        'Nalavariyam record archived safely in Firebase Cloud (restorable anytime from Backup & Vault).'
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not archive record in Firebase Cloud.'
      );
    }
  };

  const handleQuickStatusToggle = async (
    rec: NalavariyamRecord,
    nextStatus: 'Pending' | 'Success'
  ) => {
    setFormError(null);
    setFormSuccess(null);
    if (!isFirebaseShopOwner) {
      setFormError(
        'Connect Firebase Cloud Database (click Connect Firebase Cloud in the top banner) before updating status.'
      );
      return;
    }
    const updatedRecord: NalavariyamRecord = {
      ...rec,
      status: nextStatus,
      updatedAt: formatTimestamp(),
    };
    try {
      await updateNalavariyamRecordInFirestore(updatedRecord);
      if (shopBearerToken) {
        await saveNalavariyamOnServer(shopBearerToken, updatedRecord).catch(() => {});
      }
      const nextList = records.map((row) =>
        row.id === updatedRecord.id ? updatedRecord : row
      );
      saveVaultSectionPatch({ nalavariyam: nextList });
      setRecords(nextList);
      setFormError(null);
      setFormSuccess(
        `Updated "${rec.customerName}" status to ${nextStatus} in Firebase Cloud.`
      );
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Could not update status in Firebase Cloud.'
      );
    }
  };

  const metrics = useMemo(() => {
    const successCount = records.filter(
      (r) => r.status === 'Success' || r.status === 'Approved / Active'
    ).length;
    const pendingCount = records.filter(
      (r) =>
        r.status === 'Pending' ||
        r.status === 'Applied' ||
        r.status === 'Under Verification'
    ).length;
    const scholarshipRecords = records.filter((r) => isSchoolScholarshipRecord(r));
    const scholarshipPending = scholarshipRecords.filter(
      (r) =>
        r.status === 'Pending' ||
        r.status === 'Applied' ||
        r.status === 'Under Verification'
    ).length;
    const scholarshipSuccess = scholarshipRecords.filter(
      (r) => r.status === 'Success' || r.status === 'Approved / Active'
    ).length;
    const renewalCount = records.filter(
      (r) => getRenewalBadgeInfo(r.renewalDate, r.status).isUrgent
    ).length;
    return {
      total: records.length,
      successCount,
      pendingCount,
      scholarshipTotal: scholarshipRecords.length,
      scholarshipPending,
      scholarshipSuccess,
      renewalCount,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      const renewalInfo = getRenewalBadgeInfo(rec.renewalDate, rec.status);
      const matchesFilter =
        filter === 'all' ||
        (filter === 'scholarship' && isSchoolScholarshipRecord(rec)) ||
        (filter === 'pending' &&
          (rec.status === 'Pending' ||
            rec.status === 'Applied' ||
            rec.status === 'Under Verification')) ||
        (filter === 'success' &&
          (rec.status === 'Success' || rec.status === 'Approved / Active')) ||
        (filter === 'renewal' && renewalInfo.isUrgent);

      if (!matchesFilter) return false;
      if (!q) return true;
      return (
        rec.customerName.toLowerCase().includes(q) ||
        rec.mobileNo.toLowerCase().includes(q) ||
        rec.applicationNo.toLowerCase().includes(q) ||
        rec.registrationNo.toLowerCase().includes(q) ||
        rec.boardType.toLowerCase().includes(q) ||
        rec.serviceType.toLowerCase().includes(q) ||
        rec.notes.toLowerCase().includes(q)
      );
    });
  }, [records, filter, searchQuery]);

  const buildCustomerWhatsAppHref = (rec: NalavariyamRecord) => {
    const phoneDigits = normalizeMobileDigits(rec.mobileNo);
    const waPhone = phoneDigits.length === 10 ? `91${phoneDigits}` : phoneDigits;
    const renewalText = rec.renewalDate
      ? formatIsoDateDisplay(rec.renewalDate)
      : 'Not scheduled';
    const text =
      `Hello ${rec.customerName}, update from AM Designs & Online Service Centre (Punalvasal):\n` +
      `Board: ${rec.boardType}\n` +
      `Service: ${rec.serviceType}\n` +
      `Application No: ${rec.applicationNo || 'Pending'}\n` +
      `Registration No: ${rec.registrationNo || 'Pending'}\n` +
      `Renewal Date: ${renewalText}\n` +
      `Current Status: ${rec.status}`;
    return `https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`;
  };

  if (!isAdmin) return null;

  return (
    <section
      id="nalavariyam-register"
      className="relative overflow-hidden border-b border-cyan-200/70 bg-gradient-to-b from-cyan-50/45 via-[#F7F8FF] to-indigo-50/35 py-6 sm:py-8 print:hidden"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-gradient-to-br from-cyan-400/15 via-blue-400/15 to-violet-300/15 blur-3xl"
      />

      <div className="relative mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        {/* Section Header + Summary Metrics */}
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-bold tracking-wide uppercase">
              <span className="bg-gradient-to-r from-cyan-700 via-blue-600 to-violet-600 bg-clip-text text-transparent">
                Shop Counter Register
              </span>
              <span aria-hidden="true" className="mx-2 text-slate-300">
                ·
              </span>
              <span className="text-blue-700 normal-case">TN Nalavariyam Customer Tracker</span>
            </p>
            <h2 className="font-display mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              Nalavariyam &amp; School Students Scholarship Register
            </h2>
            <p className="mt-2.5 text-base text-slate-600">
              Track Nalavariyam applications, renewals, and{' '}
              <strong className="text-slate-900">School Students Scholarship</strong>{' '}
              claims with 1-click <strong className="text-amber-700">Pending</strong> /{' '}
              <strong className="text-emerald-700">Success</strong> status updates and WhatsApp
              alerts.
            </p>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="glass-apple rounded-2xl px-4 py-3 shadow-2xs">
              <span className="text-[11px] font-semibold text-slate-500">Total Files</span>
              <p className="font-display text-lg font-extrabold tabular-nums text-slate-900">
                <AnimatedCounter value={metrics.total} />
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-white px-4 py-3 shadow-2xs">
              <span className="text-[11px] font-semibold text-amber-800">Pending</span>
              <p className="font-display text-lg font-extrabold tabular-nums text-amber-700">
                <AnimatedCounter value={metrics.pendingCount} />
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/90 to-white px-4 py-3 shadow-2xs">
              <span className="text-[11px] font-semibold text-emerald-700">Success</span>
              <p className="font-display text-lg font-extrabold tabular-nums text-emerald-700">
                <AnimatedCounter value={metrics.successCount} />
              </p>
            </div>
            <div className="rounded-2xl border border-violet-200/90 bg-gradient-to-br from-violet-50/90 to-white px-4 py-3 shadow-2xs">
              <span className="text-[11px] font-semibold text-violet-800">
                School Scholarship
              </span>
              <p className="font-display text-lg font-extrabold tabular-nums text-violet-700">
                <AnimatedCounter value={metrics.scholarshipTotal} />
              </p>
              <p className="text-[10px] font-semibold tabular-nums text-slate-500">
                {metrics.scholarshipPending} Pending · {metrics.scholarshipSuccess} Success
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Customer Nalavariyam Entry Form */}
          <div className="lg:col-span-4">
            <form
              onSubmit={handleAddRecord}
              noValidate
              className="glass-apple overflow-hidden rounded-3xl shadow-sm"
            >
              <div
                className="h-1.5 w-full bg-gradient-to-r from-cyan-500 via-blue-600 via-violet-600 to-orange-500"
                aria-hidden="true"
              />
              <div className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Add Nalavariyam / Scholarship Entry
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Record applicant or student scholarship details below.
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setServiceType('School Students Scholarship');
                      setBoardType('School Students Scholarship Welfare');
                      setStatus('Pending');
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      serviceType === 'School Students Scholarship'
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'
                    }`}
                  >
                    School Students Scholarship
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setServiceType('New Nalavariyam ID Card Registration');
                      setBoardType(NALAVARIYAM_BOARDS[0]);
                      setStatus('Pending');
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                      serviceType !== 'School Students Scholarship'
                        ? 'border-cyan-600 bg-cyan-600 text-white'
                        : 'border-cyan-200 bg-cyan-50 text-cyan-800 hover:bg-cyan-100'
                    }`}
                  >
                    Welfare Card / Claim
                  </button>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                {formSuccess && (
                  <div
                    role="status"
                    className="mt-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900"
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span>{formSuccess}</span>
                  </div>
                )}

                <div className="mt-4 space-y-3.5">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
                    <div>
                      <label
                        htmlFor="nal-cust-name"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Customer Name <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="nal-cust-name"
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="e.g., Muthuvel R"
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-100"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="nal-mobile"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Mobile Number <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="nal-mobile"
                        type="tel"
                        inputMode="tel"
                        value={mobileNo}
                        onChange={(e) => setMobileNo(e.target.value)}
                        placeholder="10-digit mobile no"
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none focus:ring-2 focus:ring-cyan-100"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="nal-board"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Welfare Board
                    </label>
                    <select
                      id="nal-board"
                      value={boardType}
                      onChange={(e) => setBoardType(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-cyan-700 focus:outline-none"
                    >
                      {NALAVARIYAM_BOARDS.map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="nal-service"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Applied Service / Scheme
                    </label>
                    <select
                      id="nal-service"
                      value={serviceType}
                      onChange={(e) => setServiceType(e.target.value)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-cyan-700 focus:outline-none"
                    >
                      {NALAVARIYAM_SERVICES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="nal-app-no"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Application No
                      </label>
                      <input
                        id="nal-app-no"
                        type="text"
                        value={applicationNo}
                        onChange={(e) => setApplicationNo(e.target.value)}
                        placeholder="e.g., APP20261042"
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="nal-reg-no"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Registration No
                      </label>
                      <input
                        id="nal-reg-no"
                        type="text"
                        value={registrationNo}
                        onChange={(e) => setRegistrationNo(e.target.value)}
                        placeholder="e.g., TNUWWB-00918"
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="nal-applied-date"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Applied Date
                      </label>
                      <input
                        id="nal-applied-date"
                        type="date"
                        value={appliedDate}
                        onChange={(e) => setAppliedDate(e.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs tabular-nums text-slate-900 focus:border-cyan-700 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="nal-renewal-date"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Renewal Date
                      </label>
                      <input
                        id="nal-renewal-date"
                        type="date"
                        value={renewalDate}
                        onChange={(e) => setRenewalDate(e.target.value)}
                        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs tabular-nums text-slate-900 focus:border-cyan-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Quick renewal duration helpers */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-slate-500">Quick Renewal:</span>
                    {[1, 3, 5].map((yrs) => (
                      <button
                        key={yrs}
                        type="button"
                        onClick={() =>
                          setRenewalDate(addYearsToIsoDate(appliedDate, yrs))
                        }
                        className="rounded border border-cyan-200 bg-cyan-50 px-2 py-0.5 font-semibold text-cyan-800 hover:bg-cyan-100"
                      >
                        +{yrs} {yrs === 1 ? 'Yr' : 'Yrs'}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label
                      htmlFor="nal-status"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Application Status
                    </label>
                    <select
                      id="nal-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as NalavariyamStatus)}
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 focus:border-cyan-700 focus:outline-none"
                    >
                      {NALAVARIYAM_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="nal-notes"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Village / Document Notes (Optional)
                    </label>
                    <input
                      id="nal-notes"
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="e.g., Punalvasal, Passbook verified"
                      className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-600 via-blue-600 to-violet-700 px-4 py-2 text-sm font-bold text-white shadow-sm shadow-blue-600/20 transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
                  >
                    <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Save Nalavariyam Entry'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Right Column: Search, Filter & Customer Nalavariyam Register */}
          <div className="lg:col-span-8">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div
                role="group"
                aria-label="Filter Nalavariyam records"
                className="glass-apple inline-flex flex-wrap items-center gap-1 rounded-2xl p-1.5 shadow-2xs"
              >
                {(
                  [
                    { id: 'all', label: 'All Records' },
                    { id: 'scholarship', label: 'School Scholarship' },
                    { id: 'pending', label: 'Pending' },
                    { id: 'success', label: 'Success' },
                    { id: 'renewal', label: 'Renewal Alerts' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[36px] rounded-xl px-3 py-1 text-xs font-bold transition-all whitespace-nowrap ${
                      filter === tab.id
                        ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-68">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, mobile, app no, reg no..."
                  aria-label="Search Nalavariyam records"
                  className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-cyan-700 focus:outline-none"
                />
              </div>
            </div>

            {filteredRecords.length === 0 ? (
              <div className="mt-6 flex flex-col items-center justify-center rounded-2xl border border-dashed border-cyan-300 bg-white/80 p-10 text-center">
                <FileSpreadsheet className="h-9 w-9 text-cyan-600" aria-hidden="true" />
                <h3 className="font-display mt-3 text-base font-bold text-slate-900">
                  {records.length === 0
                    ? 'No Nalavariyam Records Added Yet'
                    : 'No matching Nalavariyam entries'}
                </h3>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600">
                  {records.length === 0
                    ? 'Use the form alongside to save customer Application Numbers, Registration Numbers, Mobile Numbers, and Renewal Dates.'
                    : 'Try clearing the search query or switching back to All Records.'}
                </p>
              </div>
            ) : (
              <div className="mt-5">
                {/* Mobile Card Stack */}
                <div className="space-y-3 sm:hidden">
                  {filteredRecords.map((rec) => {
                    const renewalInfo = getRenewalBadgeInfo(rec.renewalDate, rec.status);
                    const isEditing = editingId === rec.id && editDraft !== null;

                    if (isEditing && editDraft) {
                      return (
                        <div
                          key={rec.id}
                          className="space-y-2.5 rounded-xl border border-cyan-300 bg-cyan-50/40 p-4"
                        >
                          <input
                            type="text"
                            value={editDraft.customerName}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, customerName: e.target.value })
                            }
                            aria-label="Edit customer name"
                            placeholder="Customer Name"
                            className="min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                          />
                          <input
                            type="tel"
                            value={editDraft.mobileNo}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, mobileNo: e.target.value })
                            }
                            aria-label="Edit mobile number"
                            placeholder="Mobile No"
                            className="min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={editDraft.applicationNo}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  applicationNo: e.target.value,
                                })
                              }
                              aria-label="Edit application number"
                              placeholder="Application No"
                              className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                            <input
                              type="text"
                              value={editDraft.registrationNo}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  registrationNo: e.target.value,
                                })
                              }
                              aria-label="Edit registration number"
                              placeholder="Registration No"
                              className="min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[10px] font-medium text-slate-500">
                                Applied Date
                              </span>
                              <input
                                type="date"
                                value={editDraft.appliedDate}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    appliedDate: e.target.value,
                                  })
                                }
                                aria-label="Edit applied date"
                                className="mt-0.5 min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                              />
                            </div>
                            <div>
                              <span className="text-[10px] font-medium text-slate-500">
                                Renewal Date
                              </span>
                              <input
                                type="date"
                                value={editDraft.renewalDate}
                                onChange={(e) =>
                                  setEditDraft({
                                    ...editDraft,
                                    renewalDate: e.target.value,
                                  })
                                }
                                aria-label="Edit renewal date"
                                className="mt-0.5 min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs tabular-nums"
                              />
                            </div>
                          </div>
                          <select
                            value={editDraft.status}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                status: e.target.value as NalavariyamStatus,
                              })
                            }
                            aria-label="Edit application status"
                            className="min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                          >
                            {NALAVARIYAM_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={editDraft.notes}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, notes: e.target.value })
                            }
                            aria-label="Edit notes"
                            placeholder="Notes / Village"
                            className="min-h-[38px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => void saveRowEdit()}
                              className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white"
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Save</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              className="inline-flex min-h-[38px] items-center justify-center rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div
                        key={rec.id}
                        className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900">
                              {rec.customerName}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-slate-600">
                              {rec.serviceType}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {rec.boardType}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditingRow(rec)}
                              aria-label={`Edit record for ${rec.customerName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-blue-700"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            {confirmDeleteId === rec.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteRow(rec.id)}
                                  className="inline-flex h-8 items-center rounded-md bg-red-600 px-2 text-[11px] font-bold text-white"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(rec.id)}
                                aria-label={`Delete record for ${rec.customerName}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-[11px]">
                          <div>
                            <span className="text-slate-500">Application No</span>
                            <p className="font-mono font-semibold text-slate-900">
                              {rec.applicationNo || 'Pending'}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-500">Registration No</span>
                            <p className="font-mono font-semibold text-slate-900">
                              {rec.registrationNo || 'Pending'}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-500">Mobile No</span>
                            <p className="font-semibold tabular-nums text-blue-700">
                              <a href={`tel:+91${rec.mobileNo}`}>{rec.mobileNo}</a>
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-500">Renewal Date</span>
                            <p
                              className={`font-semibold tabular-nums ${
                                renewalInfo.isUrgent
                                  ? 'text-amber-700'
                                  : 'text-slate-800'
                              }`}
                            >
                              {renewalInfo.label}
                            </p>
                          </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className={`font-bold ${getStatusTextClass(rec.status)}`}>
                              {rec.status}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                void handleQuickStatusToggle(
                                  rec,
                                  rec.status === 'Success' ? 'Pending' : 'Success'
                                )
                              }
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                                rec.status === 'Success'
                                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                  : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              {rec.status === 'Success' ? 'Set Pending' : 'Mark Success'}
                            </button>
                          </div>
                          <a
                            href={buildCustomerWhatsAppHref(rec)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                          >
                            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>WhatsApp Update</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table View */}
                <div className="glass-apple hidden overflow-hidden rounded-3xl shadow-sm sm:block">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-cyan-50/50 text-slate-600">
                          <th className="py-3 px-4 font-semibold">
                            Customer &amp; Mobile
                          </th>
                          <th className="py-3 px-3 font-semibold">Board &amp; Service</th>
                          <th className="py-3 px-3 font-semibold">App / Reg No</th>
                          <th className="py-3 px-3 font-semibold">Renewal Date</th>
                          <th className="py-3 px-3 font-semibold">Status</th>
                          <th className="py-3 px-4 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredRecords.map((rec) => {
                          const renewalInfo = getRenewalBadgeInfo(
                            rec.renewalDate,
                            rec.status
                          );
                          const isEditing = editingId === rec.id && editDraft !== null;

                          if (isEditing && editDraft) {
                            return (
                              <tr key={rec.id} className="bg-cyan-50/40">
                                <td className="p-3" colSpan={5}>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                                    <input
                                      type="text"
                                      value={editDraft.customerName}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          customerName: e.target.value,
                                        })
                                      }
                                      aria-label="Edit customer name"
                                      placeholder="Customer Name"
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
                                    />
                                    <input
                                      type="tel"
                                      value={editDraft.mobileNo}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          mobileNo: e.target.value,
                                        })
                                      }
                                      aria-label="Edit mobile number"
                                      placeholder="Mobile No"
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs tabular-nums"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.applicationNo}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          applicationNo: e.target.value,
                                        })
                                      }
                                      aria-label="Edit application number"
                                      placeholder="Application No"
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.registrationNo}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          registrationNo: e.target.value,
                                        })
                                      }
                                      aria-label="Edit registration number"
                                      placeholder="Registration No"
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs"
                                    />
                                    <select
                                      value={editDraft.boardType}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          boardType: e.target.value,
                                        })
                                      }
                                      aria-label="Edit board type"
                                      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                    >
                                      {NALAVARIYAM_BOARDS.map((b) => (
                                        <option key={b} value={b}>
                                          {b}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      value={editDraft.serviceType}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          serviceType: e.target.value,
                                        })
                                      }
                                      aria-label="Edit service type"
                                      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                                    >
                                      {NALAVARIYAM_SERVICES.map((s) => (
                                        <option key={s} value={s}>
                                          {s}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="date"
                                      value={editDraft.renewalDate}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          renewalDate: e.target.value,
                                        })
                                      }
                                      aria-label="Edit renewal date"
                                      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs tabular-nums"
                                    />
                                    <select
                                      value={editDraft.status}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          status: e.target.value as NalavariyamStatus,
                                        })
                                      }
                                      aria-label="Edit status"
                                      className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold"
                                    >
                                      {NALAVARIYAM_STATUSES.map((st) => (
                                        <option key={st} value={st}>
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="text"
                                      value={editDraft.notes}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          notes: e.target.value,
                                        })
                                      }
                                      aria-label="Edit notes"
                                      placeholder="Notes / Village / Docs..."
                                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-4"
                                    />
                                  </div>
                                </td>
                                <td className="p-3 text-right align-top">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void saveRowEdit()}
                                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>Save</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingId(null);
                                        setEditDraft(null);
                                      }}
                                      aria-label="Cancel edit"
                                      className="inline-flex items-center rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          }

                          return (
                            <tr key={rec.id} className="hover:bg-slate-50/70">
                              <td className="py-3 px-4">
                                <p className="font-semibold text-slate-900">
                                  {rec.customerName}
                                </p>
                                <a
                                  href={`tel:+91${rec.mobileNo}`}
                                  className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-blue-700 hover:underline"
                                >
                                  <Phone className="h-3 w-3" aria-hidden="true" />
                                  <span>{rec.mobileNo}</span>
                                </a>
                                {rec.notes && (
                                  <p className="mt-0.5 text-[11px] text-slate-500">
                                    {rec.notes}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <p className="font-medium text-slate-800">
                                  {rec.serviceType}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {rec.boardType}
                                </p>
                              </td>
                              <td className="py-3 px-3 font-mono text-[11px]">
                                <p className="text-slate-900">
                                  <span className="font-sans text-slate-400">App: </span>
                                  <span className="font-semibold">
                                    {rec.applicationNo || '—'}
                                  </span>
                                </p>
                                <p className="mt-0.5 text-slate-700">
                                  <span className="font-sans text-slate-400">Reg: </span>
                                  <span className="font-semibold">
                                    {rec.registrationNo || '—'}
                                  </span>
                                </p>
                              </td>
                              <td className="py-3 px-3 tabular-nums">
                                <div
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    renewalInfo.isUrgent
                                      ? 'text-amber-700'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {renewalInfo.isUrgent ? (
                                    <AlertTriangle
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <CalendarClock
                                      className="h-3.5 w-3.5 shrink-0 text-slate-400"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>{renewalInfo.label}</span>
                                </div>
                                {rec.appliedDate && (
                                  <p className="mt-0.5 text-[10px] text-slate-500">
                                    Applied {formatIsoDateDisplay(rec.appliedDate)}
                                  </p>
                                )}
                              </td>
                              <td className="py-3 px-3">
                                <div className="flex flex-col items-start gap-1">
                                  <span
                                    className={`font-semibold ${getStatusTextClass(rec.status)}`}
                                  >
                                    {rec.status}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => void handleQuickStatusToggle(rec, 'Pending')}
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                        rec.status === 'Pending'
                                          ? 'border-amber-600 bg-amber-500 text-white'
                                          : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                      }`}
                                    >
                                      Pending
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleQuickStatusToggle(rec, 'Success')}
                                      className={`rounded border px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                                        rec.status === 'Success'
                                          ? 'border-emerald-600 bg-emerald-600 text-white'
                                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                      }`}
                                    >
                                      Success
                                    </button>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <a
                                    href={buildCustomerWhatsAppHref(rec)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Send WhatsApp update to ${rec.customerName}`}
                                    title="Send WhatsApp status update"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => startEditingRow(rec)}
                                    aria-label={`Edit record for ${rec.customerName}`}
                                    title="Edit application / renewal details"
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-blue-700 hover:bg-blue-50"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  {confirmDeleteId === rec.id ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteRow(rec.id)}
                                        className="rounded bg-red-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="rounded border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                                      >
                                        Cancel
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(rec.id)}
                                      aria-label={`Delete record for ${rec.customerName}`}
                                      title="Remove record"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
