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
  clearLegacyLocalCreditsAndBills,
  deleteCustomerCreditInFirestore,
  deleteSavedBillInFirestore,
  formatFriendlyFirestoreBillError,
  loadLegacyLocalCreditsAndBills,
  sanitizeBillDocId,
  subscribeToCustomerCredits,
  subscribeToSavedBills,
  upsertCustomerCreditInFirestore,
  upsertSavedBillInFirestore,
  type BillLineItem,
  type CustomerCreditRecord,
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
  deleteShopBillOnServer,
  deleteShopCreditOnServer,
  exportFullShopBackupFromServer,
  fetchShopWorkspace,
  restoreWorkspaceSnapshotOnServer,
  saveShopBillOnServer,
  saveShopCreditOnServer,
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

const PAYMENT_STATUSES = ['Paid', 'To Be Paid'] as const;

const STUDIO_UPI_ID = 'paytm.s210yns@pty';
const STUDIO_UPI_NAME = 'Abimanyu M';
const STUDIO_STATIC_QR_IMAGE = '/assets/aistudio/upi_qr_only.png';
const STUDIO_STAMP_IMAGE =
  '/assets/aistudio/WhatsApp_Image_2026-12-02_at_6.26.48_PM_9801871e.jpeg';

function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function generateNewBillNumber(): string {
  return `AM-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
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
  const [billNumber, setBillNumber] = useState<string>(() => generateNewBillNumber());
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
  const [paymentStatus, setPaymentStatus] = useState<string>(PAYMENT_STATUSES[0]);
  const [discountAmount, setDiscountAmount] = useState('');
  const [gstRateInput, setGstRateInput] = useState('0');
  const [redeemCreditsInput, setRedeemCreditsInput] = useState('');
  const [autoTriggerSms, setAutoTriggerSms] = useState(true);
  const [billNotes, setBillNotes] = useState('');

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

  const activeBillQrSrc = dynamicQrDataUrl ?? STUDIO_STATIC_QR_IMAGE;

  const buildSmsMessageText = () => {
    const nameLabel = customerName.trim() || 'Customer';
    const servicePreview =
      billItems.length === 1
        ? billItems[0].name
        : `${billItems[0]?.name ?? 'Services'} + ${Math.max(0, billItems.length - 1)} more`;
    const totalLabel = billingMath.hasPricedItem
      ? `Rs.${billingMath.netPayable.toFixed(2)}`
      : 'As Quoted';

    return `AM Designs & Online Service Centre (Punalvasal, Thanjavur): Hi ${nameLabel}, Bill ${billNumber} for ${servicePreview}. Net Total: ${totalLabel} (${paymentMode} - ${paymentStatus}). Thank you! Ph: 6374342173.`;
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

  const persistBill = async (triggerSmsAfterSave: boolean) => {
    if (savingBillLockRef.current) return;
    if (!validateBeforeSave(triggerSmsAfterSave)) return;

    if (!isFirebaseShopOwner) {
      setShowOwnerCloudPanel(true);
      setDuplicateConflictBillNo(null);
      setBillError(
        `Please sign in as verified Shop Owner (${SHOP_OWNER_EMAIL}) using Google Sign-in or Owner Email & Password above so your bill is saved permanently in Firebase Firestore.`
      );
      return;
    }

    const cleanBillNo = sanitizeBillDocId(billNumber);
    const finalName = customerName.trim() || 'Walk-in Customer';
    const hasValidPhone = /^[6-9]\d{9}$/.test(normalizedCustomerPhone);

    const existingBill = recentBills.find((b) => b.billNo === cleanBillNo);
    const isExplicitEdit = Boolean(editingBillNo && editingBillNo === cleanBillNo);

    savingBillLockRef.current = true;
    setIsSavingBill(true);
    setBillError(null);
    setDuplicateConflictBillNo(null);
    setSavedFeedback(null);

    try {
      const billPayload: SavedBillRecord = {
        billNo: cleanBillNo,
        date: billDateTime.trim() || getFormattedNow(),
        customerUid: customerUid.trim(),
        customerPhone: hasValidPhone ? normalizedCustomerPhone : '',
        customerName: finalName,
        paymentMode,
        paymentStatus,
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

      // 1. Authoritative permanent write to Firebase Firestore (checks real doc existence + blocks duplicates)
      const firestoreWriteResult = await upsertSavedBillInFirestore(billPayload, {
        allowOverwrite: isExplicitEdit,
      });

      // 2. Update customer credits ledger in Firestore after bill is confirmed saved
      let updatedPoints: number | null = null;
      if (hasValidPhone) {
        const nextMap = { ...customersMap };

        if (
          isExplicitEdit &&
          existingBill &&
          existingBill.customerPhone &&
          nextMap[existingBill.customerPhone]
        ) {
          const prevCust = nextMap[existingBill.customerPhone];
          const prevDueDelta =
            existingBill.paymentStatus === 'To Be Paid' ||
            existingBill.paymentMode === 'Credit / Pay Later'
              ? existingBill.netPayable
              : 0;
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
        const dueAdjustment =
          paymentStatus === 'To Be Paid' || paymentMode === 'Credit / Pay Later'
            ? -billingMath.netPayable
            : 0;

        const updatedCustomerRecord: CustomerCreditRecord = {
          phone: normalizedCustomerPhone,
          name: finalName,
          pointsBalance: newPointsBalance,
          storeCreditBalance: (targetExisting?.storeCreditBalance ?? 0) + dueAdjustment,
          totalBillsCount: (targetExisting?.totalBillsCount ?? 0) + 1,
          totalSpent: (targetExisting?.totalSpent ?? 0) + billingMath.netPayable,
          lastBillNo: cleanBillNo,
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
        ...recentBills.filter((row) => row.billNo !== cleanBillNo),
      ];
      setRecentBills(nextBills);
      saveVaultSectionPatch({ bills: nextBills });
      setBillNumber(cleanBillNo);
      setEditingBillNo(cleanBillNo);

      // 4. Show success feedback ONLY after Firestore has confirmed the write
      const smsBody = hasValidPhone ? buildSmsMessageText() : null;
      setSavedFeedback({
        billNo: firestoreWriteResult.billNo,
        wasUpdated: firestoreWriteResult.updated,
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
    } catch (error) {
      const diagnosed = formatFriendlyFirestoreBillError(error);
      setBillError(diagnosed.message);
      if (diagnosed.isDuplicate && diagnosed.duplicateBillNo) {
        setDuplicateConflictBillNo(diagnosed.duplicateBillNo);
      }
      if (diagnosed.needsOwnerAuth) {
        setShowOwnerCloudPanel(true);
      }
    } finally {
      savingBillLockRef.current = false;
      setIsSavingBill(false);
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
    setPaymentStatus(saved.paymentStatus);
    setDiscountAmount(saved.discountAmount);
    setGstRateInput(saved.gstRate && saved.gstRate > 0 ? String(saved.gstRate) : '0');
    setRedeemCreditsInput(saved.redeemCreditsInput);
    setBillNotes(saved.notes);
    setBillItems(
      saved.items.length > 0
        ? saved.items.map((item) => ({ ...item }))
        : [
            {
              id: `${Date.now()}`,
              name: 'Service Particulars',
              qty: 1,
              rate: saved.netPayable > 0 ? String(saved.netPayable) : '',
            },
          ]
    );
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
      setBillError('Only Admin can delete customer credit records.');
      return;
    }
    try {
      if (isFirebaseShopOwner) {
        await deleteCustomerCreditInFirestore(phoneToRemove);
      }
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
    } catch {
      setBillError('Unable to delete customer credit record right now.');
    }
  };

  const handleSaveCustomerCreditEdit = async (cust: CustomerCreditRecord) => {
    if (!isAdmin) return;
    const cleanName = editCreditName.trim() || cust.name;
    const parsedPoints = Math.max(0, Math.trunc(Number.parseInt(editCreditPoints, 10) || 0));
    const updated: CustomerCreditRecord = {
      ...cust,
      name: cleanName,
      pointsBalance: parsedPoints,
      lastUpdated: getFormattedNow(),
    };
    try {
      if (isFirebaseShopOwner) {
        await upsertCustomerCreditInFirestore(updated);
      }
      if (shopBearerToken) {
        await saveShopCreditOnServer(shopBearerToken, updated).catch(() => {});
      }
      const next = { ...customersMap, [cust.phone]: updated };
      setCustomersMap(next);
      saveVaultSectionPatch({ credits: next });
      setEditingCreditPhone(null);
      setVaultNotice(`Updated customer credit record for ${cleanName}.`);
    } catch {
      setBillError('Unable to update customer credit record right now.');
    }
  };

  const handleDeleteSavedBill = async (billNoToDelete: string) => {
    if (!isAdmin) {
      setBillError('Only Admin can archive saved bills.');
      return;
    }
    setBillError(null);
    setVaultNotice(null);
    try {
      if (isFirebaseShopOwner) {
        await deleteSavedBillInFirestore(billNoToDelete);
      }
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
        `Archived Bill ${billNoToDelete}. Permanent deletion is disabled — restore anytime from Backup & Vault.`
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
    setEditingBillNo(null);
    setBillNumber(generateNewBillNumber());
    setBillDateTime(getFormattedNow());
    setCustomerUid('');
    setCustomerName('');
    setCustomerPhone('');
    setDiscountAmount('');
    setGstRateInput('0');
    setRedeemCreditsInput('');
    setBillNotes('');
    setSavedFeedback(null);
    setBillError(null);
    setDuplicateConflictBillNo(null);
    setBillItems([
      {
        id: `${Date.now()}`,
        name: 'TNEB Electricity Bill Payment',
        qty: 1,
        rate: '',
      },
    ]);
  };

  const handleLoadIncomingItemToBill = (item: {
    customerUid: string;
    customerName: string;
    customerPhone: string;
    serviceName: string;
    notes: string;
  }) => {
    setEditingBillNo(null);
    setBillNumber(generateNewBillNumber());
    setBillDateTime(getFormattedNow());
    setCustomerUid(item.customerUid);
    setCustomerName(item.customerName);
    setCustomerPhone(item.customerPhone);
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
      billNumber: billNumber.trim() || 'AM-BILL',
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
      showQr: paymentMode.includes('UPI'),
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
      paymentMode,
      paymentStatus,
    ]
  );

  useEffect(() => {
    return () => {
      removeDynamicPrintPageStyle();
    };
  }, []);

  const handleDownloadPrintableBill = () => {
    if (!validateBeforeSave(false)) return;
    const html = buildPrintableBillHtmlDocument(
      billPrintPayload,
      paperSize,
      printOrientation
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Invoice-${sanitizeBillDocId(billNumber || 'AM')}-${activePaperSpec.shortLabel}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadDirectPdf = async () => {
    if (!validateBeforeSave(false)) return;
    setDownloadingDirectPdf(true);
    try {
      await downloadBillPdf(billPrintPayload, paperSize, printOrientation);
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
    setPrintBlockedNotice(false);
    setPrintModalOpen(true);
  };

  const handlePrintBill = () => {
    if (!validateBeforeSave(false)) return;
    setPrintBlockedNotice(false);
    injectDynamicPrintPageStyle(paperSize, printOrientation);

    let dialogTriggered = false;
    const onBeforePrint = () => {
      dialogTriggered = true;
    };
    const onAfterPrint = () => {
      window.setTimeout(() => removeDynamicPrintPageStyle(), 500);
    };
    window.addEventListener('beforeprint', onBeforePrint, { once: true });
    window.addEventListener('afterprint', onAfterPrint, { once: true });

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

  return (
    <section
      id="billing"
      ref={billSectionRef}
      className="relative flex flex-col overflow-hidden border-b border-indigo-200/70 bg-gradient-to-b from-blue-50/50 via-[#F7F8FF] to-violet-50/40 py-2.5 sm:py-3 lg:h-[calc(100vh-134px)] lg:min-h-[600px] lg:overflow-hidden print:block print:h-auto print:min-h-0 print:overflow-visible print:border-none print:bg-white print:py-0"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-gradient-to-br from-blue-400/20 via-cyan-300/15 to-violet-400/15 blur-3xl print:hidden"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-16 -right-24 h-72 w-72 rounded-full bg-gradient-to-tr from-pink-400/15 via-violet-300/15 to-orange-300/10 blur-3xl print:hidden"
      />

      <div className="relative mx-auto flex w-full max-w-[1400px] flex-1 min-h-0 flex-col px-4 sm:px-6 lg:px-8 print:block print:max-w-none print:px-0">
        {/* Compact Single-Screen Admin Bill Header & Sub-Tab Switcher */}
        <div className="shrink-0 space-y-2 print:hidden">
          <div className="glass-apple flex flex-col justify-between gap-2.5 rounded-2xl border border-indigo-200/80 px-3.5 py-2.5 shadow-2xs xl:flex-row xl:items-center">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-blue-600 to-cyan-500 text-white shadow-xs">
                  <ReceiptText className="h-4 w-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="font-display text-sm sm:text-base font-extrabold tracking-tight text-slate-950 leading-tight">
                    Service Billing Counter &amp; Instant UPI Pay
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Current Bill:{' '}
                    <strong className="font-extrabold tabular-nums text-violet-700">
                      ₹<AnimatedCounter value={Math.round(billingMath.netPayable)} formatIndian />
                    </strong>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>
                      {adminManagedServices.filter((s) => s.enabled).length} Admin Services Active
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

        {/* Two-Column POS Desk (Viewport-Fitted Single Screen) */}
        <div
          className={
            activeBillSubTab === 'desk'
              ? 'mt-2.5 grid flex-1 min-h-0 grid-cols-1 gap-4 lg:grid-cols-12 lg:overflow-hidden print:mt-0 print:block'
              : 'hidden print:block'
          }
        >
          {/* Left: Editable Billing Form */}
          <div className="glass-apple relative rounded-2xl p-4 pt-5 sm:p-5 sm:pt-6 shadow-[0_18px_40px_-20px_rgba(79,70,229,0.22)] lg:col-span-6 lg:h-full lg:overflow-y-auto print:hidden">
            <div
              className="absolute inset-x-0 top-0 h-1.5 rounded-t-2xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500"
              aria-hidden="true"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-slate-950">
                  {editingBillNo ? `Editing Bill ${editingBillNo}` : 'Billing Counter'}
                </h3>
                <p className="text-xs text-slate-500">
                  All bill fields and line items can be edited &amp; saved anytime
                </p>
              </div>
              <div className="flex items-center gap-2">
                {editingBillNo && (
                  <button
                    type="button"
                    onClick={handleStartNewBill}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Exit Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartNewBill}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition-colors hover:border-blue-300 hover:bg-blue-50/60"
                >
                  <FilePlus2 className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  <span>New Bill</span>
                </button>
              </div>
            </div>

            {billError && (
              <div
                role="alert"
                className="mt-4 space-y-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{billError}</span>
                </div>
                {duplicateConflictBillNo && (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBillNumber(generateNewBillNumber());
                        setBillError(null);
                        setDuplicateConflictBillNo(null);
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-bold text-white hover:bg-slate-800"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Generate Next Bill Number</span>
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
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-red-300 bg-white px-3 py-1 text-[11px] font-bold text-red-900 hover:bg-red-100/60"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Edit Existing {duplicateConflictBillNo}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Counter-Only Customer Credits Lookup */}
            <div className="mt-4 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-blue-50/90 via-indigo-50/70 to-cyan-50/70 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-blue-700" aria-hidden="true" />
                  <span className="text-xs font-bold text-slate-900">
                    Counter Credit Lookup
                  </span>
                </div>
                {matchedCustomer ? (
                  <span className="text-xs font-bold tabular-nums text-emerald-800">
                    {matchedCustomer.pointsBalance} Credits Available
                  </span>
                ) : (
                  <span className="text-xs text-slate-600">
                    Enter 10-digit mobile for credit points
                  </span>
                )}
              </div>

              {matchedCustomer && (
                <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-blue-200/70 pt-2.5 text-xs">
                  <div>
                    <span className="text-slate-500">Loyalty Credits</span>
                    <p className="font-bold tabular-nums text-blue-900">
                      {matchedCustomer.pointsBalance} pts
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Total Bills</span>
                    <p className="font-bold tabular-nums text-slate-900">
                      {matchedCustomer.totalBillsCount}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Account Balance</span>
                    <p
                      className={`font-bold tabular-nums ${
                        matchedCustomer.storeCreditBalance < 0
                          ? 'text-rose-700'
                          : 'text-emerald-700'
                      }`}
                    >
                      ₹{matchedCustomer.storeCreditBalance.toFixed(2)}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Registered Customer Account Link (Optional) */}
            {registeredCustomers.length > 0 && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                <label
                  htmlFor="registered-customer-select"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
                >
                  <UserCheck className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                  <span>Link Registered Customer (Optional)</span>
                </label>
                <select
                  id="registered-customer-select"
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
                  className="mt-1.5 block min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
                >
                  <option value="">Walk-in Customer (No Linked Account)</option>
                  {registeredCustomers.map((c) => (
                    <option key={c.uid} value={c.uid}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Editable Bill Metadata & Customer Fields */}
            <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="bill-number-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Bill Number
                </label>
                <input
                  id="bill-number-input"
                  type="text"
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-date-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Bill Date &amp; Time
                </label>
                <input
                  id="bill-date-input"
                  type="text"
                  value={billDateTime}
                  onChange={(e) => setBillDateTime(e.target.value)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-customer-phone"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Customer Mobile (10 digits)
                </label>
                <input
                  id="bill-customer-phone"
                  type="tel"
                  inputMode="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g., 9876543210"
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-customer-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Customer Name
                </label>
                <input
                  id="bill-customer-name"
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g., Karthik S"
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-payment-mode"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Payment Method
                </label>
                <select
                  id="bill-payment-mode"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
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
                  className="block text-xs font-semibold text-slate-700"
                >
                  Payment Status
                </label>
                <select
                  id="bill-payment-status"
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value)}
                  className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  {PAYMENT_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Click-and-Type Searchable Service Selector */}
            <div ref={servicePickerRef} className="relative mt-5 border-t border-slate-200 pt-4">
              <label
                htmlFor="add-service-combobox"
                className="block text-xs font-semibold text-slate-700"
              >
                Select or Type Customer Service
              </label>
              <div className="mt-1.5 flex gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="add-service-combobox"
                    type="text"
                    role="combobox"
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
                    placeholder="Click to choose or type service (e.g. PAN, Aadhaar, Patta, Xerox, EB...)"
                    className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white py-2 pr-14 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                  <div className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
                    {serviceSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setServiceSearchQuery('');
                          setServicePickerOpen(true);
                        }}
                        aria-label="Clear service search"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setServicePickerOpen((prev) => !prev)}
                      aria-label="Toggle service list"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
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
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add</span>
                </button>
              </div>

              {servicePickerOpen && (
                <div
                  id="billing-service-listbox"
                  role="listbox"
                  className="absolute right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-indigo-200 bg-white shadow-xl ring-1 ring-slate-900/5"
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
                        className="flex w-full items-center justify-between gap-2 border-b border-indigo-100 bg-blue-50/70 px-3.5 py-2.5 text-left text-xs font-semibold text-blue-900 hover:bg-blue-100/80"
                      >
                        <span className="truncate">
                          Add custom service: &ldquo;{serviceSearchQuery.trim()}&rdquo;
                        </span>
                        <Plus className="h-3.5 w-3.5 shrink-0 text-blue-700" aria-hidden="true" />
                      </button>
                    )}

                  {filteredServiceOptions.length === 0 ? (
                    <p className="px-3.5 py-3 text-xs text-slate-500">
                      No matching preset service. Click above or press Enter to add it directly.
                    </p>
                  ) : (
                    filteredServiceOptions.map((option, idx) => {
                      const showGroupHeader =
                        idx === 0 || filteredServiceOptions[idx - 1].group !== option.group;
                      const isHighlighted = idx === servicePickerIndex;
                      return (
                        <div key={`${option.group}-${option.name}`}>
                          {showGroupHeader && (
                            <div className="sticky top-0 border-y border-slate-100 bg-slate-50/95 px-3.5 py-1 text-[11px] font-bold text-slate-600 backdrop-blur-xs">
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
                            className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors ${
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

            {/* Inline Editable Line Items (Click & Type Service Autocomplete on Every Row) */}
            <div className="mt-4 space-y-2">
              {billItems.length === 0 ? (
                <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">
                  No services added yet. Click above to search or type any customer service.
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
                        .slice(0, 12)
                    : [];

                  return (
                    <div
                      key={row.id}
                      className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 sm:flex-row sm:items-center"
                    >
                      <div
                        data-row-service-picker="true"
                        className="relative min-w-0 flex-1"
                      >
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
                          placeholder="Click & type service name..."
                          aria-label="Edit service name"
                          className="min-h-[36px] w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-700 focus:outline-none"
                        />
                        {isRowOpen && rowSuggestions.length > 0 && (
                          <div className="absolute right-0 left-0 z-30 mt-1 max-h-48 overflow-y-auto rounded-lg border border-indigo-200 bg-white shadow-lg ring-1 ring-slate-900/5">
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
                                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-800 hover:bg-indigo-50 hover:text-indigo-950"
                              >
                                <span className="truncate font-medium">{opt.name}</span>
                                <span className="flex shrink-0 items-center gap-1.5">
                                  {typeof opt.price === 'number' && opt.price > 0 && (
                                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-emerald-800">
                                      ₹{opt.price}
                                    </span>
                                  )}
                                  <span className="text-[10px] text-slate-400">
                                    {opt.group}
                                  </span>
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 sm:justify-end shrink-0">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            value={row.qty}
                            onChange={(e) => handleUpdateQty(row.id, e.target.value)}
                            aria-label={`Quantity for ${row.name}`}
                            className="min-h-[36px] w-16 rounded-md border border-slate-300 bg-white px-2 py-1 text-center text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                          />
                          <input
                            type="text"
                            inputMode="decimal"
                            value={row.rate}
                            onChange={(e) => handleUpdateRate(row.id, e.target.value)}
                            placeholder="₹ Rate"
                            aria-label={`Rate in Rupees for ${row.name}`}
                            className="min-h-[36px] w-24 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-right text-xs tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(row.id)}
                          aria-label={`Remove ${row.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Discount, Optional GST %, & External Credit Redemption */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="bill-discount"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Discount (₹)
                </label>
                <input
                  id="bill-discount"
                  type="text"
                  inputMode="decimal"
                  value={discountAmount}
                  onChange={(e) => {
                    if (
                      e.target.value === '' ||
                      /^\d*(\.\d{0,2})?$/.test(e.target.value)
                    ) {
                      setDiscountAmount(e.target.value);
                    }
                  }}
                  placeholder="0.00"
                  className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-gst-rate"
                  className="block text-xs font-semibold text-slate-700"
                >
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
                  className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="bill-redeem-credits"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Redeem Credits (Avail: {billingMath.availableCredits} pts)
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
                  className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor="bill-notes"
                className="block text-xs font-semibold text-slate-700"
              >
                Consumer No. / Application ID / Remarks (Optional)
              </label>
              <input
                id="bill-notes"
                type="text"
                value={billNotes}
                onChange={(e) => setBillNotes(e.target.value)}
                placeholder="e.g., TNEB Service No or Application ID"
                className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
            </div>

            {/* Save Bill + Save & Send SMS Controls */}
            <div className="mt-5 border-t border-slate-200 pt-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={autoTriggerSms}
                  onChange={(e) => setAutoTriggerSms(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                />
                <span>Open SMS app automatically when using Save &amp; Send SMS</span>
              </label>

              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <button
                  type="button"
                  disabled={isSavingBill}
                  onClick={() => void persistBill(false)}
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-md transition-all hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                >
                  <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                  className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-600/20 transition-all hover:-translate-y-0.5 hover:brightness-110 disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{isSavingBill ? 'Saving...' : 'Save & Send SMS'}</span>
                </button>
              </div>

              <a
                ref={smsAnchorRef}
                href={smsHref ?? '#'}
                className="hidden"
                aria-hidden="true"
              >
                Send SMS
              </a>
            </div>

            {/* Saved Confirmation + SMS Preview */}
            {savedFeedback && (
              <div
                role="status"
                className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950"
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold">
                      Bill {savedFeedback.billNo}{' '}
                      {savedFeedback.wasUpdated
                        ? 'Updated Permanently in Firestore'
                        : 'Saved Permanently to Firestore'}
                      {savedFeedback.updatedPoints !== null &&
                        ` · Customer Credits Ledger: ${savedFeedback.updatedPoints} pts`}
                    </p>
                    {savedFeedback.smsBody && (
                      <>
                        <p className="mt-1.5 rounded-md border border-emerald-200 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-slate-700 break-words">
                          {savedFeedback.smsBody}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <a
                            href={`sms:+91${savedFeedback.phone}?body=${encodeURIComponent(
                              savedFeedback.smsBody
                            )}`}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
                          >
                            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Send SMS Now</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopySms(savedFeedback.smsBody!)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            {copiedSms ? (
                              <>
                                <Check
                                  className="h-3.5 w-3.5 text-emerald-700"
                                  aria-hidden="true"
                                />
                                <span>SMS Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy SMS Text</span>
                              </>
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Studio UPI ID & Payment Numbers */}
            <div className="mt-5 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-500">
                Studio UPI &amp; Payment Numbers
              </p>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/60 p-3">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={activeBillQrSrc}
                    alt="UPI QR code for Abimanyu M"
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Paytm UPI · {STUDIO_UPI_NAME}
                    </p>
                    <p className="truncate font-mono text-xs font-bold text-slate-900">
                      {STUDIO_UPI_ID}
                    </p>
                    <p className="text-[11px] text-blue-800">
                      {billingMath.netPayable > 0
                        ? `Dynamic QR encoded for ₹${billingMath.netPayable.toFixed(2)}`
                        : 'Enter item rate to embed exact amount in QR'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyNumber(STUDIO_UPI_ID)}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  {copiedPhone === STUDIO_UPI_ID ? (
                    <>
                      <Check
                        className="h-3 w-3 text-emerald-700"
                        aria-hidden="true"
                      />
                      <span className="text-emerald-800">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>Copy UPI</span>
                    </>
                  )}
                </button>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {BUSINESS_INFO.phones.map((phone) => (
                  <div
                    key={phone.raw}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
                  >
                    <span className="font-display text-sm font-bold tabular-nums text-slate-900">
                      {phone.display}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyNumber(phone.raw)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        {copiedPhone === phone.raw ? (
                          <>
                            <Check
                              className="h-3 w-3 text-emerald-700"
                              aria-hidden="true"
                            />
                            <span className="text-emerald-800">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                      <a
                        href={phone.telHref}
                        aria-label={`Call ${phone.display}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded bg-blue-700 text-white hover:bg-blue-800"
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Clean Executive Printable Invoice */}
          <div className="flex flex-col lg:col-span-6 lg:h-full lg:overflow-y-auto lg:pr-0.5 print:h-auto print:overflow-visible">
            <div className="glass-apple mb-3 space-y-2 rounded-2xl p-3 shadow-2xs print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  PDF &amp; Print Paper Size · {activePaperSpec.label} (
                  {activePaperSpec.dimensionsLabel})
                </span>
                {activePaperSpec.supportsLandscape && (
                  <div
                    role="group"
                    aria-label="Paper orientation"
                    className="inline-flex rounded-xl border border-slate-200 bg-white/80 p-0.5"
                  >
                    {(['portrait', 'landscape'] as const).map((dir) => (
                      <button
                        key={dir}
                        type="button"
                        onClick={() => setPrintOrientation(dir)}
                        className={`min-h-[28px] rounded-lg px-2.5 py-0.5 text-[11px] font-bold capitalize transition-colors whitespace-nowrap ${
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

              <div
                role="group"
                aria-label="All PDF and print paper sizes"
                className="flex flex-wrap gap-1.5"
              >
                {BILL_PAPER_SIZES.map((size) => {
                  const active = paperSize === size.id;
                  return (
                    <button
                      key={size.id}
                      type="button"
                      title={`${size.label} (${size.dimensionsLabel})`}
                      onClick={() => setPaperSize(size.id)}
                      className={`min-h-[34px] rounded-xl border px-2.5 py-1 text-xs font-bold transition-all whitespace-nowrap ${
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
            </div>

            <div
              id="printable-bill-sheet"
              className={`mx-auto w-full overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-sm print:overflow-visible print:rounded-none print:shadow-none ${
                paperSize === 'thermal-58'
                  ? 'thermal-receipt-58 max-w-[260px]'
                  : paperSize === 'thermal-80'
                    ? 'thermal-receipt thermal-receipt-80 max-w-sm'
                    : paperSize === 'a6'
                      ? 'max-w-sm'
                      : paperSize === 'a5'
                        ? 'max-w-md'
                        : ''
              }`}
            >
              {/* Top Studio Accent Strip */}
              <div
                className="h-2 w-full bg-gradient-to-r from-blue-700 via-indigo-600 to-amber-500"
                aria-hidden="true"
              />

              {isThermalLayout ? (
                /* 80mm Compact Supermarket / Thermal Slip Layout */
                <div className="p-4 text-slate-900">
                  <div className="border-b border-dashed border-slate-400 pb-3 text-center">
                    <div className="mx-auto mb-1.5 flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-700 to-indigo-800 font-display text-sm font-bold text-white">
                      AM
                    </div>
                    <h3 className="font-display text-sm font-bold tracking-tight text-slate-950">
                      {BUSINESS_INFO.name}
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {BUSINESS_INFO.location}
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-slate-800">
                      Ph: {BUSINESS_INFO.phones[0].display} / {BUSINESS_INFO.phones[1].display}
                    </p>
                  </div>

                  <div className="space-y-1 border-b border-dashed border-slate-400 py-2.5 text-[11px]">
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
                      <span className="text-slate-500">Payment:</span>
                      <span className="font-semibold text-slate-900">
                        {paymentMode.split(' ')[0]} · {paymentStatus}
                      </span>
                    </div>
                  </div>

                  <table className="mt-2.5 w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-dashed border-slate-400 text-left text-slate-600">
                        <th className="py-1.5 pr-1 font-bold">Item</th>
                        <th className="py-1.5 px-1 text-center font-bold">Qty</th>
                        <th className="py-1.5 pl-1 text-right font-bold">Amt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-dotted divide-slate-300">
                      {billItems.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-4 text-center text-slate-400">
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
                              <td className="py-1.5 pr-1 font-medium text-slate-900">
                                {row.name}
                              </td>
                              <td className="py-1.5 px-1 text-center tabular-nums">
                                {row.qty}
                              </td>
                              <td className="py-1.5 pl-1 text-right font-semibold tabular-nums text-slate-950">
                                {validRate ? `₹${lineAmount.toFixed(2)}` : 'Quote'}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>

                  <div className="mt-2.5 space-y-1 border-t border-dashed border-slate-400 pt-2 text-[11px]">
                    {billingMath.hasPricedItem && (
                      <div className="flex justify-between text-slate-600">
                        <span>Subtotal</span>
                        <span className="tabular-nums">
                          ₹{billingMath.subtotal.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {billingMath.totalDiscountOnBill > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount / Credits</span>
                        <span className="tabular-nums">
                          - ₹{billingMath.totalDiscountOnBill.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-y border-dashed border-slate-400 py-2">
                      <span className="text-xs font-bold text-slate-950">NET TOTAL</span>
                      <span className="font-display text-lg font-bold tabular-nums text-slate-950">
                        {billingMath.hasPricedItem
                          ? `₹${billingMath.netPayable.toFixed(2)}`
                          : 'As Quoted'}
                      </span>
                    </div>
                  </div>

                  {billNotes.trim() && (
                    <p className="mt-2 text-[10px] text-slate-600">
                      <span className="font-bold text-slate-800">Ref:</span>{' '}
                      {billNotes.trim()}
                    </p>
                  )}

                  <div className="print-avoid-break mt-3 flex flex-col items-center border-t border-dashed border-slate-400 pt-3 text-center">
                    {paymentMode.includes('UPI') && (
                      <a
                        href={upiPayHref}
                        className="mb-2 inline-flex flex-col items-center rounded-lg border border-slate-300 bg-white p-1.5"
                      >
                        <img
                          src={activeBillQrSrc}
                          alt="Scan to Pay UPI QR code"
                          referrerPolicy="no-referrer"
                          className="h-20 w-20 object-contain"
                        />
                        <span className="mt-1 text-[10px] font-bold tracking-wide text-slate-900 uppercase">
                          Scan to Pay · UPI
                        </span>
                      </a>
                    )}
                    <img
                      src={STUDIO_STAMP_IMAGE}
                      alt="AM Design and Online Service Center Punalvasal official stamp"
                      referrerPolicy="no-referrer"
                      className="h-24 w-24 object-contain mix-blend-multiply print:mix-blend-normal"
                    />
                    <div className="mt-2 w-40 border-t border-slate-500 pt-1 text-[11px] font-bold text-slate-900">
                      Authorized Signatory
                    </div>
                    <p className="mt-1 text-[10px] font-bold text-slate-800">
                      Thank you! Visit Again
                    </p>
                    <p className="text-[10px] text-slate-500">
                      Instagram: {BUSINESS_INFO.instagramHandle}
                    </p>
                  </div>
                </div>
              ) : (
                /* Modern Executive A4 Invoice Layout */
                <>
                  {/* Clean Studio Letterhead */}
                  <div className="border-b border-slate-200 bg-gradient-to-br from-slate-50 via-white to-blue-50/70 px-6 py-5 sm:px-7">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="flex items-start gap-3.5">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-700 via-indigo-700 to-blue-900 font-display text-lg font-bold tracking-tight text-white shadow-xs">
                          AM
                        </div>
                        <div>
                          <h3 className="font-display text-lg sm:text-xl font-bold tracking-tight text-slate-950">
                            {BUSINESS_INFO.name}
                          </h3>
                          <p className="mt-0.5 text-xs font-medium text-slate-600">
                            {BUSINESS_INFO.location}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-semibold text-slate-700">
                            <span className="tabular-nums">
                              Ph: {BUSINESS_INFO.phones[0].display} /{' '}
                              {BUSINESS_INFO.phones[1].display}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="text-blue-800">
                              {BUSINESS_INFO.instagramHandle}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="sm:text-right">
                        <p className="text-[11px] font-bold tracking-[0.18em] text-blue-700 uppercase">
                          Service Invoice
                        </p>
                        <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-950">
                          {billNumber}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-600">
                          {billDateTime}
                        </p>
                        <div
                          className={`mt-2 inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                            paymentStatus === 'Paid'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                              : 'border-amber-300 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {paymentStatus === 'Paid' ? (
                            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                          )}
                          <span>{paymentStatus}</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="p-6 sm:p-7">
                    {/* Customer & Payment Metadata Grid */}
                    <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
                      <div>
                        <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                          Billed To
                        </p>
                        <p className="mt-1 font-display text-sm font-bold text-slate-950">
                          {customerName.trim() || 'Walk-in Customer'}
                        </p>
                        <p className="mt-0.5 tabular-nums text-slate-600">
                          Mobile: {normalizedCustomerPhone || 'Not provided'}
                        </p>
                        {normalizedCustomerPhone.length === 10 &&
                          billingMath.creditsEarned > 0 && (
                            <p className="mt-1 text-[11px] font-semibold text-blue-800 tabular-nums">
                              Loyalty Credits: +{billingMath.creditsEarned} pts on this bill
                            </p>
                          )}
                      </div>

                      <div className="sm:text-right">
                        <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                          Payment Info
                        </p>
                        <p className="mt-1 font-semibold text-slate-900">{paymentMode}</p>
                        {paymentMode.includes('UPI') && (
                          <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                            UPI: {STUDIO_UPI_ID}
                          </p>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                          Items: {billItems.length} · Total Qty:{' '}
                          {billItems.reduce((sum, item) => sum + item.qty, 0)}
                        </p>
                      </div>
                    </div>

                    {/* Itemized Service Table */}
                    <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="bg-slate-900 text-white">
                            <th className="py-2.5 px-3 font-semibold">#</th>
                            <th className="py-2.5 pr-3 font-semibold">
                              Service Particulars
                            </th>
                            <th className="py-2.5 px-2.5 text-center font-semibold">Qty</th>
                            <th className="py-2.5 px-3 text-right font-semibold">Rate</th>
                            <th className="py-2.5 px-3 text-right font-semibold">Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {billItems.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-slate-400">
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
                                  className={
                                    idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'
                                  }
                                >
                                  <td className="py-2.5 px-3 font-mono text-[11px] tabular-nums text-slate-500">
                                    {String(idx + 1).padStart(2, '0')}
                                  </td>
                                  <td className="py-2.5 pr-3 font-medium text-slate-900">
                                    {row.name}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center tabular-nums text-slate-700">
                                    {row.qty}
                                  </td>
                                  <td className="py-2.5 px-3 text-right tabular-nums text-slate-600">
                                    {validRate ? `₹${rateNum.toFixed(2)}` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-slate-950">
                                    {validRate
                                      ? `₹${lineAmount.toFixed(2)}`
                                      : 'As Quoted'}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Remarks & Highlighted Totals Summary */}
                    <div className="print-avoid-break mt-5 grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                      <div className="sm:col-span-6">
                        {billNotes.trim() ? (
                          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs text-slate-700">
                            <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                              Reference / Application ID
                            </p>
                            <p className="mt-1 font-medium text-slate-900">
                              {billNotes.trim()}
                            </p>
                          </div>
                        ) : (
                          <p className="text-[11px] leading-relaxed text-slate-500">
                            Computer-generated service receipt from AM Designs &amp; Online
                            Service Centre, Punalvasal.
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5 text-xs sm:col-span-6">
                        {billingMath.hasPricedItem && (
                          <div className="flex justify-between px-1 text-slate-600">
                            <span>Subtotal</span>
                            <span className="font-semibold tabular-nums text-slate-900">
                              ₹{billingMath.subtotal.toFixed(2)}
                            </span>
                          </div>
                        )}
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
                        <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50/80 px-4 py-3">
                          <div>
                            <p className="text-[10px] font-bold tracking-wider text-blue-800 uppercase">
                              Net Payable
                            </p>
                            <p className="text-[11px] font-medium text-slate-600">
                              {paymentStatus}
                            </p>
                          </div>
                          <span className="font-display text-2xl font-bold tabular-nums text-blue-950">
                            {billingMath.hasPricedItem
                              ? `₹${billingMath.netPayable.toFixed(2)}`
                              : 'As Quoted'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Footer: Scan-to-Pay QR + Official Stamp Signature */}
                    <div className="print-avoid-break mt-6 flex flex-col justify-between gap-5 border-t border-slate-200 pt-5 text-[11px] text-slate-600 sm:flex-row sm:items-end">
                      <div className="flex items-end gap-3.5">
                        {paymentMode.includes('UPI') && (
                          <a
                            href={upiPayHref}
                            title={
                              billingMath.netPayable > 0
                                ? `Scan to pay ₹${billingMath.netPayable.toFixed(2)} via UPI`
                                : 'Scan to pay via UPI'
                            }
                            className="inline-flex shrink-0 flex-col items-center rounded-xl border border-blue-200 bg-white p-2 shadow-2xs transition-shadow hover:shadow-sm"
                          >
                            <img
                              src={activeBillQrSrc}
                              alt="Scan to Pay UPI QR code"
                              referrerPolicy="no-referrer"
                              className="h-22 w-22 object-contain"
                            />
                            <span className="mt-1 text-[10px] font-bold tracking-wide text-blue-900 uppercase">
                              Scan &amp; Pay UPI
                            </span>
                          </a>
                        )}
                        <div className="pb-0.5">
                          <p className="font-display text-xs font-bold text-slate-900">
                            Thank you for choosing AM Designs!
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-600">
                            Punalvasal, Thanjavur · Mon–Sat 9:00 AM – 8:30 PM
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
                            Support: {BUSINESS_INFO.phones[0].display} ·{' '}
                            {BUSINESS_INFO.instagramHandle}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col items-center text-center min-w-[210px]">
                        <img
                          src={STUDIO_STAMP_IMAGE}
                          alt="AM Design and Online Service Center Punalvasal official stamp"
                          referrerPolicy="no-referrer"
                          className="mb-2 h-32 w-32 sm:h-36 sm:w-36 object-contain mix-blend-multiply print:mix-blend-normal"
                        />
                        <div className="mb-1.5 w-52 border-b-2 border-slate-500" />
                        <p className="text-xs font-extrabold text-slate-900">
                          Authorized Signatory
                        </p>
                        <p className="text-[10px] font-medium text-slate-600">
                          For {BUSINESS_INFO.name}
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {billError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 print:hidden"
              >
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{billError}</span>
              </div>
            )}

            {printBlockedNotice && (
              <div
                role="status"
                className="mt-4 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 print:hidden"
              >
                <p className="font-semibold">
                  Browser print dialog was blocked in this preview or mobile view.
                </p>
                <p className="text-[11px] leading-relaxed text-amber-900">
                  Use <strong>Download PDF ({activePaperSpec.shortLabel})</strong> to save
                  the formatted PDF right away, or download the Printable HTML file.
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={downloadingDirectPdf}
                    onClick={() => void handleDownloadDirectPdf()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download PDF ({activePaperSpec.shortLabel})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPrintableBill}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download HTML Sheet</span>
                  </button>
                  {typeof window !== 'undefined' && window.self !== window.top && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Open Full Tab to Print</span>
                    </a>
                  )}
                </div>
              </div>
            )}

            {/* Print, Direct UPI Pay, SMS, WhatsApp Actions (Responsive Grid on Mobile & Desktop) */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 print:hidden">
              {paymentMode.includes('UPI') && (
                <a
                  href={upiPayHref}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition-all hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
                >
                  <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {billingMath.netPayable > 0
                      ? `Pay ₹${billingMath.netPayable.toFixed(2)} via UPI`
                      : 'Pay via UPI App'}
                  </span>
                </a>
              )}

              <button
                type="button"
                onClick={handleOpenPrintModal}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow-md transition-all hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Print Bill (All-Size PDF)</span>
              </button>

              <button
                type="button"
                disabled={downloadingDirectPdf}
                onClick={() => void handleDownloadDirectPdf()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-blue-300 bg-gradient-to-r from-blue-50 to-cyan-50 px-4 py-2.5 text-sm font-bold text-blue-900 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-blue-400 disabled:opacity-60 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {downloadingDirectPdf
                    ? 'Building PDF...'
                    : `Download PDF (${activePaperSpec.shortLabel})`}
                </span>
              </button>

              {smsHref ? (
                <a
                  href={smsHref}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-cyan-500/20 transition-all hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Send SMS</span>
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => validateBeforeSave(true)}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-cyan-500/20 transition-all hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Send SMS</span>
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
                className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-500 px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-emerald-600/20 transition-all hover:-translate-y-0.5 hover:brightness-110 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${
                  paymentMode.includes('UPI') ? 'sm:col-span-2' : ''
                }`}
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>WhatsApp Bill</span>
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
                            <p className="text-[10px] font-semibold text-emerald-700">
                              {bill.paymentStatus}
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
                              <p className="font-medium text-slate-800">{bill.paymentStatus}</p>
                              <p className="text-[11px] text-slate-500 truncate max-w-[140px]">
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
                  <p className="mt-0.5 font-semibold text-slate-900">
                    {viewingBill.paymentStatus}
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
        onClose={() => setPrintModalOpen(false)}
      />
    </section>
  );
}
