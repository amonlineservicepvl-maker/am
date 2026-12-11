import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Cloud,
  KeyRound,
  Save,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  ALLOWED_PAPER_SIZES,
  getDefaultAdminSettings,
  saveAdminSettingsInFirestore,
  subscribeToAdminSettingsFirestore,
  type AdminDefaultPaperSize,
  type AdminSettingsRecord,
} from '../utils/adminSettingsFirestore';

const PAYMENT_MODE_OPTIONS = [
  'UPI (GPay / PhonePe / Paytm)',
  'Cash at Counter',
  'Bank Transfer / IMPS',
  'Credit / Pay Later',
] as const;

const SERVICE_CATEGORY_OPTIONS = [
  'Online e-Sevai',
  'Printing & Design',
  'Photo Studio',
  'Banking & Recharge',
  'General Service',
] as const;

interface AdminSettingsSectionProps {
  onOpenPasswordManager?: () => void;
}

export function AdminSettingsSection({
  onOpenPasswordManager,
}: AdminSettingsSectionProps) {
  const {
    isAdmin,
    isFirebaseShopOwner,
    shopAdminUsername,
    connectCloudOwnerSync,
    signingIn,
  } = useShopAuth();

  const [cloudRecordExists, setCloudRecordExists] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState<AdminSettingsRecord>(() =>
    getDefaultAdminSettings(shopAdminUsername || 'amabi2000')
  );
  const lastSyncedSettingsRef = useRef<string | null>(null);
  const serializeSettingsPayload = (rec: AdminSettingsRecord): string =>
    JSON.stringify({
      adminUsername: rec.adminUsername.trim(),
      adminFullName: rec.adminFullName.trim(),
      adminTitle: rec.adminTitle.trim(),
      adminEmail: rec.adminEmail.trim(),
      adminPhone: rec.adminPhone.trim(),
      businessName: rec.businessName.trim(),
      businessShortName: rec.businessShortName.trim(),
      businessLocation: rec.businessLocation.trim(),
      primaryPhone: rec.primaryPhone.trim(),
      secondaryPhone: rec.secondaryPhone.trim(),
      businessEmail: rec.businessEmail.trim(),
      upiId: rec.upiId.trim(),
      gstNumber: rec.gstNumber.trim(),
      defaultGstRate: Number(rec.defaultGstRate) || 0,
      defaultPaperSize: rec.defaultPaperSize,
      defaultPaymentMode: rec.defaultPaymentMode,
      autoSmsAfterBill: rec.autoSmsAfterBill,
      dailyBackupReminderEnabled: rec.dailyBackupReminderEnabled,
      invoiceFooterNote: rec.invoiceFooterNote.trim(),
      serviceDefaultCategory: rec.serviceDefaultCategory,
    });

  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner) return;
    setLoadingCloud(true);
    const unsub = subscribeToAdminSettingsFirestore(
      (record, existsInCloud) => {
        const nextRecord = {
          ...record,
          adminUsername: record.adminUsername || shopAdminUsername || 'amabi2000',
        };
        lastSyncedSettingsRef.current = serializeSettingsPayload(nextRecord);
        setForm(nextRecord);
        setCloudRecordExists(existsInCloud);
        setLoadingCloud(false);
      },
      () => {
        setLoadingCloud(false);
        setError(
          'Unable to load Admin Profile & Settings from Firebase Firestore. Verify your network and cloud connection.'
        );
      },
      shopAdminUsername || 'amabi2000'
    );
    return () => unsub();
  }, [isAdmin, isFirebaseShopOwner, shopAdminUsername]);

  // Automatic debounced Firebase Cloud sync (2s) whenever Admin modifies settings
  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner || loadingCloud || saving) return;
    if (lastSyncedSettingsRef.current === null) return;
    if (form.adminUsername.trim().length < 2 || form.businessName.trim().length < 2) return;
    const currentHash = serializeSettingsPayload(form);
    if (currentHash === lastSyncedSettingsRef.current) return;

    const timer = window.setTimeout(async () => {
      try {
        const saved = await saveAdminSettingsInFirestore({
          adminUsername: form.adminUsername,
          adminFullName: form.adminFullName,
          adminTitle: form.adminTitle,
          adminEmail: form.adminEmail,
          adminPhone: form.adminPhone,
          businessName: form.businessName,
          businessShortName: form.businessShortName,
          businessLocation: form.businessLocation,
          primaryPhone: form.primaryPhone,
          secondaryPhone: form.secondaryPhone,
          businessEmail: form.businessEmail,
          upiId: form.upiId,
          gstNumber: form.gstNumber,
          defaultGstRate: Number(form.defaultGstRate) || 0,
          defaultPaperSize: form.defaultPaperSize,
          defaultPaymentMode: form.defaultPaymentMode,
          autoSmsAfterBill: form.autoSmsAfterBill,
          dailyBackupReminderEnabled: form.dailyBackupReminderEnabled,
          invoiceFooterNote: form.invoiceFooterNote,
          serviceDefaultCategory: form.serviceDefaultCategory,
        });
        lastSyncedSettingsRef.current = serializeSettingsPayload(saved);
        setCloudRecordExists(true);
        setFeedback(`Auto-synced permanently to Firebase Cloud at ${saved.updatedAt}.`);
      } catch {
        // Non-blocking auto-sync; manual Save button remains available
      }
    }, 2000);

    return () => window.clearTimeout(timer);
  }, [isAdmin, isFirebaseShopOwner, loadingCloud, saving, form]);

  if (!isAdmin) return null;

  const updateField = <K extends keyof AdminSettingsRecord>(
    key: K,
    value: AdminSettingsRecord[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSaveSettings = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!isFirebaseShopOwner) {
      setError(
        'Connect Firebase Cloud Database first so Admin Profile, Business Information, and Preferences are saved permanently in Firestore.'
      );
      return;
    }

    if (form.adminUsername.trim().length < 2) {
      setError('Admin Username reference must be at least 2 characters.');
      return;
    }
    if (form.businessName.trim().length < 2) {
      setError('Business Name must be at least 2 characters.');
      return;
    }

    setSaving(true);
    try {
      const saved = await saveAdminSettingsInFirestore({
        adminUsername: form.adminUsername,
        adminFullName: form.adminFullName,
        adminTitle: form.adminTitle,
        adminEmail: form.adminEmail,
        adminPhone: form.adminPhone,
        businessName: form.businessName,
        businessShortName: form.businessShortName,
        businessLocation: form.businessLocation,
        primaryPhone: form.primaryPhone,
        secondaryPhone: form.secondaryPhone,
        businessEmail: form.businessEmail,
        upiId: form.upiId,
        gstNumber: form.gstNumber,
        defaultGstRate: Number(form.defaultGstRate) || 0,
        defaultPaperSize: form.defaultPaperSize,
        defaultPaymentMode: form.defaultPaymentMode,
        autoSmsAfterBill: form.autoSmsAfterBill,
        dailyBackupReminderEnabled: form.dailyBackupReminderEnabled,
        invoiceFooterNote: form.invoiceFooterNote,
        serviceDefaultCategory: form.serviceDefaultCategory,
      });
      lastSyncedSettingsRef.current = serializeSettingsPayload(saved);
      setForm(saved);
      setCloudRecordExists(true);
      setFeedback(
        `Saved permanently to Firebase Firestore (admin_settings/primary) at ${saved.updatedAt}. Audit log recorded.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not save Admin Settings to Firebase Firestore. Please retry.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      id="admin-settings"
      className="relative overflow-hidden border-b border-indigo-200/70 bg-gradient-to-b from-slate-50 via-[#F7F8FF] to-indigo-50/35 py-6 sm:py-8"
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-indigo-200/70 pb-5">
          <div>
            <p className="text-xs font-bold tracking-wide text-indigo-700 uppercase">
              Firebase Cloud Admin Configuration
            </p>
            <h2 className="font-display mt-1 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Admin Profile, Business Info &amp; Preferences
            </h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Every Admin profile detail, business setting, and invoice preference is stored permanently in{' '}
              <code className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                admin_settings/primary
              </code>{' '}
              with server timestamps and audit history. Passwords are never stored in Firestore.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenPasswordManager && (
              <button
                type="button"
                onClick={onOpenPasswordManager}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 transition-colors hover:bg-rose-100"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                <span>Change Admin Password</span>
              </button>
            )}
            <span
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                isFirebaseShopOwner
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <Cloud className="h-4 w-4" aria-hidden="true" />
              <span>
                {isFirebaseShopOwner
                  ? loadingCloud
                    ? 'Syncing Firestore...'
                    : cloudRecordExists
                      ? `Synced · ${form.updatedAt || 'Live in Firestore'}`
                      : 'Connected · Save once to initialize'
                  : 'Cloud Sign-in Required'}
              </span>
            </span>
          </div>
        </div>

        {!isFirebaseShopOwner && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs text-amber-950">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <p className="font-bold">Connect Firebase Cloud Database to Read &amp; Save Admin Settings</p>
                <p className="mt-0.5 text-amber-900/90">
                  Verify your authorized Shop Owner Firebase session so changes persist permanently across logouts and redeployments.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void connectCloudOwnerSync()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>{signingIn ? 'Connecting...' : 'Connect Firebase Cloud'}</span>
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {feedback && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveSettings(e)} className="mt-6 space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* 1. Admin Profile & Account Metadata */}
            <div className="rounded-3xl border border-indigo-200/70 bg-white/95 p-5 shadow-xs sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-950">
                    Admin Profile &amp; Identity
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Stored in Firestore · Credentials &amp; password hashes remain isolated on auth server
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Admin Username Reference
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={form.adminUsername}
                    onChange={(e) => updateField('adminUsername', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Admin Full Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={form.adminFullName}
                    onChange={(e) => updateField('adminFullName', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Role / Designation
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={form.adminTitle}
                    onChange={(e) => updateField('adminTitle', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Admin Mobile Number
                  </label>
                  <input
                    type="tel"
                    maxLength={20}
                    value={form.adminPhone}
                    onChange={(e) => updateField('adminPhone', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Authorized Owner Recovery Email
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={form.adminEmail}
                    onChange={(e) => updateField('adminEmail', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* 2. Business Information */}
            <div className="rounded-3xl border border-indigo-200/70 bg-white/95 p-5 shadow-xs sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <Building2 className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-950">
                    Business Information
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Shop identity, contact numbers, UPI ID, and tax profile stored in Firestore
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Shop / Business Full Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={form.businessName}
                    onChange={(e) => updateField('businessName', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Short Brand Name
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={form.businessShortName}
                    onChange={(e) => updateField('businessShortName', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Business Email
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={form.businessEmail}
                    onChange={(e) => updateField('businessEmail', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Primary Desk Phone
                  </label>
                  <input
                    type="tel"
                    maxLength={20}
                    value={form.primaryPhone}
                    onChange={(e) => updateField('primaryPhone', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Secondary / WhatsApp Phone
                  </label>
                  <input
                    type="tel"
                    maxLength={20}
                    value={form.secondaryPhone}
                    onChange={(e) => updateField('secondaryPhone', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    Merchant UPI ID
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={form.upiId}
                    onChange={(e) => updateField('upiId', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700">
                    GSTIN (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="e.g., 33AAAAA0000A1Z5"
                    value={form.gstNumber}
                    onChange={(e) => updateField('gstNumber', e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700">
                    Shop Address / Location
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={form.businessLocation}
                    onChange={(e) => updateField('businessLocation', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* 3. Admin Preferences & Billing / Service Settings */}
          <div className="rounded-3xl border border-indigo-200/70 bg-white/95 p-5 shadow-xs sm:p-6">
            <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-white">
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Admin Preferences, Billing &amp; Service Settings
                </h3>
                <p className="text-[11px] text-slate-500">
                  Synced permanently across sessions and redeployments via Firebase Firestore
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Default GST Rate (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={form.defaultGstRate}
                  onChange={(e) =>
                    updateField(
                      'defaultGstRate',
                      Math.min(100, Math.max(0, Number.parseFloat(e.target.value) || 0))
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Default Bill Paper Size
                </label>
                <select
                  value={form.defaultPaperSize}
                  onChange={(e) =>
                    updateField('defaultPaperSize', e.target.value as AdminDefaultPaperSize)
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none"
                >
                  {ALLOWED_PAPER_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Default Payment Mode
                </label>
                <select
                  value={form.defaultPaymentMode}
                  onChange={(e) => updateField('defaultPaymentMode', e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none"
                >
                  {PAYMENT_MODE_OPTIONS.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700">
                  Default Service Category
                </label>
                <select
                  value={form.serviceDefaultCategory}
                  onChange={(e) => updateField('serviceDefaultCategory', e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none"
                >
                  {SERVICE_CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700">
                  Invoice Footer Thank-You Note
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={form.invoiceFooterNote}
                  onChange={(e) => updateField('invoiceFooterNote', e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-900 focus:border-violet-500 focus:bg-white focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={form.autoSmsAfterBill}
                  onChange={(e) => updateField('autoSmsAfterBill', e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Prompt customer SMS after saving bills</span>
              </label>

              <label className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={form.dailyBackupReminderEnabled}
                  onChange={(e) =>
                    updateField('dailyBackupReminderEnabled', e.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span>Alert Admin if daily backup is overdue</span>
              </label>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Settings2 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span>
                  Success confirmation displays only after Firebase Firestore confirms the write.
                </span>
              </div>
              <button
                type="submit"
                disabled={saving || !isFirebaseShopOwner}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm transition-all hover:opacity-95 disabled:opacity-55"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>{saving ? 'Saving to Firebase...' : 'Save Admin Settings to Firebase'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
}
