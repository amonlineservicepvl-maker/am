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

interface PrintTypographyProfile {
  isThermal: boolean;
  isCompactSheet: boolean;
  isLandscape: boolean;
  padPx: string;
  headerPadPx: string;
  bodyGapPx: string;
  h1Px: string;
  billNoPx: string;
  bodyPx: string;
  metaPx: string;
  microPx: string;
  tablePadY: string;
  tablePadX: string;
  metaPadPx: string;
  netBoxPadPx: string;
  totalValPx: string;
  logoPx: string;
  qrPx: string;
  stampPx: string;
  sigWidthPx: string;
  minPageHeightCss: string;
  colIdxW: string;
  colQtyW: string;
  colRateW: string;
  colAmtW: string;
}

function getPrintTypographyProfile(
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): PrintTypographyProfile {
  const isLandscape = orientation === 'landscape';
  switch (sizeId) {
    case 'a3':
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: true,
            padPx: '22px 28px',
            headerPadPx: '18px 28px',
            bodyGapPx: '14px',
            h1Px: '28px',
            billNoPx: '20px',
            bodyPx: '16px',
            metaPx: '14px',
            microPx: '12.5px',
            tablePadY: '10px',
            tablePadX: '12px',
            metaPadPx: '12px 16px',
            netBoxPadPx: '12px 16px',
            totalValPx: '28px',
            logoPx: '78px',
            qrPx: '102px',
            stampPx: '124px',
            sigWidthPx: '220px',
            minPageHeightCss: '266mm',
            colIdxW: '5%',
            colQtyW: '7%',
            colRateW: '14%',
            colAmtW: '16%',
          }
        : {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: false,
            padPx: '30px 32px',
            headerPadPx: '24px 32px',
            bodyGapPx: '18px',
            h1Px: '30px',
            billNoPx: '22px',
            bodyPx: '17.5px',
            metaPx: '15px',
            microPx: '13.5px',
            tablePadY: '13px',
            tablePadX: '14px',
            metaPadPx: '16px 18px',
            netBoxPadPx: '16px 18px',
            totalValPx: '32px',
            logoPx: '94px',
            qrPx: '126px',
            stampPx: '156px',
            sigWidthPx: '250px',
            minPageHeightCss: '390mm',
            colIdxW: '6%',
            colQtyW: '8%',
            colRateW: '16%',
            colAmtW: '18%',
          };
    case 'legal':
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: true,
            padPx: '16px 22px',
            headerPadPx: '14px 22px',
            bodyGapPx: '10px',
            h1Px: '22px',
            billNoPx: '16.5px',
            bodyPx: '13.5px',
            metaPx: '12px',
            microPx: '10.8px',
            tablePadY: '7.5px',
            tablePadX: '10px',
            metaPadPx: '9px 14px',
            netBoxPadPx: '10px 14px',
            totalValPx: '22px',
            logoPx: '58px',
            qrPx: '76px',
            stampPx: '92px',
            sigWidthPx: '185px',
            minPageHeightCss: '192mm',
            colIdxW: '5%',
            colQtyW: '7%',
            colRateW: '14%',
            colAmtW: '16%',
          }
        : {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: false,
            padPx: '24px 26px',
            headerPadPx: '20px 26px',
            bodyGapPx: '16px',
            h1Px: '23px',
            billNoPx: '17.5px',
            bodyPx: '14.5px',
            metaPx: '13px',
            microPx: '11.5px',
            tablePadY: '11px',
            tablePadX: '11px',
            metaPadPx: '14px 16px',
            netBoxPadPx: '14px 16px',
            totalValPx: '25px',
            logoPx: '74px',
            qrPx: '104px',
            stampPx: '132px',
            sigWidthPx: '215px',
            minPageHeightCss: '332mm',
            colIdxW: '7%',
            colQtyW: '9%',
            colRateW: '17%',
            colAmtW: '19%',
          };
    case 'letter':
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: true,
            padPx: '16px 22px',
            headerPadPx: '13px 22px',
            bodyGapPx: '10px',
            h1Px: '21px',
            billNoPx: '16px',
            bodyPx: '13.5px',
            metaPx: '12px',
            microPx: '10.8px',
            tablePadY: '7.5px',
            tablePadX: '10px',
            metaPadPx: '9px 14px',
            netBoxPadPx: '10px 14px',
            totalValPx: '22px',
            logoPx: '58px',
            qrPx: '76px',
            stampPx: '92px',
            sigWidthPx: '185px',
            minPageHeightCss: '192mm',
            colIdxW: '6%',
            colQtyW: '8%',
            colRateW: '15%',
            colAmtW: '17%',
          }
        : {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: false,
            padPx: '22px 24px',
            headerPadPx: '18px 24px',
            bodyGapPx: '15px',
            h1Px: '22.5px',
            billNoPx: '17px',
            bodyPx: '14px',
            metaPx: '12.5px',
            microPx: '11px',
            tablePadY: '9.5px',
            tablePadX: '10px',
            metaPadPx: '12px 15px',
            netBoxPadPx: '13px 15px',
            totalValPx: '24px',
            logoPx: '72px',
            qrPx: '100px',
            stampPx: '126px',
            sigWidthPx: '210px',
            minPageHeightCss: '256mm',
            colIdxW: '7%',
            colQtyW: '9%',
            colRateW: '17%',
            colAmtW: '19%',
          };
    case 'a5':
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: true,
            isLandscape: true,
            padPx: '12px 16px',
            headerPadPx: '10px 16px',
            bodyGapPx: '8px',
            h1Px: '17px',
            billNoPx: '13.5px',
            bodyPx: '11.5px',
            metaPx: '10.5px',
            microPx: '9.5px',
            tablePadY: '5.5px',
            tablePadX: '7px',
            metaPadPx: '7px 10px',
            netBoxPadPx: '8px 11px',
            totalValPx: '18px',
            logoPx: '46px',
            qrPx: '60px',
            stampPx: '74px',
            sigWidthPx: '150px',
            minPageHeightCss: '131mm',
            colIdxW: '6%',
            colQtyW: '8%',
            colRateW: '16%',
            colAmtW: '18%',
          }
        : {
            isThermal: false,
            isCompactSheet: true,
            isLandscape: false,
            padPx: '16px 18px',
            headerPadPx: '13px 18px',
            bodyGapPx: '11px',
            h1Px: '17.5px',
            billNoPx: '14px',
            bodyPx: '12px',
            metaPx: '11px',
            microPx: '9.8px',
            tablePadY: '7px',
            tablePadX: '7px',
            metaPadPx: '10px 12px',
            netBoxPadPx: '10px 12px',
            totalValPx: '19px',
            logoPx: '54px',
            qrPx: '76px',
            stampPx: '96px',
            sigWidthPx: '155px',
            minPageHeightCss: '192mm',
            colIdxW: '7%',
            colQtyW: '9%',
            colRateW: '18%',
            colAmtW: '21%',
          };
    case 'a6':
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: true,
            isLandscape: true,
            padPx: '8px 10px',
            headerPadPx: '7px 10px',
            bodyGapPx: '6px',
            h1Px: '13px',
            billNoPx: '10.5px',
            bodyPx: '9.5px',
            metaPx: '8.8px',
            microPx: '8px',
            tablePadY: '4px',
            tablePadX: '5px',
            metaPadPx: '5px 8px',
            netBoxPadPx: '6px 9px',
            totalValPx: '14px',
            logoPx: '34px',
            qrPx: '46px',
            stampPx: '54px',
            sigWidthPx: '112px',
            minPageHeightCss: '94mm',
            colIdxW: '7%',
            colQtyW: '9%',
            colRateW: '18%',
            colAmtW: '21%',
          }
        : {
            isThermal: false,
            isCompactSheet: true,
            isLandscape: false,
            padPx: '10px 11px',
            headerPadPx: '9px 11px',
            bodyGapPx: '8px',
            h1Px: '13.5px',
            billNoPx: '11px',
            bodyPx: '10px',
            metaPx: '9px',
            microPx: '8.2px',
            tablePadY: '5px',
            tablePadX: '5px',
            metaPadPx: '7px 9px',
            netBoxPadPx: '7px 10px',
            totalValPx: '15px',
            logoPx: '40px',
            qrPx: '54px',
            stampPx: '66px',
            sigWidthPx: '116px',
            minPageHeightCss: '136mm',
            colIdxW: '8%',
            colQtyW: '10%',
            colRateW: '20%',
            colAmtW: '23%',
          };
    case 'thermal-80':
      return {
        isThermal: true,
        isCompactSheet: true,
        isLandscape: false,
        padPx: '9px',
        headerPadPx: '9px',
        bodyGapPx: '8px',
        h1Px: '15.5px',
        billNoPx: '13px',
        bodyPx: '12px',
        metaPx: '11px',
        microPx: '10px',
        tablePadY: '5.5px',
        tablePadX: '3px',
        metaPadPx: '6px 0',
        netBoxPadPx: '8px 6px',
        totalValPx: '17px',
        logoPx: '52px',
        qrPx: '86px',
        stampPx: '98px',
        sigWidthPx: '150px',
        minPageHeightCss: 'auto',
        colIdxW: '0%',
        colQtyW: '14%',
        colRateW: '0%',
        colAmtW: '32%',
      };
    case 'thermal-58':
      return {
        isThermal: true,
        isCompactSheet: true,
        isLandscape: false,
        padPx: '6px',
        headerPadPx: '6px',
        bodyGapPx: '6px',
        h1Px: '13px',
        billNoPx: '11px',
        bodyPx: '10.4px',
        metaPx: '9.5px',
        microPx: '8.8px',
        tablePadY: '4px',
        tablePadX: '2px',
        metaPadPx: '5px 0',
        netBoxPadPx: '6px 4px',
        totalValPx: '14.5px',
        logoPx: '42px',
        qrPx: '70px',
        stampPx: '80px',
        sigWidthPx: '124px',
        minPageHeightCss: 'auto',
        colIdxW: '0%',
        colQtyW: '15%',
        colRateW: '0%',
        colAmtW: '37%',
      };
    case 'a4':
    default:
      return isLandscape
        ? {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: true,
            padPx: '16px 22px',
            headerPadPx: '13px 22px',
            bodyGapPx: '10px',
            h1Px: '21px',
            billNoPx: '16px',
            bodyPx: '13.5px',
            metaPx: '12px',
            microPx: '10.8px',
            tablePadY: '7.5px',
            tablePadX: '10px',
            metaPadPx: '9px 14px',
            netBoxPadPx: '10px 14px',
            totalValPx: '22px',
            logoPx: '58px',
            qrPx: '76px',
            stampPx: '92px',
            sigWidthPx: '185px',
            minPageHeightCss: '188mm',
            colIdxW: '6%',
            colQtyW: '8%',
            colRateW: '15%',
            colAmtW: '17%',
          }
        : {
            isThermal: false,
            isCompactSheet: false,
            isLandscape: false,
            padPx: '22px 24px',
            headerPadPx: '18px 24px',
            bodyGapPx: '15px',
            h1Px: '22.5px',
            billNoPx: '17px',
            bodyPx: '14px',
            metaPx: '12.5px',
            microPx: '11px',
            tablePadY: '9.5px',
            tablePadX: '10px',
            metaPadPx: '13px 15px',
            netBoxPadPx: '13px 16px',
            totalValPx: '24px',
            logoPx: '72px',
            qrPx: '100px',
            stampPx: '128px',
            sigWidthPx: '205px',
            minPageHeightCss: '274mm',
            colIdxW: '7%',
            colQtyW: '9%',
            colRateW: '17%',
            colAmtW: '19%',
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
      display: block !important;
      width: ${spec.id === 'thermal-58' ? '53mm' : '74mm'} !important;
      max-width: ${spec.id === 'thermal-58' ? '53mm' : '74mm'} !important;
      margin: 0 auto !important;
      font-size: ${p.bodyPx} !important;
      line-height: 1.38 !important;
    }
    #printable-bill-sheet .bill-thermal-body { padding: ${p.padPx} !important; }
    #printable-bill-sheet .bill-logo-img { width: ${p.logoPx} !important; height: ${p.logoPx} !important; }
    #printable-bill-sheet .bill-shop-title { font-size: ${p.h1Px} !important; line-height: 1.2 !important; }
    #printable-bill-sheet .bill-meta-text { font-size: ${p.metaPx} !important; line-height: 1.35 !important; }
    #printable-bill-sheet .bill-micro-text { font-size: ${p.microPx} !important; }
    #printable-bill-sheet .bill-items-table { width: 100% !important; table-layout: fixed !important; font-size: ${p.bodyPx} !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(1),
    #printable-bill-sheet .bill-items-table td:nth-child(1) { width: auto !important; text-align: left !important; word-break: break-word !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(2),
    #printable-bill-sheet .bill-items-table td:nth-child(2) { width: ${p.colQtyW} !important; text-align: center !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(3),
    #printable-bill-sheet .bill-items-table td:nth-child(3) { width: ${p.colAmtW} !important; text-align: right !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th,
    #printable-bill-sheet .bill-items-table td { padding: ${p.tablePadY} ${p.tablePadX} !important; vertical-align: top !important; }
    #printable-bill-sheet .bill-net-total-val { font-size: ${p.totalValPx} !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-qr-img { width: ${p.qrPx} !important; height: ${p.qrPx} !important; }
    #printable-bill-sheet .bill-stamp-img { width: ${p.stampPx} !important; height: ${p.stampPx} !important; }
    #printable-bill-sheet .bill-sig-line { width: ${p.sigWidthPx} !important; }
    `
    : `
    #printable-bill-sheet {
      width: 100% !important;
      max-width: 100% !important;
      min-height: ${p.minPageHeightCss} !important;
      display: flex !important;
      flex-direction: column !important;
      font-size: ${p.bodyPx} !important;
      line-height: 1.4 !important;
    }
    #printable-bill-sheet .bill-sheet-header { padding: ${p.headerPadPx} !important; }
    #printable-bill-sheet .bill-header-row {
      display: flex !important;
      flex-wrap: nowrap !important;
      align-items: flex-start !important;
      justify-content: space-between !important;
      gap: ${p.isCompactSheet ? '10px' : '16px'} !important;
    }
    #printable-bill-sheet .bill-brand-block {
      display: flex !important;
      align-items: center !important;
      gap: ${p.isCompactSheet ? '8px' : '14px'} !important;
      min-width: 0 !important;
      flex: 1 1 auto !important;
    }
    #printable-bill-sheet .bill-invoice-meta-block {
      flex-shrink: 0 !important;
      text-align: right !important;
      white-space: nowrap !important;
    }
    #printable-bill-sheet .bill-sheet-body {
      padding: ${p.padPx} !important;
      display: flex !important;
      flex-direction: column !important;
      flex: 1 1 auto !important;
      gap: ${p.bodyGapPx} !important;
    }
    #printable-bill-sheet .bill-sheet-body > * {
      margin-top: 0 !important;
      margin-bottom: 0 !important;
    }
    #printable-bill-sheet .bill-logo-img { width: ${p.logoPx} !important; height: ${p.logoPx} !important; }
    #printable-bill-sheet .bill-shop-title { font-size: ${p.h1Px} !important; line-height: 1.18 !important; }
    #printable-bill-sheet .bill-invoice-no { font-size: ${p.billNoPx} !important; line-height: 1.25 !important; }
    #printable-bill-sheet .bill-meta-card {
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
      align-items: start !important;
      gap: ${p.isCompactSheet ? '8px' : '16px'} !important;
      padding: ${p.metaPadPx} !important;
      font-size: ${p.bodyPx} !important;
    }
    #printable-bill-sheet .bill-meta-text { font-size: ${p.metaPx} !important; line-height: 1.38 !important; }
    #printable-bill-sheet .bill-micro-text { font-size: ${p.microPx} !important; line-height: 1.3 !important; }
    #printable-bill-sheet .bill-items-table {
      width: 100% !important;
      table-layout: fixed !important;
      font-size: ${p.bodyPx} !important;
    }
    #printable-bill-sheet .bill-items-table th:nth-child(1),
    #printable-bill-sheet .bill-items-table td:nth-child(1) { width: ${p.colIdxW} !important; text-align: left !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(2),
    #printable-bill-sheet .bill-items-table td:nth-child(2) { width: auto !important; text-align: left !important; word-break: break-word !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(3),
    #printable-bill-sheet .bill-items-table td:nth-child(3) { width: ${p.colQtyW} !important; text-align: center !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(4),
    #printable-bill-sheet .bill-items-table td:nth-child(4) { width: ${p.colRateW} !important; text-align: right !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th:nth-child(5),
    #printable-bill-sheet .bill-items-table td:nth-child(5) { width: ${p.colAmtW} !important; text-align: right !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-items-table th { padding: ${p.tablePadY} ${p.tablePadX} !important; font-size: ${p.metaPx} !important; }
    #printable-bill-sheet .bill-items-table td { padding: ${p.tablePadY} ${p.tablePadX} !important; font-size: ${p.bodyPx} !important; vertical-align: middle !important; }
    #printable-bill-sheet .bill-summary-section {
      margin-top: auto !important;
      padding-top: ${p.isCompactSheet ? '6px' : '12px'} !important;
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) !important;
      align-items: end !important;
      gap: ${p.isCompactSheet ? '10px' : '16px'} !important;
    }
    #printable-bill-sheet .bill-summary-section > div {
      grid-column: span 1 / span 1 !important;
    }
    #printable-bill-sheet .bill-net-box { padding: ${p.netBoxPadPx} !important; }
    #printable-bill-sheet .bill-net-total-val { font-size: ${p.totalValPx} !important; white-space: nowrap !important; }
    #printable-bill-sheet .bill-footer-section {
      display: flex !important;
      flex-wrap: nowrap !important;
      align-items: flex-end !important;
      justify-content: space-between !important;
      gap: ${p.isCompactSheet ? '10px' : '16px'} !important;
      padding-top: ${p.isCompactSheet ? '8px' : '14px'} !important;
      font-size: ${p.metaPx} !important;
    }
    #printable-bill-sheet .bill-footer-left {
      display: flex !important;
      align-items: flex-end !important;
      gap: ${p.isCompactSheet ? '8px' : '14px'} !important;
      min-width: 0 !important;
      flex: 1 1 auto !important;
    }
    #printable-bill-sheet .bill-sig-block {
      flex-shrink: 0 !important;
      min-width: ${p.sigWidthPx} !important;
      text-align: center !important;
    }
    #printable-bill-sheet .bill-qr-img { width: ${p.qrPx} !important; height: ${p.qrPx} !important; }
    #printable-bill-sheet .bill-stamp-img { width: ${p.stampPx} !important; height: ${p.stampPx} !important; margin-bottom: ${p.isCompactSheet ? '3px' : '6px'} !important; }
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

  const baseFont = isMini58 ? 8.5 : 10.0;
  const smallFont = isMini58 ? 7.5 : 8.8;
  const titleFont = isMini58 ? 10.8 : 12.8;
  const lineH = isMini58 ? 3.8 : 4.6;

  // Balanced 3-column thermal grid so Qty & Amount never collide or drift apart
  const amtColW = isMini58 ? 19.5 : 24.0;
  const qtyColW = isMini58 ? 7.5 : 9.5;
  const itemColW = Math.max(20, contentWidth - amtColW - qtyColW - 2.0);
  const qtyCenterX = margin + itemColW + 1.0 + qtyColW / 2;

  // Render helper used twice: pass 1 measures exact roll height, pass 2 writes final exact-length roll
  const renderThermalContent = (doc: jsPDF): number => {
    let y = margin;

    // Top studio accent bar
    doc.setFillColor(29, 78, 216);
    doc.rect(margin, y, contentWidth, 1.6, 'F');
    y += 3.8;

    // Centered transparent AM Logo
    if (logoDataUrl) {
      const logoSize = isMini58 ? 14 : 18;
      doc.addImage(logoDataUrl, 'PNG', (pageWidth - logoSize) / 2, y, logoSize, logoSize);
      y += logoSize + 3.2;
    } else {
      y += 1.5;
    }

    // Centered shop header with safe wrapping
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(titleFont);
    doc.setTextColor(15, 23, 42);
    const bizLines = doc.splitTextToSize(BUSINESS_INFO.name, contentWidth) as string[];
    for (const line of bizLines) {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += lineH + 0.5;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallFont);
    doc.setTextColor(71, 85, 105);
    const locLines = doc.splitTextToSize(BUSINESS_INFO.location, contentWidth) as string[];
    for (const line of locLines) {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += lineH - 0.2;
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    const phoneText = `Ph: ${BUSINESS_INFO.phones[0].display} / ${BUSINESS_INFO.phones[1].display}`;
    const phoneLines = doc.splitTextToSize(phoneText, contentWidth) as string[];
    for (const line of phoneLines) {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += lineH - 0.1;
    }
    y += 1.8;

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.25);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4.2;

    // Symmetrical key-value meta rows
    const metaRows: [string, string][] = [
      ['Bill No', payload.billNumber.trim() || 'AM-2901'],
      ['Date', payload.billDateTime],
      ['Customer', payload.customerName.trim() || 'Walk-in Customer'],
      ...(payload.customerPhone ? [['Mobile', payload.customerPhone] as [string, string]] : []),
      ['Mode', payload.paymentMode.split(' ')[0]],
      ['Status', normalizedStatus],
    ];

    doc.setFontSize(smallFont);
    const maxValWidth = contentWidth * 0.68;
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
      const wrappedVal = doc.splitTextToSize(val, maxValWidth) as string[];
      wrappedVal.forEach((vLine, vIdx) => {
        doc.text(vLine, pageWidth - margin, y + vIdx * (lineH - 0.3), { align: 'right' });
      });
      y += Math.max(lineH, wrappedVal.length * (lineH - 0.3) + 0.6);
    }

    y += 1.0;
    doc.line(margin, y, pageWidth - margin, y);
    y += 4.2;

    // 3-Column Table Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallFont);
    doc.setTextColor(30, 41, 59);
    doc.text('Service', margin, y);
    doc.text('Qty', qtyCenterX, y, { align: 'center' });
    doc.text('Amount', pageWidth - margin, y, { align: 'right' });
    y += 2.0;
    doc.line(margin, y, pageWidth - margin, y);
    y += 3.8;

    // Items
    doc.setFontSize(baseFont - 0.3);
    if (payload.items.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(148, 163, 184);
      doc.text('No items added', pageWidth / 2, y, { align: 'center' });
      y += lineH + 2;
    } else {
      for (const item of payload.items) {
        const wrapped = doc.splitTextToSize(item.name || 'Service', itemColW) as string[];
        const rateNum = Number.parseFloat(item.rate);
        const validRate = !Number.isNaN(rateNum) && rateNum > 0;
        const lineAmount = validRate ? item.qty * rateNum : 0;

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(15, 23, 42);
        doc.text(wrapped, margin, y);
        doc.text(String(item.qty), qtyCenterX, y, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.text(
          validRate ? formatPdfRs(lineAmount) : 'Quote',
          pageWidth - margin,
          y,
          { align: 'right' }
        );
        y += Math.max(lineH + 1.4, wrapped.length * (lineH - 0.2) + 2.0);
      }
    }

    doc.line(margin, y, pageWidth - margin, y);
    y += 4.2;

    doc.setFontSize(smallFont);
    if (payload.hasPricedItem) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text('Subtotal', margin, y);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(formatPdfRs(payload.subtotal), pageWidth - margin, y, { align: 'right' });
      y += lineH;
    }

    if (payload.totalDiscountOnBill > 0) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(4, 120, 87);
      doc.text('Discount / Credits', margin, y);
      doc.setFont('helvetica', 'bold');
      doc.text(`- ${formatPdfRs(payload.totalDiscountOnBill)}`, pageWidth - margin, y, {
        align: 'right',
      });
      y += lineH;
    }

    // Highlighted Net Total bar
    y += 1.2;
    const netBoxH = isMini58 ? 9.5 : 10.5;
    doc.setFillColor(239, 246, 255);
    doc.setDrawColor(147, 197, 253);
    doc.setLineDashPattern([], 0);
    doc.roundedRect(margin, y - 3.0, contentWidth, netBoxH, 1.4, 1.4, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(baseFont + 1.2);
    doc.setTextColor(30, 58, 138);
    const netTextY = y - 3.0 + netBoxH * 0.65;
    doc.text('NET TOTAL', margin + 2, netTextY);
    doc.text(
      payload.hasPricedItem ? formatPdfRs(payload.netPayable) : 'As Quoted',
      pageWidth - margin - 2,
      netTextY,
      { align: 'right' }
    );
    y += netBoxH + 1.2;

    if (payload.notes.trim()) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(smallFont);
      doc.setTextColor(71, 85, 105);
      const wrappedNotes = doc.splitTextToSize(`Ref: ${payload.notes.trim()}`, contentWidth) as string[];
      doc.text(wrappedNotes, margin, y);
      y += wrappedNotes.length * (lineH - 0.2) + 2.2;
    }

    doc.setDrawColor(148, 163, 184);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4.2;

    if (payload.showQr && qrDataUrl && !isVerifiedPaid) {
      const qrSize = isMini58 ? 22 : 27;
      doc.addImage(qrDataUrl, 'PNG', (pageWidth - qrSize) / 2, y, qrSize, qrSize);
      y += qrSize + 3.2;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(smallFont - 0.4);
      doc.setTextColor(30, 64, 175);
      doc.text('SCAN & PAY VIA UPI', pageWidth / 2, y, { align: 'center' });
      y += 4.2;
    }

    if (stampDataUrl) {
      const stampSize = isMini58 ? 26 : 34;
      doc.addImage(stampDataUrl, 'PNG', (pageWidth - stampSize) / 2, y, stampSize, stampSize);
      y += stampSize + 3.2;
    }

    doc.setDrawColor(71, 85, 105);
    doc.setLineDashPattern([], 0);
    const sigHalfW = isMini58 ? 18 : 24;
    doc.line(pageWidth / 2 - sigHalfW, y + 2.5, pageWidth / 2 + sigHalfW, y + 2.5);
    y += 6.2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallFont);
    doc.setTextColor(15, 23, 42);
    doc.text('Authorized Signatory', pageWidth / 2, y, { align: 'center' });
    y += lineH + 1.0;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallFont);
    doc.setTextColor(15, 23, 42);
    doc.text('Thank you for choosing AM', pageWidth / 2, y, { align: 'center' });
    y += lineH - 0.2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallFont - 0.6);
    doc.setTextColor(100, 116, 139);
    const emailLines = doc.splitTextToSize(`Email : ${BUSINESS_INFO.email}`, contentWidth) as string[];
    for (const line of emailLines) {
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += lineH - 0.4;
    }

    return y + margin + 2;
  };

  // Pass 1: exact roll length measurement
  const measureDoc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, 600],
  });
  const exactHeight = Math.max(125, Math.ceil(renderThermalContent(measureDoc)));

  // Pass 2: final cleanly trimmed thermal PDF
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, exactHeight],
    compress: true,
  });
  renderThermalContent(doc);

  return doc.output('blob');
}

interface SheetPdfScaleProfile {
  hScale: number; // typography & horizontal proportions
  vScale: number; // vertical rhythm, logo/QR/stamp heights so portrait & landscape both align on 1 page
  innerPad: number;
}

function getSheetPdfScaleProfile(
  sizeId: BillPaperSizeId,
  orientation: BillPrintOrientation
): SheetPdfScaleProfile {
  const isLandscape = orientation === 'landscape';
  switch (sizeId) {
    case 'a3':
      return isLandscape
        ? { hScale: 1.32, vScale: 0.96, innerPad: 4.5 }
        : { hScale: 1.38, vScale: 1.30, innerPad: 5.0 };
    case 'legal':
      return isLandscape
        ? { hScale: 1.06, vScale: 0.72, innerPad: 3.5 }
        : { hScale: 1.03, vScale: 1.08, innerPad: 3.5 };
    case 'letter':
      return isLandscape
        ? { hScale: 1.02, vScale: 0.72, innerPad: 3.5 }
        : { hScale: 1.02, vScale: 0.94, innerPad: 3.5 };
    case 'a5':
      return isLandscape
        ? { hScale: 0.84, vScale: 0.54, innerPad: 2.5 }
        : { hScale: 0.75, vScale: 0.73, innerPad: 2.5 };
    case 'a6':
      return isLandscape
        ? { hScale: 0.64, vScale: 0.41, innerPad: 2.0 }
        : { hScale: 0.57, vScale: 0.52, innerPad: 1.8 };
    case 'a4':
    default:
      return isLandscape
        ? { hScale: 1.03, vScale: 0.71, innerPad: 3.5 }
        : { hScale: 1.0, vScale: 1.0, innerPad: 3.5 };
  }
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

  const { hScale, vScale, innerPad } = getSheetPdfScaleProfile(sizeId, effectiveOrientation);
  const fontScale = Math.min(hScale, vScale * 1.18);
  const margin = spec.marginMm;
  const frameX = margin;
  const frameY = margin;
  const frameW = widthMm - margin * 2;
  const frameH = heightMm - margin * 2;

  // Single unified inner content alignment axis (header, meta card, table, totals, footer all lock to contentX..contentRight)
  const contentX = frameX + innerPad;
  const contentW = frameW - innerPad * 2;
  const contentRight = contentX + contentW;

  // Crisp readable typography scaled safely for both width and height
  const h1Size = 17.5 * fontScale;
  const h2Size = 13.0 * fontScale;
  const bodySize = 11.0 * fontScale;
  const smallSize = 9.2 * fontScale;
  const microSize = Math.max(6.2, 8.0 * fontScale);
  const lineH = Math.max(3.3, 4.9 * vScale);
  const smallLineH = Math.max(2.9, 4.2 * vScale);

  const [statusR, statusG, statusB] = getPdfStatusRgb(normalizedStatus);

  // Outer invoice page frame + top studio accent bar
  const drawPageFrame = () => {
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(frameX, frameY, frameW, frameH, 2.2 * vScale, 2.2 * vScale, 'S');

    const barH = Math.max(1.5, 2.5 * vScale);
    doc.setFillColor(29, 78, 216);
    doc.rect(frameX + 0.2, frameY + 0.2, (frameW - 0.4) * 0.55, barH, 'F');
    doc.setFillColor(79, 70, 229);
    doc.rect(frameX + 0.2 + (frameW - 0.4) * 0.55, frameY + 0.2, (frameW - 0.4) * 0.25, barH, 'F');
    doc.setFillColor(245, 158, 11);
    doc.rect(frameX + 0.2 + (frameW - 0.4) * 0.8, frameY + 0.2, (frameW - 0.4) * 0.2, barH, 'F');
  };

  drawPageFrame();

  let y = frameY + Math.max(1.5, 2.5 * vScale) + Math.max(2.6, 4.2 * vScale);

  // ── 1. HEADER: Locked Left Brand Column + Locked Right Invoice Column (zero overlap) ──
  const logoSize = Math.max(10.5, 19.5 * vScale);
  const logoGap = Math.max(2.5, 4.0 * hScale);
  const rightHeaderW = Math.max(32, contentW * 0.34);
  const headerTextX = contentX + (logoDataUrl ? logoSize + logoGap : 0);
  const leftTextMaxW = Math.max(36, contentW - rightHeaderW - (logoDataUrl ? logoSize + logoGap : 0) - 3);

  if (logoDataUrl) {
    doc.addImage(logoDataUrl, 'PNG', contentX, y, logoSize, logoSize);
  }

  let leftY = y + Math.max(3.6, 4.8 * vScale);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(h1Size);
  doc.setTextColor(15, 23, 42);
  const shopNameLines = doc.splitTextToSize(BUSINESS_INFO.name, leftTextMaxW) as string[];
  shopNameLines.forEach((line, idx) => {
    doc.text(line, headerTextX, leftY + idx * (h1Size * 0.42));
  });
  leftY += shopNameLines.length * (h1Size * 0.42) + 1.0 * vScale;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  const locLines = doc.splitTextToSize(BUSINESS_INFO.location, leftTextMaxW) as string[];
  locLines.forEach((line, idx) => {
    doc.text(line, headerTextX, leftY + idx * smallLineH);
  });
  leftY += locLines.length * smallLineH;

  const phoneLines = doc.splitTextToSize(
    `Ph: ${BUSINESS_INFO.phones[0].display} / ${BUSINESS_INFO.phones[1].display}`,
    leftTextMaxW
  ) as string[];
  phoneLines.forEach((line, idx) => {
    doc.text(line, headerTextX, leftY + idx * smallLineH);
  });
  leftY += phoneLines.length * smallLineH;

  doc.setTextColor(30, 64, 175);
  const emailLines = doc.splitTextToSize(`Email : ${BUSINESS_INFO.email}`, leftTextMaxW) as string[];
  emailLines.forEach((line, idx) => {
    doc.text(line, headerTextX, leftY + idx * smallLineH);
  });
  leftY += emailLines.length * smallLineH;

  // Right Invoice Column
  let rightY = y + Math.max(3.2, 4.2 * vScale);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(microSize);
  doc.setTextColor(29, 78, 216);
  doc.text('SERVICE INVOICE', contentRight, rightY, { align: 'right' });
  rightY += Math.max(3.8, 5.4 * vScale);

  doc.setFontSize(h2Size);
  doc.setTextColor(15, 23, 42);
  doc.text(payload.billNumber.trim() || 'AM-2901', contentRight, rightY, { align: 'right' });
  rightY += Math.max(3.4, 4.6 * vScale);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  const dateLines = doc.splitTextToSize(payload.billDateTime, rightHeaderW) as string[];
  dateLines.forEach((line, idx) => {
    doc.text(line, contentRight, rightY + idx * smallLineH, { align: 'right' });
  });
  rightY += dateLines.length * smallLineH + 0.6 * vScale;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize * 1.02);
  doc.setTextColor(statusR, statusG, statusB);
  doc.text(normalizedStatus, contentRight, rightY, { align: 'right' });
  rightY += smallLineH;

  y = Math.max(y + logoSize, leftY, rightY) + Math.max(1.8, 3.0 * vScale);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(contentX, y, contentRight, y);
  y += Math.max(2.6, 4.5 * vScale);

  // ── 2. CUSTOMER & PAYMENT INFO CARD (Dynamic height, strict 50/50 columns, zero collision) ──
  const cardPadX = Math.max(2.5, 4.2 * hScale);
  const cardPadY = Math.max(2.4, 3.8 * vScale);
  const cardColW = (contentW - cardPadX * 2 - 4) / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.6 * fontScale);
  const custNameLines = doc.splitTextToSize(
    payload.customerName.trim() || 'Walk-in Customer',
    cardColW
  ) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  const custPhoneLines = doc.splitTextToSize(
    `Mobile: ${payload.customerPhone || 'Not provided'}`,
    cardColW
  ) as string[];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.2 * fontScale);
  const payModeLines = doc.splitTextToSize(payload.paymentMode, cardColW) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  const totalQty = payload.items.reduce((sum, item) => sum + item.qty, 0);
  const rightMetaSubtext =
    normalizedStatus === 'PARTIALLY PAID' && (payload.paidAmount ?? 0) > 0
      ? `Paid: ${formatPdfRs(payload.paidAmount ?? 0)} · Bal: ${formatPdfRs(
          Math.max(0, payload.netPayable - (payload.paidAmount ?? 0))
        )}`
      : payload.showQr
        ? `UPI: ${payload.upiId} · ${payload.items.length} items (${totalQty} qty)`
        : `Items: ${payload.items.length} · Total Qty: ${totalQty}`;
  const rightSubLines = doc.splitTextToSize(rightMetaSubtext, cardColW) as string[];

  const labelGap = Math.max(3.2, 4.8 * vScale);
  const leftCardContentH =
    labelGap + custNameLines.length * lineH + custPhoneLines.length * smallLineH;
  const rightCardContentH =
    labelGap + payModeLines.length * lineH + rightSubLines.length * smallLineH;
  const metaBoxH = Math.max(leftCardContentH, rightCardContentH) + cardPadY * 2;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(contentX, y, contentW, metaBoxH, 2.0 * vScale, 2.0 * vScale, 'FD');

  const metaTopY = y + cardPadY + Math.max(2.2, 3.0 * vScale);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(microSize);
  doc.setTextColor(100, 116, 139);
  doc.text('BILLED TO', contentX + cardPadX, metaTopY);
  doc.text('PAYMENT INFO', contentRight - cardPadX, metaTopY, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.6 * fontScale);
  doc.setTextColor(15, 23, 42);
  let metaLeftY = metaTopY + labelGap;
  custNameLines.forEach((line, idx) => {
    doc.text(line, contentX + cardPadX, metaLeftY + idx * lineH);
  });
  metaLeftY += custNameLines.length * lineH;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  custPhoneLines.forEach((line, idx) => {
    doc.text(line, contentX + cardPadX, metaLeftY + idx * smallLineH);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize + 0.2 * fontScale);
  doc.setTextColor(15, 23, 42);
  let metaRightY = metaTopY + labelGap;
  payModeLines.forEach((line, idx) => {
    doc.text(line, contentRight - cardPadX, metaRightY + idx * lineH, { align: 'right' });
  });
  metaRightY += payModeLines.length * lineH;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize);
  doc.setTextColor(71, 85, 105);
  rightSubLines.forEach((line, idx) => {
    doc.text(line, contentRight - cardPadX, metaRightY + idx * smallLineH, { align: 'right' });
  });

  y += metaBoxH + Math.max(3.0, 5.2 * vScale);

  // ── 3. ITEMIZED TABLE (Proportional percentage columns tailored to every sheet width) ──
  const tableX = contentX;
  const tableW = contentW;
  const isNarrowSheet = contentW < 110;
  const colIdxW = tableW * (isNarrowSheet ? 0.08 : 0.065);
  const colQtyW = tableW * (isNarrowSheet ? 0.10 : 0.085);
  const colRateW = tableW * (isNarrowSheet ? 0.20 : 0.175);
  const colAmtW = tableW * (isNarrowSheet ? 0.22 : 0.195);
  const colDescW = tableW - colIdxW - colQtyW - colRateW - colAmtW;

  const colIdxEnd = tableX + colIdxW;
  const colDescEnd = colIdxEnd + colDescW;
  const colQtyEnd = colDescEnd + colQtyW;
  const colRateEnd = colQtyEnd + colRateW;

  const colIdxX = tableX + colIdxW / 2;
  const colDescX = colIdxEnd + Math.max(1.8, 3.0 * hScale);
  const colQtyX = colDescEnd + colQtyW / 2;
  const colRateX = colRateEnd - Math.max(1.8, 3.0 * hScale);
  const colAmtX = tableX + tableW - Math.max(1.8, 3.0 * hScale);

  // Pre-calculate exact summary + footer height so page breaks & bottom anchoring are pixel-accurate
  const stampSize = Math.max(15, 32 * vScale);
  const qrSize = Math.max(13, 23 * vScale);
  const totalBoxH = Math.max(10, 14.5 * vScale);
  const extraTotalsH =
    (payload.hasPricedItem ? Math.max(4.0, 5.5 * vScale) : 0) +
    (payload.totalDiscountOnBill > 0 ? Math.max(4.0, 5.5 * vScale) : 0);
  const summarySectionH = extraTotalsH + totalBoxH + Math.max(5.5, 9.0 * vScale);
  const footerSectionH =
    Math.max(stampSize + Math.max(9.5, 14.5 * vScale), payload.showQr && qrDataUrl ? qrSize + 8 * vScale : 18 * vScale) +
    Math.max(4.5, 7.0 * vScale);
  const totalBottomBlockH = summarySectionH + footerSectionH;
  const pageFooterSafeBottom = frameY + frameH - Math.max(4.2, 6.2 * vScale);
  const tableBreakLimitY = pageFooterSafeBottom - Math.max(14, 22 * vScale);

  const drawTableHeader = () => {
    const headerH = Math.max(6.2, 9.0 * vScale);
    doc.setFillColor(15, 23, 42);
    doc.rect(tableX, y, tableW, headerH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(smallSize * 1.0);
    doc.setTextColor(255, 255, 255);
    const textY = y + headerH * 0.65;
    doc.text('#', colIdxX, textY, { align: 'center' });
    doc.text('Service Particulars', colDescX, textY);
    doc.text('Qty', colQtyX, textY, { align: 'center' });
    doc.text('Rate', colRateX, textY, { align: 'right' });
    doc.text('Amount', colAmtX, textY, { align: 'right' });
    y += headerH;
  };

  const drawTableVerticalBorders = (topY: number, bottomY: number) => {
    if (bottomY <= topY + 0.5) return;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.rect(tableX, topY, tableW, bottomY - topY, 'S');
    doc.line(colIdxEnd, topY, colIdxEnd, bottomY);
    doc.line(colDescEnd, topY, colDescEnd, bottomY);
    doc.line(colQtyEnd, topY, colQtyEnd, bottomY);
    doc.line(colRateEnd, topY, colRateEnd, bottomY);
  };

  drawTableHeader();
  let pageTableBodyTopY = y;

  if (payload.items.length === 0) {
    const emptyH = Math.max(11, 16 * vScale);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(bodySize);
    doc.setTextColor(148, 163, 184);
    doc.text('No services added to this bill.', tableX + tableW / 2, y + emptyH * 0.6, {
      align: 'center',
    });
    y += emptyH;
  } else {
    payload.items.forEach((row, idx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(bodySize);
      const wrappedDesc = doc.splitTextToSize(
        row.name || 'Service',
        Math.max(20, colDescW - Math.max(3.6, 6.0 * hScale))
      ) as string[];
      const rowH = Math.max(
        Math.max(6.2, 9.2 * vScale),
        wrappedDesc.length * lineH + Math.max(2.6, 4.2 * vScale)
      );

      if (y + rowH > tableBreakLimitY) {
        drawTableVerticalBorders(pageTableBodyTopY, y);
        doc.addPage([widthMm, heightMm], effectiveOrientation);
        drawPageFrame();
        y = frameY + Math.max(1.5, 2.5 * vScale) + Math.max(3.0, 5.0 * vScale);
        drawTableHeader();
        pageTableBodyTopY = y;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(tableX, y, tableW, rowH, 'F');
      }

      const rateNum = Number.parseFloat(row.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? row.qty * rateNum : 0;
      const firstLineY =
        wrappedDesc.length === 1
          ? y + rowH * 0.62
          : y + Math.max(4.0, 5.6 * vScale);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(smallSize);
      doc.setTextColor(100, 116, 139);
      doc.text(String(idx + 1).padStart(2, '0'), colIdxX, firstLineY, { align: 'center' });

      doc.setFontSize(bodySize);
      doc.setTextColor(15, 23, 42);
      wrappedDesc.forEach((dLine, dIdx) => {
        doc.text(dLine, colDescX, firstLineY + dIdx * lineH);
      });

      doc.setTextColor(51, 65, 85);
      doc.text(String(row.qty), colQtyX, firstLineY, { align: 'center' });
      doc.text(validRate ? formatPdfRs(rateNum) : '-', colRateX, firstLineY, {
        align: 'right',
      });

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(validRate ? formatPdfRs(lineAmount) : 'As Quoted', colAmtX, firstLineY, {
        align: 'right',
      });

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.25);
      doc.line(tableX, y + rowH, tableX + tableW, y + rowH);
      y += rowH;
    });
  }

  // Anchor summary + footer cleanly to the lower band of the page (or new page if overflowing)
  const targetBottomStartY = pageFooterSafeBottom - totalBottomBlockH;
  if (y + totalBottomBlockH > pageFooterSafeBottom) {
    drawTableVerticalBorders(pageTableBodyTopY, y);
    doc.addPage([widthMm, heightMm], effectiveOrientation);
    drawPageFrame();
    y = frameY + Math.max(1.5, 2.5 * vScale) + Math.max(4.0, 6.0 * vScale);
  } else {
    const ledgerBottomY = Math.max(y, targetBottomStartY - Math.max(3.5, 5.5 * vScale));
    drawTableVerticalBorders(pageTableBodyTopY, ledgerBottomY);
    y = ledgerBottomY + Math.max(3.5, 5.5 * vScale);
  }

  // ── 4. SUMMARY ROW: Aligned Left Remarks + Right Totals & Net Payable Box ──
  const summaryGap = Math.max(4, 7 * hScale);
  const leftSummaryW = (tableW - summaryGap) * 0.48;
  const rightSummaryW = tableW - leftSummaryW - summaryGap;
  const rightSummaryX = tableX + leftSummaryW + summaryGap;
  const notesStartY = y;

  if (payload.notes.trim()) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(microSize);
    doc.setTextColor(100, 116, 139);
    doc.text('REFERENCE / APPLICATION ID', tableX, notesStartY + Math.max(3.0, 3.8 * vScale));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize);
    doc.setTextColor(15, 23, 42);
    const wrappedNotes = doc.splitTextToSize(payload.notes.trim(), leftSummaryW) as string[];
    wrappedNotes.slice(0, 3).forEach((line, idx) => {
      doc.text(line, tableX, notesStartY + Math.max(6.8, 8.2 * vScale) + idx * smallLineH);
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize);
    doc.setTextColor(100, 116, 139);
    const noteWrap = doc.splitTextToSize(
      'Computer-generated service invoice from AM Designs & Online Service Centre, Punalvasal.',
      leftSummaryW
    ) as string[];
    noteWrap.forEach((line, idx) => {
      doc.text(line, tableX, notesStartY + Math.max(3.6, 4.8 * vScale) + idx * smallLineH);
    });
  }

  let rightTotalsY = y;
  if (payload.hasPricedItem) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize * 1.02);
    doc.setTextColor(71, 85, 105);
    doc.text('Subtotal', rightSummaryX + 1, rightTotalsY + Math.max(3.0, 3.8 * vScale));
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatPdfRs(payload.subtotal), contentRight - 1, rightTotalsY + Math.max(3.0, 3.8 * vScale), {
      align: 'right',
    });
    rightTotalsY += Math.max(4.0, 5.5 * vScale);
  }

  if (payload.totalDiscountOnBill > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(smallSize * 1.02);
    doc.setTextColor(4, 120, 87);
    doc.text('Discount / Credits', rightSummaryX + 1, rightTotalsY + Math.max(3.0, 3.8 * vScale));
    doc.setFont('helvetica', 'bold');
    doc.text(
      `- ${formatPdfRs(payload.totalDiscountOnBill)}`,
      contentRight - 1,
      rightTotalsY + Math.max(3.0, 3.8 * vScale),
      { align: 'right' }
    );
    rightTotalsY += Math.max(4.0, 5.5 * vScale);
  }

  rightTotalsY += Math.max(1.0, 1.8 * vScale);
  doc.setFillColor(239, 246, 255);
  doc.setDrawColor(147, 197, 253);
  doc.setLineWidth(0.38);
  doc.roundedRect(
    rightSummaryX,
    rightTotalsY,
    rightSummaryW,
    totalBoxH,
    2.0 * vScale,
    2.0 * vScale,
    'FD'
  );

  const boxPadX = Math.max(2.6, 4.0 * hScale);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(microSize);
  doc.setTextColor(30, 64, 175);
  doc.text('NET PAYABLE', rightSummaryX + boxPadX, rightTotalsY + totalBoxH * 0.38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(microSize);
  doc.setTextColor(statusR, statusG, statusB);
  doc.text(normalizedStatus, rightSummaryX + boxPadX, rightTotalsY + totalBoxH * 0.76);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(Math.max(10.5, 15.5 * fontScale));
  doc.setTextColor(30, 58, 138);
  doc.text(
    payload.hasPricedItem ? formatPdfRs(payload.netPayable) : 'As Quoted',
    contentRight - boxPadX,
    rightTotalsY + totalBoxH * 0.65,
    { align: 'right' }
  );

  y = Math.max(rightTotalsY + totalBoxH, notesStartY + Math.max(12, 16 * vScale)) + Math.max(3.0, 5.2 * vScale);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(contentX, y, contentRight, y);
  y += Math.max(2.6, 4.5 * vScale);

  // ── 5. FOOTER: Bottom-Aligned QR + Wrapped Thank-You + Official Stamp & Signature (zero collision) ──
  const sigWidth = Math.min(contentW * 0.34, Math.max(30, 56 * hScale));
  const sigRightX = contentRight;
  const sigLeftX = sigRightX - sigWidth;
  const sigCenterX = sigLeftX + sigWidth / 2;

  const sigLineY = y + stampSize + Math.max(2.0, 3.6 * vScale);
  const footerBaselineY = sigLineY + Math.max(6.2, 9.2 * vScale);

  // Right Block: Official Stamp + Authorized Signatory
  if (stampDataUrl) {
    doc.addImage(
      stampDataUrl,
      'PNG',
      sigCenterX - stampSize / 2,
      y,
      stampSize,
      stampSize
    );
  }

  doc.setDrawColor(71, 85, 105);
  doc.setLineWidth(0.38);
  doc.line(sigLeftX, sigLineY, sigRightX, sigLineY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(smallSize * 1.04);
  doc.setTextColor(15, 23, 42);
  doc.text('Authorized Signatory', sigCenterX, sigLineY + Math.max(3.2, 4.8 * vScale), {
    align: 'center',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(microSize);
  doc.setTextColor(71, 85, 105);
  const forLines = doc.splitTextToSize(`For ${BUSINESS_INFO.name}`, sigWidth + 4) as string[];
  doc.text(forLines[0], sigCenterX, sigLineY + Math.max(6.0, 8.8 * vScale), {
    align: 'center',
  });

  // Left Block: Conditional UPI QR aligned to same bottom edge
  let footerTextX = contentX;
  if (payload.showQr && qrDataUrl) {
    const qrFrameW = qrSize + Math.max(2.0, 3.0 * hScale);
    const qrFrameH = qrSize + Math.max(4.5, 6.2 * vScale);
    const qrTopY = Math.max(y, footerBaselineY - qrFrameH);
    doc.setDrawColor(191, 219, 254);
    doc.setLineWidth(0.3);
    doc.roundedRect(contentX, qrTopY, qrFrameW, qrFrameH, 1.5 * vScale, 1.5 * vScale, 'D');
    doc.addImage(
      qrDataUrl,
      'PNG',
      contentX + (qrFrameW - qrSize) / 2,
      qrTopY + Math.max(1.0, 1.4 * vScale),
      qrSize,
      qrSize
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(Math.max(5.5, microSize * 0.88));
    doc.setTextColor(30, 58, 138);
    doc.text('SCAN & PAY UPI', contentX + qrFrameW / 2, qrTopY + qrFrameH - Math.max(1.2, 1.6 * vScale), {
      align: 'center',
    });
    footerTextX += qrFrameW + Math.max(3.0, 5.5 * hScale);
  }

  // Middle Text: Wrapped cleanly within remaining space so it NEVER overlaps the signature block
  const footerTextMaxW = Math.max(24, sigLeftX - footerTextX - Math.max(3.0, 5.0 * hScale));
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize * 1.0);
  const tyLines = doc.splitTextToSize('Thank you for choosing AM', footerTextMaxW) as string[];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize * 0.94);
  const addrLines = doc.splitTextToSize(
    'Punalvasal, Thanjavur · Mon-Sat 9:00 AM - 8:30 PM',
    footerTextMaxW
  ) as string[];
  const supportLines = doc.splitTextToSize(
    `Support: ${BUSINESS_INFO.phones[0].display} · Email : ${BUSINESS_INFO.email}`,
    footerTextMaxW
  ) as string[];

  const totalTextLinesH =
    tyLines.length * lineH + addrLines.length * smallLineH + supportLines.length * smallLineH;
  let textCursorY = Math.max(y + lineH, footerBaselineY - totalTextLinesH + smallLineH * 0.6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(bodySize * 1.0);
  doc.setTextColor(15, 23, 42);
  tyLines.forEach((line) => {
    doc.text(line, footerTextX, textCursorY);
    textCursorY += lineH;
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(smallSize * 0.94);
  doc.setTextColor(71, 85, 105);
  addrLines.forEach((line) => {
    doc.text(line, footerTextX, textCursorY);
    textCursorY += smallLineH;
  });
  supportLines.forEach((line) => {
    doc.text(line, footerTextX, textCursorY);
    textCursorY += smallLineH;
  });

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
  const totalQty = payload.items.reduce((sum, item) => sum + item.qty, 0);

  const sheetRowsHtml = payload.items
    .map((row, idx) => {
      const rateNum = Number.parseFloat(row.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? row.qty * rateNum : 0;
      return `<tr>
        <td style="text-align:center;font-family:monospace;color:#64748b">${String(idx + 1).padStart(2, '0')}</td>
        <td style="font-weight:500">${escapeHtml(row.name)}</td>
        <td style="text-align:center;font-variant-numeric:tabular-nums">${row.qty}</td>
        <td style="text-align:right;font-variant-numeric:tabular-nums">${validRate ? `&#8377;${rateNum.toFixed(2)}` : '&mdash;'}</td>
        <td style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${validRate ? `&#8377;${lineAmount.toFixed(2)}` : 'As Quoted'}</td>
      </tr>`;
    })
    .join('');

  const thermalRowsHtml = payload.items
    .map((row) => {
      const rateNum = Number.parseFloat(row.rate);
      const validRate = !Number.isNaN(rateNum) && rateNum > 0;
      const lineAmount = validRate ? row.qty * rateNum : 0;
      return `<tr>
        <td style="font-weight:500;word-break:break-word">${escapeHtml(row.name)}</td>
        <td style="text-align:center;font-variant-numeric:tabular-nums">${row.qty}</td>
        <td style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${validRate ? `&#8377;${lineAmount.toFixed(2)}` : 'Quote'}</td>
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

  // Precompute all (size, orientation) profiles for live switching in the downloaded HTML file
  const runtimeProfiles: Record<
    string,
    {
      page: string;
      margin: string;
      maxW: string;
      printW: string;
      minH: string;
      isThermal: boolean;
      vars: Record<string, string>;
    }
  > = {};
  for (const s of BILL_PAPER_SIZES) {
    const orientations: BillPrintOrientation[] = s.supportsLandscape
      ? ['portrait', 'landscape']
      : ['portrait'];
    for (const dir of orientations) {
      const dim = getEffectivePageDimensions(s.id, dir);
      const prof = getPrintTypographyProfile(s.id, dim.effectiveOrientation);
      runtimeProfiles[`${s.id}:${dir}`] = {
        page: dim.cssPageSize,
        margin: `${s.marginMm}mm`,
        maxW: s.category === 'thermal' ? (s.id === 'thermal-58' ? '260px' : '330px') : `${Math.max(dim.previewMaxWidthPx, s.id === 'a6' ? 420 : s.id === 'a5' ? 560 : 790)}px`,
        printW: s.category === 'thermal' ? (s.id === 'thermal-58' ? '53mm' : '74mm') : '100%',
        minH: prof.minPageHeightCss,
        isThermal: prof.isThermal,
        vars: {
          '--pad': prof.padPx,
          '--header-pad': prof.headerPadPx,
          '--body-gap': prof.bodyGapPx,
          '--h1': prof.h1Px,
          '--bill-no': prof.billNoPx,
          '--body': prof.bodyPx,
          '--meta': prof.metaPx,
          '--micro': prof.microPx,
          '--td-y': prof.tablePadY,
          '--td-x': prof.tablePadX,
          '--meta-pad': prof.metaPadPx,
          '--net-pad': prof.netBoxPadPx,
          '--total-val': prof.totalValPx,
          '--logo': prof.logoPx,
          '--qr': prof.qrPx,
          '--stamp': prof.stampPx,
          '--sig-w': prof.sigWidthPx,
          '--col-idx': prof.colIdxW,
          '--col-qty': prof.colQtyW,
          '--col-rate': prof.colRateW,
          '--col-amt': prof.colAmtW,
        },
      };
    }
  }

  const initialKey = `${sizeId}:${effectiveOrientation}`;
  const initialProfile = runtimeProfiles[initialKey] ?? runtimeProfiles['a4:portrait'];
  const cssVarsDeclaration = Object.entries(initialProfile.vars)
    .map(([k, v]) => `${k}: ${v};`)
    .join(' ');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Invoice ${cleanBillNo} - ${cleanBizName}</title>
<style id="page-rule-style">
  @page { size: ${cssPageSize}; margin: ${spec.marginMm}mm; }
  @media print {
    .sheet { width: ${initialProfile.printW}; max-width: ${initialProfile.printW}; min-height: ${p.minPageHeightCss}; }
  }
</style>
<style>
  :root { ${cssVarsDeclaration} }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; font-family: system-ui, -apple-system, Segoe UI, sans-serif; color: #0f172a; background: #f1f5f9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .toolbar { max-width: 840px; margin: 0 auto 14px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; }
  .toolbar select { padding: 7px 10px; border-radius: 7px; border: 1px solid #cbd5e1; font-size: 13px; font-weight: 600; background: #fff; }
  .print-btn { background: #0f172a; color: #fff; border: 0; border-radius: 8px; padding: 9px 18px; font-weight: 700; cursor: pointer; font-size: 13px; }
  .sheet { margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: ${isThermal ? '0' : '12px'}; max-width: ${initialProfile.maxW}; overflow: visible; display: flex; flex-direction: column; font-size: var(--body); line-height: 1.4; }
  .bar { height: 7px; background: linear-gradient(90deg, #1d4ed8, #4f46e5, #f59e0b); flex-shrink: 0; }

  /* Sheet Mode Layout */
  .sheet-view { display: flex; flex-direction: column; flex: 1 1 auto; }
  .thermal-view { display: none; padding: var(--pad); }
  .sheet.is-thermal { border: 1px dashed #94a3b8; border-radius: 0; }
  .sheet.is-thermal .sheet-view { display: none; }
  .sheet.is-thermal .thermal-view { display: block; }

  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; flex-wrap: nowrap; border-bottom: 1.5px solid #cbd5e1; padding: var(--header-pad); background: linear-gradient(135deg, #f8fafc, #ffffff 55%, #eff6ff); }
  .brand { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1 1 auto; }
  .invoice-col { text-align: right; flex-shrink: 0; white-space: nowrap; }
  .logo { width: var(--logo); height: var(--logo); object-fit: contain; background: transparent; display: block; flex-shrink: 0; }
  h1 { margin: 0; font-size: var(--h1); line-height: 1.18; }
  .bill-no { font-family: monospace; font-weight: 800; font-size: var(--bill-no); margin-top: 2px; }
  .muted { color: #475569; font-size: var(--meta); margin: 2px 0 0; line-height: 1.35; }
  .micro { font-size: var(--micro); font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .pad { padding: var(--pad); display: flex; flex-direction: column; flex: 1 1 auto; gap: var(--body-gap); }
  .meta { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; gap: 14px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: var(--meta-pad); font-size: var(--body); }
  .table-wrap { border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden; }
  table.sheet-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--body); }
  table.sheet-table th { background: #0f172a; color: #fff; padding: var(--td-y) var(--td-x); text-align: left; font-size: var(--meta); }
  table.sheet-table td { padding: var(--td-y) var(--td-x); border-bottom: 1px solid #e2e8f0; vertical-align: middle; }
  table.sheet-table tbody tr:nth-child(even) { background: #f8fafc; }
  table.sheet-table th:nth-child(1), table.sheet-table td:nth-child(1) { width: var(--col-idx); white-space: nowrap; }
  table.sheet-table th:nth-child(2), table.sheet-table td:nth-child(2) { width: auto; word-break: break-word; }
  table.sheet-table th:nth-child(3), table.sheet-table td:nth-child(3) { width: var(--col-qty); white-space: nowrap; }
  table.sheet-table th:nth-child(4), table.sheet-table td:nth-child(4) { width: var(--col-rate); white-space: nowrap; }
  table.sheet-table th:nth-child(5), table.sheet-table td:nth-child(5) { width: var(--col-amt); white-space: nowrap; }
  .bottom-block { margin-top: auto; display: flex; flex-direction: column; gap: var(--body-gap); }
  .summary-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: end; gap: 14px; }
  .total-box { border: 1.5px solid #93c5fd; background: #eff6ff; border-radius: 10px; padding: var(--net-pad); display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .total-val { font-size: var(--total-val); font-weight: 800; color: #1e3a8a; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .footer { padding-top: 12px; border-top: 1.5px solid #cbd5e1; display: flex; justify-content: space-between; align-items: flex-end; gap: 14px; flex-wrap: nowrap; font-size: var(--meta); }
  .footer-left { display: flex; align-items: flex-end; gap: 12px; min-width: 0; flex: 1 1 auto; }
  .qr-card { display: inline-flex; flex-direction: column; align-items: center; border: 1px solid #bfdbfe; border-radius: 8px; padding: 4px; background: #fff; flex-shrink: 0; }
  .qr { width: var(--qr); height: var(--qr); object-fit: contain; display: block; }
  .stamp { width: var(--stamp); height: var(--stamp); object-fit: contain; display: block; margin: 0 auto 6px; }
  .sig-block { text-align: center; min-width: var(--sig-w); flex-shrink: 0; }
  .sig-line { border-top: 1.5px solid #334155; padding-top: 5px; font-weight: 800; font-size: var(--meta); color: #0f172a; }
  .sig-sub { font-size: var(--micro); color: #475569; margin-top: 2px; }

  /* Dedicated Thermal Mode Layout */
  .t-center { text-align: center; }
  .t-sep { border: 0; border-top: 1px dashed #94a3b8; margin: 8px 0; }
  .t-kv { display: flex; justify-content: space-between; gap: 8px; font-size: var(--meta); margin: 2px 0; }
  table.t-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--body); }
  table.t-table th { text-align: left; padding: var(--td-y) var(--td-x); border-bottom: 1px dashed #94a3b8; font-size: var(--meta); color: #334155; }
  table.t-table td { padding: var(--td-y) var(--td-x); border-bottom: 1px dotted #cbd5e1; vertical-align: top; }
  table.t-table th:nth-child(2), table.t-table td:nth-child(2) { width: var(--col-qty); text-align: center; white-space: nowrap; }
  table.t-table th:nth-child(3), table.t-table td:nth-child(3) { width: var(--col-amt); text-align: right; white-space: nowrap; }
  .t-net { display: flex; justify-content: space-between; align-items: center; background: #eff6ff; border: 1px solid #93c5fd; border-radius: 6px; padding: var(--net-pad); margin: 8px 0; font-weight: 800; color: #1e3a8a; }

  @media print {
    body { background: #fff; padding: 0; }
    .toolbar { display: none !important; }
    .sheet { border: 1px solid #cbd5e1; border-radius: 0; margin: 0 auto; }
    .sheet.is-thermal { border: 1px dashed #94a3b8; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
      <label for="paperSizeSelect" style="font-size:13px;font-weight:700">Paper Size:</label>
      <select id="paperSizeSelect">${sizeOptionsHtml}</select>
      <select id="orientationSelect" aria-label="Page Orientation">
        <option value="portrait" ${effectiveOrientation === 'portrait' ? 'selected' : ''}>Portrait</option>
        <option value="landscape" ${effectiveOrientation === 'landscape' ? 'selected' : ''}>Landscape</option>
      </select>
    </div>
    <button type="button" class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>

  <div id="invoiceSheet" class="sheet ${isThermal ? 'is-thermal' : ''}">
    <div class="bar"></div>

    <!-- Sheet Invoice View (A3, A4, A5, A6, Letter, Legal) -->
    <div class="sheet-view">
      <div class="header">
        <div class="brand">
          <img class="logo" src="${logoUrl}" alt="AM Logo" />
          <div style="min-width:0">
            <h1>${cleanBizName}</h1>
            <p class="muted">${cleanBizLoc}</p>
            <p class="muted">Ph: ${cleanPhones} &middot; <span style="color:#1e40af;font-weight:600">${cleanEmail}</span></p>
          </div>
        </div>
        <div class="invoice-col">
          <div class="micro" style="color:#1d4ed8">Service Invoice</div>
          <div class="bill-no">${cleanBillNo}</div>
          <div class="muted">${cleanDate}</div>
          <div style="display:inline-block;margin-top:5px;padding:2px 9px;border-radius:999px;font-size:var(--micro);font-weight:800;${statusBadgeColor}">${cleanPayStatus}</div>
        </div>
      </div>

      <div class="pad">
        <div class="meta">
          <div style="min-width:0">
            <div class="micro">Billed To</div>
            <div style="font-weight:800;font-size:1.08em;margin-top:2px;word-break:break-word">${cleanCustomer}</div>
            <div class="muted">Mobile: ${cleanPhone}</div>
          </div>
          <div style="text-align:right;min-width:0">
            <div class="micro">Payment Info</div>
            <div style="font-weight:700;margin-top:2px">${cleanPayMode}</div>
            ${payload.showQr ? `<div class="muted" style="font-family:monospace">UPI: ${escapeHtml(payload.upiId)}</div>` : ''}
            <div class="muted">Items: ${payload.items.length} &middot; Qty: ${totalQty}</div>
          </div>
        </div>

        <div class="table-wrap">
          <table class="sheet-table">
            <thead>
              <tr>
                <th style="text-align:center">#</th>
                <th>Service Particulars</th>
                <th style="text-align:center">Qty</th>
                <th style="text-align:right">Rate</th>
                <th style="text-align:right">Amount</th>
              </tr>
            </thead>
            <tbody>${sheetRowsHtml}</tbody>
          </table>
        </div>

        <div class="bottom-block">
          <div class="summary-grid">
            <div style="min-width:0">
              ${
                cleanNotes
                  ? `<div style="border:1px solid #cbd5e1;background:#f8fafc;border-radius:8px;padding:8px 10px;font-size:var(--meta)"><span class="micro">Ref: </span><strong>${cleanNotes}</strong></div>`
                  : `<p class="muted">Computer-generated receipt &middot; ${cleanBizName}, Punalvasal.</p>`
              }
            </div>
            <div>
              ${payload.totalDiscountOnBill > 0 ? `<div class="muted" style="text-align:right;margin-bottom:6px;color:#047857;font-weight:700">Discount / Credits: - &#8377;${payload.totalDiscountOnBill.toFixed(2)}</div>` : ''}
              <div class="total-box">
                <div>
                  <div class="micro" style="color:#1e40af">Net Payable</div>
                  <div class="muted" style="font-weight:700">${cleanPayStatus}</div>
                </div>
                <div class="total-val">${totalText}</div>
              </div>
            </div>
          </div>

          <div class="footer">
            <div class="footer-left">
              ${
                payload.showQr
                  ? `<div class="qr-card"><img class="qr" src="${qrUrl}" alt="UPI QR" /><span class="micro" style="color:#1e3a8a;margin-top:2px">Scan &amp; Pay</span></div>`
                  : ''
              }
              <div style="min-width:0">
                <strong style="font-size:1.06em;display:block">Thank you for choosing AM</strong>
                <div class="muted">Punalvasal, Thanjavur &middot; Mon&ndash;Sat 9:00 AM &ndash; 8:30 PM</div>
                <div class="muted">Support: ${escapeHtml(BUSINESS_INFO.phones[0].display)} &middot; ${cleanEmail}</div>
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

    <!-- Dedicated Centered Thermal Receipt View (80mm & 58mm) -->
    <div class="thermal-view">
      <div class="t-center">
        <img class="logo" src="${logoUrl}" alt="AM Logo" style="margin:0 auto 4px" />
        <h1>${cleanBizName}</h1>
        <p class="muted">${cleanBizLoc}</p>
        <p class="muted" style="font-weight:700;color:#1e293b">Ph: ${cleanPhones}</p>
      </div>
      <hr class="t-sep" />
      <div class="t-kv"><span style="color:#64748b">Bill No:</span><strong style="font-family:monospace">${cleanBillNo}</strong></div>
      <div class="t-kv"><span style="color:#64748b">Date:</span><span>${cleanDate}</span></div>
      <div class="t-kv"><span style="color:#64748b">Customer:</span><strong>${cleanCustomer}</strong></div>
      ${payload.customerPhone ? `<div class="t-kv"><span style="color:#64748b">Mobile:</span><span>${cleanPhone}</span></div>` : ''}
      <div class="t-kv"><span style="color:#64748b">Status:</span><strong>${cleanPayMode.split(' ')[0]} &middot; ${cleanPayStatus}</strong></div>
      <hr class="t-sep" />
      <table class="t-table">
        <thead>
          <tr>
            <th>Item</th>
            <th style="text-align:center">Qty</th>
            <th style="text-align:right">Amt</th>
          </tr>
        </thead>
        <tbody>${thermalRowsHtml}</tbody>
      </table>
      <hr class="t-sep" />
      ${payload.totalDiscountOnBill > 0 ? `<div class="t-kv" style="color:#047857;font-weight:700"><span>Discount</span><span>- &#8377;${payload.totalDiscountOnBill.toFixed(2)}</span></div>` : ''}
      <div class="t-net">
        <span>NET TOTAL</span>
        <span class="total-val">${totalText}</span>
      </div>
      ${cleanNotes ? `<p class="muted"><strong>Ref:</strong> ${cleanNotes}</p>` : ''}
      <hr class="t-sep" />
      <div class="t-center" style="padding-top:4px">
        ${
          payload.showQr
            ? `<div class="qr-card" style="margin-bottom:8px"><img class="qr" src="${qrUrl}" alt="UPI QR" /><span class="micro" style="color:#1e3a8a;margin-top:2px">Scan &amp; Pay UPI</span></div>`
            : ''
        }
        <img class="stamp" src="${stampUrl}" alt="Official Shop Seal" />
        <div class="sig-line" style="width:var(--sig-w);margin:0 auto">Authorized Signatory</div>
        <p style="font-weight:700;font-size:var(--meta);margin:6px 0 2px">Thank you for choosing AM</p>
        <p class="muted">${cleanEmail}</p>
      </div>
    </div>
  </div>

  <script>
    (function() {
      var profiles = ${JSON.stringify(runtimeProfiles)};
      var sel = document.getElementById('paperSizeSelect');
      var ori = document.getElementById('orientationSelect');
      var rule = document.getElementById('page-rule-style');
      var sheet = document.getElementById('invoiceSheet');
      function applyLayout() {
        if (!sel || !ori || !rule || !sheet) return;
        var size = sel.value;
        var isRoll = size === 'thermal-80' || size === 'thermal-58';
        ori.disabled = isRoll;
        if (isRoll) ori.value = 'portrait';
        var key = size + ':' + (isRoll ? 'portrait' : ori.value);
        var cfg = profiles[key] || profiles['a4:portrait'];
        rule.textContent = '@page { size: ' + cfg.page + '; margin: ' + cfg.margin + '; } @media print { .sheet { width: ' + cfg.printW + '; max-width: ' + cfg.printW + '; min-height: ' + cfg.minH + '; } }';
        sheet.style.maxWidth = cfg.maxW;
        sheet.classList.toggle('is-thermal', !!cfg.isThermal);
        Object.keys(cfg.vars).forEach(function(k) {
          document.documentElement.style.setProperty(k, cfg.vars[k]);
        });
      }
      if (sel) sel.addEventListener('change', applyLayout);
      if (ori) ori.addEventListener('change', applyLayout);
      applyLayout();
    })();
  </script>
</body>
</html>`;
}
