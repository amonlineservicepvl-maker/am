import {
  getRedirectResult,
  onAuthStateChanged,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updatePassword,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  auth,
  googleProvider,
  isShopOwnerUser,
  ownerGoogleProvider,
  SHOP_OWNER_EMAIL,
} from '../firebase';
import { apiUrl, getConfiguredApiBaseUrl } from '../utils/apiBase';
import {
  subscribeToOwnCustomerProfile,
  type CustomerProfile,
} from '../utils/customerAccounts';
import {
  formatIndianE164,
  getIndianMobileValidationError,
  normalizeIndianPhone,
} from '../utils/indianPhone';

export type LoginTab = 'login' | 'signup' | 'staff' | 'shop';
export type ShopRole = 'admin' | 'staff';

export interface MobileCustomerSession {
  id: string;
  firstName?: string;
  lastName?: string;
  name: string;
  phone: string;
  email?: string;
  village: string;
  createdAt: string;
}

export interface LoginWelcomeState {
  visible: boolean;
  name: string;
  roleLabel: string;
}

export interface PendingResetLink {
  token: string;
  type: 'customer' | 'admin';
}

const MOBILE_SESSION_KEY = 'am_mobile_customer_session_v1';
const GOOGLE_REDIRECT_INTENT_KEY = 'am_google_redirect_intent_v1';

function loadSavedMobileSession(): MobileCustomerSession | null {
  try {
    const raw = localStorage.getItem(MOBILE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MobileCustomerSession>;
    if (
      typeof parsed.phone === 'string' &&
      /^[6-9]\d{9}$/.test(parsed.phone) &&
      typeof parsed.name === 'string' &&
      parsed.name.trim().length >= 2
    ) {
      return {
        id: typeof parsed.id === 'string' ? parsed.id : `mob-${parsed.phone}`,
        firstName: typeof parsed.firstName === 'string' ? parsed.firstName : undefined,
        lastName: typeof parsed.lastName === 'string' ? parsed.lastName : undefined,
        name: parsed.name.trim(),
        phone: parsed.phone,
        email: typeof parsed.email === 'string' ? parsed.email : undefined,
        village: typeof parsed.village === 'string' ? parsed.village : '',
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : 'Today',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export type PhoneOtpErrorKind =
  | 'invalid_phone'
  | 'billing'
  | 'quota'
  | 'region'
  | 'disabled'
  | 'domain'
  | 'recaptcha'
  | 'network'
  | 'invalid_code'
  | 'expired'
  | 'other'
  | null;

interface PhoneAuthDiagnosis {
  message: string;
  kind: Exclude<PhoneOtpErrorKind, null>;
  needsSetup: boolean;
  unauthorizedHost: string | null;
}

function diagnosePhoneAuthError(error: unknown): PhoneAuthDiagnosis {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code).toLowerCase()
      : '';
  const rawMessage =
    typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message?: string }).message).toLowerCase()
      : '';
  const host =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : 'this domain';

  if (
    code.includes('invalid-phone-number') ||
    code.includes('missing-phone-number') ||
    rawMessage.includes('invalid_phone_number')
  ) {
    return {
      kind: 'invalid_phone',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'Invalid mobile number. Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9 (+91 is added automatically).',
    };
  }

  if (code.includes('billing-not-enabled') || rawMessage.includes('billing_not_enabled')) {
    return {
      kind: 'billing',
      needsSetup: true,
      unauthorizedHost: null,
      message:
        'Firebase billing restriction: Sending live SMS OTP to +91 numbers requires upgrading this Firebase project to the Blaze (Pay-as-you-go) plan. Firebase Test Phone Numbers still work without billing, or use Quick Mobile Access below.',
    };
  }

  if (code.includes('quota-exceeded') || rawMessage.includes('quota_exceeded')) {
    return {
      kind: 'quota',
      needsSetup: true,
      unauthorizedHost: null,
      message:
        'Firebase SMS quota exceeded: This project has reached its daily or monthly SMS limit. Wait for the quota to reset, review Authentication -> Usage in Firebase Console, or use Quick Mobile Access below.',
    };
  }

  if (code.includes('too-many-requests') || rawMessage.includes('too_many_attempts')) {
    return {
      kind: 'quota',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'Too many OTP requests or verification attempts from this device/number. Please wait a few minutes before requesting another OTP, or use Quick Mobile Access below.',
    };
  }

  if (
    (code.includes('operation-not-allowed') &&
      (rawMessage.includes('region') ||
        rawMessage.includes('allowlist') ||
        rawMessage.includes('country'))) ||
    rawMessage.includes('sms_region')
  ) {
    return {
      kind: 'region',
      needsSetup: true,
      unauthorizedHost: null,
      message:
        'Phone Auth is enabled, but SMS delivery for India (+91) is blocked by your SMS Region Policy in Firebase Console -> Authentication -> Settings -> SMS region policy. Allow India (+91) or use Quick Mobile Access below.',
    };
  }

  if (code.includes('operation-not-allowed') || code.includes('configuration-not-found')) {
    return {
      kind: 'disabled',
      needsSetup: true,
      unauthorizedHost: null,
      message:
        'Phone OTP Sign-In is not enabled in Firebase Console -> Authentication -> Sign-in method. Enable Phone and click Save, or use Quick Mobile Access below.',
    };
  }

  if (code.includes('unauthorized-domain') || rawMessage.includes('unauthorized_domain')) {
    return {
      kind: 'domain',
      needsSetup: true,
      unauthorizedHost: host,
      message: `Domain "${host}" is not authorized in Firebase Console -> Authentication -> Settings -> Authorized domains. Add this domain to allow reCAPTCHA and SMS OTP.`,
    };
  }

  if (
    code.includes('invalid-app-credential') ||
    code.includes('missing-app-credential') ||
    code.includes('app-not-authorized') ||
    code.includes('rejected-credential')
  ) {
    return {
      kind: 'recaptcha',
      needsSetup: true,
      unauthorizedHost: host,
      message:
        'Firebase app/reCAPTCHA credential check failed for this domain. Refresh the page, ensure this domain is listed under Firebase Authorized domains, and retry.',
    };
  }

  if (
    code.includes('captcha-check-failed') ||
    code.includes('missing-recaptcha-token') ||
    code.includes('invalid-recaptcha-token') ||
    code.includes('missing-client-identifier') ||
    rawMessage.includes('recaptcha') ||
    rawMessage.includes('captcha')
  ) {
    return {
      kind: 'recaptcha',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'reCAPTCHA security verification failed. Disable any ad/script blocker if active, refresh the page, and tap Send OTP again.',
    };
  }

  if (
    code.includes('network-request-failed') ||
    rawMessage.includes('network') ||
    rawMessage.includes('failed to fetch')
  ) {
    return {
      kind: 'network',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'Network error while contacting Firebase OTP service. Please check your internet connection and try again.',
    };
  }

  if (
    code.includes('invalid-verification-code') ||
    code.includes('missing-verification-code')
  ) {
    return {
      kind: 'invalid_code',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'Incorrect 6-digit OTP. Please check the SMS code sent to your phone and try again.',
    };
  }

  if (code.includes('code-expired') || code.includes('session-expired')) {
    return {
      kind: 'expired',
      needsSetup: false,
      unauthorizedHost: null,
      message: 'That OTP has expired. Please tap Resend OTP to get a fresh 6-digit code.',
    };
  }

  if (code.includes('user-disabled')) {
    return {
      kind: 'other',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'This mobile account has been disabled in Firebase Authentication. Please contact AM Designs support.',
    };
  }

  if (code.includes('internal-error')) {
    return {
      kind: 'recaptcha',
      needsSetup: false,
      unauthorizedHost: null,
      message:
        'Firebase reCAPTCHA or OTP service encountered a temporary internal error. Please wait a moment and try Send OTP again.',
    };
  }

  return {
    kind: 'other',
    needsSetup: false,
    unauthorizedHost: null,
    message: code
      ? `Could not complete SMS OTP (${code}). Please try again or use Quick Mobile Access below.`
      : 'Could not send or verify OTP right now. Please try again or use Quick Mobile Access below.',
  };
}

function mapGoogleAuthError(error: unknown): {
  message: string;
  needsNewTab: boolean;
  unauthorizedHost: string | null;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code)
      : '';
  const currentHost =
    typeof window !== 'undefined' && window.location.hostname
      ? window.location.hostname
      : null;

  if (code.includes('popup-blocked')) {
    return {
      message:
        'Google Sign-In popup was blocked by your browser or embedded preview. Allow popups or tap "Open in New Tab" below and sign in.',
      needsNewTab: true,
      unauthorizedHost: null,
    };
  }
  if (code.includes('cancelled-popup-request')) {
    return {
      message:
        'A Google Sign-In window is already open or was cancelled. Please close extra popups and try once more.',
      needsNewTab: false,
      unauthorizedHost: null,
    };
  }
  if (code.includes('unauthorized-domain')) {
    return {
      message: `Domain "${currentHost ?? 'this domain'}" is not listed under Firebase Console -> Authentication -> Settings -> Authorized domains.`,
      needsNewTab: false,
      unauthorizedHost: currentHost,
    };
  }
  if (code.includes('operation-not-allowed')) {
    return {
      message:
        'Google Sign-In is disabled in Firebase Console -> Authentication -> Sign-in method. Please enable Google and click Save.',
      needsNewTab: false,
      unauthorizedHost: null,
    };
  }
  if (code.includes('network-request-failed')) {
    return {
      message:
        'Network error during Google Sign-In. Please check your internet connection and try again.',
      needsNewTab: false,
      unauthorizedHost: null,
    };
  }
  return {
    message: code
      ? `Google sign-in could not be completed (${code}). Try opening in a new tab if popups are restricted.`
      : 'Google sign-in could not be completed. Try opening in a new tab if popups are restricted.',
    needsNewTab: true,
    unauthorizedHost: null,
  };
}

export type ShopAuthMode = 'env' | 'claimed' | 'setup';
export type ShopServerOfflineReason = 'not_configured' | 'unreachable' | 'html_response' | null;

interface ShopAuthContextValue {
  user: User | null;
  authReady: boolean;
  isAuthenticated: boolean;
  isShopOwner: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  shopRole: ShopRole | null;
  isFirebaseShopOwner: boolean;
  isUnverifiedFirebaseOwner: boolean;
  isPasswordShopOwner: boolean;
  shopBearerToken: string | null;
  shopAdminUsername: string | null;
  shopStaffFullName: string | null;
  shopAuthSetupRequired: boolean | null;
  staffConfigured: boolean | null;
  shopAuthStatusLoading: boolean;
  shopServerAvailable: boolean | null;
  shopServerOfflineReason: ShopServerOfflineReason;
  configuredApiBaseUrl: string;
  shopAuthMode: ShopAuthMode | null;
  emailDeliveryConfigured: boolean;
  loginWelcome: LoginWelcomeState | null;
  dismissLoginWelcome: () => void;
  pendingResetLink: PendingResetLink | null;
  clearPendingResetLink: () => void;
  isCustomer: boolean;
  isPhoneOtpCustomer: boolean;
  isMobileCustomer: boolean;
  mobileCustomer: MobileCustomerSession | null;
  customerProfile: CustomerProfile | null;
  profileLoading: boolean;
  signingIn: boolean;
  sendingOtp: boolean;
  verifyingOtp: boolean;
  otpPhonePending: string | null;
  phoneOtpNeedsSetup: boolean;
  phoneOtpErrorKind: PhoneOtpErrorKind;
  googleSignInNeedsNewTab: boolean;
  unauthorizedDomainHost: string | null;
  authError: string | null;
  loginModalOpen: boolean;
  loginModalTab: LoginTab;
  openLoginModal: (tab?: LoginTab) => void;
  closeLoginModal: () => void;
  setLoginModalTab: (tab: LoginTab) => void;
  clearAuthError: () => void;
  refreshShopAuthStatus: () => Promise<boolean>;
  setupShopAdminCredentials: (username: string, password: string) => Promise<boolean>;
  signInWithShopCredentials: (username: string, password: string) => Promise<boolean>;
  signInShopOwnerWithEmailPassword: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; needsVerification?: boolean; error?: string }>;
  sendShopOwnerVerificationEmail: () => Promise<{ ok: boolean; message: string }>;
  signInWithStaffCredentials: (username: string, password: string) => Promise<boolean>;
  signInWithGoogle: (intent: LoginTab) => Promise<void>;
  signInWithGoogleRedirect: (intent: LoginTab) => Promise<void>;
  connectCloudOwnerSync: () => Promise<boolean>;
  sendCustomerPhoneOtp: (
    phone10Digits: string,
    verifier: RecaptchaVerifier
  ) => Promise<boolean>;
  verifyCustomerPhoneOtp: (otpCode: string) => Promise<boolean>;
  resetCustomerOtpFlow: () => void;
  signInWithMobileCustomer: (input: {
    name: string;
    phone: string;
    village?: string;
    showWelcome?: boolean;
  }) => MobileCustomerSession;
  signUpCustomerAccount: (input: {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    password: string;
  }) => Promise<{
    ok: boolean;
    alreadyExists?: boolean;
    customer?: {
      id: string;
      firstName?: string;
      lastName?: string;
      name: string;
      phone: string;
      email?: string;
      createdAt?: string;
    };
  }>;
  loginCustomerAccount: (input: {
    identifier: string;
    password: string;
  }) => Promise<boolean>;
  requestCustomerPasswordReset: (input: {
    email: string;
    phone: string;
  }) => Promise<{
    ok: boolean;
    delivery?: 'email' | 'preview';
    maskedEmail?: string;
    resetToken?: string;
  }>;
  requestAdminPasswordReset: (input: {
    email: string;
    useGoogleVerification?: boolean;
  }) => Promise<{
    ok: boolean;
    delivery?: 'email' | 'verified-google';
    maskedEmail?: string;
    resetToken?: string;
    requiresGoogleVerification?: boolean;
  }>;
  verifyResetToken: (
    token: string,
    type: 'customer' | 'admin'
  ) => Promise<{
    valid: boolean;
    maskedEmail?: string;
    accountType?: 'customer' | 'admin';
    error?: string;
  }>;
  completeCustomerPasswordReset: (input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: boolean; phone?: string; email?: string }>;
  completeAdminPasswordReset: (input: {
    token: string;
    newUsername?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: boolean; username?: string }>;
  changeAdminPassword: (input: {
    currentUsername?: string;
    currentPassword: string;
    newUsername?: string;
    newPassword: string;
    confirmPassword: string;
  }) => Promise<{ ok: boolean; username?: string }>;
  sendAdminFirebasePasswordResetEmail: () => Promise<{ ok: boolean; message: string }>;
  signOutAccount: () => Promise<void>;
}

const ShopAuthContext = createContext<ShopAuthContextValue | null>(null);

export function ShopAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [mobileCustomer, setMobileCustomer] = useState<MobileCustomerSession | null>(
    () => loadSavedMobileSession()
  );
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpConfirmation, setOtpConfirmation] = useState<ConfirmationResult | null>(null);
  const [otpPhonePending, setOtpPhonePending] = useState<string | null>(null);
  const [phoneOtpNeedsSetup, setPhoneOtpNeedsSetup] = useState(false);
  const [phoneOtpErrorKind, setPhoneOtpErrorKind] = useState<PhoneOtpErrorKind>(null);
  const [googleSignInNeedsNewTab, setGoogleSignInNeedsNewTab] = useState(false);
  const [unauthorizedDomainHost, setUnauthorizedDomainHost] = useState<string | null>(null);
  const [shopBearerToken, setShopBearerToken] = useState<string | null>(null);
  const [shopAdminUsername, setShopAdminUsername] = useState<string | null>(null);
  const [shopStaffFullName, setShopStaffFullName] = useState<string | null>(null);
  const [serverShopRole, setServerShopRole] = useState<ShopRole | null>(null);
  const [shopAuthSetupRequired, setShopAuthSetupRequired] = useState<boolean | null>(null);
  const [staffConfigured, setStaffConfigured] = useState<boolean | null>(null);
  const [shopAuthStatusLoading, setShopAuthStatusLoading] = useState(false);
  const [shopServerAvailable, setShopServerAvailable] = useState<boolean | null>(null);
  const [shopServerOfflineReason, setShopServerOfflineReason] =
    useState<ShopServerOfflineReason>(null);
  const configuredApiBaseUrl = getConfiguredApiBaseUrl();
  const [shopAuthMode, setShopAuthMode] = useState<ShopAuthMode | null>(null);
  const [emailDeliveryConfigured, setEmailDeliveryConfigured] = useState<boolean>(false);
  const [loginWelcome, setLoginWelcome] = useState<LoginWelcomeState | null>(null);
  const [pendingResetLink, setPendingResetLink] = useState<PendingResetLink | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const token = params.get('resetToken')?.trim() ?? '';
    const type = params.get('type') === 'admin' ? 'admin' : 'customer';
    return token ? { token, type } : null;
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginModalTab, setLoginModalTab] = useState<LoginTab>('login');

  const dismissLoginWelcome = () => setLoginWelcome(null);
  const clearPendingResetLink = () => {
    setPendingResetLink(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('resetToken') || url.searchParams.has('type')) {
        url.searchParams.delete('resetToken');
        url.searchParams.delete('type');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    }
  };

  const isFirebaseShopOwner = isShopOwnerUser(user);
  const isUnverifiedFirebaseOwner = Boolean(
    user &&
      !user.emailVerified &&
      (user.email ?? '').trim().toLowerCase() === SHOP_OWNER_EMAIL
  );
  const isPasswordShopOwner = Boolean(shopBearerToken && !isFirebaseShopOwner);
  const shopRole: ShopRole | null =
    shopBearerToken && serverShopRole === 'staff'
      ? 'staff'
      : isFirebaseShopOwner
        ? 'admin'
        : shopBearerToken
          ? (serverShopRole ?? 'admin')
          : null;
  const isAdmin = shopRole === 'admin';
  const isStaff = shopRole === 'staff';
  const isShopOwner = isAdmin || isStaff;
  const isGoogleCustomer = Boolean(user && !isShopOwner && user.emailVerified);
  const isPhoneOtpCustomer = Boolean(user && !isShopOwner && Boolean(user.phoneNumber));
  const isVerifiedFirebaseCustomer = isGoogleCustomer || isPhoneOtpCustomer;
  const isMobileCustomer = Boolean(
    !isShopOwner && !isVerifiedFirebaseCustomer && mobileCustomer
  );
  const isCustomer = isVerifiedFirebaseCustomer || isMobileCustomer;
  const isAuthenticated = isShopOwner || isCustomer;

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setCustomerProfile(null);
        setProfileLoading(false);
        setAuthError(null);
      } else if (
        !nextUser.emailVerified &&
        (nextUser.email ?? '').trim().toLowerCase() === SHOP_OWNER_EMAIL
      ) {
        setAuthError(
          `Your Shop Owner email (${SHOP_OWNER_EMAIL}) is not yet verified in Firebase. Please verify your email link or sign in with Google to enable Firestore cloud saving.`
        );
      } else if (!nextUser.emailVerified && !nextUser.phoneNumber) {
        setAuthError('Please sign in with your verified mobile OTP or registered account.');
      } else {
        setMobileCustomer(null);
        setOtpConfirmation(null);
        setOtpPhonePending(null);
        try {
          localStorage.removeItem(MOBILE_SESSION_KEY);
        } catch {
          // Ignore storage error
        }
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;
    getRedirectResult(auth)
      .then((result) => {
        if (!active || !result?.user) return;
        let intent: LoginTab = 'login';
        try {
          const saved = sessionStorage.getItem(GOOGLE_REDIRECT_INTENT_KEY);
          sessionStorage.removeItem(GOOGLE_REDIRECT_INTENT_KEY);
          if (saved === 'shop') intent = 'shop';
        } catch {
          // Ignore storage error
        }

        const signedInUser = result.user;
        if (intent === 'shop' && !isShopOwnerUser(signedInUser)) {
          setLoginModalTab('shop');
          setLoginModalOpen(true);
          setAuthError(
            `Signed in as ${signedInUser.email ?? 'customer'} (Customer Mode). Only ${SHOP_OWNER_EMAIL} can unlock the Shop Billing Counter.`
          );
          return;
        }

        setLoginModalOpen(false);
        setLoginWelcome({
          visible: true,
          name: signedInUser.displayName || signedInUser.email || 'Member',
          roleLabel: isShopOwnerUser(signedInUser) ? 'Admin Portal' : 'Customer Portal',
        });
        setTimeout(() => {
          const targetId = isShopOwnerUser(signedInUser) ? 'billing' : 'customer-portal';
          document.getElementById(targetId)?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 150);
      })
      .catch((error) => {
        if (!active) return;
        try {
          sessionStorage.removeItem(GOOGLE_REDIRECT_INTENT_KEY);
        } catch {
          // Ignore storage error
        }
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: string }).code)
            : '';
        if (code && !code.includes('popup-closed-by-user')) {
          const mapped = mapGoogleAuthError(error);
          setAuthError(mapped.message);
          setGoogleSignInNeedsNewTab(mapped.needsNewTab);
          setUnauthorizedDomainHost(mapped.unauthorizedHost);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || !isVerifiedFirebaseCustomer) {
      setCustomerProfile(null);
      setProfileLoading(false);
      return;
    }

    setProfileLoading(true);
    const unsubProfile = subscribeToOwnCustomerProfile(user.uid, (profile) => {
      setCustomerProfile(profile);
      setProfileLoading(false);
    });
    return () => unsubProfile();
  }, [user, isVerifiedFirebaseCustomer]);

  const openLoginModal = (tab: LoginTab = 'login') => {
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setPhoneOtpErrorKind(null);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    setLoginModalTab(tab);
    setLoginModalOpen(true);
  };

  const closeLoginModal = () => {
    setLoginModalOpen(false);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setPhoneOtpErrorKind(null);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
  };

  const resetCustomerOtpFlow = () => {
    setOtpConfirmation(null);
    setOtpPhonePending(null);
    setPhoneOtpNeedsSetup(false);
    setPhoneOtpErrorKind(null);
    setUnauthorizedDomainHost(null);
    setAuthError(null);
  };

  const sendCustomerPhoneOtp = async (
    phoneInputValue: string,
    verifier: RecaptchaVerifier
  ): Promise<boolean> => {
    const validationError = getIndianMobileValidationError(phoneInputValue);
    const e164Phone = formatIndianE164(phoneInputValue);
    if (validationError || !e164Phone) {
      setPhoneOtpErrorKind('invalid_phone');
      setPhoneOtpNeedsSetup(false);
      setAuthError(
        validationError ||
          'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.'
      );
      return false;
    }

    const cleanPhone = normalizeIndianPhone(phoneInputValue);
    setSendingOtp(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setPhoneOtpErrorKind(null);
    setUnauthorizedDomainHost(null);
    try {
      await verifier.render();
      const confirmation = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setOtpConfirmation(confirmation);
      setOtpPhonePending(cleanPhone);
      return true;
    } catch (error) {
      const diag = diagnosePhoneAuthError(error);
      setPhoneOtpErrorKind(diag.kind);
      setPhoneOtpNeedsSetup(diag.needsSetup);
      if (diag.unauthorizedHost) {
        setUnauthorizedDomainHost(diag.unauthorizedHost);
      }
      setAuthError(diag.message);
      return false;
    } finally {
      setSendingOtp(false);
    }
  };

  const verifyCustomerPhoneOtp = async (otpCode: string): Promise<boolean> => {
    const cleanOtp = otpCode.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setPhoneOtpErrorKind('invalid_code');
      setAuthError('Please enter the 6-digit OTP sent to your mobile.');
      return false;
    }
    if (!otpConfirmation) {
      setPhoneOtpErrorKind('expired');
      setAuthError('OTP session expired. Please request a new OTP.');
      return false;
    }

    setVerifyingOtp(true);
    setAuthError(null);
    setPhoneOtpErrorKind(null);
    try {
      const credential = await otpConfirmation.confirm(cleanOtp);
      setOtpConfirmation(null);
      setOtpPhonePending(null);
      setPhoneOtpNeedsSetup(false);
      setPhoneOtpErrorKind(null);
      setLoginModalOpen(false);
      setLoginWelcome({
        visible: true,
        name: credential.user.phoneNumber || 'Customer',
        roleLabel: 'Customer Portal',
      });
      setTimeout(() => {
        document.getElementById('customer-portal')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 150);
      return true;
    } catch (error) {
      const diag = diagnosePhoneAuthError(error);
      setPhoneOtpErrorKind(diag.kind);
      setAuthError(diag.message);
      return false;
    } finally {
      setVerifyingOtp(false);
    }
  };

  const signInWithMobileCustomer = (input: {
    name: string;
    phone: string;
    village?: string;
    showWelcome?: boolean;
  }): MobileCustomerSession => {
    const cleanPhone = input.phone.replace(/\D/g, '').slice(-10);
    const session: MobileCustomerSession = {
      id: `mob-${cleanPhone}`,
      name: input.name.trim(),
      phone: cleanPhone,
      village: (input.village ?? '').trim(),
      createdAt: new Intl.DateTimeFormat('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(new Date()),
    };
    setMobileCustomer(session);
    setAuthError(null);
    setLoginModalOpen(false);
    if (input.showWelcome) {
      setLoginWelcome({
        visible: true,
        name: session.name,
        roleLabel: 'Customer Portal',
      });
    }
    try {
      localStorage.setItem(MOBILE_SESSION_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage error
    }
    setTimeout(() => {
      document.getElementById('customer-portal')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 150);
    return session;
  };

  const applyCustomerAccountSession = (customer: {
    id: string;
    firstName?: string;
    lastName?: string;
    name: string;
    phone: string;
    email?: string;
    village?: string;
    createdAt?: string;
  }) => {
    const session: MobileCustomerSession = {
      id: customer.id || `cust-${customer.phone}`,
      firstName: customer.firstName,
      lastName: customer.lastName,
      name: customer.name.trim(),
      phone: customer.phone,
      email: customer.email,
      village: (customer.village ?? '').trim(),
      createdAt: customer.createdAt || 'Today',
    };
    setMobileCustomer(session);
    setAuthError(null);
    setLoginModalOpen(false);
    setLoginWelcome({
      visible: true,
      name: session.name,
      roleLabel: 'Customer Portal',
    });
    try {
      localStorage.setItem(MOBILE_SESSION_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage error
    }
    setTimeout(() => {
      document.getElementById('customer-portal')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 150);
  };

  const signUpCustomerAccount = async (input: {
    firstName: string;
    lastName: string;
    phone: string;
    email: string;
    password: string;
  }): Promise<{
    ok: boolean;
    alreadyExists?: boolean;
    customer?: {
      id: string;
      firstName?: string;
      lastName?: string;
      name: string;
      phone: string;
      email?: string;
      createdAt?: string;
    };
  }> => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const res = await fetch(apiUrl('/api/customer-auth/signup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: input.firstName.trim(),
          lastName: input.lastName.trim(),
          phone: input.phone,
          email: input.email.trim(),
          password: input.password,
        }),
      });
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        setAuthError(
          'Account signup server is offline on this host. Please try again or use Mobile SMS OTP / Quick Mobile Access.'
        );
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        customer?: {
          id: string;
          firstName?: string;
          lastName?: string;
          name: string;
          phone: string;
          email?: string;
          createdAt?: string;
        };
        error?: string;
        alreadyExists?: boolean;
      };
      if (!res.ok || !data.customer) {
        setAuthError(data.error || 'Could not create customer account.');
        return { ok: false, alreadyExists: Boolean(data.alreadyExists) };
      }
      // Do NOT auto-login; return created customer so UI shows ID & Password and switches to Login
      return { ok: true, customer: data.customer };
    } catch {
      setAuthError('Unable to reach the signup server. Please try again.');
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const loginCustomerAccount = async (input: {
    identifier: string;
    password: string;
  }): Promise<boolean> => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const res = await fetch(apiUrl('/api/customer-auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: input.identifier.trim(),
          password: input.password,
        }),
      });
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        setAuthError(
          'Login server is offline on this host. Please use Mobile SMS OTP or Quick Mobile Access below.'
        );
        return false;
      }
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        customer?: {
          id: string;
          firstName?: string;
          lastName?: string;
          name: string;
          phone: string;
          email?: string;
          village?: string;
          createdAt?: string;
        };
        error?: string;
      };
      if (!res.ok || !data.token || !data.customer) {
        setAuthError(data.error || 'Invalid Mobile Number / Email ID or password.');
        return false;
      }
      applyCustomerAccountSession(data.customer);
      return true;
    } catch {
      setAuthError('Unable to reach the login server. Please try again.');
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const requestCustomerPasswordReset = async (input: {
    email: string;
    phone: string;
  }): Promise<{
    ok: boolean;
    delivery?: 'email' | 'preview';
    maskedEmail?: string;
    resetToken?: string;
  }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/customer-auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: input.email.trim(),
          phone: input.phone.trim(),
        }),
      });
      if (!isJsonResponse(res)) {
        setAuthError('Password reset server is unavailable on this host.');
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        delivery?: 'email' | 'preview';
        maskedEmail?: string;
        resetToken?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'Could not verify your Email ID and Mobile Number.');
        return { ok: false };
      }
      return {
        ok: true,
        delivery: data.delivery,
        maskedEmail: data.maskedEmail,
        resetToken: data.resetToken,
      };
    } catch {
      setAuthError('Unable to reach the password reset server. Please try again.');
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const requestAdminPasswordReset = async (input: {
    email: string;
    useGoogleVerification?: boolean;
  }): Promise<{
    ok: boolean;
    delivery?: 'email' | 'verified-google';
    maskedEmail?: string;
    resetToken?: string;
    requiresGoogleVerification?: boolean;
  }> => {
    setSigningIn(true);
    setAuthError(null);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      let firebaseIdToken = '';
      if (input.useGoogleVerification) {
        if (auth.currentUser && isShopOwnerUser(auth.currentUser)) {
          firebaseIdToken = await auth.currentUser.getIdToken();
        } else {
          const credential = await signInWithPopup(auth, googleProvider);
          const signedInUser = credential.user;
          if (!isShopOwnerUser(signedInUser)) {
            setAuthError(
              `Signed in as ${signedInUser.email ?? 'other account'}. Please verify using ${SHOP_OWNER_EMAIL}.`
            );
            return { ok: false };
          }
          firebaseIdToken = await signedInUser.getIdToken();
        }
      }

      const res = await fetch(apiUrl('/api/shop-auth/forgot-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: input.email.trim(),
          ...(firebaseIdToken ? { firebaseIdToken } : {}),
        }),
      });
      if (!isJsonResponse(res)) {
        setAuthError('Admin password reset server is unavailable on this host.');
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        delivery?: 'email' | 'verified-google';
        maskedEmail?: string;
        resetToken?: string;
        requiresGoogleVerification?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'Unable to verify Admin Email ID.');
        return {
          ok: false,
          requiresGoogleVerification: Boolean(data.requiresGoogleVerification),
        };
      }
      return {
        ok: true,
        delivery: data.delivery,
        maskedEmail: data.maskedEmail,
        resetToken: data.resetToken,
      };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      if (code && !code.includes('popup-closed-by-user')) {
        const mapped = mapGoogleAuthError(error);
        setAuthError(mapped.message);
        setGoogleSignInNeedsNewTab(mapped.needsNewTab);
        setUnauthorizedDomainHost(mapped.unauthorizedHost);
      } else {
        setAuthError('Unable to process Admin password reset right now.');
      }
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const verifyResetToken = async (
    token: string,
    type: 'customer' | 'admin'
  ): Promise<{
    valid: boolean;
    maskedEmail?: string;
    accountType?: 'customer' | 'admin';
    error?: string;
  }> => {
    try {
      const res = await fetch(
        apiUrl(
          `/api/auth/verify-reset-token?token=${encodeURIComponent(token)}&type=${encodeURIComponent(type)}`
        ),
        { cache: 'no-store' }
      );
      if (!isJsonResponse(res)) {
        return { valid: false, error: 'Verification service is offline.' };
      }
      const data = (await res.json().catch(() => ({}))) as {
        valid?: boolean;
        maskedEmail?: string;
        accountType?: 'customer' | 'admin';
        error?: string;
      };
      return {
        valid: Boolean(res.ok && data.valid),
        maskedEmail: data.maskedEmail,
        accountType: data.accountType,
        error: data.error,
      };
    } catch {
      return { valid: false, error: 'Unable to verify reset link.' };
    }
  };

  const completeCustomerPasswordReset = async (input: {
    token: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ ok: boolean; phone?: string; email?: string }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/customer-auth/reset-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!isJsonResponse(res)) {
        setAuthError('Password reset server is unavailable.');
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        phone?: string;
        email?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'Could not update password.');
        return { ok: false };
      }
      return { ok: true, phone: data.phone, email: data.email };
    } catch {
      setAuthError('Unable to reach the server to reset password.');
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const completeAdminPasswordReset = async (input: {
    token: string;
    newUsername?: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ ok: boolean; username?: string }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await fetch(apiUrl('/api/shop-auth/reset-password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      if (!isJsonResponse(res)) {
        setAuthError('Admin password reset server is unavailable.');
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        username?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'Could not update admin password.');
        return { ok: false };
      }
      await refreshShopAuthStatus();
      return { ok: true, username: data.username };
    } catch {
      setAuthError('Unable to reach the server to reset admin password.');
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const changeAdminPassword = async (input: {
    currentUsername?: string;
    currentPassword: string;
    newUsername?: string;
    newPassword: string;
    confirmPassword: string;
  }): Promise<{ ok: boolean; username?: string }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (shopBearerToken) {
        headers.Authorization = `Bearer ${shopBearerToken}`;
      }
      const res = await fetch(apiUrl('/api/admin/change-password'), {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      if (!isJsonResponse(res)) {
        setAuthError('Admin password change server is unavailable.');
        return { ok: false };
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        username?: string;
        token?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'Could not update admin password.');
        return { ok: false };
      }
      if (data.token && data.username) {
        setShopBearerToken(data.token);
        setShopAdminUsername(data.username);
      }
      // Best-effort sync to Firebase Auth if signed in as Shop Owner via Email/Password
      if (
        auth.currentUser &&
        isShopOwnerUser(auth.currentUser) &&
        auth.currentUser.providerData.some((p) => p.providerId === 'password')
      ) {
        void updatePassword(auth.currentUser, input.newPassword).catch(() => {
          // Non-fatal: server-side Admin password has already been securely updated
        });
      }
      await refreshShopAuthStatus();
      return { ok: true, username: data.username };
    } catch {
      setAuthError('Unable to reach the server to change admin password.');
      return { ok: false };
    } finally {
      setSigningIn(false);
    }
  };

  const sendAdminFirebasePasswordResetEmail = async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await sendPasswordResetEmail(auth, SHOP_OWNER_EMAIL);
      return {
        ok: true,
        message: `Firebase password reset email sent to ${SHOP_OWNER_EMAIL}. Check your inbox (and spam folder).`,
      };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code).toLowerCase()
          : '';
      if (code.includes('user-not-found') || code.includes('operation-not-allowed')) {
        return {
          ok: false,
          message:
            'Firebase Email/Password sign-in is not configured for this account. Use "Verify Owner Identity via Firebase" above to recover your Admin password.',
        };
      }
      return {
        ok: false,
        message:
          'Could not send Firebase reset email right now. Use "Verify Owner Identity via Firebase" above instead.',
      };
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogleRedirect = async (intent: LoginTab) => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      try {
        sessionStorage.setItem(GOOGLE_REDIRECT_INTENT_KEY, intent);
      } catch {
        // Ignore storage error
      }
      await signInWithRedirect(auth, googleProvider);
    } catch (error) {
      const mapped = mapGoogleAuthError(error);
      setAuthError(mapped.message);
      setGoogleSignInNeedsNewTab(mapped.needsNewTab);
      setUnauthorizedDomainHost(mapped.unauthorizedHost);
    } finally {
      setSigningIn(false);
    }
  };

  const connectCloudOwnerSync = async (): Promise<boolean> => {
    setSigningIn(true);
    setAuthError(null);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      if (auth.currentUser && isShopOwnerUser(auth.currentUser)) {
        return true;
      }
      const credential = await signInWithPopup(auth, ownerGoogleProvider);
      const signedInUser = credential.user;
      if (!isShopOwnerUser(signedInUser)) {
        setAuthError(
          `Signed in as ${signedInUser.email ?? 'other account'}. Please sign in with ${SHOP_OWNER_EMAIL} to enable Cloud Firestore Backup.`
        );
        return false;
      }
      setUser(signedInUser);
      return true;
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      if (!code.includes('popup-closed-by-user')) {
        const mapped = mapGoogleAuthError(error);
        setAuthError(mapped.message);
        setGoogleSignInNeedsNewTab(mapped.needsNewTab);
        setUnauthorizedDomainHost(mapped.unauthorizedHost);
      }
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithGoogle = async (intent: LoginTab) => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const credential = await signInWithPopup(auth, googleProvider);
      const signedInUser = credential.user;

      if (intent === 'shop') {
        if (isShopOwnerUser(signedInUser)) {
          if (serverShopRole === 'staff') {
            setShopBearerToken(null);
            setServerShopRole(null);
            setShopStaffFullName(null);
          }
          setLoginModalOpen(false);
          setLoginWelcome({
            visible: true,
            name: signedInUser.displayName || 'Shop Owner',
            roleLabel: 'Admin Portal',
          });
          setTimeout(() => {
            document.getElementById('billing')?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            });
          }, 150);
        } else {
          const attemptedEmail = signedInUser.email ?? 'this Google account';
          try {
            await signOut(auth);
          } catch {
            // Ignore sign-out error
          }
          setAuthError(
            `Access denied for ${attemptedEmail}. Please sign in with the authorized Shop Owner Google account (${SHOP_OWNER_EMAIL}) to open the Admin Portal.`
          );
        }
      } else {
        setLoginModalOpen(false);
        setLoginWelcome({
          visible: true,
          name: signedInUser.displayName || signedInUser.email || 'Member',
          roleLabel: isShopOwnerUser(signedInUser) ? 'Admin Portal' : 'Customer Portal',
        });
        setTimeout(() => {
          const targetId = isShopOwnerUser(signedInUser) ? 'billing' : 'customer-portal';
          document.getElementById(targetId)?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }, 150);
      }
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code)
          : '';
      const isTopLevelWindow =
        typeof window !== 'undefined' && window.self === window.top;

      if (code.includes('popup-blocked') && isTopLevelWindow) {
        try {
          sessionStorage.setItem(GOOGLE_REDIRECT_INTENT_KEY, intent);
        } catch {
          // Ignore storage error
        }
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectError) {
          const mapped = mapGoogleAuthError(redirectError);
          setAuthError(mapped.message);
          setGoogleSignInNeedsNewTab(mapped.needsNewTab);
          setUnauthorizedDomainHost(mapped.unauthorizedHost);
        }
      } else if (!code.includes('popup-closed-by-user')) {
        const mapped = mapGoogleAuthError(error);
        setAuthError(mapped.message);
        setGoogleSignInNeedsNewTab(mapped.needsNewTab);
        setUnauthorizedDomainHost(mapped.unauthorizedHost);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const isJsonResponse = (res: Response): boolean => {
    const contentType = res.headers.get('content-type') ?? '';
    return contentType.toLowerCase().includes('application/json');
  };

  const refreshShopAuthStatus = async (): Promise<boolean> => {
    setShopAuthStatusLoading(true);
    const statusUrl = apiUrl('/api/shop-auth/status');
    try {
      let res = await fetch(statusUrl, { cache: 'no-store' }).catch(
        () => null
      );
      if (!res || res.status >= 500) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        res = await fetch(statusUrl, { cache: 'no-store' }).catch(
          () => null
        );
      }
      if (!res) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('unreachable');
        return false;
      }
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        return false;
      }
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { code?: string };
        setShopServerAvailable(false);
        setShopServerOfflineReason(
          errBody.code === 'BACKEND_URL_NOT_CONFIGURED' ? 'not_configured' : 'unreachable'
        );
        return false;
      }
      const data = (await res.json()) as {
        setupRequired?: boolean;
        mode?: ShopAuthMode;
        staffConfigured?: boolean;
        emailDeliveryConfigured?: boolean;
      };
      setShopServerAvailable(true);
      setShopServerOfflineReason(null);
      setShopAuthSetupRequired(Boolean(data.setupRequired));
      setStaffConfigured(
        typeof data.staffConfigured === 'boolean' ? data.staffConfigured : null
      );
      setShopAuthMode(data.mode ?? null);
      setEmailDeliveryConfigured(Boolean(data.emailDeliveryConfigured));
      return true;
    } catch {
      setShopServerAvailable(false);
      setShopServerOfflineReason('unreachable');
      return false;
    } finally {
      setShopAuthStatusLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || loginModalOpen) {
      void refreshShopAuthStatus();
    }
  }, [isAuthenticated, loginModalOpen, loginModalTab]);

  useEffect(() => {
    if (!isFirebaseShopOwner || !user || shopBearerToken) {
      return;
    }

    let active = true;
    const syncOwnerBackendSession = async () => {
      try {
        const firebaseIdToken = await user.getIdToken();
        if (!active || !firebaseIdToken) return;
        const res = await fetch(apiUrl('/api/shop-auth/firebase-owner-login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ firebaseIdToken }),
        }).catch(() => null);
        if (!active || !res || !isJsonResponse(res) || !res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          token?: string;
          username?: string;
          role?: ShopRole;
        };
        if (!active || !data.token) return;
        setShopBearerToken(data.token);
        setShopAdminUsername(data.username || SHOP_OWNER_EMAIL);
        setServerShopRole(data.role === 'staff' ? 'staff' : 'admin');
        setShopServerAvailable(true);
        setShopServerOfflineReason(null);
      } catch {
        // Non-fatal: Firebase client Cloud Sync remains active even if Node backend is unreachable
      }
    };

    void syncOwnerBackendSession();
    return () => {
      active = false;
    };
  }, [isFirebaseShopOwner, user, shopBearerToken, shopServerAvailable]);

  const completePasswordShopLogin = (
    token: string,
    username: string,
    role: ShopRole,
    fullName?: string
  ) => {
    setShopBearerToken(token);
    setShopAdminUsername(username);
    setShopStaffFullName(fullName || username);
    setServerShopRole(role);
    if (role === 'admin') {
      setShopAuthSetupRequired(false);
    }
    setShopServerAvailable(true);
    setMobileCustomer(null);
    setOtpConfirmation(null);
    setOtpPhonePending(null);
    try {
      localStorage.removeItem(MOBILE_SESSION_KEY);
    } catch {
      // Ignore storage error
    }
    setLoginModalOpen(false);
    setLoginWelcome({
      visible: true,
      name: fullName || username,
      roleLabel: role === 'admin' ? 'Admin Portal' : 'Staff Counter Portal',
    });
    setTimeout(() => {
      const targetId = role === 'staff' ? 'staff-workspace' : 'billing';
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 150);
  };

  const setupShopAdminCredentials = async (
    username: string,
    password: string
  ): Promise<boolean> => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const res = await fetch(apiUrl('/api/shop-auth/setup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        setAuthError(
          'Shop login API (/api/shop-auth/setup) did not return JSON on this host. Please check your Vercel /api deployment and retry.'
        );
        return false;
      }
      setShopServerAvailable(true);
      setShopServerOfflineReason(null);
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        role?: ShopRole;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Could not set up shop admin account.');
        await refreshShopAuthStatus();
        return false;
      }
      completePasswordShopLogin(
        data.token,
        data.username || username.trim(),
        data.role === 'staff' ? 'staff' : 'admin'
      );
      return true;
    } catch {
      setShopServerAvailable(false);
      setShopServerOfflineReason('unreachable');
      setAuthError('Unable to reach the shop login server. Please try again.');
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const signInShopOwnerWithEmailPassword = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; needsVerification?: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      const msg = 'Please enter both your Shop Owner email and password.';
      setAuthError(msg);
      return { ok: false, error: msg };
    }
    if (cleanEmail !== SHOP_OWNER_EMAIL) {
      const msg = `Only the registered Shop Owner email (${SHOP_OWNER_EMAIL}) can unlock Cloud Firestore billing.`;
      setAuthError(msg);
      return { ok: false, error: msg };
    }

    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      try {
        await credential.user.reload();
      } catch {
        // Ignore reload network hiccup
      }
      const refreshedUser = auth.currentUser ?? credential.user;
      if (!refreshedUser.emailVerified) {
        const msg = `Signed in as ${SHOP_OWNER_EMAIL}, but email is not verified yet in Firebase. Click "Send Verification Email" or use "Sign in with Google" for instant Firestore sync.`;
        setAuthError(msg);
        return { ok: false, needsVerification: true, error: msg };
      }

      setUser(refreshedUser);
      setLoginModalOpen(false);
      setLoginWelcome({
        visible: true,
        name: refreshedUser.displayName || 'Shop Owner',
        roleLabel: 'Admin Portal (Firestore Cloud Sync)',
      });
      return { ok: true };
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: string }).code).toLowerCase()
          : '';
      let msg = 'Could not sign in with Shop Owner email & password. Please check your credentials and try again.';
      if (
        code.includes('invalid-credential') ||
        code.includes('wrong-password') ||
        code.includes('user-not-found')
      ) {
        msg = `Invalid Firebase password for ${SHOP_OWNER_EMAIL}. If you normally sign in with Google, use "Sign in with Google" or set an Email/Password in Firebase Authentication.`;
      } else if (code.includes('operation-not-allowed')) {
        msg =
          'Email/Password sign-in is not enabled in Firebase Authentication yet. Enable Email/Password in Firebase Console or use "Sign in with Google".';
      } else if (code.includes('too-many-requests')) {
        msg = 'Too many sign-in attempts. Please wait a few minutes or sign in with Google.';
      } else if (code.includes('network-request-failed')) {
        msg = 'Network error while connecting to Firebase Authentication. Please check your internet connection.';
      }
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setSigningIn(false);
    }
  };

  const sendShopOwnerVerificationEmail = async (): Promise<{ ok: boolean; message: string }> => {
    const current = auth.currentUser;
    if (!current || (current.email ?? '').trim().toLowerCase() !== SHOP_OWNER_EMAIL) {
      return {
        ok: false,
        message: `Sign in with ${SHOP_OWNER_EMAIL} first to send a verification email.`,
      };
    }
    try {
      await sendEmailVerification(current);
      return {
        ok: true,
        message: `Verification link sent to ${SHOP_OWNER_EMAIL}. Open the link in your inbox, then refresh or sign in again.`,
      };
    } catch {
      return {
        ok: false,
        message:
          'Could not send verification email right now. You can sign in instantly with Google instead.',
      };
    }
  };

  const signInWithShopCredentials = async (
    username: string,
    password: string
  ): Promise<boolean> => {
    const cleanInput = username.trim();
    if (!cleanInput || !password) {
      setAuthError('Please enter both Admin username and password.');
      return false;
    }

    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const res = await fetch(apiUrl('/api/admin/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: cleanInput, password }),
      });
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        setAuthError(
          'Admin login API (/api/admin/login) did not respond with JSON on this host. Please check your Vercel /api deployment and retry.'
        );
        return false;
      }
      setShopServerAvailable(true);
      setShopServerOfflineReason(null);
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        role?: ShopRole;
        firebaseOwnerEmail?: string;
        error?: string;
      };
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Incorrect Admin username or password.');
        return false;
      }

      // Automatic Firebase Cloud Sync attach right on Admin login:
      // 1) Try Firebase Email/Password mapping first
      // 2) If unavailable, seamlessly connect via ownerGoogleProvider (pre-hinted to SHOP_OWNER_EMAIL)
      const mappedOwnerEmail = (data.firebaseOwnerEmail || SHOP_OWNER_EMAIL)
        .trim()
        .toLowerCase();
      if (
        mappedOwnerEmail === SHOP_OWNER_EMAIL &&
        (!auth.currentUser || !isShopOwnerUser(auth.currentUser))
      ) {
        let firebaseConnected = false;
        try {
          const cred = await signInWithEmailAndPassword(auth, mappedOwnerEmail, password);
          if (cred.user && isShopOwnerUser(cred.user)) {
            setUser(cred.user);
            firebaseConnected = true;
          }
        } catch {
          // Email/Password may not be enabled for the Google-based owner account; fall back automatically
        }
        if (!firebaseConnected) {
          try {
            const googleCred = await signInWithPopup(auth, ownerGoogleProvider);
            if (googleCred.user && isShopOwnerUser(googleCred.user)) {
              setUser(googleCred.user);
            }
          } catch {
            // Non-fatal: Admin Portal login succeeds; Cloud Sync banner remains available if popup was closed
          }
        }
      }

      completePasswordShopLogin(
        data.token,
        data.username || cleanInput,
        'admin'
      );
      return true;
    } catch {
      setShopServerAvailable(false);
      setShopServerOfflineReason('unreachable');
      setAuthError('Unable to reach the shop login server. Please try again.');
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const signInWithStaffCredentials = async (
    username: string,
    password: string
  ): Promise<boolean> => {
    setSigningIn(true);
    setAuthError(null);
    setPhoneOtpNeedsSetup(false);
    setGoogleSignInNeedsNewTab(false);
    setUnauthorizedDomainHost(null);
    try {
      const res = await fetch(apiUrl('/api/shop-auth/staff-login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (!isJsonResponse(res)) {
        setShopServerAvailable(false);
        setShopServerOfflineReason('html_response');
        setAuthError(
          'Staff login API (/api/shop-auth/staff-login) did not respond with JSON on this host. Check your Vercel /api deployment and try again.'
        );
        return false;
      }
      setShopServerAvailable(true);
      setShopServerOfflineReason(null);
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        username?: string;
        fullName?: string;
        role?: ShopRole;
        error?: string;
        staffSetupRequired?: boolean;
      };
      if (data.staffSetupRequired) {
        setStaffConfigured(false);
      }
      if (!res.ok || !data.token) {
        setAuthError(data.error || 'Incorrect staff username or password.');
        return false;
      }
      completePasswordShopLogin(
        data.token,
        data.username || username.trim(),
        'staff',
        data.fullName || data.username || username.trim()
      );
      return true;
    } catch {
      setShopServerAvailable(false);
      setShopServerOfflineReason('unreachable');
      setAuthError('Unable to reach the staff login server. Please try again.');
      return false;
    } finally {
      setSigningIn(false);
    }
  };

  const signOutAccount = async () => {
    setAuthError(null);
    setLoginWelcome(null);
    setShopBearerToken(null);
    setShopAdminUsername(null);
    setShopStaffFullName(null);
    setServerShopRole(null);
    setMobileCustomer(null);
    setOtpConfirmation(null);
    setOtpPhonePending(null);
    try {
      localStorage.removeItem(MOBILE_SESSION_KEY);
    } catch {
      // Ignore storage error
    }
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
      setCustomerProfile(null);
    } catch {
      setAuthError('Unable to sign out right now.');
    }
  };

  const value = useMemo<ShopAuthContextValue>(
    () => ({
      user,
      authReady,
      isAuthenticated,
      isShopOwner,
      isAdmin,
      isStaff,
      shopRole,
      isFirebaseShopOwner,
      isUnverifiedFirebaseOwner,
      isPasswordShopOwner,
      shopBearerToken,
      shopAdminUsername,
      shopStaffFullName,
      shopAuthSetupRequired,
      staffConfigured,
      shopAuthStatusLoading,
      shopServerAvailable,
      shopServerOfflineReason,
      configuredApiBaseUrl,
      shopAuthMode,
      emailDeliveryConfigured,
      loginWelcome,
      dismissLoginWelcome,
      pendingResetLink,
      clearPendingResetLink,
      isCustomer,
      isPhoneOtpCustomer,
      isMobileCustomer,
      mobileCustomer,
      customerProfile,
      profileLoading,
      signingIn,
      sendingOtp,
      verifyingOtp,
      otpPhonePending,
      phoneOtpNeedsSetup,
      phoneOtpErrorKind,
      googleSignInNeedsNewTab,
      unauthorizedDomainHost,
      authError,
      loginModalOpen,
      loginModalTab,
      openLoginModal,
      closeLoginModal,
      setLoginModalTab,
      clearAuthError: () => {
        setAuthError(null);
        setPhoneOtpNeedsSetup(false);
        setPhoneOtpErrorKind(null);
        setGoogleSignInNeedsNewTab(false);
        setUnauthorizedDomainHost(null);
      },
      refreshShopAuthStatus,
      setupShopAdminCredentials,
      signInWithShopCredentials,
      signInShopOwnerWithEmailPassword,
      sendShopOwnerVerificationEmail,
      signInWithStaffCredentials,
      signInWithGoogle,
      signInWithGoogleRedirect,
      connectCloudOwnerSync,
      sendCustomerPhoneOtp,
      verifyCustomerPhoneOtp,
      resetCustomerOtpFlow,
      signInWithMobileCustomer,
      signUpCustomerAccount,
      loginCustomerAccount,
      requestCustomerPasswordReset,
      requestAdminPasswordReset,
      verifyResetToken,
      completeCustomerPasswordReset,
      completeAdminPasswordReset,
      changeAdminPassword,
      sendAdminFirebasePasswordResetEmail,
      signOutAccount,
    }),
    [
      user,
      authReady,
      isAuthenticated,
      isShopOwner,
      isAdmin,
      isStaff,
      shopRole,
      isFirebaseShopOwner,
      isUnverifiedFirebaseOwner,
      isPasswordShopOwner,
      shopBearerToken,
      shopAdminUsername,
      shopStaffFullName,
      shopAuthSetupRequired,
      staffConfigured,
      shopAuthStatusLoading,
      shopServerAvailable,
      shopServerOfflineReason,
      configuredApiBaseUrl,
      shopAuthMode,
      emailDeliveryConfigured,
      loginWelcome,
      pendingResetLink,
      isCustomer,
      isPhoneOtpCustomer,
      isMobileCustomer,
      mobileCustomer,
      customerProfile,
      profileLoading,
      signingIn,
      sendingOtp,
      verifyingOtp,
      otpPhonePending,
      phoneOtpNeedsSetup,
      phoneOtpErrorKind,
      googleSignInNeedsNewTab,
      unauthorizedDomainHost,
      authError,
      loginModalOpen,
      loginModalTab,
    ]
  );

  return (
    <ShopAuthContext.Provider value={value}>{children}</ShopAuthContext.Provider>
  );
}

export function useShopAuth(): ShopAuthContextValue {
  const ctx = useContext(ShopAuthContext);
  if (!ctx) {
    throw new Error('useShopAuth must be used inside ShopAuthProvider');
  }
  return ctx;
}
