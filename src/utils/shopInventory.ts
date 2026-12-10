import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  buildArchivePatch,
  getCurrentActorInfo,
  logAuditEvent,
} from './dataProtectionFirestore';

export type InventoryCategory = 'stock' | 'asset';
export type AssetCondition = 'Working' | 'Needs Service' | 'Standby';

export interface ShopInventoryItem {
  id: string;
  name: string;
  type: InventoryCategory;
  quantity: number;
  unit: string;
  minThreshold: number;
  condition: AssetCondition;
  notes: string;
  updatedAt: string;
  createdAtMillis?: number;
  isArchived?: boolean;
}

const INVENTORY_COLLECTION = 'shop_inventory';
const INVENTORY_STORAGE_KEY = 'am_designs_shop_inventory_v1';

export const QUICK_ADD_STOCK_TEMPLATES: {
  name: string;
  type: InventoryCategory;
  unit: string;
  minThreshold: number;
}[] = [
  { name: 'A4 Printing Paper (75 GSM)', type: 'stock', unit: 'Reams', minThreshold: 3 },
  { name: 'Lamination Pouches (A4 / ID)', type: 'stock', unit: 'Packs', minThreshold: 2 },
  { name: 'Glossy Photo Paper (4x6 / A4)', type: 'stock', unit: 'Packs', minThreshold: 2 },
  { name: 'Printer Ink Bottles (CMYK)', type: 'stock', unit: 'Sets', minThreshold: 2 },
  { name: 'PVC ID Card Blanks', type: 'stock', unit: 'Boxes', minThreshold: 1 },
  { name: 'Thermal Bill Paper Rolls (80mm)', type: 'stock', unit: 'Rolls', minThreshold: 4 },
  { name: 'Colour Laser Printer', type: 'asset', unit: 'Units', minThreshold: 0 },
  { name: 'Duplex Document Scanner', type: 'asset', unit: 'Units', minThreshold: 0 },
  { name: 'Desktop Workstation PC', type: 'asset', unit: 'Units', minThreshold: 0 },
  { name: 'Lamination & Spiral Machine', type: 'asset', unit: 'Units', minThreshold: 0 },
];

export function sanitizeInventoryDocId(id: string): string {
  const cleaned = id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return cleaned || `inv-${Date.now()}`;
}

export function subscribeToShopInventory(
  onUpdate: (items: ShopInventoryItem[]) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, INVENTORY_COLLECTION), limit(500)),
    (snapshot) => {
      const next: ShopInventoryItem[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        const tsMillis =
          d.createdAtTs && typeof d.createdAtTs.toMillis === 'function'
            ? d.createdAtTs.toMillis()
            : 0;
        next.push({
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          name: typeof d.name === 'string' ? d.name : 'Shop Item',
          type: d.type === 'asset' ? 'asset' : 'stock',
          quantity: typeof d.quantity === 'number' ? Math.max(0, Math.trunc(d.quantity)) : 0,
          unit: typeof d.unit === 'string' ? d.unit : 'Units',
          minThreshold:
            typeof d.minThreshold === 'number'
              ? Math.max(0, Math.trunc(d.minThreshold))
              : 0,
          condition:
            d.condition === 'Needs Service' || d.condition === 'Standby'
              ? d.condition
              : 'Working',
          notes: typeof d.notes === 'string' ? d.notes : '',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
          createdAtMillis: tsMillis,
        });
      }
      next.sort((a, b) => (b.createdAtMillis ?? 0) - (a.createdAtMillis ?? 0));
      onUpdate(next);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, INVENTORY_COLLECTION);
    }
  );
}

export async function createInventoryItemInFirestore(
  item: Omit<ShopInventoryItem, 'createdAtMillis'>,
  options?: { skipIfExists?: boolean }
): Promise<void> {
  const safeId = sanitizeInventoryDocId(item.id);
  const path = `${INVENTORY_COLLECTION}/${safeId}`;
  const docRef = doc(db, INVENTORY_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  const payload = {
    id: safeId,
    name: (item.name.trim() || 'Shop Item').slice(0, 120),
    type: item.type === 'asset' ? 'asset' : 'stock',
    quantity: Math.min(1000000, Math.max(0, Math.trunc(item.quantity))),
    unit: (item.unit.trim() || 'Units').slice(0, 40),
    minThreshold:
      item.type === 'stock'
        ? Math.min(1000000, Math.max(0, Math.trunc(item.minThreshold)))
        : 0,
    condition: item.type === 'asset' ? item.condition : 'Working',
    notes: item.notes.trim().slice(0, 240),
    updatedAt: (item.updatedAt.trim() || 'Today').slice(0, 64),
    createdBy: actor.actorEmail,
    updatedBy: actor.actorEmail,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  };
  if (options?.skipIfExists) {
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) return;
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : String(error ?? '').toLowerCase();
      if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  }
  try {
    await setDoc(docRef, payload);
    void logAuditEvent({
      action: 'create',
      collectionName: INVENTORY_COLLECTION,
      recordId: safeId,
      recordLabel: `${payload.name} (${payload.quantity} ${payload.unit})`,
      updatedValues: payload,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItemInFirestore(
  item: Omit<ShopInventoryItem, 'createdAtMillis'>
): Promise<void> {
  const safeId = sanitizeInventoryDocId(item.id);
  const path = `${INVENTORY_COLLECTION}/${safeId}`;
  const docRef = doc(db, INVENTORY_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  const payload = {
    name: item.name.trim().slice(0, 120),
    type: item.type === 'asset' ? 'asset' : 'stock',
    quantity: Math.min(1000000, Math.max(0, Math.trunc(item.quantity))),
    unit: (item.unit.trim() || 'Units').slice(0, 40),
    minThreshold:
      item.type === 'stock'
        ? Math.min(1000000, Math.max(0, Math.trunc(item.minThreshold)))
        : 0,
    condition: item.type === 'asset' ? item.condition : 'Working',
    notes: item.notes.trim().slice(0, 240),
    updatedAt: (item.updatedAt.trim() || 'Today').slice(0, 64),
    updatedBy: actor.actorEmail,
    updatedAtTs: serverTimestamp(),
  };
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, payload);
    void logAuditEvent({
      action: 'update',
      collectionName: INVENTORY_COLLECTION,
      recordId: safeId,
      recordLabel: `${payload.name} (${payload.quantity} ${payload.unit})`,
      previousValues: prev,
      updatedValues: payload,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Soft-archive stock/asset record instead of permanent deletion
export async function deleteInventoryItemInFirestore(
  id: string,
  reason = 'Archived by Admin from Stocks & Assets'
): Promise<void> {
  const safeId = sanitizeInventoryDocId(id);
  const path = `${INVENTORY_COLLECTION}/${safeId}`;
  const docRef = doc(db, INVENTORY_COLLECTION, safeId);
  try {
    const prevSnap = await getDoc(docRef);
    const prev = prevSnap.exists() ? prevSnap.data() : undefined;
    await updateDoc(docRef, buildArchivePatch(reason));
    void logAuditEvent({
      action: 'archive',
      collectionName: INVENTORY_COLLECTION,
      recordId: safeId,
      recordLabel: String(prev?.name || safeId),
      previousValues: prev,
      updatedValues: { isArchived: true },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function loadLegacyLocalInventory(): ShopInventoryItem[] {
  try {
    const raw = localStorage.getItem(INVENTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ShopInventoryItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function clearLegacyLocalInventory(): void {
  try {
    localStorage.removeItem(INVENTORY_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
