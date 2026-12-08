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

export const SHOP_SERVICES_COLLECTION = 'shop_services';
const SHOP_SERVICES_CACHE_KEY = 'am_shop_services_cache_v1';

export interface ShopServiceItem {
  id: string;
  name: string;
  category: string;
  price: number;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  createdAtMillis: number;
  isArchived?: boolean;
}

export interface ShopServiceInput {
  name: string;
  category: string;
  price: number;
  enabled: boolean;
}

function formatNowIstLabel(): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 19);
  }
}

export function createShopServiceId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `svc-${slug || 'item'}-${suffix}`.slice(0, 120);
}

export function loadCachedShopServices(): ShopServiceItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SHOP_SERVICES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ShopServiceItem => Boolean(item && typeof item === 'object'))
      .filter((item) => item.isArchived !== true)
      .map((item) => ({
        id: String(item.id || ''),
        name: String(item.name || ''),
        category: String(item.category || 'General Service'),
        price: Number.isFinite(Number(item.price)) ? Math.max(0, Number(item.price)) : 0,
        enabled: item.enabled !== false,
        createdAt: String(item.createdAt || ''),
        updatedAt: String(item.updatedAt || ''),
        createdAtMillis:
          typeof item.createdAtMillis === 'number' ? Math.trunc(item.createdAtMillis) : 0,
      }))
      .filter((item) => item.id.length > 0 && item.name.length >= 2);
  } catch {
    return [];
  }
}

export function saveCachedShopServices(items: ShopServiceItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SHOP_SERVICES_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeToShopServices(
  onUpdate: (services: ShopServiceItem[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const q = query(collection(db, SHOP_SERVICES_COLLECTION), limit(300));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ShopServiceItem[] = [];
      for (const docSnap of snapshot.docs) {
        const d = docSnap.data();
        if (d.isArchived === true) continue;
        items.push({
          id: typeof d.id === 'string' && d.id ? d.id : docSnap.id,
          name: typeof d.name === 'string' ? d.name : 'Service',
          category: typeof d.category === 'string' ? d.category : 'General Service',
          price:
            typeof d.price === 'number' && Number.isFinite(d.price)
              ? Math.max(0, Math.round(d.price * 100) / 100)
              : 0,
          enabled: typeof d.enabled === 'boolean' ? d.enabled : true,
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
          createdAtMillis:
            typeof d.createdAtMillis === 'number' ? Math.trunc(d.createdAtMillis) : 0,
        });
      }
      items.sort(
        (a, b) =>
          b.createdAtMillis - a.createdAtMillis || a.name.localeCompare(b.name)
      );
      saveCachedShopServices(items);
      onUpdate(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, SHOP_SERVICES_COLLECTION);
      }
    }
  );
}

export async function createShopServiceInFirestore(
  input: ShopServiceInput
): Promise<ShopServiceItem> {
  const cleanName = input.name.trim().slice(0, 140);
  const cleanCategory = input.category.trim().slice(0, 100);
  const cleanPrice = Math.min(
    10000000,
    Math.max(0, Math.round((Number(input.price) || 0) * 100) / 100)
  );
  if (cleanName.length < 2) {
    throw new Error('Service name must be at least 2 characters.');
  }
  if (cleanCategory.length < 2) {
    throw new Error('Service category must be at least 2 characters.');
  }

  const id = createShopServiceId(cleanName);
  const nowLabel = formatNowIstLabel().slice(0, 64);
  const nowMillis = Date.now();
  const path = `${SHOP_SERVICES_COLLECTION}/${id}`;
  const actor = getCurrentActorInfo();

  const docData = {
    id,
    name: cleanName,
    category: cleanCategory,
    price: cleanPrice,
    enabled: Boolean(input.enabled),
    createdAt: nowLabel,
    updatedAt: nowLabel,
    createdAtMillis: nowMillis,
    createdBy: actor.actorEmail,
    updatedBy: actor.actorEmail,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, SHOP_SERVICES_COLLECTION, id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  void logAuditEvent({
    action: 'create',
    collectionName: SHOP_SERVICES_COLLECTION,
    recordId: id,
    recordLabel: `${cleanName} (₹${cleanPrice})`,
    updatedValues: { name: cleanName, category: cleanCategory, price: cleanPrice, enabled: Boolean(input.enabled) },
  });

  return {
    id,
    name: cleanName,
    category: cleanCategory,
    price: cleanPrice,
    enabled: Boolean(input.enabled),
    createdAt: nowLabel,
    updatedAt: nowLabel,
    createdAtMillis: nowMillis,
  };
}

export async function updateShopServiceInFirestore(
  id: string,
  input: ShopServiceInput
): Promise<void> {
  const safeId = id.trim();
  const cleanName = input.name.trim().slice(0, 140);
  const cleanCategory = input.category.trim().slice(0, 100);
  const cleanPrice = Math.min(
    10000000,
    Math.max(0, Math.round((Number(input.price) || 0) * 100) / 100)
  );
  if (!safeId) throw new Error('Invalid service ID.');
  if (cleanName.length < 2) throw new Error('Service name must be at least 2 characters.');
  if (cleanCategory.length < 2) throw new Error('Service category must be at least 2 characters.');

  const path = `${SHOP_SERVICES_COLLECTION}/${safeId}`;
  const docRef = doc(db, SHOP_SERVICES_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  try {
    const existingSnap = await getDoc(docRef);
    const prev = existingSnap.exists() ? existingSnap.data() : undefined;
    const patch = {
      name: cleanName,
      category: cleanCategory,
      price: cleanPrice,
      enabled: Boolean(input.enabled),
      updatedAt: formatNowIstLabel().slice(0, 64),
      updatedBy: actor.actorEmail,
      updatedAtTs: serverTimestamp(),
    };
    await updateDoc(docRef, patch);
    void logAuditEvent({
      action: 'update',
      collectionName: SHOP_SERVICES_COLLECTION,
      recordId: safeId,
      recordLabel: `${cleanName} (₹${cleanPrice})`,
      previousValues: prev,
      updatedValues: patch,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleShopServiceEnabledInFirestore(
  id: string,
  enabled: boolean
): Promise<void> {
  const safeId = id.trim();
  if (!safeId) throw new Error('Invalid service ID.');
  const path = `${SHOP_SERVICES_COLLECTION}/${safeId}`;
  const docRef = doc(db, SHOP_SERVICES_COLLECTION, safeId);
  const actor = getCurrentActorInfo();
  try {
    const existingSnap = await getDoc(docRef);
    const prev = existingSnap.exists() ? existingSnap.data() : undefined;
    await updateDoc(docRef, {
      enabled: Boolean(enabled),
      updatedAt: formatNowIstLabel().slice(0, 64),
      updatedBy: actor.actorEmail,
      updatedAtTs: serverTimestamp(),
    });
    void logAuditEvent({
      action: 'update',
      collectionName: SHOP_SERVICES_COLLECTION,
      recordId: safeId,
      recordLabel: `${String(prev?.name || safeId)} (${enabled ? 'Enabled' : 'Disabled'})`,
      previousValues: { enabled: prev?.enabled },
      updatedValues: { enabled: Boolean(enabled) },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Soft-archive service instead of permanent deletion
export async function deleteShopServiceInFirestore(
  id: string,
  reason = 'Archived by Admin from Service Management'
): Promise<void> {
  const safeId = id.trim();
  if (!safeId) throw new Error('Invalid service ID.');
  const path = `${SHOP_SERVICES_COLLECTION}/${safeId}`;
  const docRef = doc(db, SHOP_SERVICES_COLLECTION, safeId);
  try {
    const existingSnap = await getDoc(docRef);
    const prev = existingSnap.exists() ? existingSnap.data() : undefined;
    await updateDoc(docRef, {
      ...buildArchivePatch(reason),
      enabled: false,
      updatedAt: formatNowIstLabel().slice(0, 64),
    });
    void logAuditEvent({
      action: 'archive',
      collectionName: SHOP_SERVICES_COLLECTION,
      recordId: safeId,
      recordLabel: String(prev?.name || safeId),
      previousValues: prev,
      updatedValues: { isArchived: true, enabled: false },
      reason,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
