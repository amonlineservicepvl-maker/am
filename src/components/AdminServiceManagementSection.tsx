import {
  AlertCircle,
  Briefcase,
  CheckCircle2,
  Cloud,
  LayoutGrid,
  Pencil,
  Plus,
  Power,
  ReceiptText,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { ALL_BILLABLE_SERVICES } from '../data/businessData';
import {
  createShopServiceInFirestore,
  deleteShopServiceInFirestore,
  loadCachedShopServices,
  subscribeToShopServices,
  toggleShopServiceEnabledInFirestore,
  updateShopServiceInFirestore,
  type ShopServiceItem,
} from '../utils/shopServicesFirestore';

const DEFAULT_CATEGORIES = Array.from(
  new Set([
    ...ALL_BILLABLE_SERVICES.map((group) => group.group),
    'Online e-Sevai',
    'Printing & Design',
    'Photo Studio',
    'Banking & Recharge',
    'General Service',
  ])
);

interface AdminServiceManagementSectionProps {
  onAddServiceToBill?: (serviceName: string, price?: number) => void;
  onShowPublicDirectory?: () => void;
}

export function AdminServiceManagementSection({
  onAddServiceToBill,
  onShowPublicDirectory,
}: AdminServiceManagementSectionProps) {
  const { isAdmin, isFirebaseShopOwner, connectCloudOwnerSync, signingIn } =
    useShopAuth();

  const [services, setServices] = useState<ShopServiceItem[]>(() =>
    loadCachedShopServices()
  );
  const [loadingCloud, setLoadingCloud] = useState(false);

  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [serviceCategory, setServiceCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [customCategory, setCustomCategory] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceEnabled, setServiceEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  // Filters & inline actions
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner) return;
    setLoadingCloud(true);
    const unsubscribe = subscribeToShopServices(
      (next) => {
        setServices(next);
        setLoadingCloud(false);
      },
      () => {
        setLoadingCloud(false);
        setError(
          'Could not sync services from Firebase Firestore. Please check your Shop Owner Google sign-in.'
        );
      }
    );
    return () => unsubscribe();
  }, [isAdmin, isFirebaseShopOwner]);

  const allCategoryOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const svc of services) {
      if (svc.category.trim()) set.add(svc.category.trim());
    }
    return Array.from(set);
  }, [services]);

  const stats = useMemo(() => {
    const enabledCount = services.filter((s) => s.enabled).length;
    const disabledCount = services.length - enabledCount;
    return {
      total: services.length,
      enabled: enabledCount,
      disabled: disabledCount,
    };
  }, [services]);

  const filteredServices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return services.filter((svc) => {
      if (filterCategory !== 'ALL' && svc.category !== filterCategory) return false;
      if (filterStatus === 'ENABLED' && !svc.enabled) return false;
      if (filterStatus === 'DISABLED' && svc.enabled) return false;
      if (!q) return true;
      return (
        svc.name.toLowerCase().includes(q) ||
        svc.category.toLowerCase().includes(q) ||
        String(svc.price).includes(q)
      );
    });
  }, [services, searchQuery, filterCategory, filterStatus]);

  if (!isAdmin) return null;

  const resetForm = () => {
    setEditingId(null);
    setServiceName('');
    setServiceCategory(DEFAULT_CATEGORIES[0]);
    setCustomCategory('');
    setServicePrice('');
    setServiceEnabled(true);
  };

  const handleSubmitService = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    if (!isFirebaseShopOwner) {
      setError(
        'Please connect your Shop Owner Google account first to save services permanently in Firebase Firestore.'
      );
      return;
    }

    const finalName = serviceName.trim();
    const finalCategory =
      serviceCategory === '__CUSTOM__' ? customCategory.trim() : serviceCategory.trim();
    const parsedPrice =
      servicePrice.trim() === '' ? 0 : Number.parseFloat(servicePrice.trim());

    if (finalName.length < 2) {
      setError('Please enter a valid Service Name (at least 2 characters).');
      return;
    }
    if (finalCategory.length < 2) {
      setError('Please select or enter a valid Service Category.');
      return;
    }
    if (Number.isNaN(parsedPrice) || parsedPrice < 0 || parsedPrice > 10000000) {
      setError('Please enter a valid Service Price (₹0 or above).');
      return;
    }

    const duplicate = services.find(
      (item) =>
        item.id !== editingId &&
        item.name.trim().toLowerCase() === finalName.toLowerCase()
    );
    if (duplicate) {
      setError(`Service "${duplicate.name}" already exists. Edit the existing service instead.`);
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        await updateShopServiceInFirestore(editingId, {
          name: finalName,
          category: finalCategory,
          price: parsedPrice,
          enabled: serviceEnabled,
        });
        setFeedback(
          `Updated service "${finalName}" (₹${parsedPrice.toFixed(2)}) in Firebase Firestore.`
        );
      } else {
        await createShopServiceInFirestore({
          name: finalName,
          category: finalCategory,
          price: parsedPrice,
          enabled: serviceEnabled,
        });
        setFeedback(
          `Added new service "${finalName}" (₹${parsedPrice.toFixed(2)}) — now available in the Billing selector.`
        );
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save service to Firestore.');
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (svc: ShopServiceItem) => {
    setEditingId(svc.id);
    setServiceName(svc.name);
    if (allCategoryOptions.includes(svc.category)) {
      setServiceCategory(svc.category);
      setCustomCategory('');
    } else {
      setServiceCategory('__CUSTOM__');
      setCustomCategory(svc.category);
    }
    setServicePrice(String(svc.price));
    setServiceEnabled(svc.enabled);
    setError(null);
    setFeedback(null);
  };

  const handleToggleEnabled = async (svc: ShopServiceItem) => {
    if (!isFirebaseShopOwner) {
      setError('Connect Shop Owner Google account to enable/disable services in Firestore.');
      return;
    }
    setTogglingId(svc.id);
    setError(null);
    setFeedback(null);
    try {
      await toggleShopServiceEnabledInFirestore(svc.id, !svc.enabled);
      setFeedback(
        `"${svc.name}" is now ${!svc.enabled ? 'ENABLED (visible in Billing)' : 'DISABLED (hidden from Billing)'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update service status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteService = async (svc: ShopServiceItem) => {
    if (!isFirebaseShopOwner) {
      setError('Connect Shop Owner Google account to archive services in Firestore.');
      return;
    }
    setDeletingId(svc.id);
    setError(null);
    setFeedback(null);
    try {
      await deleteShopServiceInFirestore(svc.id);
      if (editingId === svc.id) {
        resetForm();
      }
      setConfirmDeleteId(null);
      setFeedback(
        `Archived service "${svc.name}". Permanent deletion is disabled — restore anytime from Backup & Vault.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not archive service.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section
      id="services"
      className="relative border-b border-indigo-200/70 bg-gradient-to-b from-pink-50/35 via-[#F7F8FF] to-indigo-50/35 py-6 sm:py-8 print:hidden"
    >
      <div className="mx-auto w-full max-w-[1400px] px-4 sm:px-6 lg:px-8">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-indigo-200/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-pink-600 via-rose-500 to-orange-500 text-white shadow-md shadow-pink-500/25">
              <Briefcase className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[11px] font-extrabold tracking-wide text-pink-700 uppercase">
                Admin Service Management · Firebase Firestore
              </p>
              <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                Manage Shop Services &amp; Billing Rates
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-white/90 px-3 py-1.5 text-xs font-bold tabular-nums shadow-2xs">
              <span className="text-slate-700">{stats.total} Total</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-emerald-700">{stats.enabled} Active</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span className="text-slate-500">{stats.disabled} Disabled</span>
            </div>

            {onShowPublicDirectory && (
              <button
                type="button"
                onClick={onShowPublicDirectory}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-1.5 text-xs font-bold text-indigo-800 shadow-2xs transition-colors hover:bg-indigo-50 whitespace-nowrap"
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View 17 Counter Directory</span>
              </button>
            )}
          </div>
        </div>

        {/* Cloud Auth Banner if Firebase Owner Not Signed In */}
        {!isFirebaseShopOwner && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/95 px-4 py-3 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <Cloud className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                <strong>Firebase Firestore Sync Required:</strong> Sign in with the Shop Owner
                Google account to create, edit, enable/disable, or archive services in
                Firestore.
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

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50/95 px-4 py-3 text-xs font-semibold text-red-900"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {feedback && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-4 py-3 text-xs font-semibold text-emerald-950">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <span>{feedback}</span>
          </div>
        )}

        {/* Main 2-Column Workspace */}
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Add / Edit Service Form */}
          <form
            onSubmit={(e) => void handleSubmitService(e)}
            noValidate
            className="glass-apple relative overflow-hidden space-y-4 rounded-3xl p-5 pt-6 shadow-[0_18px_40px_-20px_rgba(236,72,153,0.18)] lg:col-span-4"
          >
            <div
              className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-pink-600 via-rose-500 to-orange-500"
              aria-hidden="true"
            />
            <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
              <h3 className="font-display text-base font-extrabold text-slate-950">
                {editingId ? 'Edit Service' : 'Add New Service'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-slate-900"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </button>
              )}
            </div>

            <div>
              <label
                htmlFor="admin-svc-name"
                className="block text-xs font-bold text-slate-700"
              >
                Service Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="admin-svc-name"
                type="text"
                maxLength={140}
                value={serviceName}
                onChange={(e) => setServiceName(e.target.value)}
                placeholder="e.g., Smart Ration Card Print / PAN Correction"
                className="mt-1 block min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-pink-600 focus:outline-none focus:ring-2 focus:ring-pink-100"
              />
            </div>

            <div>
              <label
                htmlFor="admin-svc-category"
                className="block text-xs font-bold text-slate-700"
              >
                Service Category <span className="text-rose-600">*</span>
              </label>
              <select
                id="admin-svc-category"
                value={serviceCategory}
                onChange={(e) => setServiceCategory(e.target.value)}
                className="mt-1 block min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-pink-600 focus:outline-none focus:ring-2 focus:ring-pink-100"
              >
                {allCategoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
                <option value="__CUSTOM__">+ Enter Custom Category...</option>
              </select>
            </div>

            {serviceCategory === '__CUSTOM__' && (
              <div>
                <label
                  htmlFor="admin-svc-custom-cat"
                  className="block text-xs font-bold text-slate-700"
                >
                  Custom Category Name <span className="text-rose-600">*</span>
                </label>
                <input
                  id="admin-svc-custom-cat"
                  type="text"
                  maxLength={100}
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="e.g., College Admissions / Fastag"
                  className="mt-1 block min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-pink-600 focus:outline-none focus:ring-2 focus:ring-pink-100"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="admin-svc-price"
                className="block text-xs font-bold text-slate-700"
              >
                Service Price (₹) <span className="text-rose-600">*</span>
              </label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-bold text-slate-500">
                  ₹
                </span>
                <input
                  id="admin-svc-price"
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  value={servicePrice}
                  onChange={(e) => setServicePrice(e.target.value)}
                  placeholder="100"
                  className="block min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-7 text-sm font-semibold tabular-nums text-slate-900 focus:border-pink-600 focus:outline-none focus:ring-2 focus:ring-pink-100"
                />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Auto-fills the rate in Billing when this service is selected (set 0 for variable quote).
              </p>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5">
              <div>
                <p className="text-xs font-bold text-slate-900">Service Status</p>
                <p className="text-[11px] text-slate-500">
                  {serviceEnabled
                    ? 'Enabled · Shown in Bill Page selector'
                    : 'Disabled · Hidden from Bill Page selector'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={serviceEnabled}
                onClick={() => setServiceEnabled((prev) => !prev)}
                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition-colors ${
                  serviceEnabled
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                }`}
              >
                <Power className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{serviceEnabled ? 'Enabled' : 'Disabled'}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={saving || !isFirebaseShopOwner}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-pink-600 via-rose-500 to-orange-500 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-pink-500/25 transition-all hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-60"
            >
              {editingId ? (
                <>
                  <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saving ? 'Updating Service...' : 'Update Service'}</span>
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{saving ? 'Saving Service...' : 'Add Service to Firestore'}</span>
                </>
              )}
            </button>
          </form>

          {/* Right: Managed Services Table */}
          <div className="glass-apple relative overflow-hidden rounded-3xl p-5 pt-6 shadow-[0_18px_40px_-20px_rgba(79,70,229,0.18)] lg:col-span-8">
            <div
              className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500"
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-indigo-100 pb-3.5">
              <div>
                <h3 className="font-display text-base font-extrabold text-slate-950">
                  Admin-Created Services ({filteredServices.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Enabled services immediately appear in the Billing Counter service dropdown &amp; search.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search service..."
                    aria-label="Search managed services"
                    className="min-h-[36px] w-44 rounded-lg border border-slate-300 bg-white py-1 pr-2.5 pl-8 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <select
                  aria-label="Filter by service category"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  className="min-h-[36px] max-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">All Categories</option>
                  {allCategoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by status"
                  value={filterStatus}
                  onChange={(e) =>
                    setFilterStatus(e.target.value as 'ALL' | 'ENABLED' | 'DISABLED')
                  }
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">All Status</option>
                  <option value="ENABLED">Enabled</option>
                  <option value="DISABLED">Disabled</option>
                </select>
              </div>
            </div>

            {loadingCloud && services.length === 0 ? (
              <div className="mt-4 space-y-2.5">
                <div className="h-12 rounded-xl bg-slate-100" />
                <div className="h-12 rounded-xl bg-slate-100" />
                <div className="h-12 rounded-xl bg-slate-100" />
              </div>
            ) : filteredServices.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                <Briefcase className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
                <p className="mt-2 text-sm font-bold text-slate-800">
                  {services.length === 0
                    ? 'No custom services added yet'
                    : 'No services match your filter'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Add a new service on the left with its category and price — it will save
                  permanently in Firebase Firestore and show up directly on the Bill page.
                </p>
              </div>
            ) : (
              <div className="mt-3 max-h-[520px] overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs">
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 pr-2 font-bold">Service Name</th>
                      <th className="py-2.5 px-2 font-bold">Category</th>
                      <th className="py-2.5 px-2 text-right font-bold">Price</th>
                      <th className="py-2.5 px-2 text-center font-bold">Status</th>
                      <th className="py-2.5 pl-2 text-right font-bold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredServices.map((svc) => (
                      <tr
                        key={svc.id}
                        className={`transition-colors hover:bg-slate-50/80 ${
                          !svc.enabled ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="py-2.5 pr-2 font-bold text-slate-900">
                          {svc.name}
                          <span className="block text-[10px] font-normal text-slate-400">
                            Updated: {svc.updatedAt || svc.createdAt || '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 font-medium text-slate-600">
                          {svc.category}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                          {svc.price > 0 ? `₹${svc.price.toFixed(2)}` : 'Variable'}
                        </td>
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          <button
                            type="button"
                            disabled={togglingId === svc.id}
                            onClick={() => void handleToggleEnabled(svc)}
                            className={`inline-flex min-h-[28px] items-center gap-1 rounded-lg px-2.5 py-0.5 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                              svc.enabled
                                ? 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                : 'border border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            <Power className="h-3 w-3" aria-hidden="true" />
                            <span>{svc.enabled ? 'Enabled' : 'Disabled'}</span>
                          </button>
                        </td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {onAddServiceToBill && svc.enabled && (
                              <button
                                type="button"
                                onClick={() => onAddServiceToBill(svc.name, svc.price)}
                                title={`Add ${svc.name} to current bill`}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-bold text-blue-800 hover:bg-blue-600 hover:text-white"
                              >
                                <ReceiptText className="h-3 w-3" aria-hidden="true" />
                                <span>+ Bill</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleStartEdit(svc)}
                              className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                            {confirmDeleteId === svc.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === svc.id}
                                  onClick={() => void handleDeleteService(svc)}
                                  className="rounded bg-amber-700 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-60"
                                >
                                  Archive
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(svc.id)}
                                aria-label={`Archive service ${svc.name}`}
                                title="Archive service (restorable in Backup & Vault)"
                                className="text-slate-400 hover:text-amber-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
