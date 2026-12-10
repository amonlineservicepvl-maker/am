import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  Droplets,
  GraduationCap,
  Landmark,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Save,
  ShieldCheck,
  UserCircle2,
  X,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  saveAdminStaffEmployeeProfile,
  type StaffAccountSummary,
  type StaffEmployeeProfile,
} from '../utils/shopWorkspaceApi';
import { upsertShopStaffProfileInFirestore } from '../utils/shopStaffFirestore';
import {
  formatAadhaarDisplay,
  processStaffDocumentFile,
} from '../utils/staffDocumentAttachment';
import {
  StaffDocumentPreviewModal,
  StaffDocumentUploadCard,
  StaffDocumentViewerRow,
  type StaffPreviewDocument,
} from './StaffDocumentUploadCard';

function getStaffInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

interface AdminStaffProfileModalProps {
  profile: StaffAccountSummary | StaffEmployeeProfile | null;
  shopBearerToken: string | null;
  isFirebaseShopOwner: boolean;
  onClose: () => void;
  onProfileSaved: (saved: StaffEmployeeProfile) => void;
}

export function AdminStaffProfileModal({
  profile,
  shopBearerToken,
  isFirebaseShopOwner,
  onClose,
  onProfileSaved,
}: AdminStaffProfileModalProps) {
  const [editingKyc, setEditingKyc] = useState(false);
  const [saving, setSaving] = useState(false);
  const [processingDoc, setProcessingDoc] = useState<'bank' | 'aadhaar' | 'pan' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localFeedback, setLocalFeedback] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<StaffPreviewDocument | null>(null);

  const [bankHolderName, setBankHolderName] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfscCode, setBankIfscCode] = useState('');
  const [bankBranchName, setBankBranchName] = useState('');
  const [bankProofDataUrl, setBankProofDataUrl] = useState('');
  const [bankProofFileName, setBankProofFileName] = useState('');
  const [aadhaarNumber, setAadhaarNumber] = useState('');
  const [aadhaarFileDataUrl, setAadhaarFileDataUrl] = useState('');
  const [aadhaarFileName, setAadhaarFileName] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [panFileDataUrl, setPanFileDataUrl] = useState('');
  const [panFileName, setPanFileName] = useState('');

  useEffect(() => {
    if (!profile) {
      setEditingKyc(false);
      setLocalError(null);
      setLocalFeedback(null);
      setPreviewDoc(null);
      return;
    }
    setBankHolderName(profile.bankAccountHolderName || '');
    setBankName(profile.bankName || '');
    setBankAccountNumber(profile.bankAccountNumber || '');
    setBankIfscCode(profile.bankIfscCode || '');
    setBankBranchName(profile.bankBranchName || '');
    setBankProofDataUrl(profile.bankProofFileDataUrl || '');
    setBankProofFileName(profile.bankProofFileName || '');
    setAadhaarNumber(profile.aadhaarNumber || '');
    setAadhaarFileDataUrl(profile.aadhaarFileDataUrl || '');
    setAadhaarFileName(profile.aadhaarFileName || '');
    setPanNumber(profile.panNumber || '');
    setPanFileDataUrl(profile.panFileDataUrl || '');
    setPanFileName(profile.panFileName || '');
    setLocalError(null);
  }, [profile]);

  if (!profile) return null;

  const handleAttachFile = async (docType: 'bank' | 'aadhaar' | 'pan', file: File) => {
    setProcessingDoc(docType);
    setLocalError(null);
    try {
      const fallbackBase =
        docType === 'bank'
          ? 'bank-passbook'
          : docType === 'aadhaar'
            ? 'aadhaar-card'
            : 'pan-card';
      const processed = await processStaffDocumentFile(file, fallbackBase);
      if (docType === 'bank') {
        setBankProofDataUrl(processed.dataUrl);
        setBankProofFileName(processed.fileName);
      } else if (docType === 'aadhaar') {
        setAadhaarFileDataUrl(processed.dataUrl);
        setAadhaarFileName(processed.fileName);
      } else {
        setPanFileDataUrl(processed.dataUrl);
        setPanFileName(processed.fileName);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to attach file.');
    } finally {
      setProcessingDoc(null);
    }
  };

  const handleSaveKyc = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLocalError(null);
    setLocalFeedback(null);

    const cleanedAccNo = bankAccountNumber.replace(/\s+/g, '').trim();
    if (cleanedAccNo && !/^\d{9,20}$/.test(cleanedAccNo)) {
      setLocalError('Bank Account Number must contain 9 to 20 digits.');
      return;
    }
    const cleanedIfsc = bankIfscCode.replace(/\s+/g, '').trim().toUpperCase();
    if (cleanedIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanedIfsc)) {
      setLocalError('Please enter a valid 11-character Bank IFSC Code (e.g., CIUB0000123).');
      return;
    }
    const cleanedAadhaar = aadhaarNumber.replace(/[\s-]+/g, '').trim();
    if (cleanedAadhaar && !/^\d{12}$/.test(cleanedAadhaar)) {
      setLocalError('Aadhaar Card Number must be exactly 12 digits.');
      return;
    }
    const cleanedPan = panNumber.replace(/\s+/g, '').trim().toUpperCase();
    if (cleanedPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanedPan)) {
      setLocalError('PAN Card Number must be 10 characters (e.g., ABCDE1234F).');
      return;
    }

    if (!shopBearerToken) {
      setLocalError('Admin session missing. Please sign in again to save staff profile.');
      return;
    }
    if (!isFirebaseShopOwner) {
      setLocalError(
        'Connect Firebase Cloud Database (click Connect Firebase Cloud in the top banner) before saving staff profile & KYC documents.'
      );
      return;
    }

    setSaving(true);
    try {
      const saved = await saveAdminStaffEmployeeProfile(shopBearerToken, profile.username, {
        fullName: profile.fullName,
        phone: profile.phone || '',
        designation: profile.designation || 'Counter Staff',
        email: profile.email || '',
        dateOfBirth: profile.dateOfBirth || '',
        joiningDate: profile.joiningDate || '',
        bloodGroup: profile.bloodGroup || '',
        address: profile.address || '',
        emergencyContact: profile.emergencyContact || '',
        qualification: profile.qualification || '',
        bio: profile.bio || '',
        photoDataUrl: profile.photoDataUrl || '',
        bankAccountHolderName: bankHolderName.trim(),
        bankName: bankName.trim(),
        bankAccountNumber: cleanedAccNo,
        bankIfscCode: cleanedIfsc,
        bankBranchName: bankBranchName.trim(),
        bankProofFileDataUrl: bankProofDataUrl,
        bankProofFileName: bankProofDataUrl ? bankProofFileName.trim() : '',
        aadhaarNumber: cleanedAadhaar,
        aadhaarFileDataUrl: aadhaarFileDataUrl,
        aadhaarFileName: aadhaarFileDataUrl ? aadhaarFileName.trim() : '',
        panNumber: cleanedPan,
        panFileDataUrl: panFileDataUrl,
        panFileName: panFileDataUrl ? panFileName.trim() : '',
      });

      // Await permanent Firebase Firestore confirmation BEFORE showing success
      await upsertShopStaffProfileInFirestore(
        {
          ...saved,
          staffStatus: 'active',
          loginConfigured: true,
        },
        Boolean(profile.profileUpdatedAt)
      );

      onProfileSaved(saved);
      setEditingKyc(false);
      setLocalFeedback(
        'Bank Account, Aadhaar & PAN details saved permanently to Firebase Cloud.'
      );
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Unable to save staff bank & KYC details to Firebase Cloud.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="admin-staff-profile-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm print:hidden"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-indigo-200/70 bg-white shadow-2xl">
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-white/15 bg-gradient-to-r from-violet-700 via-blue-700 to-cyan-600 px-5 py-4 text-white">
            <div className="flex items-center gap-2">
              <UserCircle2 className="h-5 w-5 text-cyan-200" aria-hidden="true" />
              <h3
                id="admin-staff-profile-title"
                className="font-display text-base font-extrabold"
              >
                Staff Employee Profile &amp; KYC Documents
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close employee profile"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/80 transition-colors hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-5 p-5 text-xs sm:p-6">
            {/* Staff Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                {profile.photoDataUrl ? (
                  <img
                    src={profile.photoDataUrl}
                    alt={`${profile.fullName} portrait`}
                    className="h-20 w-20 rounded-2xl border-2 border-emerald-300 object-cover ring-4 ring-emerald-100 shadow-sm"
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-gradient-to-br from-violet-50 to-cyan-50 font-display text-xl font-extrabold text-indigo-700">
                    {getStaffInitials(profile.fullName)}
                  </div>
                )}

                <div className="min-w-0 space-y-1">
                  <p className="font-display text-xl font-bold text-slate-950">
                    {profile.fullName}
                  </p>
                  <p className="text-xs font-semibold text-blue-700">
                    @{profile.username} · {profile.designation || 'Counter Staff'}
                  </p>
                  {profile.profileUpdatedAt ? (
                    <p className="text-[11px] font-medium text-emerald-700">
                      Profile updated: {profile.profileUpdatedAt.slice(0, 10)}
                    </p>
                  ) : (
                    <p className="text-[11px] font-medium text-amber-700">
                      Staff has not filled full profile details yet
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEditingKyc((prev) => !prev);
                  setLocalError(null);
                  setLocalFeedback(null);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                {editingKyc ? (
                  <>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cancel Edit</span>
                  </>
                ) : (
                  <>
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit Bank &amp; KYC Details</span>
                  </>
                )}
              </button>
            </div>

            {localError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-900"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{localError}</span>
              </div>
            )}

            {localFeedback && (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-950">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{localFeedback}</span>
              </div>
            )}

            {editingKyc ? (
              <form onSubmit={(e) => void handleSaveKyc(e)} noValidate className="space-y-4">
                {/* Bank Account Edit Block */}
                <div className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <h4 className="font-display text-sm font-bold text-slate-950">
                      Bank Account Details &amp; Attachment
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Account Holder Name
                      </label>
                      <input
                        type="text"
                        value={bankHolderName}
                        onChange={(e) => setBankHolderName(e.target.value)}
                        placeholder="Name as in bank passbook"
                        className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Bank Name
                      </label>
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g., Indian Bank, SBI, CUB"
                        className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Account Number
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={22}
                        value={bankAccountNumber}
                        onChange={(e) =>
                          setBankAccountNumber(e.target.value.replace(/[^\d\s]/g, ''))
                        }
                        placeholder="9–20 digits"
                        className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700">
                        IFSC Code
                      </label>
                      <input
                        type="text"
                        maxLength={11}
                        value={bankIfscCode}
                        onChange={(e) =>
                          setBankIfscCode(
                            e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                          )
                        }
                        placeholder="e.g., IDIB000P045"
                        className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs uppercase text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-700">
                        Branch Name
                      </label>
                      <input
                        type="text"
                        value={bankBranchName}
                        onChange={(e) => setBankBranchName(e.target.value)}
                        placeholder="Branch location"
                        className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <StaffDocumentUploadCard
                    label="Bank Passbook / Cancelled Cheque"
                    helperText="JPG, PNG, WebP photo or PDF (max 160 KB)"
                    dataUrl={bankProofDataUrl}
                    fileName={bankProofFileName}
                    busy={processingDoc === 'bank'}
                    accent="emerald"
                    onFileSelected={(file) => void handleAttachFile('bank', file)}
                    onRemove={() => {
                      setBankProofDataUrl('');
                      setBankProofFileName('');
                    }}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>

                {/* Aadhaar Card Edit Block */}
                <div className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/40 p-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-blue-700" aria-hidden="true" />
                    <h4 className="font-display text-sm font-bold text-slate-950">
                      Aadhaar Card Details &amp; Attachment
                    </h4>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      Aadhaar Card Number (12 Digits)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={14}
                      value={aadhaarNumber}
                      onChange={(e) =>
                        setAadhaarNumber(e.target.value.replace(/[^\d\s-]/g, ''))
                      }
                      placeholder="XXXX XXXX XXXX"
                      className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                  <StaffDocumentUploadCard
                    label="Aadhaar Card Copy"
                    helperText="JPG, PNG, WebP photo or PDF (max 160 KB)"
                    dataUrl={aadhaarFileDataUrl}
                    fileName={aadhaarFileName}
                    busy={processingDoc === 'aadhaar'}
                    accent="blue"
                    onFileSelected={(file) => void handleAttachFile('aadhaar', file)}
                    onRemove={() => {
                      setAadhaarFileDataUrl('');
                      setAadhaarFileName('');
                    }}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>

                {/* PAN Card Edit Block */}
                <div className="space-y-3 rounded-2xl border border-violet-200 bg-violet-50/40 p-4">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-violet-700" aria-hidden="true" />
                    <h4 className="font-display text-sm font-bold text-slate-950">
                      PAN Card Details &amp; Attachment
                    </h4>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700">
                      PAN Card Number (10 Characters)
                    </label>
                    <input
                      type="text"
                      maxLength={10}
                      value={panNumber}
                      onChange={(e) =>
                        setPanNumber(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                        )
                      }
                      placeholder="ABCDE1234F"
                      className="mt-1 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs uppercase text-slate-900 focus:border-violet-700 focus:outline-none"
                    />
                  </div>
                  <StaffDocumentUploadCard
                    label="PAN Card Copy"
                    helperText="JPG, PNG, WebP photo or PDF (max 160 KB)"
                    dataUrl={panFileDataUrl}
                    fileName={panFileName}
                    busy={processingDoc === 'pan'}
                    accent="violet"
                    onFileSelected={(file) => void handleAttachFile('pan', file)}
                    onRemove={() => {
                      setPanFileDataUrl('');
                      setPanFileName('');
                    }}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingKyc(false)}
                    className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving || processingDoc !== null}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-700 px-5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Save Bank & KYC Details'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <>
                {/* Basic Contact & Personal Details */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Phone className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                      Mobile Number
                    </span>
                    <p className="mt-1 font-mono font-bold tabular-nums text-slate-900">
                      {profile.phone ? `+91 ${profile.phone}` : 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Mail className="h-3 w-3 text-blue-700" aria-hidden="true" />
                      Email ID
                    </span>
                    <p className="mt-1 break-all font-semibold text-slate-900">
                      {profile.email || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <CalendarDays className="h-3 w-3 text-slate-600" aria-hidden="true" />
                      Date of Birth
                    </span>
                    <p className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                      {profile.dateOfBirth || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <CalendarDays className="h-3 w-3 text-slate-600" aria-hidden="true" />
                      Joining Date
                    </span>
                    <p className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                      {profile.joiningDate || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Droplets className="h-3 w-3 text-rose-600" aria-hidden="true" />
                      Blood Group
                    </span>
                    <p className="mt-1 font-bold text-rose-700">
                      {profile.bloodGroup || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <Phone className="h-3 w-3 text-amber-700" aria-hidden="true" />
                      Emergency Contact
                    </span>
                    <p className="mt-1 font-mono font-semibold tabular-nums text-slate-900">
                      {profile.emergencyContact || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <GraduationCap className="h-3 w-3 text-indigo-700" aria-hidden="true" />
                      Qualification &amp; Skills
                    </span>
                    <p className="mt-1 font-semibold text-slate-900">
                      {profile.qualification || 'Not added'}
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                      <MapPin className="h-3 w-3 text-slate-600" aria-hidden="true" />
                      Residential Address
                    </span>
                    <p className="mt-1 text-slate-900">{profile.address || 'Not added'}</p>
                  </div>

                  {profile.bio && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:col-span-2">
                      <span className="block text-[11px] font-semibold text-slate-500">
                        About / Work Notes
                      </span>
                      <p className="mt-1 leading-relaxed text-slate-800">{profile.bio}</p>
                    </div>
                  )}
                </div>

                {/* Bank Account Details Section */}
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                    <h4 className="font-display text-sm font-bold text-slate-950">
                      Bank Account Details
                    </h4>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="rounded-lg border border-emerald-100 bg-white px-3 py-2">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Account Holder
                      </span>
                      <p className="mt-0.5 font-semibold text-slate-900">
                        {profile.bankAccountHolderName || 'Not added'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-white px-3 py-2">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Bank Name
                      </span>
                      <p className="mt-0.5 font-semibold text-slate-900">
                        {profile.bankName || 'Not added'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-white px-3 py-2">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        Account Number
                      </span>
                      <p className="mt-0.5 font-mono font-bold tabular-nums text-slate-950">
                        {profile.bankAccountNumber || 'Not added'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-white px-3 py-2">
                      <span className="block text-[10px] font-semibold uppercase text-slate-500">
                        IFSC Code · Branch
                      </span>
                      <p className="mt-0.5 font-mono font-semibold text-slate-900">
                        {profile.bankIfscCode || 'Not added'}
                        {profile.bankBranchName ? ` · ${profile.bankBranchName}` : ''}
                      </p>
                    </div>
                  </div>

                  <StaffDocumentViewerRow
                    label="Bank Passbook / Cancelled Cheque"
                    dataUrl={profile.bankProofFileDataUrl}
                    fileName={profile.bankProofFileName}
                    onPreview={(doc) => setPreviewDoc(doc)}
                  />
                </div>

                {/* Aadhaar & PAN Cards Section */}
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-blue-700" aria-hidden="true" />
                      <h4 className="font-display text-sm font-bold text-slate-950">
                        Aadhaar Card
                      </h4>
                    </div>
                    <p className="mt-2 font-mono text-sm font-bold tabular-nums text-slate-950">
                      {profile.aadhaarNumber
                        ? formatAadhaarDisplay(profile.aadhaarNumber)
                        : 'Not added'}
                    </p>
                    <StaffDocumentViewerRow
                      label="Aadhaar Card"
                      dataUrl={profile.aadhaarFileDataUrl}
                      fileName={profile.aadhaarFileName}
                      onPreview={(doc) => setPreviewDoc(doc)}
                    />
                  </div>

                  <div className="rounded-2xl border border-violet-200 bg-violet-50/40 p-4">
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-violet-700" aria-hidden="true" />
                      <h4 className="font-display text-sm font-bold text-slate-950">
                        PAN Card
                      </h4>
                    </div>
                    <p className="mt-2 font-mono text-sm font-bold uppercase text-slate-950">
                      {profile.panNumber || 'Not added'}
                    </p>
                    <StaffDocumentViewerRow
                      label="PAN Card"
                      dataUrl={profile.panFileDataUrl}
                      fileName={profile.panFileName}
                      onPreview={(doc) => setPreviewDoc(doc)}
                    />
                  </div>
                </div>

                <div className="flex justify-end border-t border-slate-200 pt-4">
                  <button
                    type="button"
                    onClick={onClose}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-lg bg-slate-900 px-5 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Close Profile
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <StaffDocumentPreviewModal
        doc={previewDoc}
        onClose={() => setPreviewDoc(null)}
      />
    </>
  );
}
