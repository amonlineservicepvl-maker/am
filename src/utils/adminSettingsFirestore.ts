import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { BUSINESS_INFO } from '../data/businessData';
import { db, handleFirestoreError, OperationType, SHOP_OWNER_EMAIL } from '../firebase';
import {
  formatIstTimestamp,
  getCurrentActorInfo,
  logAuditEvent,
} from './dataProtectionFirestore';

export const ADMIN_SETTINGS_COLLECTION = 'admin_settings';
export const PRIMARY_ADMIN_SETTINGS_DOC_ID = 'primary';

export type AdminDefaultPaperSize =
  | 'A4'
  | 'A5'
  | 'A6'
  | 'Thermal-80mm'
  | 'Thermal-58mm';

export const ALLOWED_PAPER_SIZES: readonly AdminDefaultPaperSize[] = [
  'A4',
  'A5',
  'A6',
  'Thermal-80mm',
  'Thermal-58mm',
] as const;

export interface AdminSettingsRecord {
  id: string;
  adminUsername: string;
  adminFullName: string;
  adminTitle: string;
  adminEmail: string;
  adminPhone: string;
  businessName: string;
  businessShortName: string;
  businessLocation: string;
  primaryPhone: string;
  secondaryPhone: string;
  businessEmail: string;
  upiId: string;
  gstNumber: string;
  defaultGstRate: number;
  defaultPaperSize: AdminDefaultPaperSize;
  defaultPaymentMode: string;
  autoSmsAfterBill: boolean;
  dailyBackupReminderEnabled: boolean;
  invoiceFooterNote: string;
  serviceDefaultCategory: string;
  updatedAt: string;
}

export type AdminSettingsInput = Omit<AdminSettingsRecord, 'id' | 'updatedAt'>;

export function getDefaultAdminSettings(adminUsername = 'amabi2000'): AdminSettingsRecord {
  return {
    id: PRIMARY_ADMIN_SETTINGS_DOC_ID,
    adminUsername: adminUsername.trim() || 'amabi2000',
    adminFullName: 'AM Designs Shop Owner',
    adminTitle: 'Proprietor & Chief Admin',
    adminEmail: SHOP_OWNER_EMAIL,
    adminPhone: BUSINESS_INFO.phones[0].raw,
    businessName: BUSINESS_INFO.name,
    businessShortName: BUSINESS_INFO.shortName,
    businessLocation: BUSINESS_INFO.location,
    primaryPhone: BUSINESS_INFO.phones[0].raw,
    secondaryPhone: BUSINESS_INFO.phones[1].raw,
    businessEmail: BUSINESS_INFO.email,
    upiId: '8098768727@okbizaxis',
    gstNumber: '',
    defaultGstRate: 0,
    defaultPaperSize: 'A4',
    defaultPaymentMode: 'UPI (GPay / PhonePe / Paytm)',
    autoSmsAfterBill: false,
    dailyBackupReminderEnabled: true,
    invoiceFooterNote: 'Thank you for choosing AM',
    serviceDefaultCategory: 'Online e-Sevai',
    updatedAt: '',
  };
}

function normalizePaperSize(raw: unknown): AdminDefaultPaperSize {
  if (
    raw === 'A4' ||
    raw === 'A5' ||
    raw === 'A6' ||
    raw === 'Thermal-80mm' ||
    raw === 'Thermal-58mm'
  ) {
    return raw;
  }
  return 'A4';
}

function parseAdminSettingsDoc(
  data: Record<string, unknown>,
  fallbackUsername = 'amabi2000'
): AdminSettingsRecord {
  const defaults = getDefaultAdminSettings(fallbackUsername);
  return {
    id: typeof data.id === 'string' && data.id ? data.id : PRIMARY_ADMIN_SETTINGS_DOC_ID,
    adminUsername:
      typeof data.adminUsername === 'string' && data.adminUsername.trim().length >= 2
        ? data.adminUsername.trim()
        : defaults.adminUsername,
    adminFullName:
      typeof data.adminFullName === 'string' && data.adminFullName.trim()
        ? data.adminFullName.trim()
        : defaults.adminFullName,
    adminTitle:
      typeof data.adminTitle === 'string' ? data.adminTitle : defaults.adminTitle,
    adminEmail:
      typeof data.adminEmail === 'string' && data.adminEmail.trim()
        ? data.adminEmail.trim()
        : defaults.adminEmail,
    adminPhone:
      typeof data.adminPhone === 'string' ? data.adminPhone : defaults.adminPhone,
    businessName:
      typeof data.businessName === 'string' && data.businessName.trim().length >= 2
        ? data.businessName.trim()
        : defaults.businessName,
    businessShortName:
      typeof data.businessShortName === 'string'
        ? data.businessShortName
        : defaults.businessShortName,
    businessLocation:
      typeof data.businessLocation === 'string'
        ? data.businessLocation
        : defaults.businessLocation,
    primaryPhone:
      typeof data.primaryPhone === 'string' ? data.primaryPhone : defaults.primaryPhone,
    secondaryPhone:
      typeof data.secondaryPhone === 'string'
        ? data.secondaryPhone
        : defaults.secondaryPhone,
    businessEmail:
      typeof data.businessEmail === 'string'
        ? data.businessEmail
        : defaults.businessEmail,
    upiId: typeof data.upiId === 'string' ? data.upiId : defaults.upiId,
    gstNumber: typeof data.gstNumber === 'string' ? data.gstNumber : '',
    defaultGstRate:
      typeof data.defaultGstRate === 'number' && Number.isFinite(data.defaultGstRate)
        ? Math.min(100, Math.max(0, Number(data.defaultGstRate.toFixed(2))))
        : 0,
    defaultPaperSize: normalizePaperSize(data.defaultPaperSize),
    defaultPaymentMode:
      typeof data.defaultPaymentMode === 'string' && data.defaultPaymentMode.trim()
        ? data.defaultPaymentMode.trim()
        : defaults.defaultPaymentMode,
    autoSmsAfterBill: data.autoSmsAfterBill === true,
    dailyBackupReminderEnabled: data.dailyBackupReminderEnabled !== false,
    invoiceFooterNote:
      typeof data.invoiceFooterNote === 'string'
        ? data.invoiceFooterNote
        : defaults.invoiceFooterNote,
    serviceDefaultCategory:
      typeof data.serviceDefaultCategory === 'string'
        ? data.serviceDefaultCategory
        : defaults.serviceDefaultCategory,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

export function subscribeToAdminSettingsFirestore(
  onUpdate: (settings: AdminSettingsRecord, existsInCloud: boolean) => void,
  onError?: (error: unknown) => void,
  fallbackUsername = 'amabi2000'
): Unsubscribe {
  const path = `${ADMIN_SETTINGS_COLLECTION}/${PRIMARY_ADMIN_SETTINGS_DOC_ID}`;
  const docRef = doc(db, ADMIN_SETTINGS_COLLECTION, PRIMARY_ADMIN_SETTINGS_DOC_ID);
  return onSnapshot(
    docRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(getDefaultAdminSettings(fallbackUsername), false);
        return;
      }
      onUpdate(
        parseAdminSettingsDoc(snapshot.data() as Record<string, unknown>, fallbackUsername),
        true
      );
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export async function saveAdminSettingsInFirestore(
  input: AdminSettingsInput
): Promise<AdminSettingsRecord> {
  const path = `${ADMIN_SETTINGS_COLLECTION}/${PRIMARY_ADMIN_SETTINGS_DOC_ID}`;
  const docRef = doc(db, ADMIN_SETTINGS_COLLECTION, PRIMARY_ADMIN_SETTINGS_DOC_ID);
  const actor = getCurrentActorInfo();
  const nowLabel = formatIstTimestamp().slice(0, 64);

  const safeAdminUsername = (input.adminUsername.trim() || 'amabi2000').slice(0, 60);
  const safeBusinessName = input.businessName.trim().slice(0, 140);
  if (safeAdminUsername.length < 2) {
    throw new Error('Admin username must be at least 2 characters.');
  }
  if (safeBusinessName.length < 2) {
    throw new Error('Business name must be at least 2 characters.');
  }

  const cleanGstRate = Math.min(
    100,
    Math.max(0, Number((Number(input.defaultGstRate) || 0).toFixed(2)))
  );

  const mutablePayload = {
    adminUsername: safeAdminUsername,
    adminFullName: (input.adminFullName.trim() || 'Shop Admin').slice(0, 100),
    adminTitle: input.adminTitle.trim().slice(0, 80),
    adminEmail: (input.adminEmail.trim() || SHOP_OWNER_EMAIL).slice(0, 160),
    adminPhone: input.adminPhone.trim().slice(0, 20),
    businessName: safeBusinessName,
    businessShortName: input.businessShortName.trim().slice(0, 80),
    businessLocation: input.businessLocation.trim().slice(0, 200),
    primaryPhone: input.primaryPhone.trim().slice(0, 20),
    secondaryPhone: input.secondaryPhone.trim().slice(0, 20),
    businessEmail: (input.businessEmail.trim() || SHOP_OWNER_EMAIL).slice(0, 160),
    upiId: input.upiId.trim().slice(0, 120),
    gstNumber: input.gstNumber.trim().toUpperCase().slice(0, 32),
    defaultGstRate: cleanGstRate,
    defaultPaperSize: normalizePaperSize(input.defaultPaperSize),
    defaultPaymentMode: (
      input.defaultPaymentMode.trim() || 'UPI (GPay / PhonePe / Paytm)'
    ).slice(0, 80),
    autoSmsAfterBill: Boolean(input.autoSmsAfterBill),
    dailyBackupReminderEnabled: Boolean(input.dailyBackupReminderEnabled),
    invoiceFooterNote: input.invoiceFooterNote.trim().slice(0, 240),
    serviceDefaultCategory: input.serviceDefaultCategory.trim().slice(0, 100),
    updatedAt: nowLabel,
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };

  let existsInFirestore = false;
  let previousData: Record<string, unknown> | undefined;
  try {
    const existingSnap = await getDoc(docRef);
    existsInFirestore = existingSnap.exists();
    previousData = existingSnap.exists() ? existingSnap.data() : undefined;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  try {
    if (existsInFirestore) {
      await updateDoc(docRef, mutablePayload);
    } else {
      await setDoc(docRef, {
        id: PRIMARY_ADMIN_SETTINGS_DOC_ID,
        createdBy: actor.actorEmail,
        createdAtTs: serverTimestamp(),
        ...mutablePayload,
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      existsInFirestore ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }

  void logAuditEvent({
    action: existsInFirestore ? 'update' : 'create',
    collectionName: ADMIN_SETTINGS_COLLECTION,
    recordId: PRIMARY_ADMIN_SETTINGS_DOC_ID,
    recordLabel: `Admin Settings · ${safeBusinessName}`,
    previousValues: previousData,
    updatedValues: mutablePayload,
  });

  return {
    id: PRIMARY_ADMIN_SETTINGS_DOC_ID,
    adminUsername: mutablePayload.adminUsername,
    adminFullName: mutablePayload.adminFullName,
    adminTitle: mutablePayload.adminTitle,
    adminEmail: mutablePayload.adminEmail,
    adminPhone: mutablePayload.adminPhone,
    businessName: mutablePayload.businessName,
    businessShortName: mutablePayload.businessShortName,
    businessLocation: mutablePayload.businessLocation,
    primaryPhone: mutablePayload.primaryPhone,
    secondaryPhone: mutablePayload.secondaryPhone,
    businessEmail: mutablePayload.businessEmail,
    upiId: mutablePayload.upiId,
    gstNumber: mutablePayload.gstNumber,
    defaultGstRate: mutablePayload.defaultGstRate,
    defaultPaperSize: mutablePayload.defaultPaperSize,
    defaultPaymentMode: mutablePayload.defaultPaymentMode,
    autoSmsAfterBill: mutablePayload.autoSmsAfterBill,
    dailyBackupReminderEnabled: mutablePayload.dailyBackupReminderEnabled,
    invoiceFooterNote: mutablePayload.invoiceFooterNote,
    serviceDefaultCategory: mutablePayload.serviceDefaultCategory,
    updatedAt: nowLabel,
  };
}
