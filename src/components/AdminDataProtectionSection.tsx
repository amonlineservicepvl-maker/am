import {
  AlertTriangle,
  ArchiveRestore,
  CheckCircle2,
  ClipboardCopy,
  Cloud,
  Database,
  Download,
  FileJson,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import {
  checkAndRunDailyAutoBackup,
  fetchAllArchivedRecordsFromFirestore,
  PROTECTED_COLLECTIONS,
  restoreArchivedRecordInFirestore,
  restoreFromBackupJsonNonDestructive,
  runVerifiedFirestoreBackup,
  subscribeToAuditLogs,
  subscribeToDataBackups,
  type ArchivedRecordItem,
  type AuditActionType,
  type AuditLogRecord,
  type DataBackupRecord,
  type ProtectedCollectionMeta,
} from '../utils/dataProtectionFirestore';

type VaultTab = 'overview' | 'archived' | 'audit' | 'recovery';

const FIREBASE_PROJECT_ID = 'gen-lang-client-0115776696';
const FIRESTORE_DATABASE_ID =
  'ai-studio-amdesignsonlines-011560e7-5871-4d54-bc98-6946d706e7ea';

const GCLOUD_PITR_CMD = `gcloud firestore databases update --project=${FIREBASE_PROJECT_ID} --database=${FIRESTORE_DATABASE_ID} --enable-pitr`;
const GCLOUD_DAILY_SCHEDULE_CMD = `gcloud firestore backups schedules create --project=${FIREBASE_PROJECT_ID} --database=${FIRESTORE_DATABASE_ID} --recurrence=daily --retention=14d`;

interface AdminDataProtectionSectionProps {
  onBackupAlertChange?: (alertMessage: string | null) => void;
}

export function AdminDataProtectionSection({
  onBackupAlertChange,
}: AdminDataProtectionSectionProps = {}) {
  const { isAdmin, isFirebaseShopOwner, connectCloudOwnerSync, signingIn } = useShopAuth();

  const [activeTab, setActiveTab] = useState<VaultTab>('overview');
  const [backups, setBackups] = useState<DataBackupRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [archivedRecords, setArchivedRecords] = useState<ArchivedRecordItem[]>([]);
  const [loadingArchived, setLoadingArchived] = useState(false);

  const [runningBackup, setRunningBackup] = useState(false);
  const [restoringDocKey, setRestoringDocKey] = useState<string | null>(null);
  const [confirmRestoreKey, setConfirmRestoreKey] = useState<string | null>(null);
  const [autoBackupError, setAutoBackupError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<'pitr' | 'schedule' | null>(null);

  // Archived filters
  const [archiveCategory, setArchiveCategory] = useState<'all' | ProtectedCollectionMeta['category']>('all');
  const [archiveSearch, setArchiveSearch] = useState('');

  // Audit filters
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AuditActionType>('all');
  const [auditCollectionFilter, setAuditCollectionFilter] = useState<string>('all');
  const [auditSearch, setAuditSearch] = useState('');

  // JSON Restore state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedJsonRaw, setUploadedJsonRaw] = useState<string | null>(null);
  const [uploadedSummary, setUploadedSummary] = useState<{
    fileName: string;
    exportedAt: string;
    totalRecords: number;
    checksum: string;
    collectionCount: number;
  } | null>(null);
  const [confirmJsonRestore, setConfirmJsonRestore] = useState(false);
  const [restoringJson, setRestoringJson] = useState(false);
  const [restoreReport, setRestoreReport] = useState<{
    restoredCount: number;
    skippedActiveCount: number;
    failedCount: number;
    details: string[];
  } | null>(null);

  const autoCheckRanRef = useRef(false);

  const refreshArchivedRecords = useCallback(async () => {
    if (!isAdmin || !isFirebaseShopOwner) return;
    setLoadingArchived(true);
    try {
      const list = await fetchAllArchivedRecordsFromFirestore();
      setArchivedRecords(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load archived records.');
    } finally {
      setLoadingArchived(false);
    }
  }, [isAdmin, isFirebaseShopOwner]);

  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner) return;

    const unsubBackups = subscribeToDataBackups((items) => {
      setBackups(items);
    }, 40);

    const unsubLogs = subscribeToAuditLogs((logs) => {
      setAuditLogs(logs);
    }, 200);

    void refreshArchivedRecords();

    if (!autoCheckRanRef.current) {
      autoCheckRanRef.current = true;
      void checkAndRunDailyAutoBackup().then((res) => {
        if (res.status === 'failed') {
          setAutoBackupError(
            res.errorMessage ||
              'Automatic daily backup verification failed. Please run a manual backup immediately.'
          );
        } else {
          setAutoBackupError(null);
        }
      });
    }

    return () => {
      unsubBackups();
      unsubLogs();
    };
  }, [isAdmin, isFirebaseShopOwner, refreshArchivedRecords]);

  const latestSuccessfulBackup = useMemo(
    () => backups.find((b) => b.status === 'success') ?? null,
    [backups]
  );

  const latestBackup = backups[0] ?? null;

  const backupHealth = useMemo(() => {
    if (!isFirebaseShopOwner) {
      return {
        level: 'disconnected' as const,
        label: 'Cloud Sign-in Needed',
        alertMessage: null as string | null,
      };
    }
    if (autoBackupError || latestBackup?.status === 'failed') {
      const msg =
        autoBackupError ||
        latestBackup?.errorMessage ||
        'Latest Firestore backup check failed. Run a verified backup now.';
      return {
        level: 'failed' as const,
        label: 'Backup Failed',
        alertMessage: `Backup Alert: ${msg}`,
      };
    }
    if (!latestSuccessfulBackup) {
      return {
        level: 'overdue' as const,
        label: 'No Verified Backup Yet',
        alertMessage:
          'No verified Firestore backup snapshot has been recorded yet. Open Backup & Vault to run your first backup.',
      };
    }
    const ageHours = (Date.now() - latestSuccessfulBackup.createdAtMillis) / (1000 * 60 * 60);
    if (ageHours > 26) {
      return {
        level: 'overdue' as const,
        label: 'Backup Overdue (>24h)',
        alertMessage: `Last verified backup was ${Math.floor(ageHours)} hours ago (${latestSuccessfulBackup.createdAt}). Please run a backup now.`,
      };
    }
    return {
      level: 'healthy' as const,
      label: 'Protected & Verified',
      alertMessage: null as string | null,
    };
  }, [isFirebaseShopOwner, autoBackupError, latestBackup, latestSuccessfulBackup]);

  useEffect(() => {
    if (onBackupAlertChange) {
      onBackupAlertChange(backupHealth.alertMessage);
    }
  }, [backupHealth.alertMessage, onBackupAlertChange]);

  const filteredArchived = useMemo(() => {
    const q = archiveSearch.trim().toLowerCase();
    return archivedRecords.filter((item) => {
      if (archiveCategory !== 'all' && item.category !== archiveCategory) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.collectionLabel.toLowerCase().includes(q) ||
        item.archivedBy.toLowerCase().includes(q) ||
        item.docId.toLowerCase().includes(q)
      );
    });
  }, [archivedRecords, archiveCategory, archiveSearch]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditActionFilter !== 'all' && log.action !== auditActionFilter) return false;
      if (auditCollectionFilter !== 'all' && log.collectionName !== auditCollectionFilter) {
        return false;
      }
      if (!q) return true;
      return (
        log.recordLabel.toLowerCase().includes(q) ||
        log.collectionName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.reason.toLowerCase().includes(q) ||
        log.recordId.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditActionFilter, auditCollectionFilter, auditSearch]);

  if (!isAdmin) return null;

  const handleRunBackup = async (triggerDownload: boolean) => {
    if (!isFirebaseShopOwner) {
      setError('Sign in with the Shop Owner Google account to run a verified Firestore backup.');
      return;
    }
    setRunningBackup(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await runVerifiedFirestoreBackup({
        backupType: 'manual_export',
        triggerDownload,
      });
      if (res.ok && res.record) {
        setAutoBackupError(null);
        setFeedback(
          triggerDownload
            ? `Verified backup completed (${res.record.totalRecords} records across ${PROTECTED_COLLECTIONS.length} collections). Checksum: ${res.record.checksum}. JSON file downloaded.`
            : `Cloud snapshot verified & logged (${res.record.totalRecords} records, checksum ${res.record.checksum}).`
        );
      } else {
        const msg = res.errorMessage || 'Backup failed. Check your internet connection and retry.';
        setAutoBackupError(msg);
        setError(msg);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not complete backup.';
      setAutoBackupError(msg);
      setError(msg);
    } finally {
      setRunningBackup(false);
    }
  };

  const handleRestoreArchived = async (item: ArchivedRecordItem) => {
    const key = `${item.collectionName}:${item.docId}`;
    setRestoringDocKey(key);
    setError(null);
    setFeedback(null);
    try {
      await restoreArchivedRecordInFirestore(
        item,
        'Restored by Admin from Data Backup & Recovery console'
      );
      setConfirmRestoreKey(null);
      setArchivedRecords((prev) =>
        prev.filter((r) => !(r.collectionName === item.collectionName && r.docId === item.docId))
      );
      setFeedback(
        `Restored "${item.title}" (${item.collectionLabel}) back to active Firestore records and logged audit event.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to restore archived record.');
    } finally {
      setRestoringDocKey(null);
    }
  };

  const handleBackupFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setError(null);
    setFeedback(null);
    setRestoreReport(null);
    setConfirmJsonRestore(false);
    if (!file) {
      setUploadedJsonRaw(null);
      setUploadedSummary(null);
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        app?: string;
        exportedAtIst?: string;
        exportedAt?: string;
        totalRecords?: number;
        checksum?: string;
        collections?: Record<string, unknown[]>;
      };
      if (!parsed || typeof parsed !== 'object' || !parsed.collections) {
        throw new Error('This file is not a valid AM Designs Firestore backup JSON snapshot.');
      }
      const collectionKeys = Object.keys(parsed.collections);
      const computedTotal = collectionKeys.reduce(
        (sum, k) => sum + (Array.isArray(parsed.collections?.[k]) ? parsed.collections![k].length : 0),
        0
      );
      setUploadedJsonRaw(text);
      setUploadedSummary({
        fileName: file.name,
        exportedAt: parsed.exportedAtIst || parsed.exportedAt || 'Unknown date',
        totalRecords: typeof parsed.totalRecords === 'number' ? parsed.totalRecords : computedTotal,
        checksum: parsed.checksum || 'N/A',
        collectionCount: collectionKeys.length,
      });
    } catch (err) {
      setUploadedJsonRaw(null);
      setUploadedSummary(null);
      setError(err instanceof Error ? err.message : 'Unable to parse backup JSON file.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleExecuteJsonRestore = async () => {
    if (!uploadedJsonRaw || !isFirebaseShopOwner) return;
    setRestoringJson(true);
    setError(null);
    setFeedback(null);
    try {
      const report = await restoreFromBackupJsonNonDestructive(uploadedJsonRaw);
      setRestoreReport(report);
      setConfirmJsonRestore(false);
      setFeedback(
        `Non-destructive restore complete: ${report.restoredCount} missing/archived records restored, ${report.skippedActiveCount} active records preserved untouched.`
      );
      await refreshArchivedRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed. Existing active data was not altered.');
    } finally {
      setRestoringJson(false);
    }
  };

  const handleCopyCommand = async (kind: 'pitr' | 'schedule', cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(kind);
      window.setTimeout(() => setCopiedCmd(null), 2000);
    } catch {
      setError('Could not copy command automatically. Please highlight and copy it manually.');
    }
  };

  const actionBadgeStyle = (action: AuditActionType) => {
    switch (action) {
      case 'create':
        return 'bg-emerald-100 text-emerald-900 border-emerald-200';
      case 'update':
        return 'bg-blue-100 text-blue-900 border-blue-200';
      case 'archive':
        return 'bg-amber-100 text-amber-950 border-amber-300';
      case 'restore':
        return 'bg-violet-100 text-violet-900 border-violet-200';
      case 'backup':
        return 'bg-cyan-100 text-cyan-900 border-cyan-200';
      default:
        return 'bg-slate-100 text-slate-800 border-slate-200';
    }
  };

  return (
    <section
      id="data-protection"
      className="relative border-b border-indigo-200/70 bg-gradient-to-b from-emerald-50/30 via-[#F7F8FF] to-cyan-50/35 py-6 sm:py-8 print:hidden"
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-indigo-200/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 via-teal-600 to-cyan-600 text-white shadow-md shadow-emerald-500/25">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[11px] font-extrabold tracking-wide text-emerald-700 uppercase">
                Permanent Data Storage &amp; Protection · Admin Vault
              </p>
              <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                Data Backup, Archive Recovery &amp; Audit History
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={runningBackup || !isFirebaseShopOwner}
              onClick={() => void handleRunBackup(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-500/20 transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{runningBackup ? 'Backing Up...' : 'Run Verified Backup & Download JSON'}</span>
            </button>
            <button
              type="button"
              disabled={runningBackup || !isFirebaseShopOwner}
              onClick={() => void handleRunBackup(false)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3.5 py-2 text-xs font-bold text-teal-900 shadow-2xs transition-colors hover:bg-teal-50 disabled:opacity-60 whitespace-nowrap"
            >
              <Database className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Verify Cloud Snapshot</span>
            </button>
          </div>
        </div>

        {/* Cloud Auth Banner if Firebase Owner Not Signed In */}
        {!isFirebaseShopOwner && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                <strong>Shop Owner Firebase Sign-in Required:</strong> Connect your authorized Shop
                Owner Google account to view Firestore backup logs, restore archived records, and
                inspect immutable audit history.
              </span>
            </div>
            <button
              type="button"
              disabled={signingIn}
              onClick={() => void connectCloudOwnerSync()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
            >
              <span>{signingIn ? 'Connecting...' : 'Connect Google Owner Sync'}</span>
            </button>
          </div>
        )}

        {/* Explicit Backup Alert Banner when Failed or Overdue */}
        {backupHealth.alertMessage && (
          <div
            role="alert"
            className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
              backupHealth.level === 'failed'
                ? 'border-rose-300 bg-rose-50 text-rose-950'
                : 'border-amber-300 bg-amber-50 text-amber-950'
            }`}
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-semibold">{backupHealth.alertMessage}</span>
            </div>
            <button
              type="button"
              disabled={runningBackup || !isFirebaseShopOwner}
              onClick={() => void handleRunBackup(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Run Backup Now</span>
            </button>
          </div>
        )}

        {/* Inline Feedback / Error Banners */}
        {feedback && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}
        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Summary KPI Cards */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-emerald-200/80 bg-white/90 p-4 shadow-2xs">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Last Successful Backup
            </p>
            <p className="mt-1.5 font-display text-base font-extrabold text-slate-950">
              {latestSuccessfulBackup ? latestSuccessfulBackup.createdAt : 'Not Yet Recorded'}
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              {latestSuccessfulBackup
                ? `${latestSuccessfulBackup.totalRecords} records · Checksum ${latestSuccessfulBackup.checksum.slice(0, 12)}`
                : 'Click "Run Verified Backup" above to log your first verified snapshot.'}
            </p>
          </div>

          <div className="rounded-2xl border border-indigo-200/80 bg-white/90 p-4 shadow-2xs">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Backup &amp; Protection Status
            </p>
            <div className="mt-1.5 flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                  backupHealth.level === 'healthy'
                    ? 'bg-emerald-100 text-emerald-900'
                    : backupHealth.level === 'failed'
                      ? 'bg-rose-100 text-rose-900'
                      : 'bg-amber-100 text-amber-900'
                }`}
              >
                {backupHealth.label}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600">
              Permanent deletion disabled in Firestore Rules (<code className="font-mono">allow delete: if false</code>)
            </p>
          </div>

          <div className="rounded-2xl border border-amber-200/80 bg-white/90 p-4 shadow-2xs">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Archived Records (Recoverable)
            </p>
            <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums text-amber-900">
              {archivedRecords.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Safely stored across {PROTECTED_COLLECTIONS.length} protected Firestore collections
            </p>
          </div>

          <div className="rounded-2xl border border-cyan-200/80 bg-white/90 p-4 shadow-2xs">
            <p className="text-[11px] font-bold tracking-wide text-slate-500 uppercase">
              Immutable Audit Log Events
            </p>
            <p className="mt-1.5 font-display text-2xl font-extrabold tabular-nums text-cyan-950">
              {auditLogs.length}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-600">
              Append-only trail of every create, edit, archive, restore &amp; backup
            </p>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Data protection sections"
          className="mt-5 flex flex-wrap items-center gap-1.5 rounded-2xl border border-indigo-200/70 bg-white/85 p-1.5 shadow-2xs"
        >
          {(
            [
              { id: 'overview', label: 'Backup Status & Snapshots', icon: Database },
              {
                id: 'archived',
                label: `Archived Records (${archivedRecords.length})`,
                icon: ArchiveRestore,
              },
              { id: 'audit', label: `Data Activity History (${auditLogs.length})`, icon: History },
              {
                id: 'recovery',
                label: 'Restore Procedure & Firebase Console Setup',
                icon: Terminal,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  selected
                    ? 'bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-indigo-50/80 hover:text-slate-950'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: BACKUP STATUS & SNAPSHOTS */}
        {activeTab === 'overview' && (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Backup History Table */}
            <div className="rounded-2xl border border-indigo-200/70 bg-white/95 p-4 shadow-2xs lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-display text-base font-extrabold text-slate-950">
                    Verified Firestore Backup History
                  </h3>
                  <p className="text-xs text-slate-600">
                    Logged permanently in <code className="font-mono">/data_backups</code> with
                    SHA-256 integrity checksums.
                  </p>
                </div>
                <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                  Append-Only Log
                </span>
              </div>

              {backups.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No verified backup snapshots logged yet. Click{' '}
                  <strong>Run Verified Backup &amp; Download JSON</strong> above to create your
                  first complete backup copy.
                </div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase">
                      <tr>
                        <th className="px-3 py-2">Date &amp; Time (IST)</th>
                        <th className="px-3 py-2">Trigger</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Records</th>
                        <th className="px-3 py-2">Checksum / Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {backups.map((bkp) => (
                        <tr key={bkp.id} className="hover:bg-slate-50/70">
                          <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                            {bkp.createdAt || '—'}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
                              {bkp.backupType === 'daily_auto'
                                ? 'Daily Auto Check'
                                : bkp.backupType === 'pre_restore'
                                  ? 'Pre-Restore Safety'
                                  : 'Manual Export'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {bkp.status === 'success' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Success
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-900">
                                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                Failed
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-800">
                            {bkp.totalRecords}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600">
                            {bkp.status === 'failed' ? (
                              <span className="font-semibold text-rose-700">
                                {bkp.errorMessage || 'Backup failed'}
                              </span>
                            ) : (
                              <span className="font-mono">{bkp.checksum.slice(0, 16) || '—'}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Honest Backup & Protection Status Matrix */}
            <div className="space-y-4 lg:col-span-4">
              <div className="rounded-2xl border border-emerald-200/80 bg-white/95 p-4 shadow-2xs">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <h3 className="font-display text-sm font-extrabold text-slate-950">
                    Active Protection Guarantees
                  </h3>
                </div>
                <ul className="mt-3 space-y-2 text-xs text-slate-700">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <strong>Permanent Deletion Blocked:</strong> Firestore rules enforce{' '}
                      <code className="font-mono text-[11px]">allow delete: if false</code> on all
                      18 business collections.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <strong>Soft Archive + Reversal Ledger:</strong> Archived sales, expenses, and
                      transactions keep original history intact and post compensating reversal
                      entries.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <strong>App-Level Daily Check + JSON Download:</strong> Automatically verifies
                      a daily snapshot when Admin signs in and alerts Admin if any backup fails.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>
                      <strong>Immutable Audit Trail:</strong> Every create, edit, archive, restore,
                      and backup is logged in append-only <code className="font-mono">/audit_logs</code>.
                    </span>
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-2xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                  <h3 className="font-display text-sm font-extrabold text-amber-950">
                    Requires Firebase Console Setup
                  </h3>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-amber-950">
                  Google Cloud managed server-side <strong>daily scheduled Firestore backups</strong>{' '}
                  and <strong>Point-in-Time Recovery (PITR)</strong> cannot be activated from client
                  code — they must be enabled once in the Firebase / Google Cloud Console (Blaze
                  plan).
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('recovery')}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-800"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>View Exact Console Setup Steps</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ARCHIVED RECORDS & RESTORE */}
        {activeTab === 'archived' && (
          <div className="mt-5 rounded-2xl border border-indigo-200/70 bg-white/95 p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Archived Business Records (Admin-Only Recovery)
                </h3>
                <p className="text-xs text-slate-600">
                  Records archived from Billing, Settlement, Services, Stocks, Nalavariyam, or Staff
                  remain permanently stored in Firestore. Restore any record with one click.
                </p>
              </div>
              <button
                type="button"
                disabled={loadingArchived || !isFirebaseShopOwner}
                onClick={() => void refreshArchivedRecords()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-1.5 text-xs font-bold text-indigo-900 hover:bg-indigo-100 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loadingArchived ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{loadingArchived ? 'Scanning...' : 'Refresh Archive List'}</span>
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={archiveSearch}
                  onChange={(e) => setArchiveSearch(e.target.value)}
                  placeholder="Search archived bills, sales, expenses, services, staff..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'billing', label: 'Billing' },
                  { id: 'settlement', label: 'Settlement' },
                  { id: 'operations', label: 'Operations' },
                  { id: 'staff', label: 'Staff' },
                  { id: 'customers', label: 'Customers' },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setArchiveCategory(cat.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                    archiveCategory === cat.id
                      ? 'bg-emerald-600 text-white'
                      : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {loadingArchived ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Scanning protected Firestore collections for archived records...
              </div>
            ) : filteredArchived.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No archived records match your filter. Whenever Admin archives a bill, sale,
                expense, service, or staff entry, it will appear here safely for recovery.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Module</th>
                      <th className="px-3 py-2">Record Details</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                      <th className="px-3 py-2">Archived At &amp; By</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredArchived.map((item) => {
                      const rowKey = `${item.collectionName}:${item.docId}`;
                      const isConfirming = confirmRestoreKey === rowKey;
                      const isRestoring = restoringDocKey === rowKey;
                      return (
                        <tr key={rowKey} className="hover:bg-amber-50/40">
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                              {item.collectionLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <p className="font-bold text-slate-900">{item.title}</p>
                            <p className="text-[11px] text-slate-600">{item.subtitle}</p>
                            {item.archiveReason && (
                              <p className="text-[11px] text-amber-800">
                                Reason: {item.archiveReason}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                            {item.amountLabel ?? '—'}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-600">
                            <p className="font-semibold text-slate-800">{item.archivedAt}</p>
                            <p>{item.archivedBy}</p>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {isConfirming ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => void handleRestoreArchived(item)}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                >
                                  {isRestoring ? 'Restoring...' : 'Confirm Restore'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isRestoring}
                                  onClick={() => setConfirmRestoreKey(null)}
                                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRestoreKey(rowKey)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                              >
                                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                <span>Restore</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: IMMUTABLE DATA ACTIVITY & AUDIT HISTORY */}
        {activeTab === 'audit' && (
          <div className="mt-5 rounded-2xl border border-indigo-200/70 bg-white/95 p-4 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Real-Time Audit &amp; Data Activity History
                </h3>
                <p className="text-xs text-slate-600">
                  Tamper-resistant append-only log showing who created, edited, archived, restored,
                  or backed up every business record.
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search by record, email, collection, or reason..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value as 'all' | AuditActionType)}
                aria-label="Filter by audit action"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="all">All Actions</option>
                <option value="create">Create</option>
                <option value="update">Edit / Update</option>
                <option value="archive">Archive</option>
                <option value="restore">Restore</option>
                <option value="backup">Backup</option>
              </select>

              <select
                value={auditCollectionFilter}
                onChange={(e) => setAuditCollectionFilter(e.target.value)}
                aria-label="Filter by collection"
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                <option value="all">All Collections</option>
                {PROTECTED_COLLECTIONS.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.label}
                  </option>
                ))}
                <option value="data_backups">Data Backups</option>
              </select>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No audit events match your filter yet. New saves, edits, archives, restores, and
                backups appear here in real time.
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="px-3 py-2">Date &amp; Time (IST)</th>
                      <th className="px-3 py-2">Action</th>
                      <th className="px-3 py-2">Collection &amp; Record</th>
                      <th className="px-3 py-2">Actor</th>
                      <th className="px-3 py-2">Changes (Previous → Updated)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAuditLogs.map((log) => (
                      <tr key={log.id} className="align-top hover:bg-slate-50/70">
                        <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {log.timestampLabel || '—'}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${actionBadgeStyle(
                              log.action
                            )}`}
                          >
                            {log.action}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900">{log.recordLabel || log.recordId}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {log.collectionName}/{log.recordId}
                          </p>
                          {log.reason && (
                            <p className="mt-0.5 text-[11px] text-indigo-800">{log.reason}</p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-slate-700 whitespace-nowrap">
                          <p className="font-bold text-slate-900">{log.actorName}</p>
                          <p className="text-slate-500">
                            {log.actorEmail} ({log.actorRole})
                          </p>
                        </td>
                        <td className="max-w-md px-3 py-2.5 text-[11px] text-slate-600">
                          {log.previousSummary && (
                            <p className="mb-1 break-all rounded bg-amber-50 px-2 py-1 text-amber-950">
                              <strong>Prev:</strong> {log.previousSummary}
                            </p>
                          )}
                          {log.updatedSummary && (
                            <p className="break-all rounded bg-emerald-50 px-2 py-1 text-emerald-950">
                              <strong>Updated:</strong> {log.updatedSummary}
                            </p>
                          )}
                          {!log.previousSummary && !log.updatedSummary && <span>—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: RESTORE PROCEDURE & FIREBASE CONSOLE SETUP */}
        {activeTab === 'recovery' && (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Non-Destructive JSON Restore */}
            <div className="rounded-2xl border border-indigo-200/80 bg-white/95 p-5 shadow-2xs lg:col-span-6">
              <div className="flex items-center gap-2">
                <FileJson className="h-5 w-5 text-emerald-700" aria-hidden="true" />
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Non-Destructive Backup JSON Restore
                </h3>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Upload a verified JSON backup file downloaded from this Admin Vault.{' '}
                <strong>Existing active Firestore records are NEVER overwritten</strong> — only
                missing documents or archived records are restored, and a{' '}
                <code className="font-mono">pre_restore</code> safety backup is recorded first.
              </p>

              <div className="mt-4">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleBackupFileSelected(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={!isFirebaseShopOwner || restoringJson}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-dashed border-emerald-400 bg-emerald-50/70 px-4 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Select Verified Backup JSON File</span>
                </button>
              </div>

              {uploadedSummary && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 text-xs">
                  <p className="font-bold text-emerald-950">{uploadedSummary.fileName}</p>
                  <p className="mt-1 text-slate-700">
                    Exported: <strong>{uploadedSummary.exportedAt}</strong> · Records:{' '}
                    <strong>{uploadedSummary.totalRecords}</strong> ({uploadedSummary.collectionCount}{' '}
                    collections)
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                    Checksum: {uploadedSummary.checksum}
                  </p>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {confirmJsonRestore ? (
                      <>
                        <button
                          type="button"
                          disabled={restoringJson}
                          onClick={() => void handleExecuteJsonRestore()}
                          className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                        >
                          {restoringJson
                            ? 'Restoring Safely...'
                            : 'Confirm Non-Destructive Restore'}
                        </button>
                        <button
                          type="button"
                          disabled={restoringJson}
                          onClick={() => setConfirmJsonRestore(false)}
                          className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmJsonRestore(true)}
                        className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        Restore Missing &amp; Archived Records
                      </button>
                    )}
                  </div>
                </div>
              )}

              {restoreReport && (
                <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs text-indigo-950">
                  <p className="font-bold">Restore Summary:</p>
                  <p className="mt-1">
                    Restored: <strong>{restoreReport.restoredCount}</strong> · Active Preserved:{' '}
                    <strong>{restoreReport.skippedActiveCount}</strong> · Skipped/Errors:{' '}
                    <strong>{restoreReport.failedCount}</strong>
                  </p>
                  {restoreReport.details.length > 0 && (
                    <p className="mt-1 text-[11px] text-slate-700">
                      {restoreReport.details.join(' · ')}
                    </p>
                  )}
                </div>
              )}

              {/* Documented Step-by-Step Restore Procedure */}
              <div className="mt-5 border-t border-slate-200 pt-4">
                <h4 className="font-display text-sm font-extrabold text-slate-950">
                  Documented Database Restore Procedure
                </h4>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-700">
                  <li>
                    <strong>Single Archived Record Recovery:</strong> Open the{' '}
                    <em>Archived Records</em> tab above, locate the bill, sale, expense, service, or
                    staff record, and click <strong>Restore</strong>.
                  </li>
                  <li>
                    <strong>Multi-Record JSON Snapshot Recovery:</strong> Download weekly copies
                    using <em>Run Verified Backup &amp; Download JSON</em> and store them on Google
                    Drive / external USB. To recover, upload the JSON file above — active live data
                    is never overwritten.
                  </li>
                  <li>
                    <strong>Full Disaster Recovery (Firebase Console):</strong> Once Cloud Scheduled
                    Backups are enabled in Firebase Console, open{' '}
                    <em>Firestore Database → Backups</em>, select a healthy daily backup, and choose{' '}
                    <strong>Restore to a new database</strong> to verify before switching.
                  </li>
                </ol>
              </div>
            </div>

            {/* Firebase / Google Cloud Console Required Setup */}
            <div className="rounded-2xl border border-amber-300 bg-white/95 p-5 shadow-2xs lg:col-span-6">
              <div className="flex items-center gap-2">
                <Terminal className="h-5 w-5 text-amber-700" aria-hidden="true" />
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Firebase Console / Google Cloud Backup Setup
                </h3>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                To add <strong>Google Cloud server-side daily backups</strong> and{' '}
                <strong>7-day Point-in-Time Recovery (PITR)</strong> on top of this app&apos;s
                built-in vault protection, complete these steps once in Google Cloud Console (Blaze
                billing plan required):
              </p>

              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-bold text-slate-900">Target Project &amp; Database</p>
                <p className="mt-1 font-mono text-[11px] text-slate-700">
                  Project ID: {FIREBASE_PROJECT_ID}
                </p>
                <p className="font-mono text-[11px] text-slate-700 break-all">
                  Database ID: {FIRESTORE_DATABASE_ID}
                </p>
              </div>

              <div className="mt-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      1. Enable Point-in-Time Recovery (PITR)
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyCommand('pitr', GCLOUD_PITR_CMD)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                      <span>{copiedCmd === 'pitr' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="mt-1 overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-emerald-300">
                    {GCLOUD_PITR_CMD}
                  </pre>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900">
                      2. Create Daily Automated Firestore Backup Schedule (14-Day Retention)
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleCopyCommand('schedule', GCLOUD_DAILY_SCHEDULE_CMD)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                      <span>{copiedCmd === 'schedule' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <pre className="mt-1 overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-cyan-300">
                    {GCLOUD_DAILY_SCHEDULE_CMD}
                  </pre>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                  <p className="font-bold">3. Enable Cloud Monitoring Alerts (Optional)</p>
                  <p className="mt-1 leading-relaxed">
                    In Google Cloud Console → <em>Monitoring → Alerting</em>, create an email alert
                    on Firestore backup schedule failures and set a monthly billing budget alert for{' '}
                    <code className="font-mono">{FIREBASE_PROJECT_ID}</code>.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
