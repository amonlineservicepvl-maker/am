import type { CustomerCreditRecord, SavedBillRecord } from './customerCredits';
import type { NalavariyamRecord } from './nalavariyamRecords';
import type { ShopInventoryItem } from './shopInventory';
import type {
  StaffAttendanceRecord,
  StaffEmployeeProfile,
  StaffPayslipRecord,
} from './shopWorkspaceApi';

export interface PermanentShopVault {
  version: number;
  lastSavedAt: string;
  credits: Record<string, CustomerCreditRecord>;
  bills: SavedBillRecord[];
  inventory: ShopInventoryItem[];
  nalavariyam: NalavariyamRecord[];
  attendance: StaffAttendanceRecord[];
  payslips: StaffPayslipRecord[];
  staffProfiles: Record<string, StaffEmployeeProfile>;
}

const VAULT_STORAGE_KEY = 'am_designs_permanent_vault_v1';

function createEmptyVault(): PermanentShopVault {
  return {
    version: 1,
    lastSavedAt: '',
    credits: {},
    bills: [],
    inventory: [],
    nalavariyam: [],
    attendance: [],
    payslips: [],
    staffProfiles: {},
  };
}

export function loadPermanentVault(): PermanentShopVault {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return createEmptyVault();
    const parsed = JSON.parse(raw) as Partial<PermanentShopVault>;
    if (!parsed || typeof parsed !== 'object') return createEmptyVault();
    return {
      version: 1,
      lastSavedAt: typeof parsed.lastSavedAt === 'string' ? parsed.lastSavedAt : '',
      credits:
        parsed.credits && typeof parsed.credits === 'object' && !Array.isArray(parsed.credits)
          ? parsed.credits
          : {},
      bills: Array.isArray(parsed.bills) ? parsed.bills : [],
      inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
      nalavariyam: Array.isArray(parsed.nalavariyam) ? parsed.nalavariyam : [],
      attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
      payslips: Array.isArray(parsed.payslips) ? parsed.payslips : [],
      staffProfiles:
        parsed.staffProfiles &&
        typeof parsed.staffProfiles === 'object' &&
        !Array.isArray(parsed.staffProfiles)
          ? parsed.staffProfiles
          : {},
    };
  } catch {
    return createEmptyVault();
  }
}

export function saveVaultSectionPatch(patch: Partial<PermanentShopVault>): PermanentShopVault {
  const current = loadPermanentVault();
  const next: PermanentShopVault = {
    ...current,
    ...patch,
    version: 1,
    lastSavedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // If localStorage is near quota because of base64 staff photos, keep bills/records safe without photos
    try {
      const trimmedProfiles: Record<string, StaffEmployeeProfile> = {};
      for (const [k, v] of Object.entries(next.staffProfiles)) {
        trimmedProfiles[k] = {
          ...v,
          photoDataUrl: '',
          bankProofFileDataUrl: '',
          aadhaarFileDataUrl: '',
          panFileDataUrl: '',
        };
      }
      localStorage.setItem(
        VAULT_STORAGE_KEY,
        JSON.stringify({ ...next, staffProfiles: trimmedProfiles })
      );
    } catch {
      // Ignore storage quota failure
    }
  }
  return next;
}

export function mergeBillsPreserveAll(
  primary: SavedBillRecord[],
  secondary: SavedBillRecord[]
): SavedBillRecord[] {
  const map = new Map<string, SavedBillRecord>();
  for (const b of secondary) {
    if (b && typeof b.billNo === 'string' && b.billNo) {
      map.set(b.billNo, b);
    }
  }
  for (const b of primary) {
    if (b && typeof b.billNo === 'string' && b.billNo) {
      map.set(b.billNo, b);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0)
  );
}

export function mergeByIdPreserveAll<T extends { id: string; createdAtMillis?: number }>(
  primary: T[],
  secondary: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of secondary) {
    if (item && typeof item.id === 'string' && item.id) {
      map.set(item.id, item);
    }
  }
  for (const item of primary) {
    if (item && typeof item.id === 'string' && item.id) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0)
  );
}

export function mergeCreditsPreserveAll(
  primary: Record<string, CustomerCreditRecord>,
  secondary: Record<string, CustomerCreditRecord>
): Record<string, CustomerCreditRecord> {
  return { ...secondary, ...primary };
}

export function downloadShopBackupJson(backup: Partial<PermanentShopVault>): void {
  const payload = {
    app: 'AM Designs & Online Service Centre',
    version: 1,
    exportedAt: new Date().toISOString(),
    credits: backup.credits ?? {},
    bills: backup.bills ?? [],
    inventory: backup.inventory ?? [],
    nalavariyam: backup.nalavariyam ?? [],
    attendance: backup.attendance ?? [],
    payslips: backup.payslips ?? [],
    staffProfiles: backup.staffProfiles ?? {},
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `am-designs-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function parseShopBackupJson(rawText: string): PermanentShopVault {
  const parsed = JSON.parse(rawText) as Partial<PermanentShopVault>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid backup JSON file.');
  }
  return {
    version: 1,
    lastSavedAt: new Date().toISOString(),
    credits:
      parsed.credits && typeof parsed.credits === 'object' && !Array.isArray(parsed.credits)
        ? parsed.credits
        : {},
    bills: Array.isArray(parsed.bills) ? parsed.bills : [],
    inventory: Array.isArray(parsed.inventory) ? parsed.inventory : [],
    nalavariyam: Array.isArray(parsed.nalavariyam) ? parsed.nalavariyam : [],
    attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
    payslips: Array.isArray(parsed.payslips) ? parsed.payslips : [],
    staffProfiles:
      parsed.staffProfiles &&
      typeof parsed.staffProfiles === 'object' &&
      !Array.isArray(parsed.staffProfiles)
        ? parsed.staffProfiles
        : {},
  };
}
