import { Download, Eye, FileText, Paperclip, Trash2, Upload, X } from 'lucide-react';
import { useRef, type ChangeEvent } from 'react';
import {
  isPdfDocumentDataUrl,
  isSafeStaffDocumentDataUrl,
  triggerStaffDocumentDownload,
} from '../utils/staffDocumentAttachment';

export interface StaffPreviewDocument {
  title: string;
  dataUrl: string;
  fileName: string;
}

interface StaffDocumentUploadCardProps {
  label: string;
  helperText: string;
  dataUrl: string;
  fileName: string;
  busy?: boolean;
  accent?: 'emerald' | 'blue' | 'violet';
  onFileSelected: (file: File) => void;
  onRemove: () => void;
  onPreview: (doc: StaffPreviewDocument) => void;
}

const ACCENT_MAP = {
  emerald: {
    border: 'border-emerald-200 bg-emerald-50/40',
    badge: 'bg-emerald-100 text-emerald-900',
    button: 'bg-emerald-700 hover:bg-emerald-800 text-white',
  },
  blue: {
    border: 'border-blue-200 bg-blue-50/40',
    badge: 'bg-blue-100 text-blue-900',
    button: 'bg-blue-700 hover:bg-blue-800 text-white',
  },
  violet: {
    border: 'border-violet-200 bg-violet-50/40',
    badge: 'bg-violet-100 text-violet-900',
    button: 'bg-violet-700 hover:bg-violet-800 text-white',
  },
} as const;

export function StaffDocumentUploadCard({
  label,
  helperText,
  dataUrl,
  fileName,
  busy = false,
  accent = 'blue',
  onFileSelected,
  onRemove,
  onPreview,
}: StaffDocumentUploadCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const styles = ACCENT_MAP[accent];
  const hasFile = isSafeStaffDocumentDataUrl(dataUrl);
  const isPdf = hasFile && isPdfDocumentDataUrl(dataUrl);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onFileSelected(file);
    }
    e.target.value = '';
  };

  return (
    <div className={`rounded-xl border p-3.5 ${styles.border}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {hasFile ? (
            isPdf ? (
              <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700">
                <FileText className="h-5 w-5" aria-hidden="true" />
                <span className="mt-0.5 text-[9px] font-extrabold uppercase">PDF</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onPreview({
                    title: label,
                    dataUrl,
                    fileName: fileName || 'document.jpg',
                  })
                }
                className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xs"
                title="Click to view full document"
              >
                <img
                  src={dataUrl}
                  alt={label}
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                />
              </button>
            )
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white text-slate-400">
              <Paperclip className="h-5 w-5" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-xs font-bold text-slate-900">{label}</p>
              {hasFile && (
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${styles.badge}`}>
                  Attached
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-slate-600">
              {hasFile ? fileName || 'Attached file' : helperText}
            </p>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,application/pdf"
          onChange={handleChange}
          className="hidden"
        />

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${styles.button}`}
          >
            <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{busy ? 'Attaching...' : hasFile ? 'Replace File' : 'Attach File'}</span>
          </button>

          {hasFile && (
            <>
              {!isPdf && (
                <button
                  type="button"
                  onClick={() =>
                    onPreview({
                      title: label,
                      dataUrl,
                      fileName: fileName || 'document.jpg',
                    })
                  }
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>View</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  triggerStaffDocumentDownload(
                    dataUrl,
                    fileName || (isPdf ? 'document.pdf' : 'document.jpg')
                  )
                }
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={onRemove}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                title="Remove attachment"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Remove</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface StaffDocumentViewerRowProps {
  label: string;
  dataUrl?: string;
  fileName?: string;
  onPreview: (doc: StaffPreviewDocument) => void;
}

export function StaffDocumentViewerRow({
  label,
  dataUrl,
  fileName,
  onPreview,
}: StaffDocumentViewerRowProps) {
  const hasFile = isSafeStaffDocumentDataUrl(dataUrl);
  if (!hasFile || !dataUrl) {
    return (
      <div className="mt-2 flex items-center gap-2 rounded-lg border border-dashed border-slate-200 bg-white/80 px-2.5 py-2 text-[11px] text-slate-500">
        <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
        <span>No file attached</span>
      </div>
    );
  }

  const isPdf = isPdfDocumentDataUrl(dataUrl);
  const safeName = fileName || (isPdf ? `${label}.pdf` : `${label}.jpg`);

  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-2">
      <div className="flex min-w-0 items-center gap-2.5">
        {isPdf ? (
          <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700">
            <FileText className="h-4 w-4" aria-hidden="true" />
            <span className="text-[8px] font-extrabold uppercase">PDF</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onPreview({ title: label, dataUrl, fileName: safeName })}
            className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-300 bg-slate-100"
            title="Click to enlarge"
          >
            <img src={dataUrl} alt={label} className="h-full w-full object-cover" />
          </button>
        )}
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold text-slate-900">{safeName}</p>
          <p className="text-[10px] text-emerald-700 font-medium">
            {isPdf ? 'PDF Document Attached' : 'Image Document Attached'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {!isPdf && (
          <button
            type="button"
            onClick={() => onPreview({ title: label, dataUrl, fileName: safeName })}
            className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Eye className="h-3 w-3" aria-hidden="true" />
            <span>View</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => triggerStaffDocumentDownload(dataUrl, safeName)}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Download</span>
        </button>
      </div>
    </div>
  );
}

interface StaffDocumentPreviewModalProps {
  doc: StaffPreviewDocument | null;
  onClose: () => void;
}

export function StaffDocumentPreviewModal({ doc, onClose }: StaffDocumentPreviewModalProps) {
  if (!doc || !isSafeStaffDocumentDataUrl(doc.dataUrl)) return null;
  const isPdf = isPdfDocumentDataUrl(doc.dataUrl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={doc.title}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm print:hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-white shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-900 px-4 py-3 text-white">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{doc.title}</p>
            <p className="truncate text-[11px] text-slate-300">{doc.fileName}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => triggerStaffDocumentDownload(doc.dataUrl, doc.fileName)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close document preview"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 items-center justify-center overflow-auto bg-slate-100 p-4">
          {isPdf ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <FileText className="h-12 w-12 text-rose-600" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-900">{doc.fileName}</p>
              <p className="max-w-sm text-xs text-slate-600">
                Click the Download button above to open and print this PDF file on your device.
              </p>
            </div>
          ) : (
            <img
              src={doc.dataUrl}
              alt={doc.title}
              className="max-h-[76vh] max-w-full rounded-lg border border-slate-200 bg-white object-contain shadow-sm"
            />
          )}
        </div>
      </div>
    </div>
  );
}
