import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  Lock,
  MailCheck,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  Printer,
  QrCode,
  ReceiptText,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type FormEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useShopAuth } from '../context/ShopAuthContext';
import { SHOP_OWNER_EMAIL } from '../firebase';
import { AnimatedCounter } from './MotionPrimitives';
import {
  ALL_BILLABLE_SERVICES,
  BUSINESS_INFO,
  findOfficialPortalByServiceName,
  getWhatsAppUrl,
} from '../data/businessData';
import {
  deleteServiceEnquiryInFirestore,
  deleteServiceRequestInFirestore,
  subscribeToAllCustomerProfiles,
  subscribeToAllServiceEnquiries,
  subscribeToAllServiceRequests,
  updateServiceEnquiryStatusInFirestore,
  updateServiceRequestStatusInFirestore,
  type CustomerProfile,
  type ServiceEnquiryRecord,
  type ServiceRequestRecord,
  type ServiceRequestStatus,
} from '../utils/customerAccounts';
import {
  BILL_PAYMENT_STATUSES,
  BILL_SEQUENCE_START_NUMBER,
  clearLegacyLocalCreditsAndBills,
  confirmBillPaymentInFirestore,
  createBillWithAtomicSequenceInFirestore,
  deleteCustomerCreditInFirestore,
  deleteSavedBillInFirestore,
  DuplicatePaymentError,
  extractHighestSequentialBillNumber,
  formatFriendlyFirestoreBillError,
  loadLegacyLocalCreditsAndBills,
  normalizePaymentStatus,
  peekNextBillNumberFromFirestore,
  recordBillPdfReferenceInFirestore,
  sanitizeBillDocId,
  subscribeToCustomerCredits,
  subscribeToSavedBills,
  upsertCustomerCreditInFirestore,
  upsertSavedBillInFirestore,
  type BillLineItem,
  type BillPaymentStatus,
  type CustomerCreditRecord,
  type PaymentVerificationSource,
  type SavedBillRecord,
} from '../utils/customerCredits';
import {
  downloadShopBackupJson,
  loadPermanentVault,
  mergeBillsPreserveAll,
  mergeCreditsPreserveAll,
  parseShopBackupJson,
  saveVaultSectionPatch,
} from '../utils/permanentVault';
import {
  checkUpiPaymentStatus,
  createGatewayUpiQr,
  deleteShopBillOnServer,
  deleteShopCreditOnServer,
  exportFullShopBackupFromServer,
  fetchShopWorkspace,
  fetchUpiGatewayConfig,
  restoreWorkspaceSnapshotOnServer,
  saveShopBillOnServer,
  saveShopCreditOnServer,
  submitAdminManualPaymentConfirmation,
  type UpiGatewayConfigResponse,
} from '../utils/shopWorkspaceApi';
import {
  BILL_PAPER_SIZES,
  buildPrintableBillHtmlDocument,
  downloadBillPdf,
  getPaperSizeSpec,
  injectDynamicPrintPageStyle,
  removeDynamicPrintPageStyle,
  type BillPaperSizeId,
  type BillPrintOrientation,
  type BillPrintPayload,
} from '../utils/billPdfGenerator';
import {
  loadCachedShopServices,
  subscribeToShopServices,
  type ShopServiceItem,
} from '../utils/shopServicesFirestore';
import { BillPrintSizeModal } from './BillPrintSizeModal';

export type { BillLineItem };

const PAYMENT_MODES = [
  'UPI (GPay / PhonePe / Paytm)',
  'Cash at Counter',
  'Bank Transfer (NEFT / IMPS)',
  'Credit / Pay Later',
] as const;

const STUDIO_UPI_ID = 'paytm.s210yns@pty';
const STUDIO_UPI_NAME = 'Abimanyu M';
const STUDIO_STATIC_QR_IMAGE = '/assets/aistudio/upi_qr_only.png';
const STUDIO_STAMP_IMAGE =
  '/assets/aistudio/WhatsApp_Image_2026-12-02_at_6.26.48_PM_9801871e.jpeg';
const STUDIO_LOGO_IMAGE = '/assets/am-logo-transparent.png';

function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function getNextLocalSequentialBillNo(bills: SavedBillRecord[] = []): string {
  const highest = extractHighestSequentialBillNumber(bills);
  return `AM-${Math.max(BILL_SEQUENCE_START_NUMBER, highest + 1)}`;
}

function getPaymentStatusBadgeClasses(status: string): string {
  const normalized = normalizePaymentStatus(status);
  if (normalized === 'PAID') {
    return 'border-emerald-300 bg-emerald-50 text-emerald-800';
  }
  if (normalized === 'PARTIALLY PAID') {
    return 'border-blue-300 bg-blue-50 text-blue-800';
  }
  if (normalized === 'CANCELLED') {
    return 'border-rose-300 bg-rose-50 text-rose-800';
  }
  return 'border-amber-300 bg-amber-50 text-amber-800';
}

function getPaymentStatusTextClasses(status: string): string {
  const normalized = normalizePaymentStatus(status);
  if (normalized === 'PAID') return 'text-emerald-700';
  if (normalized === 'PARTIALLY PAID') return 'text-blue-700';
  if (normalized === 'CANCELLED') return 'text-rose-700';
  return 'text-amber-700';
}

function getFormattedNow(): string {
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());
}

interface OnlineBillingPaymentsSectionProps {
  billItems: BillLineItem[];
  setBillItems: Dispatch<SetStateAction<BillLineItem[]>>;
  billSectionRef: RefObject<HTMLElement | null>;
}

export function OnlineBillingPaymentsSection({
  billItems,
  setBillItems,
  billSectionRef,
}: OnlineBillingPaymentsSectionProps) {
  const {
    isAdmin,
    isStaff,
    isFirebaseShopOwner,
    isUnverifiedFirebaseOwner,
    shopBearerToken,
    shopAdminUsername,
    signingIn,
    authError,
    clearAuthError,
    connectCloudOwnerSync,
    signInShopOwnerWithEmailPassword,
    sendShopOwnerVerificationEmail,
    openLoginModal,
  } = useShopAuth();
  const [copiedPhone, setCopiedPhone] = useState<string | null>(null);
  const [copiedSms, setCopiedSms] = useState(false);

  const [customersMap, setCustomersMap] = useState<Record<string, CustomerCreditRecord>>({});
  const [recentBills, setRecentBills] = useState<SavedBillRecord[]>([]);
  const [registeredCustomers, setRegisteredCustomers] = useState<CustomerProfile[]>([]);
  const [customerRequests, setCustomerRequests] = useState<ServiceRequestRecord[]>([]);
  const [serviceEnquiries, setServiceEnquiries] = useState<ServiceEnquiryRecord[]>([]);
  const [isSavingBill, setIsSavingBill] = useState(false);
  const savingBillLockRef = useRef(false);
  const [confirmDeleteCreditPhone, setConfirmDeleteCreditPhone] = useState<string | null>(null);
  const [editingCreditPhone, setEditingCreditPhone] = useState<string | null>(null);
  const [editCreditName, setEditCreditName] = useState('');
  const [editCreditPoints, setEditCreditPoints] = useState('0');
  const [confirmDeleteBillNo, setConfirmDeleteBillNo] = useState<string | null>(null);
  const [editingEnquiryKey, setEditingEnquiryKey] = useState<string | null>(null);
  const [editEnquiryNotes, setEditEnquiryNotes] = useState('');
  const [vaultNotice, setVaultNotice] = useState<string | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const backupFileInputRef = useRef<HTMLInputElement | null>(null);

  // Inline Shop Owner Firebase Cloud Sign-In state (preserves bill draft while connecting)
  const [showOwnerCloudPanel, setShowOwnerCloudPanel] = useState(false);
  const [ownerCloudEmail, setOwnerCloudEmail] = useState(SHOP_OWNER_EMAIL);
  const [ownerCloudPassword, setOwnerCloudPassword] = useState('');
  const [showOwnerCloudPassword, setShowOwnerCloudPassword] = useState(false);
  const [ownerCloudStatusMsg, setOwnerCloudStatusMsg] = useState<string | null>(null);

  // Duplicate bill recovery & Saved Bills History search / viewer modal
  const [duplicateConflictBillNo, setDuplicateConflictBillNo] = useState<string | null>(null);
  const [billHistorySearch, setBillHistorySearch] = useState('');
  const [viewingBill, setViewingBill] = useState<SavedBillRecord | null>(null);
  const [activeBillSubTab, setActiveBillSubTab] = useState<
    'desk' | 'history' | 'credits' | 'enquiries'
  >('desk');
  const [adminManagedServices, setAdminManagedServices] = useState<ShopServiceItem[]>(() =>
    loadCachedShopServices()
  );

  const smsAnchorRef = useRef<HTMLAnchorElement | null>(null);
  const migratedLegacyRef = useRef(false);
  const reconciledCloudRef = useRef(false);

  useEffect(() => {
    if (isFirebaseShopOwner) {
      let latestFirestoreBills: SavedBillRecord[] = [];
      let latestFirestoreCredits: Record<string, CustomerCreditRecord> = {};
      let firstBillsLoaded = false;
      let firstCreditsLoaded = false;

      const tryReconcileWithServerAndVault = async () => {
        if (reconciledCloudRef.current || !firstBillsLoaded || !firstCreditsLoaded) return;
        reconciledCloudRef.current = true;
        const vault = loadPermanentVault();
        let serverBills: SavedBillRecord[] = [];
        let serverCredits: Record<string, CustomerCreditRecord> = {};

        if (shopBearerToken) {
          try {
            const ws = await fetchShopWorkspace(shopBearerToken);
            serverBills = ws.bills;
            serverCredits = ws.credits;
          } catch {
            // Ignore offline server error
          }
        }

        const firestoreBillSet = new Set(latestFirestoreBills.map((b) => b.billNo));
        const localAndServerBills = mergeBillsPreserveAll(serverBills, vault.bills);
        const billsToUpload = localAndServerBills.filter((b) => !firestoreBillSet.has(b.billNo));

        const localAndServerCredits = mergeCreditsPreserveAll(serverCredits, vault.credits);
        const creditsToUpload = Object.values(localAndServerCredits).filter(
          (c) => !latestFirestoreCredits[c.phone]
        );

        if (billsToUpload.length > 0 || creditsToUpload.length > 0) {
          await Promise.allSettled([
            ...billsToUpload.map((b) => upsertSavedBillInFirestore(b, false)),
            ...creditsToUpload.map((c) => upsertCustomerCreditInFirestore(c, false)),
          ]);
        }

        if (shopBearerToken && (latestFirestoreBills.length > 0 || Object.keys(latestFirestoreCredits).length > 0)) {
          await restoreWorkspaceSnapshotOnServer(shopBearerToken, {
            bills: latestFirestoreBills,
            credits: latestFirestoreCredits,
          }).catch(() => {});
        }
      };

      const unsubCredits = subscribeToCustomerCredits((map) => {
        latestFirestoreCredits = map;
        firstCreditsLoaded = true;
        const vault = loadPermanentVault();
        const merged = mergeCreditsPreserveAll(map, vault.credits);
        setCustomersMap(merged);
        saveVaultSectionPatch({ credits: merged });
        void tryReconcileWithServerAndVault();
      });
      const unsubBills = subscribeToSavedBills((bills) => {
        latestFirestoreBills = bills;
        firstBillsLoaded = true;
        const vault = loadPermanentVault();
        const merged = mergeBillsPreserveAll(bills, vault.bills);
        setRecentBills(merged);
        saveVaultSectionPatch({ bills: merged });
        void tryReconcileWithServerAndVault();
      });
      const unsubProfiles = subscribeToAllCustomerProfiles((profiles) => {
        setRegisteredCustomers(profiles);
      });
      const unsubRequests = subscribeToAllServiceRequests((reqs) => {
        setCustomerRequests(reqs);
      });
      const unsubEnquiries = subscribeToAllServiceEnquiries((enquiries) => {
        setServiceEnquiries(enquiries);
      });

      if (!migratedLegacyRef.current) {
        migratedLegacyRef.current = true;
        const legacy = loadLegacyLocalCreditsAndBills();
        const legacyCredits = Object.values(legacy.credits);
        if (legacyCredits.length > 0 || legacy.bills.length > 0) {
          Promise.all([
            ...legacyCredits.map((c) => upsertCustomerCreditInFirestore(c, false)),
            ...legacy.bills.map((b) => upsertSavedBillInFirestore(b, false)),
          ])
            .then(() => clearLegacyLocalCreditsAndBills())
            .catch(() => {
              // Retain local backup if initial migration fails
            });
        }
      }

      return () => {
        unsubCredits();
        unsubBills();
        unsubProfiles();
        unsubRequests();
        unsubEnquiries();
      };
    }

    reconciledCloudRef.current = false;

    if (shopBearerToken) {
      let active = true;
      const vault = loadPermanentVault();
      if (vault.bills.length > 0 || Object.keys(vault.credits).length > 0) {
        setCustomersMap(vault.credits);
        setRecentBills(vault.bills);
      }
      fetchShopWorkspace(shopBearerToken)
        .then(async (ws) => {
          if (!active) return;
          const serverBillNos = new Set(ws.bills.map((b) => b.billNo));
          const missingBills = vault.bills.filter((b) => !serverBillNos.has(b.billNo));
          const missingCredits: Record<string, CustomerCreditRecord> = {};
          for (const [phone, rec] of Object.entries(vault.credits)) {
            if (!ws.credits[phone]) {
              missingCredits[phone] = rec;
            }
          }
          if (missingBills.length > 0 || Object.keys(missingCredits).length > 0) {
            await restoreWorkspaceSnapshotOnServer(shopBearerToken, {
              bills: missingBills,
              credits: missingCredits,
            }).catch(() => {});
          }
          if (!active) return;
          const mergedBills = mergeBillsPreserveAll(ws.bills, vault.bills);
          const mergedCredits = mergeCreditsPreserveAll(ws.credits, vault.credits);
          setCustomersMap(mergedCredits);
          setRecentBills(mergedBills);
          saveVaultSectionPatch({ bills: mergedBills, credits: mergedCredits });
        })
        .catch(() => {
          // Keep local vault data if server temporarily unreachable
        });
      return () => {
        active = false;
      };
    }

    return undefined;
  }, [isFirebaseShopOwner, shopBearerToken]);

  const [editingBillNo, setEditingBillNo] = useState<string | null>(null);
  const [billNumber, setBillNumber] = useState<string>(() =>
    getNextLocalSequentialBillNo()
  );
  const [billDateTime, setBillDateTime] = useState<string>(() => getFormattedNow());

  const [paperSize, setPaperSize] = useState<BillPaperSizeId>('a4');
  const [printOrientation, setPrintOrientation] =
    useState<BillPrintOrientation>('portrait');
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [downloadingDirectPdf, setDownloadingDirectPdf] = useState(false);
  const [customerUid, setCustomerUid] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [paymentMode, setPaymentMode] = useState<string>(PAYMENT_MODES[0]);
  const [paymentStatus, setPaymentStatus] = useState<BillPaymentStatus>('PENDING');
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [paymentVerified, setPaymentVerified] = useState<boolean>(false);
  const [paymentVerificationSource, setPaymentVerificationSource] =
    useState<PaymentVerificationSource>('none');
  const [paymentTransactionId, setPaymentTransactionId] = useState('');
  const [paymentUtr, setPaymentUtr] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentGatewayOrderId, setPaymentGatewayOrderId] = useState('');
  const [paymentGatewayProvider, setPaymentGatewayProvider] = useState('');

  // UPI Gateway (Razorpay) & Admin Manual Payment Confirmation states
  const [upiGatewayConfig, setUpiGatewayConfig] = useState<UpiGatewayConfigResponse | null>(null);
  const [gatewayQrImageUrl, setGatewayQrImageUrl] = useState<string | null>(null);
  const [gatewayQrId, setGatewayQrId] = useState<string>('');
  const [creatingGatewayQr, setCreatingGatewayQr] = useState(false);
  const [checkingGatewayStatus, setCheckingGatewayStatus] = useState(false);
  const [confirmingManualPayment, setConfirmingManualPayment] = useState(false);
  const [manualUtrInput, setManualUtrInput] = useState('');
  const [manualPaidAmountInput, setManualPaidAmountInput] = useState('');
  const [upiVerifyNotice, setUpiVerifyNotice] = useState<string | null>(null);
  const [upiVerifyError, setUpiVerifyError] = useState<string | null>(null);
  const confirmingGatewaySyncRef = useRef(false);
  const lastSyncedBillFingerprintRef = useRef<string | null>(null);

  const [discountAmount, setDiscountAmount] = useState('');
  const [gstRateInput, setGstRateInput] = useState('0');
  const [redeemCreditsInput, setRedeemCreditsInput] = useState('');
  const [autoTriggerSms, setAutoTriggerSms] = useState(true);
  const [billNotes, setBillNotes] = useState('');

  // Keep the preview Bill Number synced with the authoritative Firestore sequential counter for new bills
  useEffect(() => {
    if (editingBillNo !== null) return;
    let active = true;
    const localPreview = getNextLocalSequentialBillNo(recentBills);
    setBillNumber(localPreview);
    if (isFirebaseShopOwner) {
      peekNextBillNumberFromFirestore(recentBills)
        .then((nextNo) => {
          if (active && editingBillNo === null) {
            setBillNumber(nextNo);
          }
        })
        .catch(() => {
          // Fallback to local sequential estimate
        });
    }
    return () => {
      active = false;
    };
  }, [editingBillNo, isFirebaseShopOwner, recentBills]);

  // Fetch Razorpay UPI Gateway configuration on Admin session
  useEffect(() => {
    if (!isAdmin || !shopBearerToken) {
      setUpiGatewayConfig(null);
      return;
    }
    let active = true;
    fetchUpiGatewayConfig(shopBearerToken)
      .then((cfg) => {
        if (active) setUpiGatewayConfig(cfg);
      })
      .catch(() => {
        if (active) {
          setUpiGatewayConfig({
            gatewayConfigured: false,
            webhookConfigured: false,
            provider: 'none',
            webhookPath: '/api/upi-payments/webhook/razorpay',
          });
        }
      });
    return () => {
      active = false;
    };
  }, [isAdmin, shopBearerToken]);

  const [serviceSearchQuery, setServiceSearchQuery] = useState('');
  const [servicePickerOpen, setServicePickerOpen] = useState(false);
  const [servicePickerIndex, setServicePickerIndex] = useState(0);
  const servicePickerRef = useRef<HTMLDivElement | null>(null);
  const [activeRowPickerId, setActiveRowPickerId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin || !isFirebaseShopOwner) return;
    const unsubscribe = subscribeToShopServices((next) => {
      setAdminManagedServices(next);
    });
    return () => unsubscribe();
  }, [isAdmin, isFirebaseShopOwner]);

  const flattenedBillableServices = useMemo(() => {
    const enabledAdmin = adminManagedServices
      .filter((svc) => svc.enabled)
      .map((svc) => ({
        group: `Admin Services · ${svc.category}`,
        name: svc.name,
        price: svc.price,
        isAdminService: true,
      }));
    const adminNameSet = new Set(enabledAdmin.map((s) => s.name.toLowerCase()));
    const builtIn = ALL_BILLABLE_SERVICES.flatMap((group) =>
      group.items
        .filter((name) => !adminNameSet.has(name.toLowerCase()))
        .map((name) => ({
          group: group.group,
          name,
          price: undefined as number | undefined,
          isAdminService: false,
        }))
    );
    return [...enabledAdmin, ...builtIn];
  }, [adminManagedServices]);

  const filteredServiceOptions = useMemo(() => {
    const q = serviceSearchQuery.trim().toLowerCase();
    if (!q) return flattenedBillableServices;
    const tokens = q.split(/\s+/).filter(Boolean);
    return flattenedBillableServices.filter((opt) => {
      const hay = `${opt.name} ${opt.group}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [flattenedBillableServices, serviceSearchQuery]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        servicePickerRef.current &&
        !servicePickerRef.current.contains(event.target as Node)
      ) {
        setServicePickerOpen(false);
      }
      const targetEl = event.target as HTMLElement | null;
      if (!targetEl?.closest('[data-row-service-picker="true"]')) {
        setActiveRowPickerId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);
  const [billError, setBillError] = useState<string | null>(null);
  const [printBlockedNotice, setPrintBlockedNotice] = useState(false);
  const [dynamicQrDataUrl, setDynamicQrDataUrl] = useState<string | null>(null);
  const [savedFeedback, setSavedFeedback] = useState<{
    billNo: string;
    wasUpdated: boolean;
    savedToFirestore: boolean;
    phone: string;
    name: string;
    netPayable: number;
    updatedPoints: number | null;
    smsBody: string | null;
  } | null>(null);

  const normalizedCustomerPhone = normalizePhone(customerPhone);
  const matchedCustomer =
    normalizedCustomerPhone.length === 10
      ? customersMap[normalizedCustomerPhone] ?? null
      : null;

  useEffect(() => {
    if (matchedCustomer && !customerName.trim()) {
      setCustomerName(matchedCustomer.name);
    }
  }, [matchedCustomer, customerName]);

  const handleAddService = (serviceName: string, presetPrice?: number) => {
    const trimmed = serviceName.trim();
    if (!trimmed) return;
    const matchedAdmin = flattenedBillableServices.find(
      (opt) => opt.name.toLowerCase() === trimmed.toLowerCase() && typeof opt.price === 'number'
    );
    const resolvedPrice =
      typeof presetPrice === 'number' && Number.isFinite(presetPrice) && presetPrice > 0
        ? presetPrice
        : matchedAdmin?.price;
    const formattedPrice =
      typeof resolvedPrice === 'number' && Number.isFinite(resolvedPrice) && resolvedPrice > 0
        ? String(resolvedPrice)
        : '';
    setBillError(null);
    setBillItems((prev) => {
      const existing = prev.find(
        (row) => row.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        return prev.map((row) =>
          row.id === existing.id
            ? {
                ...row,
                qty: row.qty + 1,
                rate: row.rate || formattedPrice,
              }
            : row
        );
      }
      return [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: trimmed,
          qty: 1,
          rate: formattedPrice,
        },
      ];
    });
  };

  const handleUpdateItemName = (id: string, nameValue: string) => {
    setBillItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, name: nameValue } : row))
    );
  };

  const handleUpdateQty = (id: string, qtyValue: string) => {
    const parsed = Math.max(1, Number.parseInt(qtyValue || '1', 10) || 1);
    setBillItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, qty: parsed } : row))
    );
  };

  const handleUpdateRate = (id: string, rateValue: string) => {
    if (rateValue !== '' && !/^\d*(\.\d{0,2})?$/.test(rateValue)) return;
    setBillItems((prev) =>
      prev.map((row) => (row.id === id ? { ...row, rate: rateValue } : row))
    );
  };

  const handleRemoveItem = (id: string) => {
    setBillItems((prev) => prev.filter((row) => row.id !== id));
  };

  const billingMath = useMemo(() => {
    let subtotal = 0;
    let hasPricedItem = false;
    for (const row of billItems) {
      const numericRate = Number.parseFloat(row.rate);
      if (!Number.isNaN(numericRate) && numericRate > 0) {
        subtotal += row.qty * numericRate;
        hasPricedItem = true;
      }
    }
    subtotal = Number(subtotal.toFixed(2));

    const parsedDiscount = Math.max(0, Number.parseFloat(discountAmount) || 0);
    const availableCredits = matchedCustomer?.pointsBalance ?? 0;
    const requestedRedeem = Math.max(
      0,
      Number.parseInt(redeemCreditsInput || '0', 10) || 0
    );
    const creditsRedeemed = Math.min(requestedRedeem, availableCredits, subtotal);

    const totalDiscountOnBill = Number((parsedDiscount + creditsRedeemed).toFixed(2));
    const taxableAmount = Math.max(0, Number((subtotal - totalDiscountOnBill).toFixed(2)));
    const gstRate = Math.min(100, Math.max(0, Number.parseFloat(gstRateInput) || 0));
    const gstAmount = Number(((taxableAmount * gstRate) / 100).toFixed(2));
    const netPayable = Math.max(0, Number((taxableAmount + gstAmount).toFixed(2)));
    const creditsEarned = Math.floor(netPayable / 100);
    const projectedCreditsBalance = availableCredits - creditsRedeemed + creditsEarned;

    return {
      subtotal,
      hasPricedItem,
      discount: parsedDiscount,
      totalDiscountOnBill,
      taxableAmount,
      gstRate,
      gstAmount,
      availableCredits,
      creditsRedeemed,
      netPayable,
      creditsEarned,
      projectedCreditsBalance,
    };
  }, [billItems, discountAmount, gstRateInput, matchedCustomer, redeemCreditsInput]);

  // Official NPCI UPI payment URI encoded directly into QR & tappable mobile Pay button
  const upiPayHref = useMemo(() => {
    const params = new URLSearchParams({
      pa: STUDIO_UPI_ID,
      pn: STUDIO_UPI_NAME,
      cu: 'INR',
      tn: `Bill ${billNumber.trim() || 'AM'}`,
    });
    if (billingMath.netPayable > 0) {
      params.set('am', billingMath.netPayable.toFixed(2));
    }
    return `upi://pay?${params.toString()}`;
  }, [billNumber, billingMath.netPayable]);

  // Generate exact amount-embedded UPI QR code dynamically when netPayable > 0
  useEffect(() => {
    let cancelled = false;
    if (!paymentMode.includes('UPI') || billingMath.netPayable <= 0) {
      setDynamicQrDataUrl(null);
      return;
    }

    QRCode.toDataURL(upiPayHref, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setDynamicQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDynamicQrDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [paymentMode, billingMath.netPayable, upiPayHref]);

  const activeBillQrSrc = gatewayQrImageUrl ?? dynamicQrDataUrl ?? STUDIO_STATIC_QR_IMAGE;

  const buildSmsMessageText = () => {
    const nameLabel = customerName.trim() || 'Customer';
    const servicePreview =
      billItems.length === 1
        ? billItems[0].name
        : `${billItems[0]?.name ?? 'Services'} + ${Math.max(0, billItems.length - 1)} more`;
    const totalLabel = billingMath.hasPricedItem
      ? `Rs.${billingMath.netPayable.toFixed(2)}`
      : 'As Quoted';

    return `AM Designs & Online Service Centre (Punalvasal, Thanjavur): Hi ${nameLabel}, Bill ${billNumber} for ${servicePreview}. Net Total: ${totalLabel} (${paymentMode} - ${paymentStatus}). Thank you! Ph: ${BUSINESS_INFO.phones[0].raw}.`;
  };

  const smsHref = useMemo(() => {
    if (!/^[6-9]\d{9}$/.test(normalizedCustomerPhone)) return undefined;
    return `sms:+91${normalizedCustomerPhone}?body=${encodeURIComponent(
      buildSmsMessageText()
    )}`;
  }, [
    normalizedCustomerPhone,
    billItems,
    billingMath,
    billNumber,
    customerName,
    paymentMode,
    paymentStatus,
  ]);

  const handleCopyNumber = async (rawNumber: string) => {
    try {
      await navigator.clipboard.writeText(rawNumber);
      setCopiedPhone(rawNumber);
      setTimeout(() => {
        setCopiedPhone((current) => (current === rawNumber ? null : current));
      }, 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleCopySms = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSms(true);
      setTimeout(() => setCopiedSms(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const validateBeforeSave = (requirePhone: boolean): boolean => {
    if (!billNumber.trim()) {
      setBillError('Please enter a valid Bill Number.');
      return false;
    }
    if (billItems.length === 0) {
      setBillError(
        'Please add at least one service to the bill before saving or printing.'
      );
      return false;
    }
    if (billItems.some((item) => !item.name.trim())) {
      setBillError('Every bill line item must have a service description.');
      return false;
    }
    if (customerPhone.trim() && !/^[6-9]\d{9}$/.test(normalizedCustomerPhone)) {
      setBillError('Please enter a valid 10-digit Indian mobile number.');
      return false;
    }
    if (requirePhone && !/^[6-9]\d{9}$/.test(normalizedCustomerPhone)) {
      setBillError('Enter the customer 10-digit mobile number to send an SMS receipt.');
      return false;
    }
    setBillError(null);
    return true;
  };

  const handleOwnerCloudEmailSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setOwnerCloudStatusMsg(null);
    clearAuthError();
    const res = await signInShopOwnerWithEmailPassword(ownerCloudEmail, ownerCloudPassword);
    if (res.ok) {
      setOwnerCloudPassword('');
      setShowOwnerCloudPanel(false);
      setBillError(null);
      setVaultNotice(`Connected Firestore Cloud Sync (${SHOP_OWNER_EMAIL}). You can save bills permanently now.`);
    } else if (res.error) {
      setOwnerCloudStatusMsg(res.error);
    }
  };

  const handleOwnerCloudGoogleConnect = async () => {
    setOwnerCloudStatusMsg(null);
    clearAuthError();
    const ok = await connectCloudOwnerSync();
    if (ok) {
      setShowOwnerCloudPanel(false);
      setBillError(null);
      setVaultNotice(`Connected Firestore Cloud Sync (${SHOP_OWNER_EMAIL}). You can save bills permanently now.`);
    }
  };

  const persistBill = async (
    triggerSmsAfterSave: boolean,
    paymentOverride?: {
      paymentStatus: BillPaymentStatus;
      paidAmount: number;
      paymentVerified: boolean;
      paymentVerificationSource: PaymentVerificationSource;
      paymentTransactionId: string;
      paymentUtr: string;
      paymentDate: string;
    }
  ): Promise<string | null> => {
    if (savingBillLockRef.current) return null;
    if (!validateBeforeSave(triggerSmsAfterSave)) return null;

    if (!isFirebaseShopOwner) {
      setShowOwnerCloudPanel(true);
      setDuplicateConflictBillNo(null);
      setBillError(
        `Please sign in as verified Shop Owner (${SHOP_OWNER_EMAIL}) using Google Sign-in or Owner Email & Password above so your bill is saved permanently in Firebase Firestore.`
      );
      return null;
    }

    const finalName = customerName.trim() || 'Walk-in Customer';
    const hasValidPhone = /^[6-9]\d{9}$/.test(normalizedCustomerPhone);
    const isExplicitEdit = Boolean(editingBillNo);
    const editCleanBillNo = editingBillNo ? sanitizeBillDocId(editingBillNo) : '';
    const existingBill = isExplicitEdit
      ? recentBills.find((b) => b.billNo === editCleanBillNo)
      : undefined;

    const requestedStatus = paymentOverride?.paymentStatus ?? paymentStatus;
    const requestedVerified = paymentOverride?.paymentVerified ?? paymentVerified;
    const requestedSource =
      paymentOverride?.paymentVerificationSource ?? paymentVerificationSource;
    const requestedTxnId = paymentOverride?.paymentTransactionId ?? paymentTransactionId;
    const requestedUtr = paymentOverride?.paymentUtr ?? paymentUtr;
    const requestedPayDate = paymentOverride?.paymentDate ?? paymentDate;
    const requestedPaidAmt = paymentOverride?.paidAmount ?? paidAmount;

    // Enforce verified UPI rule: UPI bills remain PENDING unless verified via gateway or Admin UTR confirmation
    const effectiveStatus: BillPaymentStatus =
      paymentMode.includes('UPI') && requestedStatus === 'PAID' && !requestedVerified
        ? 'PENDING'
        : normalizePaymentStatus(requestedStatus);

    if (effectiveStatus !== paymentStatus) {
      setPaymentStatus(effectiveStatus);
    }

    savingBillLockRef.current = true;
    setIsSavingBill(true);
    setBillError(null);
    setDuplicateConflictBillNo(null);
    setSavedFeedback(null);

    try {
      const baseDraft: Omit<SavedBillRecord, 'billNo'> = {
        date: billDateTime.trim() || getFormattedNow(),
        customerUid: customerUid.trim(),
        customerPhone: hasValidPhone ? normalizedCustomerPhone : '',
        customerName: finalName,
        paymentMode,
        paymentStatus: effectiveStatus,
        paidAmount:
          effectiveStatus === 'PAID'
            ? requestedPaidAmt > 0
              ? requestedPaidAmt
              : billingMath.netPayable
            : effectiveStatus === 'PARTIALLY PAID'
              ? requestedPaidAmt
              : 0,
        paymentVerified: requestedVerified,
        paymentVerificationSource: requestedSource,
        paymentTransactionId: requestedTxnId,
        paymentUtr: requestedUtr,
        paymentDate: requestedPayDate,
        paymentGatewayOrderId,
        paymentGatewayProvider,
        subtotal: billingMath.subtotal,
        discountAmount,
        gstRate: billingMath.gstRate,
        gstAmount: billingMath.gstAmount,
        redeemCreditsInput,
        notes: billNotes.trim(),
        items: billItems.map((row) => ({ ...row, name: row.name.trim() })),
        itemCount: billItems.length,
        netPayable: billingMath.netPayable,
        totalAmount: billingMath.netPayable,
        pointsEarned: hasValidPhone ? billingMath.creditsEarned : 0,
        pointsRedeemed: hasValidPhone ? billingMath.creditsRedeemed : 0,
      };

      // 1. Authoritative permanent write to Firebase Firestore:
      //    - Brand-new bills atomically allocate the next sequential AM-2901+ number & write in one transaction
      //    - Explicit edits update only that existing bill doc
      let assignedBillNo = editCleanBillNo;
      let wasUpdated = false;

      if (isExplicitEdit && editCleanBillNo) {
        const res = await upsertSavedBillInFirestore(
          { ...baseDraft, billNo: editCleanBillNo },
          { allowOverwrite: true }
        );
        assignedBillNo = res.billNo;
        wasUpdated = res.updated;
      } else {
        const res = await createBillWithAtomicSequenceInFirestore(baseDraft, recentBills);
        assignedBillNo = res.billNo;
        wasUpdated = false;
      }

      const billPayload: SavedBillRecord = {
        ...baseDraft,
        billNo: assignedBillNo,
      };

      // 2. Update customer credits ledger in Firestore after bill is confirmed saved
      let updatedPoints: number | null = null;
      if (hasValidPhone) {
        const nextMap = { ...customersMap };

        const computeUnpaidDue = (
          status: string,
          mode: string,
          total: number,
          paid: number
        ): number => {
          const norm = normalizePaymentStatus(status);
          if (norm === 'CANCELLED' || norm === 'PAID') return 0;
          if (norm === 'PARTIALLY PAID') return Math.max(0, total - Math.max(0, paid));
          if (norm === 'PENDING' || mode === 'Credit / Pay Later') return total;
          return 0;
        };

        if (
          isExplicitEdit &&
          existingBill &&
          existingBill.customerPhone &&
          nextMap[existingBill.customerPhone]
        ) {
          const prevCust = nextMap[existingBill.customerPhone];
          const prevDueDelta = computeUnpaidDue(
            existingBill.paymentStatus,
            existingBill.paymentMode,
            existingBill.netPayable,
            existingBill.paidAmount ?? 0
          );
          const revertedRecord: CustomerCreditRecord = {
            ...prevCust,
            pointsBalance: Math.max(
              0,
              prevCust.pointsBalance -
                existingBill.pointsEarned +
                existingBill.pointsRedeemed
            ),
            storeCreditBalance: prevCust.storeCreditBalance + prevDueDelta,
            totalBillsCount: Math.max(0, prevCust.totalBillsCount - 1),
            totalSpent: Math.max(0, prevCust.totalSpent - existingBill.netPayable),
          };
          nextMap[existingBill.customerPhone] = revertedRecord;
          if (existingBill.customerPhone !== normalizedCustomerPhone) {
            await upsertCustomerCreditInFirestore(revertedRecord);
            if (shopBearerToken) {
              await saveShopCreditOnServer(shopBearerToken, revertedRecord).catch(() => {});
            }
            saveVaultSectionPatch({ credits: nextMap });
          }
        }

        const targetExisting = nextMap[normalizedCustomerPhone];
        const newPointsBalance = Math.max(
          0,
          (targetExisting?.pointsBalance ?? 0) -
            billingMath.creditsRedeemed +
            billingMath.creditsEarned
        );
        const dueAdjustment = -computeUnpaidDue(
          effectiveStatus,
          paymentMode,
          billingMath.netPayable,
          billPayload.paidAmount ?? 0
        );

        const updatedCustomerRecord: CustomerCreditRecord = {
          phone: normalizedCustomerPhone,
          name: finalName,
          pointsBalance: newPointsBalance,
          storeCreditBalance: (targetExisting?.storeCreditBalance ?? 0) + dueAdjustment,
          totalBillsCount: (targetExisting?.totalBillsCount ?? 0) + 1,
          totalSpent: (targetExisting?.totalSpent ?? 0) + billingMath.netPayable,
          lastBillNo: assignedBillNo,
          lastUpdated: billDateTime,
        };

        await upsertCustomerCreditInFirestore(updatedCustomerRecord);
        if (shopBearerToken) {
          await saveShopCreditOnServer(shopBearerToken, updatedCustomerRecord).catch(() => {});
        }
        nextMap[normalizedCustomerPhone] = updatedCustomerRecord;
        setCustomersMap(nextMap);
        saveVaultSectionPatch({ credits: nextMap });
        updatedPoints = newPointsBalance;
      }

      const billWithTs: SavedBillRecord = {
        ...billPayload,
        createdAtMillis: existingBill?.createdAtMillis ?? Date.now(),
      };

      // 3. Best-effort mirror to local/server cache (non-blocking — Firestore is authoritative)
      if (shopBearerToken) {
        await saveShopBillOnServer(shopBearerToken, billWithTs).catch(() => {});
      }

      const nextBills = [
        billWithTs,
        ...recentBills.filter((row) => row.billNo !== assignedBillNo),
      ];
      setRecentBills(nextBills);
      saveVaultSectionPatch({ bills: nextBills });
      setBillNumber(assignedBillNo);
      setEditingBillNo(assignedBillNo);
      lastSyncedBillFingerprintRef.current = JSON.stringify({
        n: finalName,
        p: hasValidPhone ? normalizedCustomerPhone : '',
        m: paymentMode,
        s: effectiveStatus,
        pa: billPayload.paidAmount ?? 0,
        d: discountAmount.trim(),
        g: gstRateInput.trim(),
        r: redeemCreditsInput.trim(),
        nt: billNotes.trim(),
        i: billItems.map((x) => [x.name.trim(), x.qty, x.rate.trim()]),
      });

      // 4. Show success feedback ONLY after Firestore has confirmed the write
      const smsBody = hasValidPhone ? buildSmsMessageText() : null;
      setSavedFeedback({
        billNo: assignedBillNo,
        wasUpdated,
        savedToFirestore: true,
        phone: normalizedCustomerPhone,
        name: finalName,
        netPayable: billingMath.netPayable,
        updatedPoints,
        smsBody,
      });

      if (triggerSmsAfterSave && autoTriggerSms && hasValidPhone) {
        setTimeout(() => {
          smsAnchorRef.current?.click();
        }, 80);
      }

      return assignedBillNo;
    } catch (error) {
      const diagnosed = formatFriendlyFirestoreBillError(error);
      setBillError(diagnosed.message);
      if (diagnosed.isDuplicate && diagnosed.duplicateBillNo) {
        setDuplicateConflictBillNo(diagnosed.duplicateBillNo);
      }
      if (diagnosed.needsOwnerAuth) {
        setShowOwnerCloudPanel(true);
      }
      return null;
    } finally {
      savingBillLockRef.current = false;
      setIsSavingBill(false);
    }
  };

  // Apply verified payment confirmation (from Razorpay Webhook/API or Admin Manual UTR) atomically in Firestore
  const commitVerifiedPaymentToFirestore = async (params: {
    billNo: string;
    amount: number;
    transactionId: string;
    utr: string;
    paymentDate?: string;
    verificationSource: 'razorpay_webhook' | 'razorpay_api' | 'admin_manual';
    gatewayProvider?: string;
    gatewayOrderId?: string;
  }) => {
    const confirmed = await confirmBillPaymentInFirestore({
      billNo: params.billNo,
      amount: params.amount,
      paymentMode,
      transactionId: params.transactionId,
      utr: params.utr,
      paymentDate: params.paymentDate,
      verificationSource: params.verificationSource,
      gatewayProvider: params.gatewayProvider,
      gatewayOrderId: params.gatewayOrderId,
    });

    setPaymentStatus(confirmed.paymentStatus);
    setPaidAmount(confirmed.paidAmount);
    setPaymentVerified(true);
    setPaymentVerificationSource(params.verificationSource);
    setPaymentTransactionId(confirmed.transactionId);
    setPaymentUtr(confirmed.utr);
    setPaymentDate(confirmed.paymentDate);
    if (params.gatewayProvider) setPaymentGatewayProvider(params.gatewayProvider);
    if (params.gatewayOrderId) setPaymentGatewayOrderId(params.gatewayOrderId);
    setManualUtrInput('');
    setManualPaidAmountInput('');
    setUpiVerifyError(null);
    setUpiVerifyNotice(
      confirmed.paymentStatus === 'PAID'
        ? `PAYMENT SUCCESSFUL! Bill ${confirmed.billNo} verified & stored in Firebase (UTR: ${confirmed.utr}).`
        : `Partial payment ₹${confirmed.paidAmount.toFixed(2)} verified & stored in Firebase (UTR: ${confirmed.utr}).`
    );

    // Mirror verified state in local list & vault
    setRecentBills((prev) => {
      const updated = prev.map((b) =>
        b.billNo === confirmed.billNo
          ? {
              ...b,
              paymentStatus: confirmed.paymentStatus,
              paidAmount: confirmed.paidAmount,
              paymentVerified: true,
              paymentVerificationSource: params.verificationSource,
              paymentTransactionId: confirmed.transactionId,
              paymentUtr: confirmed.utr,
              paymentDate: confirmed.paymentDate,
              paymentGatewayProvider: params.gatewayProvider ?? b.paymentGatewayProvider,
              paymentGatewayOrderId: params.gatewayOrderId ?? b.paymentGatewayOrderId,
            }
          : b
      );
      saveVaultSectionPatch({ bills: updated });
      return updated;
    });
  };

  // Generate dynamic Razorpay UPI QR when gateway credentials are configured on server
  const handleCreateGatewayUpiQr = async () => {
    if (!isAdmin || !shopBearerToken) {
      setUpiVerifyError('Admin login is required to generate a verified gateway UPI QR.');
      return;
    }
    if (billingMath.netPayable <= 0) {
      setUpiVerifyError('Enter service rate(s) so the payable amount is greater than ₹0.');
      return;
    }
    setUpiVerifyError(null);
    setUpiVerifyNotice(null);
    setCreatingGatewayQr(true);

    try {
      let targetBillNo = editingBillNo;
      if (!targetBillNo) {
        targetBillNo = await persistBill(false);
        if (!targetBillNo) return;
      }

      const res = await createGatewayUpiQr(shopBearerToken, {
        billNo: targetBillNo,
        amount: billingMath.netPayable,
        customerName: customerName.trim() || 'Walk-in Customer',
        customerPhone: normalizedCustomerPhone,
      });

      if (!res.gatewayConfigured) {
        setUpiGatewayConfig((prev) => ({
          gatewayConfigured: false,
          webhookConfigured: prev?.webhookConfigured ?? false,
          provider: 'none',
          webhookPath: prev?.webhookPath ?? '/api/upi-payments/webhook/razorpay',
        }));
        setUpiVerifyNotice(
          res.message ||
            'No UPI payment gateway is configured. Bill remains PENDING until Admin verifies payment with UTR.'
        );
        return;
      }

      if (res.imageUrl && res.qrId) {
        setGatewayQrImageUrl(res.imageUrl);
        setGatewayQrId(res.qrId);
        setPaymentGatewayOrderId(res.qrId);
        setPaymentGatewayProvider('razorpay');
        setUpiVerifyNotice(
          `Verified Razorpay UPI QR generated for ${targetBillNo} (₹${billingMath.netPayable.toFixed(2)}). Waiting for confirmed payment callback...`
        );
      }
    } catch (err) {
      setUpiVerifyError(
        err instanceof Error ? err.message : 'Unable to generate verified UPI QR code.'
      );
    } finally {
      setCreatingGatewayQr(false);
    }
  };

  // Check server-side verified payment status (from Razorpay Webhook or Razorpay API)
  const handleCheckGatewayPaymentStatus = async (silent = false) => {
    if (!isAdmin || !shopBearerToken || !editingBillNo) return;
    if (confirmingGatewaySyncRef.current) return;
    if (!silent) {
      setCheckingGatewayStatus(true);
      setUpiVerifyError(null);
    }
    try {
      const statusRes = await checkUpiPaymentStatus(shopBearerToken, editingBillNo);
      if (
        statusRes.verified &&
        statusRes.transactionId &&
        statusRes.utr &&
        (statusRes.paidAmount ?? 0) > 0
      ) {
        if (!paymentVerified || paymentStatus !== statusRes.paymentStatus) {
          confirmingGatewaySyncRef.current = true;
          try {
            await commitVerifiedPaymentToFirestore({
              billNo: editingBillNo,
              amount: statusRes.paidAmount ?? billingMath.netPayable,
              transactionId: statusRes.transactionId,
              utr: statusRes.utr,
              paymentDate: statusRes.paymentDate,
              verificationSource: statusRes.verificationSource ?? 'razorpay_api',
              gatewayProvider: statusRes.provider ?? 'razorpay',
              gatewayOrderId: statusRes.gatewayOrderId || gatewayQrId,
            });
          } catch (err) {
            if (!(err instanceof DuplicatePaymentError)) {
              throw err;
            }
          } finally {
            confirmingGatewaySyncRef.current = false;
          }
        }
      } else if (!silent) {
        setUpiVerifyNotice(
          statusRes.gatewayConfigured
            ? `Payment for ${editingBillNo} is still PENDING. It will turn PAID automatically once Razorpay confirms settlement.`
            : `No UPI payment gateway is configured. Bill ${editingBillNo} remains PENDING until Admin verifies UTR below.`
        );
      }
    } catch (err) {
      if (!silent) {
        setUpiVerifyError(
          err instanceof Error ? err.message : 'Unable to check payment verification status.'
        );
      }
    } finally {
      if (!silent) setCheckingGatewayStatus(false);
    }
  };

  // Automatic 5-second polling when a Razorpay Gateway QR is active and bill is still pending
  useEffect(() => {
    if (
      !isAdmin ||
      !shopBearerToken ||
      !editingBillNo ||
      !gatewayQrId ||
      paymentVerified ||
      paymentStatus === 'PAID' ||
      paymentStatus === 'CANCELLED'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void handleCheckGatewayPaymentStatus(true);
    }, 5000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, shopBearerToken, editingBillNo, gatewayQrId, paymentVerified, paymentStatus]);

  // Admin Manual Verified Payment Confirmation (requires real UTR/Reference No — blocks duplicates)
  const handleAdminManualVerifyPayment = async () => {
    if (!isAdmin) {
      setUpiVerifyError('Only Admin can manually verify and confirm payments.');
      return;
    }
    if (!isFirebaseShopOwner) {
      setShowOwnerCloudPanel(true);
      setUpiVerifyError(
        `Sign in as verified Shop Owner (${SHOP_OWNER_EMAIL}) first so payment confirmation is saved permanently in Firestore.`
      );
      return;
    }
    if (paymentStatus === 'PAID' && paymentVerified) {
      setUpiVerifyError(`Bill ${billNumber} is already verified as PAID. Duplicate confirmation blocked.`);
      return;
    }
    if (paymentStatus === 'CANCELLED') {
      setUpiVerifyError('Cannot confirm payment on a CANCELLED bill.');
      return;
    }

    const cleanUtr = manualUtrInput.trim();
    const alnumUtr = cleanUtr.replace(/[^a-zA-Z0-9]/g, '');
    if (alnumUtr.length < 6) {
      setUpiVerifyError(
        'Enter the verified UPI UTR / Bank Reference Number (at least 6 letters or digits) from your bank/UPI app before confirming.'
      );
      return;
    }

    const remainingDue = Math.max(0, billingMath.netPayable - paidAmount);
    const parsedInputAmt = Number.parseFloat(manualPaidAmountInput);
    const amountToConfirm =
      !Number.isNaN(parsedInputAmt) && parsedInputAmt > 0
        ? Math.round(parsedInputAmt * 100) / 100
        : Math.round((remainingDue > 0 ? remainingDue : billingMath.netPayable) * 100) / 100;

    if (amountToConfirm <= 0) {
      setUpiVerifyError('Enter a valid received payment amount greater than ₹0.');
      return;
    }

    setConfirmingManualPayment(true);
    setUpiVerifyError(null);
    setUpiVerifyNotice(null);

    try {
      // Ensure bill is allocated & persisted with sequential AM-XXXX first
      let targetBillNo = editingBillNo;
      if (!targetBillNo) {
        targetBillNo = await persistBill(false);
        if (!targetBillNo) return;
      }

      const generatedTxnId = `MANUAL-${alnumUtr.toUpperCase()}`;

      // Record on backend first (blocks duplicate UTR / already-paid bills server-side too)
      let confirmedDate = getFormattedNow();
      if (shopBearerToken) {
        const srv = await submitAdminManualPaymentConfirmation(shopBearerToken, {
          billNo: targetBillNo,
          amount: amountToConfirm,
          billTotal: billingMath.netPayable,
          utr: cleanUtr,
          transactionId: generatedTxnId,
        });
        confirmedDate = srv.payment.paymentDate || confirmedDate;
      }

      // Atomically commit immutable /bill_payments record + update /bills/{billNo} in Firestore
      await commitVerifiedPaymentToFirestore({
        billNo: targetBillNo,
        amount: amountToConfirm,
        transactionId: generatedTxnId,
        utr: cleanUtr,
        paymentDate: confirmedDate,
        verificationSource: 'admin_manual',
        gatewayProvider: 'manual',
      });
    } catch (err) {
      if (err instanceof DuplicatePaymentError) {
        setUpiVerifyError(err.message);
      } else {
        setUpiVerifyError(
          err instanceof Error ? err.message : 'Unable to confirm payment right now.'
        );
      }
    } finally {
      setConfirmingManualPayment(false);
    }
  };

  // Immediate Cash Payment Confirmation (Marks bill PAID immediately, hides UPI QR, records permanently)
  const handleConfirmCashPayment = async () => {
    if (paymentMode !== 'Cash at Counter') return;
    if (paymentStatus === 'CANCELLED') {
      setUpiVerifyError('Cannot confirm cash payment on a CANCELLED bill.');
      return;
    }
    const nowLabel = getFormattedNow();
    const cashAmt = Math.round(billingMath.netPayable * 100) / 100;
    const cashTxnId = `CASH-${sanitizeBillDocId(billNumber || 'BILL')}-${Date.now().toString().slice(-4)}`;

    setPaymentStatus('PAID');
    setPaidAmount(cashAmt);
    setPaymentVerified(true);
    setPaymentVerificationSource('admin_manual');
    setPaymentUtr('CASH-COUNTER');
    setPaymentTransactionId(cashTxnId);
    setPaymentDate(nowLabel);
    setUpiVerifyError(null);
    setUpiVerifyNotice(
      `Cash payment of ₹${cashAmt.toFixed(2)} confirmed. Bill marked PAID.`
    );

    if (isFirebaseShopOwner && billItems.length > 0) {
      await persistBill(false, {
        paymentStatus: 'PAID',
        paidAmount: cashAmt,
        paymentVerified: true,
        paymentVerificationSource: 'admin_manual',
        paymentTransactionId: cashTxnId,
        paymentUtr: 'CASH-COUNTER',
        paymentDate: nowLabel,
      });
    }
  };

  const handleLoadBillForEdit = (saved: SavedBillRecord) => {
    setEditingBillNo(saved.billNo);
    setBillNumber(saved.billNo);
    setBillDateTime(saved.date);
    setCustomerUid(saved.customerUid ?? '');
    setCustomerName(saved.customerName === 'Walk-in Customer' ? '' : saved.customerName);
    setCustomerPhone(saved.customerPhone);
    setPaymentMode(saved.paymentMode);
    setPaymentStatus(normalizePaymentStatus(saved.paymentStatus));
    setPaidAmount(saved.paidAmount ?? 0);
    setPaymentVerified(Boolean(saved.paymentVerified));
    setPaymentVerificationSource(saved.paymentVerificationSource ?? 'none');
    setPaymentTransactionId(saved.paymentTransactionId ?? '');
    setPaymentUtr(saved.paymentUtr ?? '');
    setPaymentDate(saved.paymentDate ?? '');
    setPaymentGatewayOrderId(saved.paymentGatewayOrderId ?? '');
    setPaymentGatewayProvider(saved.paymentGatewayProvider ?? '');
    setGatewayQrImageUrl(null);
    setGatewayQrId(saved.paymentGatewayOrderId ?? '');
    setManualUtrInput('');
    setManualPaidAmountInput('');
    setUpiVerifyError(null);
    setUpiVerifyNotice(null);
    setDiscountAmount(saved.discountAmount);
    setGstRateInput(saved.gstRate && saved.gstRate > 0 ? String(saved.gstRate) : '0');
    setRedeemCreditsInput(saved.redeemCreditsInput);
    setBillNotes(saved.notes);
    const loadedItems =
      saved.items.length > 0
        ? saved.items.map((item) => ({ ...item }))
        : [
            {
              id: `${Date.now()}`,
              name: 'Service Particulars',
              qty: 1,
              rate: saved.netPayable > 0 ? String(saved.netPayable) : '',
            },
          ];
    const loadedGstStr = saved.gstRate && saved.gstRate > 0 ? String(saved.gstRate) : '0';
    const loadedStatus = normalizePaymentStatus(saved.paymentStatus);
    const loadedPhoneClean = saved.customerPhone.replace(/\D/g, '').slice(-10);
    lastSyncedBillFingerprintRef.current = JSON.stringify({
      n: (saved.customerName || '').trim() || 'Walk-in Customer',
      p: loadedPhoneClean,
      m: saved.paymentMode,
      s: loadedStatus,
      pa: saved.paidAmount ?? 0,
      d: (saved.discountAmount ?? '').trim(),
      g: loadedGstStr.trim(),
      r: (saved.redeemCreditsInput ?? '').trim(),
      nt: (saved.notes ?? '').trim(),
      i: loadedItems.map((x) => [x.name.trim(), x.qty, x.rate.trim()]),
    });
    setBillItems(loadedItems);
    setBillError(null);
    setDuplicateConflictBillNo(null);
    setSavedFeedback(null);
    setViewingBill(null);
    setActiveBillSubTab('desk');
  };

  const handleReprintSavedBill = (saved: SavedBillRecord) => {
    handleLoadBillForEdit(saved);
    setPrintBlockedNotice(false);
    setPrintModalOpen(true);
  };

  const handleDeleteCustomerCredit = async (phoneToRemove: string) => {
    if (!isAdmin) {
      setBillError('Only Admin can archive customer credit records.');
      return;
    }
    if (!isFirebaseShopOwner) {
      setBillError(
        'Connect Firebase Cloud Database (sign in with Admin cloud account) before archiving customer records.'
      );
      return;
    }
    setBillError(null);
    try {
      await deleteCustomerCreditInFirestore(phoneToRemove);
      if (shopBearerToken) {
        await deleteShopCreditOnServer(shopBearerToken, phoneToRemove).catch(() => {});
      }
      const next = { ...customersMap };
      delete next[phoneToRemove];
      setCustomersMap(next);
      saveVaultSectionPatch({ credits: next });
      setConfirmDeleteCreditPhone(null);
      if (editingCreditPhone === phoneToRemove) {
        setEditingCreditPhone(null);
      }
      if (normalizedCustomerPhone === phoneToRemove) {
        setRedeemCreditsInput('');
      }
      setVaultNotice(
        `Archived customer credit record (${phoneToRemove}) in Firebase Cloud. Restore anytime from Backup & Vault.`
      );
    } catch (err) {
      const diagnosed = formatFriendlyFirestoreBillError(err);
      setBillError(diagnosed.message);
    }
  };

  const handleSaveCustomerCreditEdit = async (cust: CustomerCreditRecord) => {
    if (!isAdmin) return;
    if (!isFirebaseShopOwner) {
      setBillError(
        'Connect Firebase Cloud Database (sign in with Admin cloud account) before updating customer credit records.'
      );
      return;
    }
    const cleanName = editCreditName.trim() || cust.name;
    const parsedPoints = Math.max(0, Math.trunc(Number.parseInt(editCreditPoints, 10) || 0));
    const updated: CustomerCreditRecord = {
      ...cust,
      name: cleanName,
      pointsBalance: parsedPoints,
      lastUpdated: getFormattedNow(),
    };
    setBillError(null);
    try {
      await upsertCustomerCreditInFirestore(updated, true);
      if (shopBearerToken) {
        await saveShopCreditOnServer(shopBearerToken, updated).catch(() => {});
      }
      const next = { ...customersMap, [cust.phone]: updated };
      setCustomersMap(next);
      saveVaultSectionPatch({ credits: next });
      setEditingCreditPhone(null);
      setVaultNotice(`Saved customer credit update for ${cleanName} to Firebase Cloud.`);
    } catch (err) {
      const diagnosed = formatFriendlyFirestoreBillError(err);
      setBillError(diagnosed.message);
    }
  };

  const handleDeleteSavedBill = async (billNoToDelete: string) => {
    if (!isAdmin) {
      setBillError('Only Admin can archive saved bills.');
      return;
    }
    if (!isFirebaseShopOwner) {
      setBillError(
        'Connect Firebase Cloud Database (sign in with Admin cloud account) before archiving saved bills.'
      );
      return;
    }
    setBillError(null);
    setVaultNotice(null);
    try {
      await deleteSavedBillInFirestore(billNoToDelete);
      if (shopBearerToken) {
        await deleteShopBillOnServer(shopBearerToken, billNoToDelete).catch(() => {});
      }
      const nextBills = recentBills.filter((b) => b.billNo !== billNoToDelete);
      setRecentBills(nextBills);
      saveVaultSectionPatch({ bills: nextBills });
      setConfirmDeleteBillNo(null);
      if (editingBillNo === billNoToDelete) {
        setEditingBillNo(null);
      }
      if (viewingBill?.billNo === billNoToDelete) {
        setViewingBill(null);
      }
      setVaultNotice(
        `Archived Bill ${billNoToDelete} in Firebase Cloud. Permanent deletion is disabled — restore anytime from Backup & Vault.`
      );
    } catch (err) {
      const diagnosed = formatFriendlyFirestoreBillError(err);
      setBillError(diagnosed.message);
    }
  };

  const handleDownloadFullBackup = async () => {
    setVaultNotice(null);
    try {
      const vault = loadPermanentVault();
      if (shopBearerToken && isAdmin) {
        const serverBackup = await exportFullShopBackupFromServer(shopBearerToken);
        downloadShopBackupJson({
          credits: mergeCreditsPreserveAll(serverBackup.credits, customersMap),
          bills: mergeBillsPreserveAll(serverBackup.bills, recentBills),
          inventory: serverBackup.inventory.length > 0 ? serverBackup.inventory : vault.inventory,
          nalavariyam:
            serverBackup.nalavariyam.length > 0 ? serverBackup.nalavariyam : vault.nalavariyam,
          attendance: serverBackup.attendance.length > 0 ? serverBackup.attendance : vault.attendance,
          payslips: serverBackup.payslips.length > 0 ? serverBackup.payslips : vault.payslips,
          staffProfiles: { ...vault.staffProfiles, ...serverBackup.staffProfiles },
        });
      } else {
        downloadShopBackupJson({
          ...vault,
          credits: mergeCreditsPreserveAll(customersMap, vault.credits),
          bills: mergeBillsPreserveAll(recentBills, vault.bills),
        });
      }
      setVaultNotice('Full shop backup JSON file downloaded safely.');
    } catch {
      setBillError('Could not generate backup download.');
    }
  };

  const handleRestoreBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoringBackup(true);
    setBillError(null);
    setVaultNotice(null);
    try {
      const text = await file.text();
      const parsed = parseShopBackupJson(text);
      const mergedBills = mergeBillsPreserveAll(recentBills, parsed.bills);
      const mergedCredits = mergeCreditsPreserveAll(customersMap, parsed.credits);

      saveVaultSectionPatch({
        credits: mergedCredits,
        bills: mergedBills,
        inventory: parsed.inventory,
        nalavariyam: parsed.nalavariyam,
        attendance: parsed.attendance,
        payslips: parsed.payslips,
        staffProfiles: parsed.staffProfiles,
      });

      if (shopBearerToken) {
        await restoreWorkspaceSnapshotOnServer(shopBearerToken, parsed);
      }
      if (isFirebaseShopOwner) {
        await Promise.allSettled([
          ...parsed.bills.map((b) =>
            upsertSavedBillInFirestore(
              b,
              recentBills.some((cur) => cur.billNo === b.billNo)
            )
          ),
          ...Object.values(parsed.credits).map((c) =>
            upsertCustomerCreditInFirestore(c, Boolean(customersMap[c.phone]))
          ),
        ]);
      }

      setRecentBills(mergedBills);
      setCustomersMap(mergedCredits);
      setVaultNotice(
        `Restored ${parsed.bills.length} bills and shop backup records without erasing existing data.`
      );
    } catch (err) {
      setBillError(
        err instanceof Error ? err.message : 'Unable to restore backup file.'
      );
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleStartNewBill = () => {
    lastSyncedBillFingerprintRef.current = null;
    setEditingBillNo(null);
    setBillNumber(getNextLocalSequentialBillNo(recentBills));
    setBillDateTime(getFormattedNow());
    setCustomerUid('');
    setCustomerName('');
    setCustomerPhone('');
    setPaymentStatus('PENDING');
    setPaidAmount(0);
    setPaymentVerified(false);
    setPaymentVerificationSource('none');
    setPaymentTransactionId('');
    setPaymentUtr('');
    setPaymentDate('');
    setPaymentGatewayOrderId('');
    setPaymentGatewayProvider('');
    setGatewayQrImageUrl(null);
    setGatewayQrId('');
    setManualUtrInput('');
    setManualPaidAmountInput('');
    setUpiVerifyError(null);
    setUpiVerifyNotice(null);
    setDiscountAmount('');
    setGstRateInput('0');
    setRedeemCreditsInput('');
    setBillNotes('');
    setSavedFeedback(null);
    setBillError(null);
    setDuplicateConflictBillNo(null);
    setBillItems([]);
  };

  const handleLoadIncomingItemToBill = (item: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    serviceName: string;
    notes: string;
  }) => {
    lastSyncedBillFingerprintRef.current = null;
    setEditingBillNo(null);
    setBillNumber(getNextLocalSequentialBillNo(recentBills));
    setBillDateTime(getFormattedNow());
    setCustomerUid(item.customerUid);
    setCustomerName(item.customerName);
    setCustomerPhone(item.customerPhone);
    setPaymentStatus('PENDING');
    setPaidAmount(0);
    setPaymentVerified(false);
    setPaymentVerificationSource('none');
    setPaymentTransactionId('');
    setPaymentUtr('');
    setPaymentDate('');
    setPaymentGatewayOrderId('');
    setPaymentGatewayProvider('');
    setGatewayQrImageUrl(null);
    setGatewayQrId('');
    setManualUtrInput('');
    setManualPaidAmountInput('');
    setUpiVerifyError(null);
    setUpiVerifyNotice(null);
    setBillNotes(item.notes);
    setBillItems([
      {
        id: `${Date.now()}`,
        name: item.serviceName,
        qty: 1,
        rate: '',
      },
    ]);
    setBillError(null);
    setSavedFeedback(null);
    setActiveBillSubTab('desk');
  };

  const activePaperSpec = useMemo(() => getPaperSizeSpec(paperSize), [paperSize]);
  const isThermalLayout = activePaperSpec.category === 'thermal';

  const billPrintPayload: BillPrintPayload = useMemo(
    () => ({
      billNumber: billNumber.trim() || 'AM-2901',
      billDateTime: billDateTime.trim() || getFormattedNow(),
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: normalizedCustomerPhone,
      paymentMode,
      paymentStatus,
      items: billItems.map((row) => ({
        name: row.name.trim() || 'Service',
        qty: row.qty,
        rate: row.rate,
      })),
      subtotal: billingMath.subtotal,
      hasPricedItem: billingMath.hasPricedItem,
      totalDiscountOnBill: billingMath.totalDiscountOnBill,
      netPayable: billingMath.netPayable,
      creditsEarned: billingMath.creditsEarned,
      notes: billNotes.trim(),
      upiId: STUDIO_UPI_ID,
      qrImageSrc: activeBillQrSrc,
      stampImageSrc: STUDIO_STAMP_IMAGE,
      logoImageSrc: STUDIO_LOGO_IMAGE,
      showQr: paymentMode.includes('UPI') && !(paymentStatus === 'PAID' && paymentVerified),
      paidAmount,
      paymentVerified,
      paymentTransactionId,
      paymentUtr,
      paymentDate,
    }),
    [
      activeBillQrSrc,
      billDateTime,
      billItems,
      billNotes,
      billNumber,
      billingMath,
      customerName,
      normalizedCustomerPhone,
      paidAmount,
      paymentDate,
      paymentMode,
      paymentStatus,
      paymentTransactionId,
      paymentUtr,
      paymentVerified,
    ]
  );

  const currentBillSyncFingerprint = useMemo(() => {
    const effectiveStatus: BillPaymentStatus =
      paymentMode.includes('UPI') && paymentStatus === 'PAID' && !paymentVerified
        ? 'PENDING'
        : normalizePaymentStatus(paymentStatus);
    const effectivePaidAmt =
      effectiveStatus === 'PAID'
        ? paidAmount > 0
          ? paidAmount
          : billingMath.netPayable
        : effectiveStatus === 'PARTIALLY PAID'
          ? paidAmount
          : 0;
    return JSON.stringify({
      n: customerName.trim() || 'Walk-in Customer',
      p: /^[6-9]\d{9}$/.test(normalizedCustomerPhone) ? normalizedCustomerPhone : '',
      m: paymentMode,
      s: effectiveStatus,
      pa: effectivePaidAmt,
      d: discountAmount.trim(),
      g: gstRateInput.trim(),
      r: redeemCreditsInput.trim(),
      nt: billNotes.trim(),
      i: billItems.map((x) => [x.name.trim(), x.qty, x.rate.trim()]),
    });
  }, [
    billItems,
    billNotes,
    billingMath.netPayable,
    customerName,
    discountAmount,
    gstRateInput,
    normalizedCustomerPhone,
    paidAmount,
    paymentMode,
    paymentStatus,
    paymentVerified,
    redeemCreditsInput,
  ]);

  // Automatically sync bill changes to Firebase Cloud after 2s idle (no manual Sync click needed)
  useEffect(() => {
    if (!isFirebaseShopOwner) return;
    if (isSavingBill || savingBillLockRef.current) return;
    if (billItems.length === 0 || !billingMath.hasPricedItem) return;
    if (billItems.some((item) => !item.name.trim())) return;
    const rawPhoneDigits = customerPhone.replace(/\D/g, '');
    if (rawPhoneDigits.length > 0 && !/^[6-9]\d{9}$/.test(normalizedCustomerPhone)) return;
    if (currentBillSyncFingerprint === lastSyncedBillFingerprintRef.current) return;

    const timer = window.setTimeout(() => {
      if (savingBillLockRef.current) return;
      void persistBill(false);
    }, 2000);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isFirebaseShopOwner,
    isSavingBill,
    billItems,
    billingMath.hasPricedItem,
    customerPhone,
    normalizedCustomerPhone,
    currentBillSyncFingerprint,
  ]);

  useEffect(() => {
    return () => {
      removeDynamicPrintPageStyle();
    };
  }, []);

  const handleDownloadPrintableBill = () => {
    if (!validateBeforeSave(false)) return;
    void (async () => {
      let effectiveBillNo = billPrintPayload.billNumber;
      if (
        isFirebaseShopOwner &&
        !savingBillLockRef.current &&
        currentBillSyncFingerprint !== lastSyncedBillFingerprintRef.current
      ) {
        const syncedBillNo = await persistBill(false);
        if (syncedBillNo) {
          effectiveBillNo = syncedBillNo;
        }
      }
      const payloadToExport: BillPrintPayload =
        effectiveBillNo !== billPrintPayload.billNumber
          ? { ...billPrintPayload, billNumber: effectiveBillNo }
          : billPrintPayload;
      const html = buildPrintableBillHtmlDocument(
        payloadToExport,
        paperSize,
        printOrientation
      );
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Invoice-${sanitizeBillDocId(effectiveBillNo || 'AM')}-${activePaperSpec.shortLabel}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    })();
  };

  const persistPdfReferenceIfSaved = async (
    meta: {
      pdfFileName: string;
      pdfPaperSize: string;
    },
    confirmedBillNo?: string | null
  ) => {
    if (!isFirebaseShopOwner) return;
    const targetBillNo = sanitizeBillDocId(confirmedBillNo || editingBillNo || billNumber);
    const isSavedInCloud =
      Boolean(confirmedBillNo) ||
      recentBills.some((b) => sanitizeBillDocId(b.billNo) === targetBillNo);
    if (!isSavedInCloud) return;
    try {
      await recordBillPdfReferenceInFirestore(targetBillNo, meta);
    } catch {
      // PDF download already succeeded; non-blocking reference update
    }
  };

  const handleDownloadDirectPdf = async () => {
    if (!validateBeforeSave(false)) return;
    setDownloadingDirectPdf(true);
    try {
      let syncedBillNo: string | null = null;
      if (
        isFirebaseShopOwner &&
        !savingBillLockRef.current &&
        currentBillSyncFingerprint !== lastSyncedBillFingerprintRef.current
      ) {
        syncedBillNo = await persistBill(false);
      }
      const payloadToExport: BillPrintPayload =
        syncedBillNo && syncedBillNo !== billPrintPayload.billNumber
          ? { ...billPrintPayload, billNumber: syncedBillNo }
          : billPrintPayload;
      const fileName = await downloadBillPdf(payloadToExport, paperSize, printOrientation);
      await persistPdfReferenceIfSaved(
        {
          pdfFileName: fileName,
          pdfPaperSize: `${activePaperSpec.shortLabel} ${printOrientation}`.slice(0, 24),
        },
        syncedBillNo
      );
    } catch {
      setBillError(
        'Could not build PDF right now. Try opening Print Bill to export or download HTML.'
      );
    } finally {
      setDownloadingDirectPdf(false);
    }
  };

  const handleOpenPrintModal = () => {
    if (!validateBeforeSave(false)) return;
    if (
      isFirebaseShopOwner &&
      !savingBillLockRef.current &&
      currentBillSyncFingerprint !== lastSyncedBillFingerprintRef.current
    ) {
      void persistBill(false);
    }
    setPrintBlockedNotice(false);
    setPrintModalOpen(true);
  };

  useEffect(() => {
    injectDynamicPrintPageStyle(paperSize, printOrientation);
  }, [paperSize, printOrientation]);

  useEffect(() => {
    return () => {
      removeDynamicPrintPageStyle();
    };
  }, []);

  const handlePrintBill = () => {
    if (!validateBeforeSave(false)) return;
    if (
      isFirebaseShopOwner &&
      !savingBillLockRef.current &&
      currentBillSyncFingerprint !== lastSyncedBillFingerprintRef.current
    ) {
      void persistBill(false);
    }
    setPrintBlockedNotice(false);
    injectDynamicPrintPageStyle(paperSize, printOrientation);

    let dialogTriggered = false;
    const onBeforePrint = () => {
      dialogTriggered = true;
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });

    try {
      window.print();
    } catch {
      dialogTriggered = false;
    }

    window.setTimeout(() => {
      window.removeEventListener('beforeprint', onBeforePrint);
      if (!dialogTriggered) {
        setPrintBlockedNotice(true);
      }
    }, 600);
  };

  const whatsAppBillHref = useMemo(() => {
    const cleanPhone = normalizedCustomerPhone || 'Not provided';
    const itemLines = billItems.map((row, idx) => {
      const rateNum = Number.parseFloat(row.rate);
      const lineTotal =
        !Number.isNaN(rateNum) && rateNum > 0
          ? `Rs. ${(row.qty * rateNum).toFixed(2)}`
          : 'As Quoted';
      return `${idx + 1}. ${row.name} (Qty: ${row.qty}) - ${lineTotal}`;
    });
    const totalLine = billingMath.hasPricedItem
      ? `Net Payable: Rs. ${billingMath.netPayable.toFixed(2)}`
      : 'Total: Quote Requested';

    const message = [
      `INVOICE: ${billNumber} (${billDateTime})`,
      `AM Designs & Online Service Centre`,
      `Customer: ${customerName.trim() || 'Walk-in Customer'}`,
      `Mobile: ${cleanPhone}`,
      `Payment: ${paymentMode} (${paymentStatus})`,
      '',
      'Services:',
      ...itemLines,
      '',
      totalLine,
      billNotes.trim() ? `Ref: ${billNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return getWhatsAppUrl(message);
  }, [
    billDateTime,
    billItems,
    billNotes,
    billNumber,
    billingMath,
    customerName,
    normalizedCustomerPhone,
    paymentMode,
    paymentStatus,
  ]);

  const savedCustomersList = useMemo(
    () =>
      (Object.values(customersMap) as CustomerCreditRecord[]).sort((a, b) =>
        b.lastBillNo.localeCompare(a.lastBillNo)
      ),
    [customersMap]
  );

  const filteredSavedBills = useMemo(() => {
    const q = billHistorySearch.trim().toLowerCase();
    if (!q) return recentBills;
    return recentBills.filter((bill) =>
      `${bill.billNo} ${bill.customerName} ${bill.customerPhone} ${bill.paymentMode} ${bill.paymentStatus} ${bill.date}`
        .toLowerCase()
        .includes(q)
    );
  }, [billHistorySearch, recentBills]);

  const combinedShopEnquiries = useMemo(() => {
    type UnifiedShopItem = {
      kind: 'enquiry' | 'request';
      id: string;
      customerUid: string;
      customerName: string;
      customerPhone: string;
      village: string;
      serviceCategory: string;
      serviceName: string;
      notes: string;
      sourceLabel: string;
      loginBadge: string;
      status: ServiceRequestStatus;
      createdAt: string;
      createdAtMillis: number;
    };

    const enquiryItems: UnifiedShopItem[] = serviceEnquiries.map((e) => ({
      kind: 'enquiry',
      id: e.id,
      customerUid: e.customerUid,
      customerName: e.customerName,
      customerPhone: e.customerPhone,
      village: e.village,
      serviceCategory: e.serviceCategory,
      serviceName: e.serviceName,
      notes: e.notes,
      sourceLabel: e.source,
      loginBadge:
        e.loginType === 'mobile'
          ? 'Mobile Login'
          : e.loginType === 'google'
            ? 'Registered Account'
            : 'Direct Visitor',
      status: e.status,
      createdAt: e.createdAt,
      createdAtMillis: e.createdAtMillis ?? 0,
    }));

    const requestItems: UnifiedShopItem[] = customerRequests.map((r) => ({
      kind: 'request',
      id: r.id,
      customerUid: r.customerUid,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      village: '',
      serviceCategory: '',
      serviceName: r.serviceName,
      notes: r.notes,
      sourceLabel: 'Customer Portal',
      loginBadge: 'Registered Account',
      status: r.status,
      createdAt: r.createdAt,
      createdAtMillis: r.createdAtMillis ?? 0,
    }));

    return [...enquiryItems, ...requestItems].sort(
      (a, b) => b.createdAtMillis - a.createdAtMillis
    );
  }, [serviceEnquiries, customerRequests]);

  if (!isAdmin) return null;

  const isUpiPaymentMode = paymentMode.includes('UPI');
  const isCashPaymentMode = paymentMode === 'Cash at Counter';
  const showBillUpiQr = isUpiPaymentMode && !(paymentStatus === 'PAID' && paymentVerified);

  return (
    <section
      id="billing"
      ref={billSectionRef}
      className="relative flex flex-col overflow-hidden border-b border-indigo-200/70 bg-gradient-to-b from-blue-50/50 via-[#F7F8FF] to-violet-50/40 py-2 lg:h-[calc(100dvh-106px)] lg:min-h-[580px] lg:overflow-hidden print:block print:h-auto print:min-h-0 print:overflow-visible print:border-none print:bg-white print:py-0"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-gradient-to-br from-blue-400/20 via-cyan-300/15 to-violet-400/15 blur-3xl print:hidden"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-16 -right-24 h-72 w-72 rounded-full bg-gradient-to-tr from-pink-400/15 via-violet-300/15 to-orange-300/10 blur-3xl print:hidden"
      />

      <div className="relative mx-auto flex w-full max-w-[1440px] flex-1 min-h-0 flex-col px-3 sm:px-5 lg:px-6 print:block print:max-w-none print:px-0">
        {/* Compact Single-Screen Admin Bill Header & Sub-Tab Switcher */}
        <div className="shrink-0 space-y-1.5 print:hidden">
          <div className="glass-apple flex flex-col justify-between gap-2 rounded-2xl border border-indigo-200/80 px-3 py-1.5 shadow-2xs xl:flex-row xl:items-center">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 text-white shadow-xs">
                  <ReceiptText className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <h2 className="font-display text-sm font-extrabold tracking-tight text-slate-950 leading-tight">
                    Service Billing Counter
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Total:{' '}
                    <strong className="font-extrabold tabular-nums text-violet-700">
                      ₹<AnimatedCounter value={Math.round(billingMath.netPayable)} formatIndian />
                    </strong>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>
                      {adminManagedServices.filter((s) => s.enabled).length} Services
                    </span>
                  </p>
                </div>
              </div>

              {isFirebaseShopOwner ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100/90 px-2 py-1 text-[11px] font-bold text-emerald-900">
                  <Cloud className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                  Cloud Sync Active
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowOwnerCloudPanel((prev) => !prev)}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition-colors hover:bg-amber-600 whitespace-nowrap"
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>{showOwnerCloudPanel ? 'Hide Cloud Sign-In' : 'Connect Owner Cloud'}</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Billing console views"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-indigo-100 bg-white/85 p-1"
              >
                {[
                  { id: 'desk' as const, label: 'Bill Desk', count: null },
                  { id: 'history' as const, label: 'Saved Bills', count: recentBills.length },
                  { id: 'credits' as const, label: 'Credits', count: savedCustomersList.length },
                  {
                    id: 'enquiries' as const,
                    label: 'Enquiries',
                    count: combinedShopEnquiries.length,
                  },
                ].map((tab) => {
                  const selected = activeBillSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveBillSubTab(tab.id)}
                      className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors whitespace-nowrap ${
                        selected
                          ? 'bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-600 text-white shadow-xs'
                          : 'text-slate-600 hover:bg-indigo-50 hover:text-slate-950'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count !== null && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${
                            selected
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleDownloadFullBackup()}
                  title="Download full shop backup (.json)"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/60 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                  <span className="hidden sm:inline">Backup</span>
                </button>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={(e) => void handleRestoreBackupFile(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={restoringBackup}
                  onClick={() => backupFileInputRef.current?.click()}
                  title="Restore shop backup (.json)"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50/60 disabled:opacity-60 whitespace-nowrap"
                >
                  <Upload className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  <span className="hidden sm:inline">
                    {restoringBackup ? 'Restoring...' : 'Restore'}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {!isFirebaseShopOwner && showOwnerCloudPanel && (
            <div className="rounded-2xl border border-indigo-200 bg-white/95 p-3.5 text-xs shadow-sm space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-950">
                    Connect Shop Owner Firebase Account ({SHOP_OWNER_EMAIL})
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    Sign in once with Google or Shop Owner Email &amp; Password to save all bills permanently to Firestore without losing your current bill.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => void handleOwnerCloudGoogleConnect()}
                  className="inline-flex min-h-[36px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 shadow-2xs transition-colors hover:border-indigo-400 hover:bg-indigo-50/40 disabled:opacity-60 whitespace-nowrap"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z" />
                    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z" />
                  </svg>
                  <span>{signingIn ? 'Connecting...' : 'Sign in with Google'}</span>
                </button>
              </div>

              <form
                onSubmit={(e) => void handleOwnerCloudEmailSubmit(e)}
                className="grid grid-cols-1 gap-2 sm:grid-cols-12"
              >
                <input
                  type="email"
                  value={ownerCloudEmail}
                  onChange={(e) => setOwnerCloudEmail(e.target.value)}
                  placeholder={SHOP_OWNER_EMAIL}
                  aria-label="Shop Owner Firebase Email"
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-indigo-700 focus:outline-none sm:col-span-5"
                />
                <div className="relative sm:col-span-4">
                  <input
                    type={showOwnerCloudPassword ? 'text' : 'password'}
                    value={ownerCloudPassword}
                    onChange={(e) => setOwnerCloudPassword(e.target.value)}
                    placeholder="Firebase owner password"
                    aria-label="Shop Owner Firebase Password"
                    className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white py-1.5 pr-9 pl-3 text-xs text-slate-900 focus:border-indigo-700 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOwnerCloudPassword((prev) => !prev)}
                    aria-label={showOwnerCloudPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-500 hover:text-slate-800"
                  >
                    {showOwnerCloudPassword ? (
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={signingIn}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 sm:col-span-3"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{signingIn ? 'Signing In...' : 'Email Sign-In'}</span>
                </button>
              </form>

              {isUnverifiedFirebaseOwner && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] text-amber-950">
                  <span>
                    Email verification is pending for <strong>{SHOP_OWNER_EMAIL}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await sendShopOwnerVerificationEmail();
                      setOwnerCloudStatusMsg(res.message);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-bold text-amber-950 hover:bg-amber-100"
                  >
                    <MailCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Send Verification Email</span>
                  </button>
                </div>
              )}

              {(ownerCloudStatusMsg || authError) && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-950">
                  {ownerCloudStatusMsg || authError}
                </p>
              )}
            </div>
          )}

          {vaultNotice && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3 py-2 text-xs font-medium text-emerald-900">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
                <span>{vaultNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setVaultNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {/* Two-Column Zero-Scroll Single-Screen POS Bill Desk */}
        <div
          className={
            activeBillSubTab === 'desk'
              ? 'mt-2 grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-12 lg:overflow-hidden print:mt-0 print:block'
              : 'hidden print:block'
          }
        >
          {/* LEFT COLUMN: Compact Zero-Scroll Billing Entry + Pinned Save/Payment Bar */}
          <div className="glass-apple relative flex flex-col overflow-hidden rounded-2xl p-3 pt-4 shadow-[0_14px_34px_-18px_rgba(79,70,229,0.22)] lg:col-span-6 lg:h-full print:hidden">
            <div
              className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500"
              aria-hidden="true"
            />

            {/* Top Compact Counter Header + Inline Customer Credit Chip */}
            <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h3 className="font-display text-sm font-extrabold text-slate-950 whitespace-nowrap">
                  {editingBillNo ? `Editing ${editingBillNo}` : 'New Bill Entry'}
                </h3>
                {matchedCustomer ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold tabular-nums text-emerald-800 whitespace-nowrap">
                    <Award className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                    <span>
                      {matchedCustomer.pointsBalance} pts · {matchedCustomer.totalBillsCount} bills
                    </span>
                  </span>
                ) : null}
                {registeredCustomers.length > 0 && (
                  <select
                    id="registered-customer-select"
                    aria-label="Link Registered Customer"
                    value={customerUid}
                    onChange={(e) => {
                      const nextUid = e.target.value;
                      setCustomerUid(nextUid);
                      const found = registeredCustomers.find((c) => c.uid === nextUid);
                      if (found) {
                        setCustomerName(found.name);
                        setCustomerPhone(found.phone);
                      }
                    }}
                    className="h-7 max-w-[175px] rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-700 focus:border-blue-700 focus:outline-none"
                  >
                    <option value="">Walk-in / Link Customer</option>
                    {registeredCustomers.map((c) => (
                      <option key={c.uid} value={c.uid}>
                        {c.name} · {c.phone}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {editingBillNo && (
                  <button
                    type="button"
                    onClick={handleStartNewBill}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Exit Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartNewBill}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700 shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-50/60 whitespace-nowrap"
                >
                  <FilePlus2 className="h-3 w-3 text-blue-600" aria-hidden="true" />
                  <span>New Bill</span>
                </button>
              </div>
            </div>

            {/* Compact Error / Saved Banner (when active) */}
            {billError && (
              <div
                role="alert"
                className="shrink-0 mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-800"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{billError}</span>
                </div>
                {duplicateConflictBillNo && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBillNo(null);
                        setBillNumber(getNextLocalSequentialBillNo(recentBills));
                        setBillError(null);
                        setDuplicateConflictBillNo(null);
                      }}
                      className="rounded bg-slate-900 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-slate-800 whitespace-nowrap"
                    >
                      Use Next No
                    </button>
                    {recentBills.some((b) => b.billNo === duplicateConflictBillNo) && (
                      <button
                        type="button"
                        onClick={() => {
                          const found = recentBills.find(
                            (b) => b.billNo === duplicateConflictBillNo
                          );
                          if (found) handleLoadBillForEdit(found);
                        }}
                        className="rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] font-bold text-red-900 whitespace-nowrap"
                      >
                        Edit {duplicateConflictBillNo}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {savedFeedback && (
              <div
                role="status"
                className="shrink-0 mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-950"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span className="truncate">
                    Bill {savedFeedback.billNo}{' '}
                    {savedFeedback.wasUpdated ? 'Updated' : 'Saved Permanently in Firestore'}
                    {savedFeedback.updatedPoints !== null &&
                      ` · ${savedFeedback.updatedPoints} pts`}
                  </span>
                </div>
                {savedFeedback.smsBody && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={`sms:+91${savedFeedback.phone}?body=${encodeURIComponent(
                        savedFeedback.smsBody
                      )}`}
                      className="inline-flex items-center gap-1 rounded bg-blue-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-blue-800 whitespace-nowrap"
                    >
                      <MessageSquare className="h-3 w-3" aria-hidden="true" />
                      <span>Send SMS</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopySms(savedFeedback.smsBody!)}
                      className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-0.5 text-[10px] font-bold text-emerald-900 whitespace-nowrap"
                    >
                      {copiedSms ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" aria-hidden="true" />
                          <span>Copy SMS</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Compact 2x3 Bill Metadata, Customer & Payment Grid */}
            <div className="shrink-0 mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="bill-number-input"
                    className="text-[11px] font-semibold text-slate-700"
                  >
                    Bill No
                  </label>
                  <span className="text-[9px] font-bold text-indigo-700">
                    {editingBillNo ? 'Locked' : 'Auto'}
                  </span>
                </div>
                <input
                  id="bill-number-input"
                  type="text"
                  value={billNumber}
                  readOnly
                  title="Sequential bill number assigned automatically from Firebase counter"
                  className="mt-0.5 block h-8 w-full cursor-default rounded-lg border border-indigo-200 bg-indigo-50/50 px-2.5 font-mono text-xs font-bold tabular-nums text-indigo-950 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-date-input"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Date &amp; Time
                </label>
                <input
                  id="bill-date-input"
                  type="text"
                  value={billDateTime}
                  onChange={(e) => setBillDateTime(e.target.value)}
                  className="mt-0.5 block h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-customer-phone"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Mobile (10-digit)
                </label>
                <input
                  id="bill-customer-phone"
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="9876543210"
                  className="mt-0.5 block h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-customer-name"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Customer Name
                </label>
                <input
                  id="bill-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g., Karthik S"
                  className="mt-0.5 block h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-payment-mode"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Payment Mode
                </label>
                <select
                  id="bill-payment-mode"
                  value={paymentMode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    setPaymentMode(nextMode);
                    setUpiVerifyError(null);
                    setUpiVerifyNotice(null);
                    if (nextMode.includes('UPI') && paymentStatus === 'PAID' && !paymentVerified) {
                      setPaymentStatus('PENDING');
                    }
                  }}
                  className="mt-0.5 block h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {PAYMENT_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="bill-payment-status"
                  className="block text-[11px] font-semibold text-slate-700"
                >
                  Payment Status
                </label>
                <select
                  id="bill-payment-status"
                  value={paymentStatus}
                  onChange={(e) => {
                    const next = normalizePaymentStatus(e.target.value);
                    if (next === 'PAID' && paymentMode.includes('UPI') && !paymentVerified) {
                      setUpiVerifyError(
                        'UPI bills remain PENDING until verified via Razorpay webhook or Admin UTR below.'
                      );
                      setPaymentStatus('PENDING');
                      return;
                    }
                    setUpiVerifyError(null);
                    setPaymentStatus(next);
                    if (next === 'PAID' && paymentMode === 'Cash at Counter') {
                      const nowLabel = getFormattedNow();
                      setPaidAmount(Math.round(billingMath.netPayable * 100) / 100);
                      setPaymentVerified(true);
                      setPaymentVerificationSource('admin_manual');
                      setPaymentUtr('CASH-COUNTER');
                      setPaymentTransactionId(`CASH-${sanitizeBillDocId(billNumber || 'BILL')}`);
                      setPaymentDate(nowLabel);
                    } else if (next === 'PENDING' || next === 'CANCELLED') {
                      setPaymentVerified(false);
                      setPaidAmount(0);
                    }
                  }}
                  className="mt-0.5 block h-8 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs font-bold text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  {BILL_PAYMENT_STATUSES.map((status) => (
                    <option
                      key={status}
                      value={status}
                      disabled={
                        status === 'PAID' && paymentMode.includes('UPI') && !paymentVerified
                      }
                    >
                      {status === 'PAID' && paymentMode.includes('UPI') && !paymentVerified
                        ? 'PAID (Verify UPI)'
                        : status}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Compact Searchable Service Combobox */}
            <div ref={servicePickerRef} className="shrink-0 relative mt-2 border-t border-slate-200 pt-2">
              <div className="flex gap-1.5">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="add-service-combobox"
                    type="text"
                    role="combobox"
                    aria-label="Select or type customer service"
                    aria-expanded={servicePickerOpen}
                    aria-autocomplete="list"
                    aria-controls="billing-service-listbox"
                    value={serviceSearchQuery}
                    onFocus={() => {
                      setServicePickerOpen(true);
                      setServicePickerIndex(0);
                    }}
                    onClick={() => setServicePickerOpen(true)}
                    onChange={(e) => {
                      setServiceSearchQuery(e.target.value);
                      setServicePickerOpen(true);
                      setServicePickerIndex(0);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setServicePickerOpen(true);
                        setServicePickerIndex((prev) =>
                          filteredServiceOptions.length > 0
                            ? Math.min(prev + 1, filteredServiceOptions.length - 1)
                            : 0
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setServicePickerIndex((prev) => Math.max(prev - 1, 0));
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        if (
                          servicePickerOpen &&
                          filteredServiceOptions[servicePickerIndex] &&
                          serviceSearchQuery.trim().length > 0
                        ) {
                          handleAddService(
                            filteredServiceOptions[servicePickerIndex].name,
                            filteredServiceOptions[servicePickerIndex].price
                          );
                          setServiceSearchQuery('');
                          setServicePickerOpen(false);
                        } else if (serviceSearchQuery.trim()) {
                          handleAddService(serviceSearchQuery.trim());
                          setServiceSearchQuery('');
                          setServicePickerOpen(false);
                        }
                      } else if (e.key === 'Escape') {
                        setServicePickerOpen(false);
                      }
                    }}
                    placeholder="Add service (PAN, Aadhaar, Patta, Xerox, EB...)"
                    className="block h-8 w-full rounded-lg border border-slate-300 bg-white py-1 pr-12 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                  <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
                    {serviceSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setServicePickerOpen(true);
                        }}
                        aria-label="Clear service search"
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setServicePickerOpen((prev) => !prev)}
                      aria-label="Toggle service list"
                      className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          servicePickerOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = serviceSearchQuery.trim();
                    if (trimmed) {
                      handleAddService(trimmed);
                      setServiceSearchQuery('');
                      setServicePickerOpen(false);
                    } else {
                      setServicePickerOpen(true);
                    }
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              {servicePickerOpen && (
                <div
                  id="billing-service-listbox"
                  role="listbox"
                  className="absolute right-0 left-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-xl border border-indigo-200 bg-white shadow-xl ring-1 ring-slate-900/5"
                >
                  {serviceSearchQuery.trim() &&
                    !filteredServiceOptions.some(
                      (opt) =>
                        opt.name.toLowerCase() === serviceSearchQuery.trim().toLowerCase()
                    ) && (
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleAddService(serviceSearchQuery.trim());
                          setServiceSearchQuery('');
                          setServicePickerOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 border-b border-indigo-100 bg-blue-50/70 px-3 py-2 text-left text-xs font-semibold text-blue-900 hover:bg-blue-100/80"
                      >
                        <span className="truncate">
                          Add custom service: &ldquo;{serviceSearchQuery.trim()}&rdquo;
                        </span>
                        <Plus className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" />
                      </button>
                    )}

                  {filteredServiceOptions.length === 0 ? (
                    <p className="px-3 py-2.5 text-xs text-slate-500">
                      No matching preset service. Press Enter to add directly.
                    </p>
                  ) : (
                    filteredServiceOptions.map((option, idx) => {
                      const showGroupHeader =
                        idx === 0 || filteredServiceOptions[idx - 1].group !== option.group;
                      const isHighlighted = idx === servicePickerIndex;
                      return (
                        <div key={`${option.group}-${option.name}`}>
                          {showGroupHeader && (
                            <div className="sticky top-0 border-y border-slate-100 bg-slate-50/95 px-3 py-1 text-[10px] font-bold text-slate-600">
                              {option.group}
                            </div>
                          )}
                          <button
                            type="button"
                            role="option"
                            aria-selected={isHighlighted}
                            onMouseEnter={() => setServicePickerIndex(idx)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleAddService(option.name, option.price);
                              setServiceSearchQuery('');
                              setServicePickerOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition-colors ${
                              isHighlighted
                                ? 'bg-indigo-50 font-semibold text-indigo-950'
                                : 'text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            <span className="truncate">{option.name}</span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {typeof option.price === 'number' && option.price > 0 && (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-emerald-800">
                                  ₹{option.price}
                                </span>
                              )}
                              <Plus
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isHighlighted ? 'text-indigo-600' : 'text-slate-400'
                                }`}
                                aria-hidden="true"
                              />
                            </span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Flexible Line Items List (Zero scroll for 1–4 items, smooth internal scroll only when >4 items) */}
            <div className="mt-2 flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
              {billItems.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500">
                  No services added yet. Search or type a service above.
                </p>
              ) : (
                billItems.map((row) => {
                  const isRowOpen = activeRowPickerId === row.id;
                  const rowQuery = row.name.trim().toLowerCase();
                  const rowSuggestions = isRowOpen
                    ? flattenedBillableServices
                        .filter((opt) =>
                          rowQuery
                            ? `${opt.name} ${opt.group}`.toLowerCase().includes(rowQuery)
                            : true
                        )
                        .slice(0, 10)
                    : [];

                  return (
                    <div
                      key={row.id}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/90 px-2 py-1.5"
                    >
                      <div data-row-service-picker="true" className="relative min-w-0 flex-1">
                        <input
                          type="text"
                          value={row.name}
                          onFocus={() => setActiveRowPickerId(row.id)}
                          onClick={() => setActiveRowPickerId(row.id)}
                          onChange={(e) => {
                            handleUpdateItemName(row.id, e.target.value);
                            setActiveRowPickerId(row.id);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape' || e.key === 'Enter') {
                              setActiveRowPickerId(null);
                            }
                          }}
                          placeholder="Service name..."
                          aria-label="Edit service name"
                          className="h-7 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                        {isRowOpen && rowSuggestions.length > 0 && (
                          <div className="absolute right-0 left-0 z-30 mt-1 max-h-40 overflow-y-auto rounded-lg border border-indigo-200 bg-white shadow-lg ring-1 ring-slate-900/5">
                            {rowSuggestions.map((opt) => (
                              <button
                                key={`${row.id}-${opt.group}-${opt.name}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleUpdateItemName(row.id, opt.name);
                                  if (typeof opt.price === 'number' && opt.price > 0) {
                                    handleUpdateRate(row.id, String(opt.price));
                                  }
                                  setActiveRowPickerId(null);
                                }}
                                className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs text-slate-800 hover:bg-indigo-50"
                              >
                                <span className="truncate font-medium">{opt.name}</span>
                                <span className="flex shrink-0 items-center gap-1">
                                  {typeof opt.price === 'number' && opt.price > 0 && (
                                    <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-bold tabular-nums text-emerald-800">
                                      ₹{opt.price}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400">{opt.group}</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <input
                        type="number"
                        min={1}
                        value={row.qty}
                        onChange={(e) => handleUpdateQty(row.id, e.target.value)}
                        aria-label={`Quantity for ${row.name}`}
                        className="h-7 w-13 rounded-md border border-slate-300 bg-white px-1.5 text-center text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.rate}
                        onChange={(e) => handleUpdateRate(row.id, e.target.value)}
                        placeholder="₹ Rate"
                        aria-label={`Rate in Rupees for ${row.name}`}
                        className="h-7 w-20 rounded-md border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(row.id)}
                        aria-label={`Remove ${row.name}`}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Pinned Compact Bottom Controls: Discount/GST/Credits/Notes + Payment Verification + Save */}
            <div className="shrink-0 mt-2 space-y-2 border-t border-slate-200 pt-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <label htmlFor="bill-discount" className="block text-[10px] font-semibold text-slate-600">
                    Discount (₹)
                  </label>
                  <input
                    id="bill-discount"
                    type="text"
                    inputMode="decimal"
                    value={discountAmount}
                    onChange={(e) => {
                      if (e.target.value === '' || /^\d*(\.\d{0,2})?$/.test(e.target.value)) {
                        setDiscountAmount(e.target.value);
                      }
                    }}
                    placeholder="0"
                    className="mt-0.5 block h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="bill-gst-rate" className="block text-[10px] font-semibold text-slate-600">
                    GST (%)
                  </label>
                  <input
                    id="bill-gst-rate"
                    type="text"
                    inputMode="decimal"
                    value={gstRateInput}
                    onChange={(e) => {
                      if (
                        e.target.value === '' ||
                        /^\d{0,2}(\.\d{0,2})?$/.test(e.target.value) ||
                        e.target.value === '100'
                      ) {
                        setGstRateInput(e.target.value);
                      }
                    }}
                    placeholder="0"
                    className="mt-0.5 block h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="bill-redeem-credits" className="block text-[10px] font-semibold text-slate-600">
                    Credits ({billingMath.availableCredits}p)
                  </label>
                  <input
                    id="bill-redeem-credits"
                    type="number"
                    min={0}
                    max={billingMath.availableCredits}
                    value={redeemCreditsInput}
                    onChange={(e) => setRedeemCreditsInput(e.target.value)}
                    placeholder="0"
                    disabled={billingMath.availableCredits === 0}
                    className="mt-0.5 block h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="bill-notes" className="block text-[10px] font-semibold text-slate-600">
                    Ref / Remarks
                  </label>
                  <input
                    id="bill-notes"
                    type="text"
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    placeholder="App ID / Consumer No"
                    className="mt-0.5 block h-7 w-full rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              {/* Contextual Payment Verification / Confirmation Panel (UPI QR hidden for Cash & other non-UPI modes) */}
              {paymentStatus === 'PAID' && paymentVerified ? null : isCashPaymentMode ? (
                /* Cash at Counter: Instant Cash PAID Confirmation (No UPI QR shown) */
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-emerald-950">
                      Cash Payment · Status: {paymentStatus}
                    </p>
                    <p className="text-[10px] text-emerald-800">
                      UPI QR hidden for Cash. Confirm cash receipt to immediately mark PAID.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSavingBill || paymentStatus === 'CANCELLED'}
                    onClick={() => void handleConfirmCashPayment()}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Confirm Cash → Mark PAID</span>
                  </button>
                </div>
              ) : isUpiPaymentMode ? (
                /* UPI Mode: Show UPI QR + Gateway Webhook / Admin UTR Verification */
                <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={activeBillQrSrc}
                        alt="UPI QR code for Abimanyu M"
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 shrink-0 rounded-md border border-blue-200 bg-white object-contain p-0.5"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[11px] font-bold text-slate-900 truncate">
                            {STUDIO_UPI_ID}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyNumber(STUDIO_UPI_ID)}
                            className="inline-flex items-center gap-0.5 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                          >
                            {copiedPhone === STUDIO_UPI_ID ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                        <p className="text-[10px] text-blue-900">
                          {upiGatewayConfig?.gatewayConfigured
                            ? 'Razorpay Gateway active · Auto-marks PAID on webhook'
                            : 'Stays PENDING until verified via gateway or Admin UTR'}
                        </p>
                      </div>
                    </div>

                    {isAdmin && upiGatewayConfig?.gatewayConfigured && paymentStatus !== 'CANCELLED' && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={creatingGatewayQr || billingMath.netPayable <= 0}
                          onClick={() => void handleCreateGatewayUpiQr()}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-indigo-700 px-2 text-[10px] font-bold text-white hover:bg-indigo-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <QrCode className="h-3 w-3" aria-hidden="true" />
                          <span>{creatingGatewayQr ? 'Generating...' : 'Razorpay QR'}</span>
                        </button>
                        {editingBillNo && (
                          <button
                            type="button"
                            disabled={checkingGatewayStatus}
                            onClick={() => void handleCheckGatewayPaymentStatus(false)}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-indigo-300 bg-white px-2 text-[10px] font-bold text-indigo-800 hover:bg-indigo-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>{checkingGatewayStatus ? '...' : 'Verify'}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {isAdmin && paymentStatus !== 'CANCELLED' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        id="admin-manual-utr"
                        type="text"
                        aria-label="Verified UPI UTR or Reference Number"
                        value={manualUtrInput}
                        onChange={(e) => setManualUtrInput(e.target.value)}
                        placeholder="Enter verified UPI UTR / Ref No"
                        className="h-7 min-w-[140px] flex-1 rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                      />
                      <input
                        id="admin-manual-amount"
                        type="number"
                        min={1}
                        step="0.01"
                        aria-label="Paid Amount in Rupees"
                        value={manualPaidAmountInput}
                        onChange={(e) => setManualPaidAmountInput(e.target.value)}
                        placeholder={
                          billingMath.netPayable > 0
                            ? `₹${Math.max(0, billingMath.netPayable - paidAmount).toFixed(0)}`
                            : '₹ Amt'
                        }
                        className="h-7 w-20 rounded-md border border-slate-300 bg-white px-2 text-[11px] tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={confirmingManualPayment || billingMath.netPayable <= 0}
                        onClick={() => void handleAdminManualVerifyPayment()}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>{confirmingManualPayment ? 'Verifying...' : 'Confirm UPI Paid'}</span>
                      </button>
                    </div>
                  )}

                  {upiVerifyError && (
                    <p role="alert" className="text-[10px] font-semibold text-rose-700">
                      {upiVerifyError}
                    </p>
                  )}
                  {upiVerifyNotice && (
                    <p role="status" className="text-[10px] font-semibold text-emerald-800">
                      {upiVerifyNotice}
                    </p>
                  )}
                </div>
              ) : (
                /* Bank Transfer or Credit / Pay Later: NO UPI QR shown */
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] font-bold text-slate-800">
                      {paymentMode} · Status: {paymentStatus} (UPI QR hidden)
                    </p>
                    {isAdmin && paymentMode.includes('Bank Transfer') && paymentStatus !== 'CANCELLED' && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          aria-label="Bank Reference or UTR Number"
                          value={manualUtrInput}
                          onChange={(e) => setManualUtrInput(e.target.value)}
                          placeholder="Bank Ref / UTR"
                          className="h-7 w-36 rounded-md border border-slate-300 bg-white px-2 font-mono text-[11px] text-slate-900 focus:border-emerald-600 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={confirmingManualPayment || billingMath.netPayable <= 0}
                          onClick={() => void handleAdminManualVerifyPayment()}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Confirm Paid</span>
                        </button>
                      </div>
                    )}
                  </div>
                  {upiVerifyError && (
                    <p role="alert" className="text-[10px] font-semibold text-rose-700">
                      {upiVerifyError}
                    </p>
                  )}
                </div>
              )}

              {/* Always-Visible Primary Save Controls */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  disabled={isSavingBill}
                  onClick={() => void persistBill(false)}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {isSavingBill
                      ? 'Saving...'
                      : editingBillNo
                        ? 'Save Edited Bill'
                        : 'Save Bill'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isSavingBill}
                  onClick={() => void persistBill(true)}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 disabled:opacity-60 whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isSavingBill ? 'Saving...' : 'Save & Send SMS'}</span>
                </button>

                <label
                  title="Auto-open SMS app after Save & Send SMS"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 h-9 text-[10px] font-semibold text-slate-600 whitespace-nowrap"
                >
                  <input
                    type="checkbox"
                    checked={autoTriggerSms}
                    onChange={(e) => setAutoTriggerSms(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>Auto SMS</span>
                </label>

                <a
                  ref={smsAnchorRef}
                  href={smsHref ?? '#'}
                  className="hidden"
                  aria-hidden="true"
                >
                  Send SMS
                </a>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Paper Selector + Live Invoice Preview + Always-Visible Print/PDF/Share Bar */}
          <div className="flex flex-col lg:col-span-6 lg:h-full lg:overflow-hidden print:block print:w-full print:h-auto print:overflow-visible">
            {/* Slim Paper Size Bar */}
            <div className="shrink-0 glass-apple flex flex-wrap items-center justify-between gap-1.5 rounded-2xl px-2.5 py-1.5 shadow-2xs print:hidden">
              <div
                role="group"
                aria-label="All PDF and print paper sizes"
                className="flex flex-wrap items-center gap-1"
              >
                {BILL_PAPER_SIZES.map((size) => {
                  const active = paperSize === size.id;
                  return (
                    <button
                      key={size.id}
                      type="button"
                      title={`${size.label} (${size.dimensionsLabel})`}
                      onClick={() => setPaperSize(size.id)}
                      className={`h-7 rounded-lg border px-2 text-[11px] font-bold transition-all whitespace-nowrap ${
                        active
                          ? size.category === 'thermal'
                            ? 'border-emerald-600 bg-gradient-to-r from-emerald-600 to-teal-500 text-white shadow-xs'
                            : 'border-blue-600 bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 text-white shadow-xs'
                          : 'border-slate-200 bg-white/85 text-slate-700 hover:border-blue-300 hover:bg-blue-50/60'
                      }`}
                    >
                      {size.shortLabel}
                    </button>
                  );
                })}
              </div>

              {activePaperSpec.supportsLandscape && (
                <div
                  role="group"
                  aria-label="Paper orientation"
                  className="inline-flex rounded-lg border border-slate-200 bg-white/80 p-0.5 shrink-0"
                >
                  {(['portrait', 'landscape'] as const).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setPrintOrientation(dir)}
                      className={`h-6 rounded-md px-2 text-[10px] font-bold capitalize transition-colors whitespace-nowrap ${
                        printOrientation === dir
                          ? 'bg-slate-900 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {dir}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Viewport-Fitted Live Invoice Preview */}
            <div className="mt-2 flex-1 min-h-0 overflow-y-auto pr-0.5 print:mt-0 print:pr-0 print:overflow-visible">
              <div
                id="printable-bill-sheet"
                className={`mx-auto w-full overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm print:overflow-visible print:rounded-none print:shadow-none ${
                  paperSize === 'thermal-58'
                    ? 'thermal-receipt-58 max-w-[260px]'
                    : paperSize === 'thermal-80'
                      ? 'thermal-receipt thermal-receipt-80 max-w-sm'
                      : paperSize === 'a6' && printOrientation === 'portrait'
                        ? 'max-w-sm'
                        : paperSize === 'a6' && printOrientation === 'landscape'
                          ? 'max-w-md'
                          : paperSize === 'a5' && printOrientation === 'portrait'
                            ? 'max-w-md'
                            : ''
                }`}
              >
                {/* Top Studio Accent Strip */}
                <div
                  className="h-1.5 w-full bg-gradient-to-r from-blue-700 via-indigo-600 to-amber-500"
                  aria-hidden="true"
                />

                {isThermalLayout ? (
                  /* Compact Thermal Slip Layout */
                  <div className="bill-thermal-body p-3.5 text-slate-900">
                    <div className="border-b border-dashed border-slate-400 pb-2 text-center">
                      <img
                        src={STUDIO_LOGO_IMAGE}
                        alt="AM Designs & Online Service Centre Logo"
                        referrerPolicy="no-referrer"
                        className="bill-logo-img mx-auto mb-1 h-11 w-11 object-contain bg-transparent"
                      />
                      <h3 className="bill-shop-title font-display text-sm font-bold tracking-tight text-slate-950">
                        {BUSINESS_INFO.name}
                      </h3>
                      <p className="bill-meta-text mt-0.5 text-[10px] text-slate-600">{BUSINESS_INFO.location}</p>
                      <p className="bill-meta-text mt-0.5 text-[10px] font-semibold tabular-nums text-slate-800">
                        Ph: {BUSINESS_INFO.phones[0].display} / {BUSINESS_INFO.phones[1].display}
                      </p>
                    </div>

                    <div className="bill-meta-text space-y-0.5 border-b border-dashed border-slate-400 py-2 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Bill No:</span>
                        <span className="font-mono font-bold tabular-nums text-slate-950">
                          {billNumber}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Date:</span>
                        <span className="tabular-nums text-slate-800">{billDateTime}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Customer:</span>
                        <span className="truncate font-semibold text-slate-900">
                          {customerName.trim() || 'Walk-in Customer'}
                        </span>
                      </div>
                      {normalizedCustomerPhone && (
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-500">Mobile:</span>
                          <span className="tabular-nums text-slate-800">
                            {normalizedCustomerPhone}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Status:</span>
                        <span className={`font-bold ${getPaymentStatusTextClasses(paymentStatus)}`}>
                          {paymentMode.split(' ')[0]} · {paymentStatus}
                        </span>
                      </div>
                    </div>

                    <table className="bill-items-table mt-2 w-full border-collapse text-[11px]">
                      <thead>
                        <tr className="border-b border-dashed border-slate-400 text-left text-slate-600">
                          <th className="py-1 pr-1 font-bold">Item</th>
                          <th className="py-1 px-1 text-center font-bold">Qty</th>
                          <th className="py-1 pl-1 text-right font-bold">Amt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-dotted divide-slate-300">
                        {billItems.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="py-3 text-center text-slate-400">
                              Add services to preview receipt
                            </td>
                          </tr>
                        ) : (
                          billItems.map((row) => {
                            const rateNum = Number.parseFloat(row.rate);
                            const validRate = !Number.isNaN(rateNum) && rateNum > 0;
                            const lineAmount = validRate ? row.qty * rateNum : 0;
                            return (
                              <tr key={row.id}>
                                <td className="py-1 pr-1 font-medium text-slate-900">{row.name}</td>
                                <td className="py-1 px-1 text-center tabular-nums">{row.qty}</td>
                                <td className="py-1 pl-1 text-right font-semibold tabular-nums text-slate-950">
                                  {validRate ? `₹${lineAmount.toFixed(2)}` : 'Quote'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>

                    <div className="bill-meta-text mt-2 space-y-1 border-t border-dashed border-slate-400 pt-1.5 text-[11px]">
                      {billingMath.totalDiscountOnBill > 0 && (
                        <div className="flex justify-between text-emerald-700">
                          <span>Discount / Credits</span>
                          <span className="tabular-nums">
                            - ₹{billingMath.totalDiscountOnBill.toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between border-y border-dashed border-slate-400 py-1.5">
                        <span className="bill-meta-text text-xs font-bold text-slate-950">NET TOTAL</span>
                        <span className="bill-net-total-val font-display text-base font-bold tabular-nums text-slate-950">
                          {billingMath.hasPricedItem
                            ? `₹${billingMath.netPayable.toFixed(2)}`
                            : 'As Quoted'}
                        </span>
                      </div>
                    </div>

                    <div className="print-avoid-break mt-2.5 flex flex-col items-center border-t border-dashed border-slate-400 pt-2.5 text-center">
                      {showBillUpiQr && (
                        <a
                          href={upiPayHref}
                          className="mb-2 inline-flex flex-col items-center rounded-lg border border-slate-300 bg-white p-1.5"
                        >
                          <img
                            src={activeBillQrSrc}
                            alt="Scan to Pay UPI QR code"
                            referrerPolicy="no-referrer"
                            className="bill-qr-img h-18 w-18 object-contain"
                          />
                          <span className="bill-micro-text mt-0.5 text-[9px] font-bold tracking-wide text-slate-900 uppercase">
                            Scan to Pay · UPI
                          </span>
                        </a>
                      )}
                      <img
                        src={STUDIO_STAMP_IMAGE}
                        alt="AM Design and Online Service Center Punalvasal official stamp"
                        referrerPolicy="no-referrer"
                        className="bill-stamp-img h-24 w-24 object-contain mix-blend-multiply print:mix-blend-normal"
                      />
                      <div className="bill-sig-line bill-meta-text mt-1.5 w-40 border-t border-slate-500 pt-1 text-[11px] font-bold text-slate-900">
                        Authorized Signatory
                      </div>
                      <p className="bill-meta-text mt-1 text-[10px] font-bold text-slate-800">
                        Thank you for choosing AM
                      </p>
                      <p className="bill-micro-text text-[10px] text-slate-500">
                        Email : {BUSINESS_INFO.email}
                      </p>
                    </div>
                  </div>
                ) : (
                  /* Compact Proportional Executive A4 Invoice Layout */
                  <>
                    <div className="bill-sheet-header border-b border-slate-200 bg-gradient-to-br from-slate-50 via-white to-blue-50/70 px-4 py-3">
                      <div className="bill-header-row flex flex-wrap items-start justify-between gap-2">
                        <div className="bill-brand-block flex min-w-0 items-center gap-3">
                          <img
                            src={STUDIO_LOGO_IMAGE}
                            alt="AM Designs & Online Service Centre Logo"
                            referrerPolicy="no-referrer"
                            className="bill-logo-img h-13 w-13 shrink-0 object-contain bg-transparent"
                          />
                          <div className="min-w-0">
                            <h3 className="bill-shop-title font-display text-base font-bold tracking-tight text-slate-950">
                              {BUSINESS_INFO.name}
                            </h3>
                            <p className="bill-meta-text text-[11px] font-medium text-slate-600">
                              {BUSINESS_INFO.location}
                            </p>
                            <p className="bill-meta-text text-[10px] font-semibold tabular-nums text-slate-700">
                              Ph: {BUSINESS_INFO.phones[0].display} / {BUSINESS_INFO.phones[1].display}{' '}
                              · <span className="text-blue-800">Email : {BUSINESS_INFO.email}</span>
                            </p>
                          </div>
                        </div>

                        <div className="bill-invoice-meta-block shrink-0 text-right">
                          <p className="bill-micro-text text-[10px] font-bold tracking-[0.16em] text-blue-700 uppercase">
                            Service Invoice
                          </p>
                          <p className="bill-invoice-no font-mono text-xs font-bold tabular-nums text-slate-950">
                            {billNumber}
                          </p>
                          <p className="bill-meta-text text-[10px] tabular-nums text-slate-600">{billDateTime}</p>
                          <div
                            className={`bill-micro-text mt-1 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${getPaymentStatusBadgeClasses(
                              paymentStatus
                            )}`}
                          >
                            {paymentStatus === 'PAID' ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )}
                            <span>{paymentStatus}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bill-sheet-body p-4 space-y-3">
                      {/* Customer & Payment Info Strip */}
                      <div className="bill-meta-card grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="bill-micro-text text-[9px] font-bold tracking-wider text-slate-500 uppercase">
                            Billed To
                          </p>
                          <p className="bill-invoice-no break-words font-display text-xs font-bold text-slate-950">
                            {customerName.trim() || 'Walk-in Customer'}
                          </p>
                          <p className="bill-meta-text text-[11px] tabular-nums text-slate-600">
                            Mobile: {normalizedCustomerPhone || 'Not provided'}
                          </p>
                        </div>
                        <div className="min-w-0 text-right">
                          <p className="bill-micro-text text-[9px] font-bold tracking-wider text-slate-500 uppercase">
                            Payment Info
                          </p>
                          <p className="bill-meta-text text-xs font-semibold text-slate-900">{paymentMode}</p>
                          {showBillUpiQr && (
                            <p className="bill-meta-text break-all font-mono text-[10px] text-slate-600">
                              UPI: {STUDIO_UPI_ID}
                            </p>
                          )}
                          <p className="bill-meta-text text-[10px] text-slate-600 tabular-nums">
                            Items: {billItems.length} · Qty:{' '}
                            {billItems.reduce((sum, item) => sum + item.qty, 0)}
                          </p>
                        </div>
                      </div>

                      {/* Itemized Service Table */}
                      <div className="overflow-hidden rounded-xl border border-slate-200">
                        <table className="bill-items-table w-full border-collapse text-left text-[11px]">
                          <thead>
                            <tr className="bg-slate-900 text-white">
                              <th className="py-1.5 px-2.5 font-semibold">#</th>
                              <th className="py-1.5 pr-2 font-semibold">Service Particulars</th>
                              <th className="py-1.5 px-2 text-center font-semibold">Qty</th>
                              <th className="py-1.5 px-2.5 text-right font-semibold">Rate</th>
                              <th className="py-1.5 px-2.5 text-right font-semibold">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {billItems.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-5 text-center text-slate-400">
                                  Add services to preview invoice
                                </td>
                              </tr>
                            ) : (
                              billItems.map((row, idx) => {
                                const rateNum = Number.parseFloat(row.rate);
                                const validRate = !Number.isNaN(rateNum) && rateNum > 0;
                                const lineAmount = validRate ? row.qty * rateNum : 0;
                                return (
                                  <tr
                                    key={row.id}
                                    className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}
                                  >
                                    <td className="py-1.5 px-2.5 font-mono text-[10px] tabular-nums text-slate-500">
                                      {String(idx + 1).padStart(2, '0')}
                                    </td>
                                    <td className="py-1.5 pr-2 font-medium text-slate-900">
                                      {row.name}
                                    </td>
                                    <td className="py-1.5 px-2 text-center tabular-nums text-slate-700">
                                      {row.qty}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right tabular-nums text-slate-600">
                                      {validRate ? `₹${rateNum.toFixed(2)}` : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-semibold tabular-nums text-slate-950">
                                      {validRate ? `₹${lineAmount.toFixed(2)}` : 'As Quoted'}
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* Remarks + Net Payable Box */}
                      <div className="bill-summary-section print-avoid-break grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-6">
                          {billNotes.trim() ? (
                            <div className="bill-meta-text rounded-lg border border-slate-200 bg-slate-50/80 p-2 text-[11px] text-slate-700">
                              <span className="bill-micro-text font-bold text-slate-500 uppercase text-[9px]">
                                Ref:{' '}
                              </span>
                              <span className="font-medium text-slate-900">{billNotes.trim()}</span>
                            </div>
                          ) : (
                            <p className="bill-meta-text text-[10px] leading-relaxed text-slate-500">
                              Computer-generated receipt · {BUSINESS_INFO.name}, Punalvasal.
                            </p>
                          )}
                        </div>

                        <div className="bill-meta-text space-y-1 text-[11px] sm:col-span-6">
                          {billingMath.totalDiscountOnBill > 0 && (
                            <div className="flex justify-between px-1 text-emerald-700">
                              <span>Discount / Credits</span>
                              <span className="font-semibold tabular-nums">
                                - ₹{billingMath.totalDiscountOnBill.toFixed(2)}
                              </span>
                            </div>
                          )}
                          {billingMath.gstAmount > 0 && (
                            <div className="flex justify-between px-1 text-slate-600">
                              <span>GST ({billingMath.gstRate}%)</span>
                              <span className="font-semibold tabular-nums text-slate-900">
                                + ₹{billingMath.gstAmount.toFixed(2)}
                              </span>
                            </div>
                          )}
                          <div className="bill-net-box flex items-center justify-between rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50/80 px-3 py-2">
                            <div>
                              <p className="bill-micro-text text-[9px] font-bold tracking-wider text-blue-800 uppercase">
                                Net Payable
                              </p>
                              <p className="bill-meta-text text-[10px] font-semibold text-slate-600">
                                {paymentStatus}
                              </p>
                            </div>
                            <span className="bill-net-total-val font-display text-xl font-bold tabular-nums text-blue-950">
                              {billingMath.hasPricedItem
                                ? `₹${billingMath.netPayable.toFixed(2)}`
                                : 'As Quoted'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Footer: Conditional UPI QR + Thank you for choosing AM + Enlarged Official Stamp & Signature */}
                      <div className="bill-footer-section print-avoid-break flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 pt-3 text-[11px] text-slate-600">
                        <div className="bill-footer-left flex min-w-0 items-end gap-3">
                          {showBillUpiQr && (
                            <a
                              href={upiPayHref}
                              title={
                                billingMath.netPayable > 0
                                  ? `Scan to pay ₹${billingMath.netPayable.toFixed(2)} via UPI`
                                  : 'Scan to pay via UPI'
                              }
                              className="inline-flex shrink-0 flex-col items-center rounded-xl border border-blue-200 bg-white p-1.5 shadow-2xs"
                            >
                              <img
                                src={activeBillQrSrc}
                                alt="Scan to Pay UPI QR code"
                                referrerPolicy="no-referrer"
                                className="bill-qr-img h-18 w-18 object-contain"
                              />
                              <span className="bill-micro-text mt-0.5 text-[9px] font-bold tracking-wide text-blue-900 uppercase">
                                Scan &amp; Pay UPI
                              </span>
                            </a>
                          )}
                          <div className="min-w-0 pb-0.5">
                            <p className="bill-meta-text font-display text-xs font-bold text-slate-900">
                              Thank you for choosing AM
                            </p>
                            <p className="bill-meta-text mt-0.5 text-[10px] text-slate-600">
                              Punalvasal, Thanjavur · Mon–Sat 9:00 AM – 8:30 PM
                            </p>
                            <p className="bill-meta-text mt-0.5 text-[10px] font-medium text-slate-700 tabular-nums">
                              Support: {BUSINESS_INFO.phones[0].display} · Email :{' '}
                              {BUSINESS_INFO.email}
                            </p>
                          </div>
                        </div>

                        <div className="bill-sig-block flex min-w-[185px] shrink-0 flex-col items-center text-center">
                          <img
                            src={STUDIO_STAMP_IMAGE}
                            alt="AM Design and Online Service Center Punalvasal official stamp"
                            referrerPolicy="no-referrer"
                            className="bill-stamp-img mb-1.5 h-28 w-28 object-contain mix-blend-multiply print:mix-blend-normal"
                          />
                          <div className="bill-sig-line mb-1 w-44 border-b-2 border-slate-500" />
                          <p className="bill-meta-text text-[11px] font-extrabold text-slate-900">
                            Authorized Signatory
                          </p>
                          <p className="bill-micro-text text-[9px] font-medium text-slate-600">
                            For {BUSINESS_INFO.name}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {printBlockedNotice && (
                <div
                  role="status"
                  className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-950 print:hidden"
                >
                  <span className="font-semibold">
                    Print dialog blocked in preview — use Direct PDF or HTML export:
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={downloadingDirectPdf}
                      onClick={() => void handleDownloadDirectPdf()}
                      className="rounded-md bg-blue-700 px-2.5 py-1 text-[10px] font-bold text-white"
                    >
                      PDF ({activePaperSpec.shortLabel})
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPrintableBill}
                      className="rounded-md bg-slate-900 px-2.5 py-1 text-[10px] font-bold text-white"
                    >
                      HTML Sheet
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Pinned Bottom Output Bar: Print, PDF, Pay UPI (UPI only), SMS, WhatsApp — Always Visible */}
            <div className="shrink-0 mt-2 flex flex-wrap items-center gap-1.5 print:hidden">
              <button
                type="button"
                onClick={handleOpenPrintModal}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Print Bill</span>
              </button>

              <button
                type="button"
                disabled={downloadingDirectPdf}
                onClick={() => void handleDownloadDirectPdf()}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-blue-300 bg-gradient-to-r from-blue-50 to-cyan-50 px-3 text-xs font-bold text-blue-900 shadow-2xs transition-all hover:border-blue-400 disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {downloadingDirectPdf ? 'Building...' : `PDF (${activePaperSpec.shortLabel})`}
                </span>
              </button>

              {showBillUpiQr && (
                <a
                  href={upiPayHref}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
                >
                  <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Pay UPI</span>
                </a>
              )}

              {smsHref ? (
                <a
                  href={smsHref}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>SMS</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => validateBeforeSave(true)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>SMS</span>
                </button>
              )}

              <a
                href={whatsAppBillHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!validateBeforeSave(true)) {
                    e.preventDefault();
                  }
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-3 text-xs font-bold text-white shadow-sm transition-all hover:brightness-110 whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        </div>

        {/* Customer Credits Ledger Sub-Tab View */}
        {activeBillSubTab === 'credits' && (
          <div className="mt-2.5 flex-1 min-h-0 overflow-y-auto pb-2 print:hidden">
            <div className="glass-apple relative overflow-hidden rounded-2xl p-4 pt-5 sm:p-5 sm:pt-6 shadow-[0_18px_40px_-20px_rgba(79,70,229,0.18)]">
              <div
                className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-cyan-500 to-teal-400"
                aria-hidden="true"
              />
              <div className="flex items-center justify-between border-b border-indigo-100 pb-3">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  <h3 className="font-display text-base font-extrabold text-slate-950">
                    Customer Credits Ledger
                  </h3>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {savedCustomersList.length}{' '}
                  {savedCustomersList.length === 1 ? 'customer' : 'customers'}
                </span>
              </div>

              {savedCustomersList.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs text-slate-600">
                  No customer credit records yet. Save a bill with a customer mobile number to automatically track loyalty credits.
                </div>
              ) : (
                <>

                {/* Mobile Card List */}
                <div className="mt-3 space-y-2.5 sm:hidden">
                  {savedCustomersList.map((cust) => {
                    const isEditingCredit = editingCreditPhone === cust.phone;
                    return (
                      <div
                        key={cust.phone}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                      >
                        {isEditingCredit ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editCreditName}
                              onChange={(e) => setEditCreditName(e.target.value)}
                              aria-label="Edit customer name"
                              placeholder="Customer Name"
                              className="min-h-[36px] w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900"
                            />
                            <div className="flex items-center gap-2">
                              <input
                                type="number"
                                min={0}
                                value={editCreditPoints}
                                onChange={(e) => setEditCreditPoints(e.target.value)}
                                aria-label="Edit credit points"
                                className="min-h-[36px] w-28 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs tabular-nums"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveCustomerCreditEdit(cust)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white"
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Save</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCreditPhone(null)}
                                className="inline-flex min-h-[36px] items-center rounded-md border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-slate-900">
                                {cust.name}
                              </p>
                              <p className="mt-0.5 text-xs tabular-nums text-slate-600">
                                {cust.phone} ·{' '}
                                <span className="font-bold text-blue-800">
                                  {cust.pointsBalance} pts
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setCustomerPhone(cust.phone);
                                  setCustomerName(cust.name);
                                  setActiveBillSubTab('desk');
                                }}
                                className="inline-flex min-h-[36px] items-center rounded-md border border-blue-200 bg-white px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                              >
                                Load
                              </button>
                              {isAdmin && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCreditPhone(cust.phone);
                                      setEditCreditName(cust.name);
                                      setEditCreditPoints(String(cust.pointsBalance));
                                    }}
                                    aria-label={`Edit credit record for ${cust.name}`}
                                    className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-blue-700 hover:bg-blue-50"
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                  {confirmDeleteCreditPhone === cust.phone ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteCustomerCredit(cust.phone)}
                                        className="rounded-md bg-rose-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-rose-800"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteCreditPhone(null)}
                                        className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteCreditPhone(cust.phone)}
                                      aria-label={`Delete credit record for ${cust.name}`}
                                      className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                                    >
                                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="mt-3 hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-semibold">Customer</th>
                        <th className="py-2 px-2 font-semibold">Mobile</th>
                        <th className="py-2 px-2 text-right font-semibold">Credits</th>
                        <th className="py-2 pl-2 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {savedCustomersList.map((cust) => {
                        const isEditingCredit = editingCreditPhone === cust.phone;
                        return (
                          <tr key={cust.phone}>
                            <td className="py-2.5 pr-3 font-semibold text-slate-900">
                              {isEditingCredit ? (
                                <input
                                  type="text"
                                  value={editCreditName}
                                  onChange={(e) => setEditCreditName(e.target.value)}
                                  aria-label="Edit customer name"
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-900"
                                />
                              ) : (
                                cust.name
                              )}
                            </td>
                            <td className="py-2.5 px-2 tabular-nums text-slate-600">
                              {cust.phone}
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold tabular-nums text-blue-800">
                              {isEditingCredit ? (
                                <input
                                  type="number"
                                  min={0}
                                  value={editCreditPoints}
                                  onChange={(e) => setEditCreditPoints(e.target.value)}
                                  aria-label="Edit credit points"
                                  className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right text-xs font-bold tabular-nums"
                                />
                              ) : (
                                `${cust.pointsBalance} pts`
                              )}
                            </td>
                            <td className="py-2.5 pl-2 text-right">
                              {isEditingCredit ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveCustomerCreditEdit(cust)}
                                    className="rounded bg-emerald-700 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingCreditPhone(null)}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setCustomerPhone(cust.phone);
                                      setCustomerName(cust.name);
                                      setActiveBillSubTab('desk');
                                    }}
                                    className="text-xs font-semibold text-blue-700 hover:underline"
                                  >
                                    Load
                                  </button>
                                  {isAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingCreditPhone(cust.phone);
                                          setEditCreditName(cust.name);
                                          setEditCreditPoints(String(cust.pointsBalance));
                                        }}
                                        aria-label={`Edit credit record for ${cust.name}`}
                                        className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:underline"
                                      >
                                        <Pencil className="h-3 w-3" aria-hidden="true" />
                                        <span>Edit</span>
                                      </button>
                                      {confirmDeleteCreditPhone === cust.phone ? (
                                        <span className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              void handleDeleteCustomerCredit(cust.phone)
                                            }
                                            className="rounded bg-rose-700 px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-rose-800"
                                          >
                                            Confirm
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteCreditPhone(null)}
                                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                                          >
                                            Cancel
                                          </button>
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteCreditPhone(cust.phone)}
                                          aria-label={`Delete credit record for ${cust.name}`}
                                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                          <span>Delete</span>
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Saved Bills History Sub-Tab View */}
        {activeBillSubTab === 'history' && (
          <div className="mt-2.5 flex-1 min-h-0 overflow-y-auto pb-2 print:hidden">
            <div className="glass-apple relative overflow-hidden rounded-2xl p-4 pt-5 sm:p-5 sm:pt-6 shadow-[0_18px_40px_-20px_rgba(16,185,129,0.2)]">
              <div
                className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500"
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
                <div className="flex items-center gap-2">
                  <ReceiptText className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <h3 className="font-display text-base font-extrabold text-slate-950">
                    Saved Bills History
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={billHistorySearch}
                      onChange={(e) => setBillHistorySearch(e.target.value)}
                      placeholder="Search bill no, name, mobile..."
                      aria-label="Search saved bills history"
                      className="min-h-[32px] w-48 sm:w-56 rounded-lg border border-slate-200 bg-white py-1 pr-2.5 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <span className="text-xs font-semibold text-slate-500 tabular-nums">
                    {filteredSavedBills.length} / {recentBills.length} saved
                  </span>
                </div>
              </div>

              {filteredSavedBills.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center text-xs text-slate-600">
                  {recentBills.length === 0
                    ? 'No saved bills yet. Save a bill above to store it permanently in Firebase Firestore.'
                    : `No saved bills match "${billHistorySearch.trim()}".`}
                </div>
              ) : (
                <>
                  {/* Mobile Card List */}
                  <div className="mt-3 space-y-2.5 sm:hidden">
                    {filteredSavedBills.map((bill) => (
                      <div
                        key={bill.billNo}
                        className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-bold tabular-nums text-slate-900">
                              {bill.billNo}
                            </p>
                            <p className="mt-0.5 truncate text-xs text-slate-700">
                              {bill.customerName}
                              {bill.customerPhone ? ` · ${bill.customerPhone}` : ''}
                            </p>
                            <p className="mt-0.5 text-[11px] text-slate-500">
                              {bill.date} · {bill.paymentMode}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-bold tabular-nums text-slate-900">
                              {bill.netPayable > 0
                                ? `₹${bill.netPayable.toFixed(2)}`
                                : 'Quoted'}
                            </p>
                            <p
                              className={`text-[10px] font-bold ${getPaymentStatusTextClasses(
                                bill.paymentStatus
                              )}`}
                            >
                              {normalizePaymentStatus(bill.paymentStatus)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingBill(bill)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReprintSavedBill(bill)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                          >
                            <Printer className="h-3 w-3" aria-hidden="true" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLoadBillForEdit(bill)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          {isAdmin &&
                            (confirmDeleteBillNo === bill.billNo ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteSavedBill(bill.billNo)}
                                  className="rounded-md bg-rose-700 px-2 py-1.5 text-[11px] font-bold text-white hover:bg-rose-800"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteBillNo(null)}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-700"
                                >
                                  No
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBillNo(bill.billNo)}
                                aria-label={`Delete bill ${bill.billNo}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ))}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table */}
                  <div className="mt-3 hidden overflow-x-auto sm:block">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 pr-2 font-semibold">Bill No &amp; Date</th>
                          <th className="py-2 px-2 font-semibold">Customer</th>
                          <th className="py-2 px-2 text-right font-semibold">Total</th>
                          <th className="py-2 px-2 font-semibold">Payment</th>
                          <th className="py-2 pl-2 text-right font-semibold">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredSavedBills.map((bill) => (
                          <tr key={bill.billNo}>
                            <td className="py-2.5 pr-2">
                              <p className="font-mono font-semibold tabular-nums text-slate-900">
                                {bill.billNo}
                              </p>
                              <p className="text-[11px] text-slate-500">{bill.date}</p>
                            </td>
                            <td className="py-2.5 px-2 text-slate-700">
                              <p className="font-medium text-slate-900">{bill.customerName}</p>
                              {bill.customerPhone && (
                                <p className="text-[11px] tabular-nums text-slate-500">
                                  {bill.customerPhone}
                                </p>
                              )}
                            </td>
                            <td className="py-2.5 px-2 text-right font-semibold tabular-nums text-slate-900">
                              {bill.netPayable > 0
                                ? `₹${bill.netPayable.toFixed(2)}`
                                : 'Quoted'}
                            </td>
                            <td className="py-2.5 px-2 text-slate-600">
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-bold ${getPaymentStatusBadgeClasses(
                                  bill.paymentStatus
                                )}`}
                              >
                                {normalizePaymentStatus(bill.paymentStatus)}
                              </span>
                              <p className="mt-0.5 text-[11px] text-slate-500 truncate max-w-[140px]">
                                {bill.paymentMode}
                              </p>
                            </td>
                            <td className="py-2.5 pl-2 text-right">
                              <div className="inline-flex items-center gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => setViewingBill(bill)}
                                  className="inline-flex items-center gap-1 font-semibold text-emerald-700 hover:underline"
                                >
                                  <Eye className="h-3 w-3" aria-hidden="true" />
                                  <span>View</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleReprintSavedBill(bill)}
                                  className="inline-flex items-center gap-1 font-semibold text-slate-900 hover:underline"
                                >
                                  <Printer className="h-3 w-3" aria-hidden="true" />
                                  <span>Print / PDF</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleLoadBillForEdit(bill)}
                                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                                >
                                  <Pencil className="h-3 w-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                {isAdmin &&
                                  (confirmDeleteBillNo === bill.billNo ? (
                                    <span className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSavedBill(bill.billNo)}
                                        className="rounded bg-amber-700 px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-amber-800"
                                      >
                                        Archive
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteBillNo(null)}
                                        className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-slate-700"
                                      >
                                        Cancel
                                      </button>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteBillNo(bill.billNo)}
                                      aria-label={`Archive bill ${bill.billNo}`}
                                      title="Archive bill (restorable in Backup & Vault)"
                                      className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline"
                                    >
                                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                                      <span>Archive</span>
                                    </button>
                                  ))}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Service Enquiries Sub-Tab View */}
        {activeBillSubTab === 'enquiries' && (
          <div className="mt-2.5 flex-1 min-h-0 overflow-y-auto pb-2 print:hidden">
            <div className="glass-apple relative overflow-hidden rounded-2xl p-4 pt-5 sm:p-5 sm:pt-6 shadow-[0_18px_40px_-20px_rgba(79,70,229,0.2)]">
              <div
                className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-violet-600 via-pink-500 to-orange-500"
                aria-hidden="true"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-violet-700" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-base font-extrabold text-slate-950">
                      All Customer Service Enquiries &amp; Requests
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Every enquiry from service counters, customer portal, and contact form
                    </p>
                  </div>
                </div>
                <span className="text-xs font-bold tabular-nums text-violet-700">
                  {combinedShopEnquiries.length} total
                </span>
              </div>

              {combinedShopEnquiries.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center text-xs text-slate-600">
                  No incoming customer enquiries or portal service requests right now.
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {combinedShopEnquiries.map((item) => {
                const portalTarget = findOfficialPortalByServiceName(item.serviceName);
                return (
                  <div
                    key={`${item.kind}-${item.id}`}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-bold text-blue-700">
                            {item.sourceLabel} · {item.loginBadge}
                          </p>
                          <p className="mt-0.5 text-sm font-bold text-slate-900">
                            {item.serviceName}
                          </p>
                          {item.serviceCategory &&
                            item.serviceCategory !== item.serviceName && (
                              <p className="text-[11px] font-medium text-slate-500">
                                {item.serviceCategory}
                              </p>
                            )}
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0">
                          {item.createdAt}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-800">
                        <span>{item.customerName}</span>
                        <a
                          href={`tel:+91${item.customerPhone}`}
                          className="inline-flex items-center gap-1 tabular-nums text-blue-700 hover:underline"
                        >
                          <Phone className="h-3 w-3" aria-hidden="true" />
                          <span>{item.customerPhone}</span>
                        </a>
                        {item.village && (
                          <span className="font-normal text-slate-500">
                            {item.village}
                          </span>
                        )}
                      </div>

                      {editingEnquiryKey === `${item.kind}-${item.id}` ? (
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={editEnquiryNotes}
                            onChange={(e) => setEditEnquiryNotes(e.target.value)}
                            aria-label="Edit enquiry notes"
                            placeholder="Add or update notes..."
                            className="min-h-[34px] flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (item.kind === 'enquiry') {
                                void updateServiceEnquiryStatusInFirestore(
                                  item.id,
                                  item.status,
                                  editEnquiryNotes.trim()
                                );
                              } else {
                                void updateServiceRequestStatusInFirestore(
                                  item.id,
                                  item.status,
                                  editEnquiryNotes.trim()
                                );
                              }
                              setEditingEnquiryKey(null);
                            }}
                            className="rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingEnquiryKey(null)}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <p className="flex-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700">
                            {item.notes || 'No notes yet'}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEnquiryKey(`${item.kind}-${item.id}`);
                              setEditEnquiryNotes(item.notes);
                            }}
                            aria-label={`Edit notes for ${item.customerName}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-blue-700 hover:bg-blue-50"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-3">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Update status for ${item.customerName}`}
                          value={item.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as ServiceRequestStatus;
                            if (item.kind === 'enquiry') {
                              void updateServiceEnquiryStatusInFirestore(
                                item.id,
                                nextStatus,
                                item.notes
                              );
                            } else {
                              void updateServiceRequestStatusInFirestore(
                                item.id,
                                nextStatus,
                                item.notes
                              );
                            }
                          }}
                          className="min-h-[36px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-blue-700 focus:outline-none"
                        >
                          <option value="Pending">Pending</option>
                          <option value="In Progress">In Progress</option>
                          <option value="Ready">Ready</option>
                          <option value="Completed">Completed</option>
                        </select>

                        <a
                          href={`https://wa.me/91${item.customerPhone}?text=${encodeURIComponent(
                            `Vanakkam ${item.customerName}, regarding your "${item.serviceName}" enquiry at AM Designs & Online Service Centre (Punalvasal): `
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Message ${item.customerName} on WhatsApp`}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-emerald-200 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                        >
                          <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reply</span>
                        </a>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {portalTarget && (
                          <a
                            href={portalTarget.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open ${portalTarget.label}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Portal</span>
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleLoadIncomingItemToBill(item)}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Create Bill</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            if (item.kind === 'enquiry') {
                              void deleteServiceEnquiryInFirestore(item.id);
                            } else {
                              void deleteServiceRequestInFirestore(item.id);
                            }
                          }}
                          aria-label={`Delete enquiry from ${item.customerName}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {viewingBill && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="view-saved-bill-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingBill(null);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 px-5 py-4 text-white">
              <div>
                <p className="text-[11px] font-semibold text-indigo-200">
                  Saved Firestore Invoice Record
                </p>
                <h3
                  id="view-saved-bill-title"
                  className="font-display text-lg font-extrabold tabular-nums"
                >
                  Bill {viewingBill.billNo}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingBill(null)}
                aria-label="Close saved bill preview"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4">
                <div>
                  <span className="text-[11px] text-slate-500">Customer</span>
                  <p className="mt-0.5 font-bold text-slate-900">{viewingBill.customerName}</p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Mobile</span>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-800">
                    {viewingBill.customerPhone || 'Not provided'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Date &amp; Time</span>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-800">
                    {viewingBill.date || '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-slate-500">Payment</span>
                  <p
                    className={`mt-0.5 font-bold ${getPaymentStatusTextClasses(
                      viewingBill.paymentStatus
                    )}`}
                  >
                    {normalizePaymentStatus(viewingBill.paymentStatus)}
                  </p>
                  <p className="text-[11px] text-slate-600">{viewingBill.paymentMode}</p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3.5 py-2.5 font-semibold">#</th>
                      <th className="px-3.5 py-2.5 font-semibold">Service / Item</th>
                      <th className="px-3.5 py-2.5 text-center font-semibold">Qty</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Price</th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewingBill.items.map((item, idx) => {
                      const rateVal = Number.parseFloat(item.rate);
                      const validRate = !Number.isNaN(rateVal) && rateVal > 0;
                      return (
                        <tr key={`${viewingBill.billNo}-${item.id}-${idx}`}>
                          <td className="px-3.5 py-2.5 tabular-nums text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                            {item.name}
                          </td>
                          <td className="px-3.5 py-2.5 text-center tabular-nums text-slate-700">
                            {item.qty}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-700">
                            {validRate ? `₹${rateVal.toFixed(2)}` : 'Quoted'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                            {validRate ? `₹${(item.qty * rateVal).toFixed(2)}` : 'Quoted'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="ml-auto max-w-xs space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums text-slate-900">
                    ₹{(viewingBill.subtotal ?? viewingBill.netPayable).toFixed(2)}
                  </span>
                </div>
                {(Number.parseFloat(viewingBill.discountAmount) > 0 ||
                  viewingBill.pointsRedeemed > 0) && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount / Credits</span>
                    <span className="font-semibold tabular-nums">
                      - ₹
                      {(
                        (Number.parseFloat(viewingBill.discountAmount) || 0) +
                        (viewingBill.pointsRedeemed || 0)
                      ).toFixed(2)}
                    </span>
                  </div>
                )}
                {(viewingBill.gstAmount ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>GST ({viewingBill.gstRate ?? 0}%)</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      + ₹{(viewingBill.gstAmount ?? 0).toFixed(2)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-blue-950">
                  <span>Total Amount</span>
                  <span className="tabular-nums">
                    ₹{(viewingBill.totalAmount ?? viewingBill.netPayable).toFixed(2)}
                  </span>
                </div>
              </div>

              {viewingBill.notes && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-slate-700">
                  <span className="font-bold text-slate-900">Remarks / Ref: </span>
                  <span>{viewingBill.notes}</span>
                </div>
              )}

              {viewingBill.pdfFileName && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-950">
                  <div>
                    <span className="font-bold">Stored PDF Reference: </span>
                    <span className="font-mono">{viewingBill.pdfFileName}</span>
                  </div>
                  <div className="text-blue-800">
                    {viewingBill.pdfPaperSize ? `${viewingBill.pdfPaperSize}` : ''}
                    {viewingBill.pdfGeneratedAt ? ` · ${viewingBill.pdfGeneratedAt}` : ''}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => handleLoadBillForEdit(viewingBill)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-1.5 text-xs font-bold text-blue-800 hover:bg-blue-100"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Load to Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleReprintSavedBill(viewingBill)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Print / Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingBill(null)}
                  className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <BillPrintSizeModal
        open={printModalOpen}
        payload={billPrintPayload}
        paperSize={paperSize}
        onChangePaperSize={setPaperSize}
        orientation={printOrientation}
        onChangeOrientation={setPrintOrientation}
        onTriggerBrowserPrint={handlePrintBill}
        onDownloadHtml={handleDownloadPrintableBill}
        printBlockedNotice={printBlockedNotice}
        onPdfGenerated={(meta) => {
          void persistPdfReferenceIfSaved(meta);
        }}
        onClose={() => setPrintModalOpen(false)}
      />
    </section>
  );
}
