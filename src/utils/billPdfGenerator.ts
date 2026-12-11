import { jsPDF } from 'jspdf';
import { BUSINESS_INFO } from '../data/businessData';

export type BillPaperSizeId =
  | 'a4'
  | 'a5'
  | 'a3'
  | 'a6'
  | 'letter'
  | 'legal'
  | 'thermal-80'
  | 'thermal-58';

export type BillPrintOrientation = 'portrait' | 'landscape';

export interface BillPaperSizeSpec {
  id: BillPaperSizeId;
  label: string;
  shortLabel: string;
  dimensionsLabel: string;
  widthMm: number;
  heightMm: number;
  category: 'sheet' | 'thermal';
  marginMm: number;
  supportsLandscape: boolean;
  cssPageToken: string;
  description: string;
}

export const BILL_PAPER_SIZES: readonly BillPaperSizeSpec[] = [
  {
    id: 'a4',
    label: 'A4 Standard',
    shortLabel: 'A4',
    dimensionsLabel: '210 × 297 mm',
    widthMm: 210,
    heightMm: 297,
    category: 'sheet',
    marginMm: 9,
    supportsLandscape: true,
    cssPageToken: 'A4',
    description: 'Standard office laser & inkjet invoice',
  },
  {
    id: 'a5',
    label: 'A5 Half-Sheet',
    shortLabel: 'A5',
    dimensionsLabel: '148 × 210 mm',
    widthMm: 148,
    heightMm: 210,
    category: 'sheet',
    marginMm: 7,
    supportsLandscape: true,
    cssPageToken: 'A5',
    description: 'Compact half-A4 counter receipt',
  },
  {
    id: 'a3',
    label: 'A3 Large Sheet',
    shortLabel: 'A3',
    dimensionsLabel: '297 × 420 mm',
    widthMm: 297,
    heightMm: 420,
    category: 'sheet',
    marginMm: 12,
    supportsLandscape: true,
    cssPageToken: 'A3',
    description: 'Large studio & itemized project bill',
  },
  {
    id: 'a6',
    label: 'A6 Pocket Card',
    shortLabel: 'A6',
    dimensionsLabel: '105 × 148 mm',
    widthMm: 105,
    heightMm: 148,
    category: 'sheet',
    marginMm: 4.5,
    supportsLandscape: true,
    cssPageToken: '105mm 148mm',
    description: 'Quarter-A4 mini slip / sticker size',
  },
  {
    id: 'letter',
    label: 'US Letter',
    shortLabel: 'Letter',
    dimensionsLabel: '215.9 × 279.4 mm',
    widthMm: 215.9,
    heightMm: 279.4,
    category: 'sheet',
    marginMm: 9,
    supportsLandscape: true,
    cssPageToken: 'letter',
    description: 'North American / corporate standard',
  },
  {
    id: 'legal',
    label: 'Legal Sheet',
    shortLabel: 'Legal',
    dimensionsLabel: '215.9 × 355.6 mm',
    widthMm: 215.9,
    heightMm: 355.6,
    category: 'sheet',
    marginMm: 9,
    supportsLandscape: true,
    cssPageToken: 'legal',
    description: 'Tall registration & document bill sheet',
  },
  {
    id: 'thermal-80',
    label: '80mm Thermal POS',
    shortLabel: '80mm',
    dimensionsLabel: '80 × Auto mm',
    widthMm: 80,
    heightMm: 210,
    category: 'thermal',
    marginMm: 3,
    supportsLandscape: false,
    cssPageToken: '80mm auto',
    description: 'Standard supermarket POS thermal roll',
  },
  {
    id: 'thermal-58',
    label: '58mm Mini Thermal',
    shortLabel: '58mm',
    dimensionsLabel: '58 × Auto mm',
    widthMm: 58,
    heightMm: 195,
    category: 'thermal',
    marginMm: 2.5,
    supportsLandscape: false,
    cssPageToken: '58mm auto',
    description: 'Portable Bluetooth mini receipt printer',
  },
] as const;

export interface BillPrintableItem {
  name: string;
  qty: number;
  rate: string;
}

export interface BillPrintPayload {
  billNumber: string;
  billDateTime: string;
  customerName: string;
  customerPhone: string;
  paymentMode: string;
  paymentStatus: string;
  items: BillPrintableItem[];
  subtotal: number;
  hasPricedItem: boolean;
  totalDiscountOnBill: number;
  netPayable: number;
  creditsEarned: number;
  notes: string;
  upiId: string;
  qrImageSrc: string;
  stampImageSrc: string;
  logoImageSrc?: string;
  showQr: boolean;
  paidAmount?: number;
  paymentVerified?: boolean;
  paymentTransactionId?: string;
  paymentUtr?: string;
  paymentDate?: string;
}

const DEFAULT_STUDIO_LOGO_SRC = '/assets/am-logo-transparent.png';

function normalizePdfPaymentStatus(raw?: string): 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED' {
  const upper = (raw ?? '').trim().toUpperCase();
  if (upper === 'PAID') return 'PAID';
  if (upper === 'PARTIALLY PAID' || upper === 'PARTIAL') return 'PARTIALLY PAID';
  if (upper === 'CANCELLED' || upper === 'CANCELED') return 'CANCELLED';
  return 'PENDING';
}

function getPdfStatusRgb(status: 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED'): [number, number, number] {
  if (status === 'PAID') return [4, 120, 87];
  if (status === 'PARTIALLY PAID') return [29, 78, 216];
  if (status === 'CANCELLED') return [190, 18, 60];
  return [180, 83, 9];
}

export function getPaperSizeSpec(sizeId: BillPaperSizeId): BillPaperSizeSpec {
  return BILL_PAPER_SIZES.find((s) => s.id === sizeId) ?? BILL_PAPER_SIZES[0];
}

export function getEffectivePageDimensions(
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): {
  spec: BillPaperSizeSpec;
  widthMm: number;
  heightMm: number;
  effectiveOrientation: BillPrintOrientation;
  cssPageSize: string;
  previewMaxWidthPx: number;
} {
  const spec = getPaperSizeSpec(sizeId);
  const effectiveOrientation: BillPrintOrientation = spec.supportsLandscape
    ? orientation
    : 'portrait';

  const widthMm =
    effectiveOrientation === 'landscape' ? spec.heightMm : spec.widthMm;
  const heightMm =
    effectiveOrientation === 'landscape' ? spec.widthMm : spec.heightMm;

  const cssPageSize =
    spec.category === 'thermal'
      ? `${spec.widthMm}mm auto`
      : spec.id === 'a6'
        ? `${widthMm}mm ${heightMm}mm`
        : `${spec.cssPageToken} ${effectiveOrientation}`;

  const previewMaxWidthPx =
    spec.id === 'thermal-58'
      ? 280
      : spec.id === 'thermal-80'
        ? 340
        : spec.id === 'a6' && effectiveOrientation === 'portrait'
          ? 380
          : spec.id === 'a5' && effectiveOrientation === 'portrait'
            ? 480
            : effectiveOrientation === 'landscape'
              ? 820
              : 700;

  return {
    spec,
    widthMm,
    heightMm,
    effectiveOrientation,
    cssPageSize,
    previewMaxWidthPx,
  };
}

const DYNAMIC_STYLE_ELEMENT_ID = 'am-dynamic-bill-page-style';

function getPrintTypographyProfile(
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): {
  isThermal: boolean;
  padPx: string;
  headerPadPx: string;
  h1Px: string;
  billNoPx: string;
  bodyPx: string;
  metaPx: string;
  microPx: string;
  tablePadY: string;
  tablePadX: string;
  totalValPx: string;
  logoPx: string;
  qrPx: string;
  stampPx: string;
  sigWidthPx: string;
  minPageHeightCss: string;
} {
  const isLandscape = orientation === 'landscape';
  switch (sizeId) {
    case 'a3':
      return {
        isThermal: false,
        padPx: '32px',
        headerPadPx: '26px 32px',
        h1Px: '32px',
        billNoPx: '23px',
        bodyPx: '18.5px',
        metaPx: '16px',
        microPx: '14px',
        tablePadY: '14px',
        tablePadX: '14px',
        totalValPx: '34px',
        logoPx: '98px',
        qrPx: '132px',
        stampPx: '168px',
        sigWidthPx: '260px',
        minPageHeightCss: isLandscape ? '268mm' : '390mm',
      };
    case 'legal':
      return {
        isThermal: false,
        padPx: '26px',
        headerPadPx: '22px 26px',
        h1Px: '24px',
        billNoPx: '18px',
        bodyPx: '15px',
        metaPx: '13.5px',
        microPx: '12px',
        tablePadY: '11px',
        tablePadX: '12px',
        totalValPx: '26px',
        logoPx: '76px',
        qrPx: '108px',
        stampPx: '140px',
        sigWidthPx: '220px',
        minPageHeightCss: isLandscape ? '194mm' : '332mm',
      };
    case 'letter':
      return {
        isThermal: false,
        padPx: '24px',
        headerPadPx: '20px 24px',
        h1Px: '23.5px',
        billNoPx: '17.5px',
        bodyPx: '14.5px',
        metaPx: '13px',
        microPx: '11.5px',
        tablePadY: '10px',
        tablePadX: '11px',
        totalValPx: '25px',
        logoPx: '74px',
        qrPx: '104px',
        stampPx: '132px',
        sigWidthPx: '215px',
        minPageHeightCss: isLandscape ? '194mm' : '257mm',
      };
    case 'a5':
      return {
        isThermal: false,
        padPx: '18px',
        headerPadPx: '14px 18px',
        h1Px: '18.5px',
        billNoPx: '14.5px',
        bodyPx: '12.5px',
        metaPx: '11.5px',
        microPx: '10.5px',
        tablePadY: '7.5px',
        tablePadX: '8px',
        totalValPx: '20px',
        logoPx: '58px',
        qrPx: '82px',
        stampPx: '104px',
        sigWidthPx: '175px',
        minPageHeightCss: isLandscape ? '130mm' : '192mm',
      };
    case 'a6':
      return {
        isThermal: false,
        padPx: '12px',
        headerPadPx: '10px 12px',
        h1Px: '14.5px',
        billNoPx: '12px',
        bodyPx: '10.5px',
        metaPx: '9.5px',
        microPx: '8.8px',
        tablePadY: '5.5px',
        tablePadX: '6px',
        totalValPx: '16px',
        logoPx: '44px',
        qrPx: '64px',
        stampPx: '78px',
        sigWidthPx: '136px',
        minPageHeightCss: isLandscape ? '94mm' : '136mm',
      };
    case 'thermal-80':
      return {
        isThermal: true,
        padPx: '10px',
        headerPadPx: '10px',
        h1Px: '16px',
        billNoPx: '13.5px',
        bodyPx: '12.5px',
        metaPx: '11.5px',
        microPx: '10.5px',
        tablePadY: '6px',
        tablePadX: '4px',
        totalValPx: '18px',
        logoPx: '56px',
        qrPx: '92px',
        stampPx: '108px',
        sigWidthPx: '160px',
        minPageHeightCss: 'auto',
      };
    case 'thermal-58':
      return {
        isThermal: true,
        padPx: '7px',
        headerPadPx: '7px',
        h1Px: '13.5px',
        billNoPx: '11.5px',
        bodyPx: '10.8px',
        metaPx: '10px',
        microPx: '9.2px',
        tablePadY: '4.5px',
        tablePadX: '3px',
        totalValPx: '15px',
        logoPx: '46px',
        qrPx: '76px',
        stampPx: '88px',
        sigWidthPx: '135px',
        minPageHeightCss: 'auto',
      };
    case 'a4':
    default:
      return {
        isThermal: false,
        padPx: '24px',
        headerPadPx: '20px 24px',
        h1Px: '23.5px',
        billNoPx: '17.5px',
        bodyPx: '14.5px',
        metaPx: '13px',
        microPx: '11.5px',
        tablePadY: '10px',
        tablePadX: '11px',
        totalValPx: '25px',
        logoPx: '74px',
        qrPx: '106px',
        stampPx: '136px',
        sigWidthPx: '215px',
        minPageHeightCss: isLandscape ? '188mm' : '274mm',
      };
  }
}

export function injectDynamicPrintPageStyle(
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): void {
  if (typeof document === 'undefined') return;
  const { spec, cssPageSize, effectiveOrientation } = getEffectivePageDimensions(
    sizeId,
    orientation
  );
  const p = getPrintTypographyProfile(sizeId, effectiveOrientation);
  let styleEl = document.getElementById(
    DYNAMIC_STYLE_ELEMENT_ID
  ) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = DYNAMIC_STYLE_ELEMENT_ID;
    document.head.appendChild(styleEl);
  }
  const margin = `${spec.marginMm}mm`;

  const sheetLayoutCss = p.isThermal
    ? `
    #printable-bill-sheet {
      width: ${spec.id === 'thermal-58' ? '53mm' : '74mm'} !important;
      max-width: ${spec.id === 'thermal-58' ? '53mm' : '74mm'} !important;
      font-size: ${p.bodyPx} !important;
      line-height: 1.4 !important;
    }
    #printable-bill-sheet .bill-thermal-body { padding: ${p.padPx} !important; }
    #printable-bill-sheet .bill-logo-img { width: ${p.logoPx} !important; height: ${p.logoPx} !important; }
    #printable-bill-sheet .bill-shop-title { font-size: ${p.h1Px} !important; line-height: 1.2 !important; }
    #printable-bill-sheet .bill-meta-text { font-size: ${p.metaPx} !important; }
    #printable-bill-sheet .bill-micro-text { font-size: ${p.microPx} !important; }
    #printable-bill-sheet .bill-items-table { font-size: ${p.bodyPx} !important; }
    #printable-bill-sheet .bill-items-table th,
    #printable-bill-sheet .bill-items-table td { padding: ${p.tablePadY} ${p.tablePadX} !important; }
    #printable-bill-sheet .bill-net-total-val { font-size: ${p.totalValPx} !important; }
    #printable-bill-sheet .bill-qr-img { width: ${p.qrPx} !important; height: ${p.qrPx} !important; }
    #printable-bill-sheet .bill-stamp-img { width: ${p.stampPx} !important; height: ${p.stampPx} !important; }
    `
    : `
    #printable-bill-sheet {
      width: 100% !important;
      max-width: 100% !important;
      min-height: ${p.minPageHeightCss} !important;
      display: flex !important;
      flex-direction: column !important;
      font-size: ${p.bodyPx} !important;
      line-height: 1.45 !important;
    }
    #printable-bill-sheet .bill-sheet-header { padding: ${p.headerPadPx} !important; }
    #printable-bill-sheet .bill-sheet-body {
      padding: ${p.padPx} !important;
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 auto !important;
      gap: 16px !important;
    }
    #printable-bill-sheet .bill-logo-img { width: ${p.logoPx} !important; height: ${p.logoPx} !important; }
    #printable-bill-sheet .bill-shop-title { font-size: ${p.h1Px} !important; line-height: 1.18 !important; }
    #printable-bill-sheet .bill-invoice-no { font-size: ${p.billNoPx} !important; }
    #printable-bill-sheet .bill-meta-card { padding: 14px 16px !important; font-size: ${p.bodyPx} !important; }
    #printable-bill-sheet .bill-meta-text { font-size: ${p.metaPx} !important; }
    #printable-bill-sheet .bill-micro-text { font-size: ${p.microPx} !important; }
    #printable-bill-sheet .bill-items-table { font-size: ${p.bodyPx} !important; }
    #printable-bill-sheet .bill-items-table th { padding: ${p.tablePadY} ${p.tablePadX} !important; font-size: ${p.metaPx} !important; }
    #printable-bill-sheet .bill-items-table td { padding: ${p.tablePadY} ${p.tablePadX} !important; font-size: ${p.bodyPx} !important; }
    #printable-bill-sheet .bill-summary-section { margin-top: auto !important; padding-top: 10px !important; }
    #printable-bill-sheet .bill-net-box { padding: 14px 16px !important; }
    #printable-bill-sheet .bill-net-total-val { font-size: ${p.totalValPx} !important; }
    #printable-bill-sheet .bill-footer-section { padding-top: 16px !important; font-size: ${p.metaPx} !important; }
    #printable-bill-sheet .bill-qr-img { width: ${p.qrPx} !important; height: ${p.qrPx} !important; }
    #printable-bill-sheet .bill-stamp-img { width: ${p.stampPx} !important; height: ${p.stampPx} !important; }
    #printable-bill-sheet .bill-sig-line { width: ${p.sigWidthPx} !important; }
    `;

  styleEl.textContent = `@media print { @page { size: ${cssPageSize}; margin: ${margin}; } ${sheetLayoutCss} }`;
}

export function removeDynamicPrintPageStyle(): void {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(DYNAMIC_STYLE_ELEMENT_ID);
  if (existing) existing.remove();
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toSafeAssetUrl(src: string): string {
  if (src.startsWith('data:image/')) return src;
  if (typeof window !== 'undefined' && src.startsWith('/')) {
    return new URL(src, window.location.origin).href;
  }
  return src;
}

function sanitizeFilenamePart(value: string): string {
  const cleaned = value.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  return cleaned || 'AM-BILL';
}

function formatPdfRs(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe)}`;
}

async function loadImageAsPngDataUrl(
  src: string,
  preserveAlpha = false
): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/png')) return src;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = Math.max(1, img.naturalWidth || 240);
        const h = Math.max(1, img.naturalHeight || 240);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src.startsWith('data:image/') ? src : null);
          return;
        }
        if (!preserveAlpha) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        } else {
          ctx.clearRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(src.startsWith('data:image/') ? src : null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = toSafeAssetUrl(src);
  });
}

async function generateThermalPdf(
  payload: BillPrintPayload,
  spec: BillPaperSizeSpec,
  qrDataUrl: string | null,
  stampDataUrl: string | null,
  logoDataUrl: string | null
): Promise<Blob> {
  const pageWidth = spec.widthMm;
  const margin = spec.marginMm;
  const contentWidth = pageWidth - margin * 2;
  const isMini58 = spec.id === 'thermal-58';
  const normalizedStatus = normalizePdfPaymentStatus(payload.paymentStatus);
  const isVerifiedPaid = normalizedStatus === 'PAID' && Boolean(payload.paymentVerified);

  const baseFont = isMini58 ? 8.6 : 10.2;
  const smallFont = isMini58 ? 7.6 : 9.0;
  const titleFont = isMini58 ? 11.0 : 13.0;
  const lineH = isMini58 ? 4.0 : 4.8;

  // Measure required roll height cleanly using a temporary scratch jsPDF instance
  const measureDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, 280],
  });
  measureDoc.setFontSize(baseFont);

  const itemColW = contentWidth * 0.54;
  const measuredItems = payload.items.map((item) => {
    const wrapped = measureDoc.splitTextToSize(item.name || 'Service', itemColW) as string[];
    return { item, wrapped };
  });

  const itemsTotalHeight = measuredItems.reduce(
    (sum, entry) => sum + Math.max(lineH + 2.0, entry.wrapped.length * lineH + 2.5),
    0
  );

  const logoBlockH = logoDataUrl ? (isMini58 ? 17 : 22) : 0;
  const qrBlockH = payload.showQr && qrDataUrl && !isVerifiedPaid ? (isMini58 ? 29 : 35) : 0;
  const stampBlockH = stampDataUrl ? (isMini58 ? 40 : 50) : 16;
  const notesLines = payload.notes.trim()
    ? (measureDoc.splitTextToSize(`Ref: ${payload.notes.trim()}`, contentWidth) as string[]).length
    : 0;

  const calculatedHeight = Math.max(
    145,
    margin * 2 +
      logoBlockH +
      32 + // shop header
      34 + // invoice & customer meta
      12 + // table header
      Math.max(14, itemsTotalHeight) +
      30 + // totals box
      notesLines * lineH +
      qrBlockH +
      stampBlockH +
      24 // footer
  );

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, calculatedHeight],
    compress: true,
  });

  let y = margin;

  // Top dark accent bar
  doc.setFillColor(29, 78, 216);
  doc.rect(margin, y, contentWidth, 1.8, 'F');
  y += 4;

  // Prominent transparent AM Logo centered
  if (logoDataUrl) {
    const logoSize = isMini58 ? 14.5 : 18.5;
    doc.addImage(logoDataUrl, 'PNG', (pageWidth - logoSize) / 2, y, logoSize, logoSize);
    y += logoSize + 3;
  } else {
    y += 1.5;
  }

  // Shop header (Centered)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(titleFont);
  doc.setTextColor(15, 23, 42);
  const bizLines = doc.splitTextToSize(BUSINESS_INFO.name, contentWidth) as string[];
  for (const line of bizLines) {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += lineH + 0.6;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallFont);
  doc.setTextColor(71, 85, 105);
  doc.text(BUSINESS_INFO.location, pageWidth / 2, y, { align: 'center' });
  y += lineH;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 41, 59);
  doc.text(
    `Ph: ${BUSINESS_INFO.phones[0].display} / ${BUSINESS_INFO.phones[1].display}`,
    pageWidth / 2,
    y,
    { align: 'center' }
  );
  y += 3.5;

  doc.setDrawColor(148, 163, 184);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  // Meta rows
  const metaRows: [string, string][] = [
    ['Bill No', payload.billNumber.trim() || 'AM-2901'],
    ['Date', payload.billDateTime],
    ['Customer', payload.customerName.trim() || 'Walk-in Customer'],
    ...(payload.customerPhone ? [['Mobile', payload.customerPhone] as [string, string]] : []),
    ['Mode', payload.paymentMode.split(' ')[0]],
    ['Status', normalizedStatus],
  ];

  doc.setFontSize(smallFont);
  for (const [label, val] of metaRows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`${label}:`, margin, y);
    doc.setFont('helvetica', 'bold');
    if (label === 'Status') {
      const [r, g, b] = getPdfStatusRgb(normalizedStatus);
      doc.setTextColor(r, g, b);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    const maxChars = isMini58 ? 20 : 25;
    const trimmedVal = val.length > maxChars ? `${val.slice(0, maxChars - 2)}..` : val;
    doc.text(trimmedVal, pageWidth - margin, y, { align: 'right' });
    y += lineH;
  }

  y += 1.2;
  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  // Table header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallFont);
  doc.setTextColor(51, 65, 85);
  doc.text('Service', margin, y);
  doc.text('Qty', margin + itemColW + 5, y, { align: 'center' });
  doc.text('Amount', pageWidth - margin, y, { align: 'right' });
  y += 2.2;
  doc.line(margin, y, pageWidth - margin, y);
  y += 4;

  // Items
  doc.setFontSize(baseFont - 0.5);
  if (measuredItems.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.text('No items added', pageWidth / 2, y, { align: 'center' });
    y += lineH + 2;
  } else {
    for (const { item, wrapped } of measuredItems) {
      const rateNum = Number.parseFloat(item.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? item.qty * rateNum : 0;

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(wrapped, margin, y);
      doc.text(String(item.qty), margin + itemColW + 5, y, { align: 'center' });
      doc.setFont('helvetica', 'bold');
      doc.text(
        validRate ? formatPdfRs(lineAmount) : 'Quote',
        pageWidth - margin,
        y,
        { align: 'right' }
      );
      y += Math.max(lineH + 1.5, wrapped.length * lineH + 2);
    }
  }

  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  doc.setFontSize(smallFont);
  if (payload.hasPricedItem) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text('Subtotal', margin, y);
    doc.text(formatPdfRs(payload.subtotal), pageWidth - margin, y, { align: 'right' });
    y += lineH;
  }

  if (payload.totalDiscountOnBill > 0) {
    doc.setTextColor(4, 120, 87);
    doc.text('Discount / Credits', margin, y);
    doc.text(`- ${formatPdfRs(payload.totalDiscountOnBill)}`, pageWidth - margin, y, {
      align: 'right',
    });
    y += lineH;
  }

  y += 1.5;
  doc.setFillColor(239, 246, 255);
  doc.rect(margin, y - 3.5, contentWidth, 10.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(baseFont + 1.6);
  doc.setTextColor(30, 58, 138);
  doc.text('NET TOTAL', margin + 2, y + 3);
  doc.text(
    payload.hasPricedItem ? formatPdfRs(payload.netPayable) : 'As Quoted',
    pageWidth - margin - 2,
    y + 3,
    { align: 'right' }
  );
  y += 10.5;

  if (payload.notes.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallFont);
    doc.setTextColor(71, 85, 105);
    const wrappedNotes = doc.splitTextToSize(`Ref: ${payload.notes.trim()}`, contentWidth) as string[];
    doc.text(wrappedNotes, margin, y);
    y += wrappedNotes.length * lineH + 2.5;
  }

  doc.setLineDashPattern([1, 1], 0);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  if (payload.showQr && qrDataUrl && !isVerifiedPaid) {
    const qrSize = isMini58 ? 23 : 28;
    doc.addImage(qrDataUrl, 'PNG', (pageWidth - qrSize) / 2, y, qrSize, qrSize);
    y += qrSize + 3.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallFont - 0.5);
    doc.setTextColor(30, 64, 175);
    doc.text('SCAN & PAY VIA UPI', pageWidth / 2, y, { align: 'center' });
    y += 4.5;
  }

  if (stampDataUrl) {
    const stampSize = isMini58 ? 28 : 36;
    doc.addImage(stampDataUrl, 'PNG', (pageWidth - stampSize) / 2, y, stampSize, stampSize);
    y += stampSize + 3.5;
  }

  doc.setDrawColor(71, 85, 105);
  doc.setLineDashPattern([], 0);
  const sigHalfW = isMini58 ? 18 : 25;
  doc.line(pageWidth / 2 - sigHalfW, y + 3, pageWidth / 2 + sigHalfW, y + 3);
  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallFont);
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Signatory', pageWidth / 2, y, { align: 'center' });
  y += lineH + 1.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallFont);
  doc.setTextColor(15, 23, 42);
  doc.text('Thank you for choosing AM', pageWidth / 2, y, { align: 'center' });
  y += lineH;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallFont - 0.6);
  doc.setTextColor(100, 116, 139);
  doc.text(`Email : ${BUSINESS_INFO.email}`, pageWidth / 2, y, { align: 'center' });

  return doc.output('blob');
}

async function generateSheetPdf(
  payload: BillPrintPayload,
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation,
  qrDataUrl: string | null,
  stampDataUrl: string | null,
  logoDataUrl: string | null
): Promise<Blob> {
  const { spec, widthMm, heightMm, effectiveOrientation } = getEffectivePageDimensions(
    sizeId,
    orientation
  );
  const normalizedStatus = normalizePdfPaymentStatus(payload.paymentStatus);

  const doc = new jsPDF({
    orientation: effectiveOrientation,
    unit: 'mm',
    format: [widthMm, heightMm],
    compress: true,
  });

  // Full, normal readable invoice scale tuned per paper size (A6, A5, A4, Letter, Legal, A3)
  const rawWidthRatio = widthMm / 210;
  const scale =
    sizeId === 'a3'
      ? Math.min(1.52, Math.max(1.36, rawWidthRatio))
      : sizeId === 'a5'
        ? effectiveOrientation === 'landscape'
          ? 0.96
          : 0.78
        : sizeId === 'a6'
          ? effectiveOrientation === 'landscape'
            ? 0.72
            : 0.60
          : Math.min(1.22, Math.max(1.0, rawWidthRatio * 1.02));
  const margin = spec.marginMm;
  const contentWidth = widthMm - margin * 2;
  const footerReserve = 34 * scale + margin;

  // Normal full-size invoice typography (A4: 19pt heading, 11.5pt body, 9.8pt secondary, 17pt Net Payable)
  const h1Size = 18.8 * scale;
  const h2Size = 14.0 * scale;
  const bodySize = 11.5 * scale;
  const smallSize = 9.6 * scale;
  const lineH = 5.4 * scale;

  let y = margin;

  // Outer crisp invoice border frame spanning the whole printable page
  const drawPageFrame = () => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(
      margin - 1.5,
      margin - 1.5,
      contentWidth + 3,
      heightMm - margin * 2 + 3,
      2.5 * scale,
      2.5 * scale,
      'S'
    );
  };
  drawPageFrame();

  // Top studio ribbon
  doc.setFillColor(29, 78, 216);
  doc.rect(margin, y, contentWidth * 0.55, 2.8 * scale, 'F');
  doc.setFillColor(79, 70, 229);
  doc.rect(margin + contentWidth * 0.55, y, contentWidth * 0.25, 2.8 * scale, 'F');
  doc.setFillColor(245, 158, 11);
  doc.rect(margin + contentWidth * 0.8, y, contentWidth * 0.2, 2.8 * scale, 'F');
  y += 6.5 * scale;

  // Letterhead with High-Res Transparent AM Logo (no dark background)
  const logoSize = 21 * scale;
  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', margin + 1.5 * scale, y - 0.5 * scale, logoSize, logoSize);
  }

  const headerTextX = margin + (logoDataUrl ? logoSize + 4.5 * scale : 1.5 * scale);
  const maxHeaderLeftW = contentWidth * 0.64 - (logoDataUrl ? logoSize + 4.5 * scale : 0);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(h1Size);
  const shopNameLines = doc.splitTextToSize(BUSINESS_INFO.name, Math.max(40, maxHeaderLeftW)) as string[];
  doc.text(shopNameLines, headerTextX, y + 5.8 * scale);
  const shopNameExtraY = Math.max(0, shopNameLines.length - 1) * (h1Size * 0.42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  doc.text(BUSINESS_INFO.location, headerTextX, y + 11.2 * scale + shopNameExtraY);
  doc.text(
    `Ph: ${BUSINESS_INFO.phones[0].display} / ${BUSINESS_INFO.phones[1].display}`,
    headerTextX,
    y + 15.8 * scale + shopNameExtraY
  );
  doc.setTextColor(30, 64, 175);
  doc.text(
    `Email : ${BUSINESS_INFO.email}`,
    headerTextX,
    y + 20.2 * scale + shopNameExtraY
  );

  // Invoice Right Block
  const rightEdge = widthMm - margin - 1.5 * scale;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize);
  doc.setTextColor(29, 78, 216);
  doc.text('SERVICE INVOICE', rightEdge, y + 4.2 * scale, { align: 'right' });

  doc.setFontSize(h2Size);
  doc.setTextColor(15, 23, 42);
  doc.text(payload.billNumber.trim() || 'AM-2901', rightEdge, y + 10.2 * scale, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  doc.text(payload.billDateTime, rightEdge, y + 15.0 * scale, { align: 'right' });

  const [statusR, statusG, statusB] = getPdfStatusRgb(normalizedStatus);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize * 0.92);
  doc.setTextColor(statusR, statusG, statusB);
  doc.text(normalizedStatus, rightEdge, y + 20.0 * scale, {
    align: 'right',
  });

  y += Math.max(23.5 * scale, 22.5 * scale + shopNameExtraY);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(margin, y, widthMm - margin, y);
  y += 5.5 * scale;

  // Customer & Payment Info Card
  const metaBoxH = 24 * scale;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin + 1 * scale, y, contentWidth - 2 * scale, metaBoxH, 2.2 * scale, 2.2 * scale, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize * 0.88);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO', margin + 4.5 * scale, y + 5.8 * scale);
  doc.text('PAYMENT INFO', widthMm - margin - 4.5 * scale, y + 5.8 * scale, {
    align: 'right',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 1.5 * scale);
  doc.setTextColor(15, 23, 42);
  doc.text(
    payload.customerName.trim() || 'Walk-in Customer',
    margin + 4.5 * scale,
    y + 12.2 * scale
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Mobile: ${payload.customerPhone || 'Not provided'}`,
    margin + 4.5 * scale,
    y + 18.2 * scale
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.3 * scale);
  doc.setTextColor(15, 23, 42);
  doc.text(payload.paymentMode, widthMm - margin - 4.5 * scale, y + 12.2 * scale, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  const totalQty = payload.items.reduce((sum, item) => sum + item.qty, 0);
  const rightMetaSubtext =
    normalizedStatus === 'PARTIALLY PAID' && (payload.paidAmount ?? 0) > 0
      ? `Paid: ${formatPdfRs(payload.paidAmount ?? 0)} · Bal: ${formatPdfRs(
          Math.max(0, payload.netPayable - (payload.paidAmount ?? 0))
        )}`
      : payload.showQr
        ? `UPI: ${payload.upiId} · ${payload.items.length} items (${totalQty} qty)`
        : `Items: ${payload.items.length} · Total Qty: ${totalQty}`;
  doc.text(rightMetaSubtext, widthMm - margin - 4.5 * scale, y + 18.2 * scale, {
    align: 'right',
  });

  y += metaBoxH + 6.5 * scale;

  // Table Columns (wide comfortable columns)
  const tableX = margin + 1 * scale;
  const tableW = contentWidth - 2 * scale;
  const colIdxW = 12 * scale;
  const colQtyW = 16 * scale;
  const colRateW = 30 * scale;
  const colAmtW = 34 * scale;
  const colDescW = tableW - colIdxW - colQtyW - colRateW - colAmtW;

  const colIdxX = tableX + 3 * scale;
  const colDescX = tableX + colIdxW;
  const colQtyX = tableX + colIdxW + colDescW + colQtyW / 2;
  const colRateX = tableX + colIdxW + colDescW + colQtyW + colRateW - 2.5 * scale;
  const colAmtX = tableX + tableW - 3 * scale;

  const drawTableHeader = () => {
    const headerH = 9.5 * scale;
    doc.setFillColor(15, 23, 42);
    doc.rect(tableX, y, tableW, headerH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallSize * 1.02);
    doc.setTextColor(255, 255, 255);
    const textY = y + headerH * 0.66;
    doc.text('#', colIdxX, textY);
    doc.text('Service Particulars', colDescX, textY);
    doc.text('Qty', colQtyX, textY, { align: 'center' });
    doc.text('Rate', colRateX, textY, { align: 'right' });
    doc.text('Amount', colAmtX, textY, { align: 'right' });
    y += headerH;
  };

  drawTableHeader();
  const tableBodyTopY = y;

  if (payload.items.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodySize);
    doc.setTextColor(148, 163, 184);
    doc.text('No services added to this bill.', widthMm / 2, y + 12 * scale, {
      align: 'center',
    });
    y += 20 * scale;
  } else {
    payload.items.forEach((row, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize);
      const wrappedDesc = doc.splitTextToSize(
        row.name || 'Service',
        Math.max(24, colDescW - 4 * scale)
      ) as string[];
      const rowH = Math.max(9.8 * scale, wrappedDesc.length * lineH + 4.6 * scale);

      if (y + rowH > heightMm - footerReserve) {
        doc.addPage([widthMm, heightMm], effectiveOrientation);
        drawPageFrame();
        y = margin + 2 * scale;
        drawTableHeader();
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(tableX, y, tableW, rowH, 'F');
      }

      const rateNum = Number.parseFloat(row.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? row.qty * rateNum : 0;
      const textY = y + 6.4 * scale;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(smallSize);
      doc.setTextColor(100, 116, 139);
      doc.text(String(idx + 1).padStart(2, '0'), colIdxX, textY);

      doc.setFontSize(bodySize);
      doc.setTextColor(15, 23, 42);
      doc.text(wrappedDesc, colDescX, textY);

      doc.setTextColor(51, 65, 85);
      doc.text(String(row.qty), colQtyX, textY, { align: 'center' });
      doc.text(validRate ? formatPdfRs(rateNum) : '-', colRateX, textY, {
        align: 'right',
      });

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(validRate ? formatPdfRs(lineAmount) : 'As Quoted', colAmtX, textY, {
        align: 'right',
      });

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
      y += rowH;
    });
  }

  // Ensure Totals + Stamp & Signature Footer stay together and naturally fill the full sheet height
  const summaryAndFooterH = 92 * scale;
  if (y + summaryAndFooterH > heightMm - margin - 4) {
    doc.addPage([widthMm, heightMm], effectiveOrientation);
    drawPageFrame();
    y = margin + 4 * scale;
  } else {
    // Anchor summary & footer nicely toward the lower portion of the page (standard full-page invoice look)
    const targetFooterStartY = heightMm - margin - summaryAndFooterH - 6 * scale;
    if (targetFooterStartY > y + 8 * scale) {
      // Draw subtle vertical column dividers down the open table space for a crisp printed invoice ledger
      const tableBottomY = Math.min(targetFooterStartY - 4 * scale, y + (targetFooterStartY - y) * 0.85);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.rect(tableX, tableBodyTopY, tableW, Math.max(0, tableBottomY - tableBodyTopY), 'S');
      y = tableBottomY + 4 * scale;
    } else {
      y += 6 * scale;
    }
  }

  // Summary Totals Right Half + Notes Left Half
  const rightHalfX = tableX + tableW * 0.5;
  const rightHalfW = tableW * 0.5;
  const notesYStart = y;

  if (payload.notes.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallSize * 0.9);
    doc.setTextColor(100, 116, 139);
    doc.text('REFERENCE / APPLICATION ID', tableX, notesYStart + 4 * scale);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize);
    doc.setTextColor(15, 23, 42);
    const wrappedNotes = doc.splitTextToSize(
      payload.notes.trim(),
      tableW * 0.45
    ) as string[];
    doc.text(wrappedNotes, tableX, notesYStart + 9 * scale);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize);
    doc.setTextColor(100, 116, 139);
    const noteWrap = doc.splitTextToSize(
      'Computer-generated service invoice from AM Designs & Online Service Centre, Punalvasal.',
      tableW * 0.45
    ) as string[];
    doc.text(noteWrap, tableX, notesYStart + 5 * scale);
  }

  if (payload.hasPricedItem) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize * 1.04);
    doc.setTextColor(71, 85, 105);
    doc.text('Subtotal', rightHalfX, y + 4 * scale);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatPdfRs(payload.subtotal), tableX + tableW, y + 4 * scale, {
      align: 'right',
    });
    y += 6.2 * scale;
  }

  if (payload.totalDiscountOnBill > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize * 1.04);
    doc.setTextColor(4, 120, 87);
    doc.text('Discount / Credits', rightHalfX, y + 4 * scale);
    doc.setFont('helvetica', 'bold');
    doc.text(
      `- ${formatPdfRs(payload.totalDiscountOnBill)}`,
      tableX + tableW,
      y + 4 * scale,
      { align: 'right' }
    );
    y += 6.2 * scale;
  }

  y += 2 * scale;
  const totalBoxH = 15.5 * scale;
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.setLineWidth(0.4);
  doc.roundedRect(rightHalfX, y, rightHalfW, totalBoxH, 2.2 * scale, 2.2 * scale, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize * 0.92);
  doc.setTextColor(30, 64, 175);
  doc.text('NET PAYABLE', rightHalfX + 4 * scale, y + 6.0 * scale);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize * 0.92);
  doc.setTextColor(statusR, statusG, statusB);
  doc.text(normalizedStatus, rightHalfX + 4 * scale, y + 11.6 * scale);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16.5 * scale);
  doc.setTextColor(30, 58, 138);
  doc.text(
    payload.hasPricedItem ? formatPdfRs(payload.netPayable) : 'As Quoted',
    tableX + tableW - 4 * scale,
    y + 10.4 * scale,
    { align: 'right' }
  );

  y = Math.max(y + totalBoxH, notesYStart + 20 * scale) + 7 * scale;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(tableX, y, tableX + tableW, y);
  y += 5.5 * scale;

  // Footer: QR + Thank you + Official Stamp
  let footerLeftX = tableX;
  if (payload.showQr && qrDataUrl) {
    const qrSize = 24 * scale;
    doc.setDrawColor(191, 219, 254);
    doc.roundedRect(tableX, y, qrSize + 3 * scale, qrSize + 6.5 * scale, 1.8 * scale, 1.8 * scale, 'D');
    doc.addImage(qrDataUrl, 'PNG', tableX + 1.5 * scale, y + 1.5 * scale, qrSize, qrSize);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallSize * 0.78);
    doc.setTextColor(30, 58, 138);
    doc.text('SCAN & PAY UPI', tableX + (qrSize + 3 * scale) / 2, y + qrSize + 5.0 * scale, {
      align: 'center',
    });
    footerLeftX += qrSize + 7.5 * scale;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.8 * scale);
  doc.setTextColor(15, 23, 42);
  doc.text('Thank you for choosing AM', footerLeftX, y + 7.5 * scale);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Punalvasal, Thanjavur · Mon-Sat 9:00 AM - 8:30 PM',
    footerLeftX,
    y + 13.0 * scale
  );
  doc.text(
    `Support: ${BUSINESS_INFO.phones[0].display} · Email : ${BUSINESS_INFO.email}`,
    footerLeftX,
    y + 18.0 * scale
  );

  // Enlarged Official Shop Seal & Authorized Signature Block on bottom right
  const stampSize = 35 * scale;
  const sigWidth = 60 * scale;
  const sigRightX = tableX + tableW;
  const sigLeftX = sigRightX - sigWidth;
  const sigCenterX = sigLeftX + sigWidth / 2;

  if (stampDataUrl) {
    doc.addImage(
      stampDataUrl,
      'PNG',
      sigCenterX - stampSize / 2,
      y - 1 * scale,
      stampSize,
      stampSize
    );
  }

  const sigLineY = y + stampSize + 4.5 * scale;
  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.4);
  doc.line(sigLeftX, sigLineY, sigRightX, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize * 0.96);
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Signatory', sigCenterX, sigLineY + 5.2 * scale, {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize * 0.9);
  doc.setTextColor(71, 85, 105);
  doc.text('For AM Designs & Online Service Centre', sigCenterX, sigLineY + 9.8 * scale, {
    align: 'center',
  });

  // Page size tag quietly at very bottom
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(Math.max(6.5, 7.2 * scale));
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Format: ${spec.label} (${spec.dimensionsLabel} · ${effectiveOrientation})`,
    tableX,
    heightMm - Math.max(3.5, margin * 0.42)
  );

  return doc.output('blob');
}

export async function generateBillPdfBlob(
  payload: BillPrintPayload,
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): Promise<Blob> {
  const spec = getPaperSizeSpec(sizeId);
  const [qrDataUrl, stampDataUrl, logoDataUrl] = await Promise.all([
    payload.showQr ? loadImageAsPngDataUrl(payload.qrImageSrc, false) : Promise.resolve(null),
    loadImageAsPngDataUrl(payload.stampImageSrc, false),
    loadImageAsPngDataUrl(payload.logoImageSrc || DEFAULT_STUDIO_LOGO_SRC, true),
  ]);

  if (spec.category === 'thermal') {
    return generateThermalPdf(payload, spec, qrDataUrl, stampDataUrl, logoDataUrl);
  }
  return generateSheetPdf(payload, sizeId, orientation, qrDataUrl, stampDataUrl, logoDataUrl);
}

export async function downloadBillPdf(
  payload: BillPrintPayload,
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): Promise<string> {
  const { spec, effectiveOrientation } = getEffectivePageDimensions(sizeId, orientation);
  const blob = await generateBillPdfBlob(payload, sizeId, orientation);
  const cleanBillNo = sanitizeFilenamePart(payload.billNumber);
  const orientSuffix =
    spec.category === 'sheet' && effectiveOrientation === 'landscape'
      ? '-Landscape'
      : '';
  const fileName = `AM-Bill-${cleanBillNo}-${spec.shortLabel}${orientSuffix}.pdf`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return fileName;
}

export function buildPrintableBillHtmlDocument(
  payload: BillPrintPayload,
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): string {
  const { spec, cssPageSize, previewMaxWidthPx, effectiveOrientation } =
    getEffectivePageDimensions(sizeId, orientation);
  const p = getPrintTypographyProfile(sizeId, effectiveOrientation);
  const isThermal = spec.category === 'thermal';
  const cleanBillNo = escapeHtml(payload.billNumber.trim() || 'AM-BILL');
  const cleanDate = escapeHtml(payload.billDateTime.trim());
  const cleanCustomer = escapeHtml(payload.customerName.trim() || 'Walk-in Customer');
  const cleanPhone = escapeHtml(payload.customerPhone || 'Not provided');
  const cleanPayMode = escapeHtml(payload.paymentMode);
  const normalizedStatus = normalizePdfPaymentStatus(payload.paymentStatus);
  const cleanPayStatus = escapeHtml(normalizedStatus);
  const statusBadgeColor =
    normalizedStatus === 'PAID'
      ? 'background:#ecfdf5;color:#047857;border:1px solid #6ee7b7;'
      : normalizedStatus === 'PARTIALLY PAID'
        ? 'background:#eff6ff;color:#1d4ed8;border:1px solid #93c5fd;'
        : normalizedStatus === 'CANCELLED'
          ? 'background:#fff1f2;color:#be123c;border:1px solid #fda4af;'
          : 'background:#fffbeb;color:#b45309;border:1px solid #fcd34d;';
  const cleanNotes = escapeHtml(payload.notes.trim());
  const cleanBizName = escapeHtml(BUSINESS_INFO.name);
  const cleanBizLoc = escapeHtml(BUSINESS_INFO.location);
  const cleanPhones = escapeHtml(
    `${BUSINESS_INFO.phones[0].display} / ${BUSINESS_INFO.phones[1].display}`
  );
  const cleanEmail = escapeHtml(`Email : ${BUSINESS_INFO.email}`);
  const qrUrl = escapeHtml(toSafeAssetUrl(payload.qrImageSrc));
  const stampUrl = escapeHtml(toSafeAssetUrl(payload.stampImageSrc));
  const logoUrl = escapeHtml(toSafeAssetUrl(payload.logoImageSrc || DEFAULT_STUDIO_LOGO_SRC));

  const rowsHtml = payload.items
    .map((row, idx) => {
      const rateNum = Number.parseFloat(row.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? row.qty * rateNum : 0;
      return `<tr>
        <td>${String(idx + 1).padStart(2, '0')}</td>
        <td>${escapeHtml(row.name)}</td>
        <td style="text-align:center">${row.qty}</td>
        <td style="text-align:right">${validRate ? `&#8377;${rateNum.toFixed(2)}` : '&mdash;'}</td>
        <td style="text-align:right;font-weight:700">${validRate ? `&#8377;${lineAmount.toFixed(2)}` : 'As Quoted'}</td>
      </tr>`;
    })
    .join('');

  const totalText = payload.hasPricedItem
    ? `&#8377;${payload.netPayable.toFixed(2)}`
    : 'As Quoted';

  const sizeOptionsHtml = BILL_PAPER_SIZES.map(
    (s) =>
      `<option value="${s.id}" ${s.id === sizeId ? 'selected' : ''}>${escapeHtml(
        `${s.label} (${s.dimensionsLabel})`
      )}</option>`
  ).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Invoice ${cleanBillNo} (${escapeHtml(spec.label)}) - ${cleanBizName}</title>
<style id="page-rule-style">
  @page { size: ${cssPageSize}; margin: ${spec.marginMm}mm; }
</style>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font-family: system-ui, -apple-system, Segoe UI, sans-serif; color: #0f172a; background: #f1f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .toolbar { max-width: 820px; margin: 0 auto 14px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; }
  .toolbar select { padding: 7px 10px; border-radius: 7px; border: 1px solid #cbd5e1; font-size: 13px; font-weight: 600; }
  .print-btn { background: #0f172a; color: #fff; border: 0; border-radius: 8px; padding: 9px 18px; font-weight: 700; cursor: pointer; font-size: 13px; }
  .sheet { margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: ${isThermal ? '0' : '12px'}; max-width: ${Math.max(previewMaxWidthPx, isThermal ? 320 : 790)}px; overflow: visible; display: flex; flex-direction: column; }
  .bar { height: 7px; background: linear-gradient(90deg, #1d4ed8, #4f46e5, #f59e0b); }
  .pad { padding: ${p.padPx}; display: flex; flex-direction: column; flex: 1 1 auto; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; flex-wrap: wrap; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 14px; }
  .logo { width: ${p.logoPx}; height: ${p.logoPx}; object-fit: contain; background: transparent; display: block; flex-shrink: 0; }
  h1 { margin: 0; font-size: ${p.h1Px}; line-height: 1.18; }
  .bill-no { font-family: monospace; font-weight: 800; font-size: ${p.billNoPx}; margin-top: 3px; }
  .muted { color: #475569; font-size: ${p.metaPx}; margin: 3px 0 0; }
  .meta { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; margin: 14px 0; font-size: ${p.bodyPx}; }
  table { width: 100%; border-collapse: collapse; font-size: ${p.bodyPx}; }
  th { background: #0f172a; color: #fff; padding: ${p.tablePadY} ${p.tablePadX}; text-align: left; font-size: ${p.metaPx}; }
  td { padding: ${p.tablePadY} ${p.tablePadX}; border-bottom: 1px solid #e2e8f0; }
  .bottom-block { margin-top: auto; padding-top: 16px; }
  .total-box { margin-top: 12px; border: 1.5px solid #93c5fd; background: #eff6ff; border-radius: 10px; padding: 13px 16px; display: flex; justify-content: space-between; align-items: center; }
  .total-val { font-size: ${p.totalValPx}; font-weight: 800; color: #1e3a8a; font-variant-numeric: tabular-nums; }
  .footer { margin-top: 18px; padding-top: 14px; border-top: 1.5px solid #cbd5e1; display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: wrap; font-size: ${p.metaPx}; }
  .qr { width: ${p.qrPx}; height: ${p.qrPx}; object-fit: contain; border: 1px solid #bfdbfe; border-radius: 8px; padding: 5px; background: #fff; }
  .stamp { width: ${p.stampPx}; height: ${p.stampPx}; object-fit: contain; display: block; margin: 0 auto 8px; }
  .sig-block { text-align: center; min-width: ${p.sigWidthPx}; }
  .sig-line { border-top: 1.5px solid #334155; padding-top: 6px; font-weight: 800; font-size: ${p.bodyPx}; color: #0f172a; }
  .sig-sub { font-size: ${p.microPx}; color: #475569; margin-top: 2px; }
  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none !important; }
    .sheet { border: 1px solid #cbd5e1; max-width: 100%; width: 100%; min-height: ${p.minPageHeightCss}; border-radius: 0; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <label for="paperSizeSelect" style="font-size:13px;font-weight:700">Paper Size:</label>
      <select id="paperSizeSelect">${sizeOptionsHtml}</select>
    </div>
    <button type="button" class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div id="invoiceSheet" class="sheet">
    <div class="bar"></div>
    <div class="pad">
      <div class="header">
        <div style="display:flex;align-items:center;gap:14px;">
          <img class="logo" src="${logoUrl}" alt="AM Logo" />
          <div>
            <h1>${cleanBizName}</h1>
            <p class="muted">${cleanBizLoc}</p>
            <p class="muted">Ph: ${cleanPhones} &middot; ${cleanEmail}</p>
          </div>
        </div>
        <div style="text-align:right">
          <div style="font-size:${p.microPx};font-weight:800;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.08em">Service Invoice</div>
          <div class="bill-no">${cleanBillNo}</div>
          <div class="muted">${cleanDate}</div>
          <div style="display:inline-block;margin-top:6px;padding:3px 10px;border-radius:999px;font-size:${p.microPx};font-weight:800;${statusBadgeColor}">${cleanPayStatus}</div>
        </div>
      </div>

      <div class="meta">
        <div>
          <div style="font-size:${p.microPx};font-weight:700;color:#64748b;text-transform:uppercase">Billed To</div>
          <div style="font-weight:800;font-size:1.12em;margin-top:3px">${cleanCustomer}</div>
          <div class="muted">Mobile: ${cleanPhone}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:${p.microPx};font-weight:700;color:#64748b;text-transform:uppercase">Payment Info</div>
          <div style="font-weight:700;margin-top:3px">${cleanPayMode}</div>
          ${payload.showQr ? `<div class="muted">UPI: ${escapeHtml(payload.upiId)}</div>` : ''}
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Service Particulars</th>
            <th style="text-align:center">Qty</th>
            <th style="text-align:right">Rate</th>
            <th style="text-align:right">Amount</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="bottom-block">
        ${payload.totalDiscountOnBill > 0 ? `<p class="muted" style="text-align:right;margin-top:10px;color:#047857;font-weight:700">Discount / Credits: - &#8377;${payload.totalDiscountOnBill.toFixed(2)}</p>` : ''}
        ${cleanNotes ? `<p class="muted" style="margin-top:10px"><strong>Ref:</strong> ${cleanNotes}</p>` : ''}

        <div class="total-box">
          <div>
            <div style="font-size:${p.microPx};font-weight:800;color:#1e40af;text-transform:uppercase">Net Payable</div>
            <div class="muted" style="font-weight:700">${cleanPayStatus}</div>
          </div>
          <div class="total-val">${totalText}</div>
        </div>

        <div class="footer">
          <div style="display:flex;align-items:flex-end;gap:14px">
            ${payload.showQr ? `<img class="qr" src="${qrUrl}" alt="UPI QR" />` : ''}
            <div>
              <strong style="font-size:1.12em">Thank you for choosing AM</strong>
              <div class="muted">Punalvasal, Thanjavur &middot; ${cleanEmail}</div>
            </div>
          </div>
          <div class="sig-block">
            <img class="stamp" src="${stampUrl}" alt="Official Shop Seal" />
            <div class="sig-line">Authorized Signatory</div>
            <div class="sig-sub">For ${cleanBizName}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <script>
    (function() {
      var map = {
        a4: { page: 'A4 portrait', margin: '9mm', max: '800px', minH: '274mm', zoom: '1' },
        a5: { page: 'A5 portrait', margin: '7mm', max: '560px', minH: '192mm', zoom: '0.88' },
        a3: { page: 'A3 portrait', margin: '12mm', max: '1080px', minH: '390mm', zoom: '1.28' },
        a6: { page: '105mm 148mm', margin: '4.5mm', max: '400px', minH: '136mm', zoom: '0.74' },
        letter: { page: 'letter portrait', margin: '9mm', max: '800px', minH: '257mm', zoom: '1' },
        legal: { page: 'legal portrait', margin: '9mm', max: '800px', minH: '332mm', zoom: '1.03' },
        'thermal-80': { page: '80mm auto', margin: '3mm', max: '320px', minH: 'auto', zoom: '0.86' },
        'thermal-58': { page: '58mm auto', margin: '2.5mm', max: '250px', minH: 'auto', zoom: '0.75' }
      };
      var sel = document.getElementById('paperSizeSelect');
      var rule = document.getElementById('page-rule-style');
      var sheet = document.getElementById('invoiceSheet');
      if (sel && rule && sheet) {
        sel.addEventListener('change', function() {
          var cfg = map[sel.value] || map.a4;
          rule.textContent = '@page { size: ' + cfg.page + '; margin: ' + cfg.margin + '; } @media print { .sheet { min-height: ' + cfg.minH + '; } }';
          sheet.style.maxWidth = cfg.max;
          sheet.style.fontSize = cfg.zoom + 'em';
        });
      }
    })();
  </script>
</body>
</html>`;
}
