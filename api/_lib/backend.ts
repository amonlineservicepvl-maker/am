import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
const IS_PRODUCTION =
  IS_VERCEL ||
  process.env.NODE_ENV === 'production' ||
  process.env.npm_lifecycle_event === 'start';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const VERCEL_PRODUCTION_ORIGIN = 'https://am-online-service-centre.vercel.app';
const SHOP_OWNER_EMAIL = 'amonlineservicepvl@gmail.com';
const INITIAL_ADMIN_USERNAME = 'amabi2000';
const INITIAL_ADMIN_SALT = '3103a77f1d3b15f00b88cb4f6f4db0c6';
const INITIAL_ADMIN_PASSWORD_HASH =
  '5a49d97151cef74c9f5e2d7b739bc05db3361c90005847128498b2b91510bd257fc4072e353ffeb3d7e7d0d7c257f159e369d0c8dfb5afcff49801ee1aa80675';

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.SHOP_DATA_DIR?.trim(),
    IS_VERCEL ? path.join(os.tmpdir(), 'am-designs-shop-data') : undefined,
    path.resolve(process.cwd(), '.data'),
    path.join(os.tmpdir(), 'am-designs-shop-data'),
  ].filter((value): value is string => Boolean(value));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch {
      // Try next fallback directory
    }
  }
  return path.join(os.tmpdir(), 'am-designs-shop-data');
}

const DATA_DIR = resolveWritableDataDir();
const AUTH_STORE_PATH = path.join(DATA_DIR, 'shop-auth.json');
const STAFF_STORE_PATH = path.join(DATA_DIR, 'staff-accounts.json');
const CUSTOMER_STORE_PATH = path.join(DATA_DIR, 'customer-accounts.json');
const PASSWORD_RESET_STORE_PATH = path.join(DATA_DIR, 'password-resets.json');
const WORKSPACE_STORE_PATH = path.join(DATA_DIR, 'shop-workspace.json');
const UPI_PAYMENTS_STORE_PATH = path.join(DATA_DIR, 'upi-payments.json');
const SESSION_SECRET_PATH = path.join(DATA_DIR, '.session-secret');

function resolveSessionSigningSecret(): string {
  const envSecret = (process.env.SHOP_SESSION_SECRET ?? '').trim();
  if (envSecret.length >= 16) return envSecret;
  try {
    if (fs.existsSync(SESSION_SECRET_PATH)) {
      const existing = fs.readFileSync(SESSION_SECRET_PATH, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_PATH, generated, {
      encoding: 'utf8',
      mode: 0o600,
    });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SIGNING_SECRET = resolveSessionSigningSecret();

function loadFirebaseProjectId(): string {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(MODULE_DIR, '../../firebase-applet-config.json'),
  ];
  for (const configPath of candidates) {
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
          projectId?: string;
        };
        if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
          return parsed.projectId.trim();
        }
      }
    } catch {
      // Ignore read errors
    }
  }
  return 'gen-lang-client-0115776696';
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();

export type ShopUserRole = 'admin' | 'staff';

interface CustomerAccountRecord {
  id: string;
  firstName?: string;
  lastName?: string;
  name: string;
  phone: string;
  email?: string;
  village?: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface CustomerTokenPayload {
  kind: 'customer';
  sub: string;
  phone: string;
  email?: string;
  name: string;
  iat: number;
  exp: number;
}

interface ClaimedAdminRecord {
  username: string;
  salt: string;
  passwordHash: string;
  claimedAt: string;
  resetByOwner?: boolean;
  resetAt?: string;
  passwordUpdatedAtMs?: number;
  sourceEnvFingerprint?: string;
}

interface PasswordResetRecord {
  id: string;
  tokenHash: string;
  accountType: 'customer' | 'admin';
  targetId: string;
  email: string;
  expiresAt: number;
  used: boolean;
  createdAt: string;
}

export interface StaffEmployeeProfile {
  username: string;
  fullName: string;
  phone: string;
  designation: string;
  email: string;
  dateOfBirth: string;
  joiningDate: string;
  bloodGroup: string;
  address: string;
  emergencyContact: string;
  qualification: string;
  bio: string;
  photoDataUrl: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  bankBranchName?: string;
  bankProofFileDataUrl?: string;
  bankProofFileName?: string;
  aadhaarNumber?: string;
  aadhaarFileDataUrl?: string;
  aadhaarFileName?: string;
  panNumber?: string;
  panFileDataUrl?: string;
  panFileName?: string;
  profileUpdatedAt: string;
}

interface StaffAccountRecord {
  username: string;
  fullName: string;
  phone?: string;
  designation?: string;
  baseSalary?: number;
  email?: string;
  dateOfBirth?: string;
  joiningDate?: string;
  bloodGroup?: string;
  address?: string;
  emergencyContact?: string;
  qualification?: string;
  bio?: string;
  photoDataUrl?: string;
  bankAccountHolderName?: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfscCode?: string;
  bankBranchName?: string;
  bankProofFileDataUrl?: string;
  bankProofFileName?: string;
  aadhaarNumber?: string;
  aadhaarFileDataUrl?: string;
  aadhaarFileName?: string;
  panNumber?: string;
  panFileDataUrl?: string;
  panFileName?: string;
  profileUpdatedAt?: string;
  salt: string;
  passwordHash: string;
  createdAt: string;
}

interface ShopTokenPayload {
  sub: string;
  role: ShopUserRole;
  fullName?: string;
  iat: number;
  exp: number;
}

export type AttendanceStatus = 'Present' | 'Half Day' | 'Leave' | 'Absent';

export interface AttendanceAuditEntry {
  correctedAt: string;
  correctedBy: string;
  previousStatus: AttendanceStatus;
  newStatus: AttendanceStatus;
  previousCheckIn: string;
  newCheckIn: string;
  previousCheckOut: string;
  newCheckOut: string;
  reason: string;
}

export interface StaffAttendanceRecord {
  id: string;
  staffUsername: string;
  staffName: string;
  date: string;
  checkInTime: string;
  checkOutTime: string;
  status: AttendanceStatus;
  notes: string;
  markedBy: 'staff' | 'admin';
  updatedAt: string;
  createdAtMillis: number;
  locked?: boolean;
  correctionReason?: string;
  lastCorrectedBy?: string;
  lastCorrectedAt?: string;
  auditHistory?: AttendanceAuditEntry[];
}

export interface StaffPayslipRecord {
  id: string;
  payslipNo: string;
  staffUsername: string;
  staffName: string;
  designation: string;
  month: string;
  workedDays: number;
  halfDays: number;
  leaveDays: number;
  totalWorkingDays: number;
  basicSalary: number;
  bonusAllowance: number;
  deductions: number;
  netSalary: number;
  paymentStatus: 'Paid' | 'Pending';
  paymentMode: string;
  paymentDate: string;
  remarks: string;
  issuedBy: string;
  updatedAt: string;
  createdAtMillis: number;
}

interface WorkspaceStore {
  credits: Record<string, Record<string, unknown>>;
  bills: Record<string, Record<string, unknown>>;
  inventory: Record<string, Record<string, unknown>>;
  nalavariyam: Record<string, Record<string, unknown>>;
  attendance: Record<string, StaffAttendanceRecord>;
  payslips: Record<string, StaffPayslipRecord>;
  staffProfiles: Record<string, StaffEmployeeProfile>;
}

interface AuthenticatedShopRequest extends Request {
  shopUser?: ShopTokenPayload;
}

const authAttemptBuckets = new Map<string, { count: number; resetAt: number }>();
const AUTH_WINDOW_MS = 10 * 60 * 1000;
const AUTH_MAX_ATTEMPTS = 35;

function checkAuthRateLimit(ip: string, scope = 'auth'): boolean {
  const now = Date.now();
  if (authAttemptBuckets.size > 500) {
    for (const [key, entry] of authAttemptBuckets.entries()) {
      if (entry.resetAt <= now) {
        authAttemptBuckets.delete(key);
      }
    }
  }
  const bucketKey = `${ip}::${scope}`;
  const bucket = authAttemptBuckets.get(bucketKey);
  if (!bucket || bucket.resetAt <= now) {
    authAttemptBuckets.set(bucketKey, { count: 1, resetAt: now + AUTH_WINDOW_MS });
    return true;
  }
  if (bucket.count >= AUTH_MAX_ATTEMPTS) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function readClaimedAdmin(): ClaimedAdminRecord | null {
  try {
    if (!fs.existsSync(AUTH_STORE_PATH)) return null;
    const raw = fs.readFileSync(AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ClaimedAdminRecord>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.passwordHash === 'string'
    ) {
      return {
        username: parsed.username,
        salt: parsed.salt,
        passwordHash: parsed.passwordHash,
        claimedAt: typeof parsed.claimedAt === 'string' ? parsed.claimedAt : '',
        resetByOwner: parsed.resetByOwner === true,
        resetAt: typeof parsed.resetAt === 'string' ? parsed.resetAt : undefined,
        passwordUpdatedAtMs:
          typeof parsed.passwordUpdatedAtMs === 'number' &&
          Number.isFinite(parsed.passwordUpdatedAtMs)
            ? parsed.passwordUpdatedAtMs
            : undefined,
        sourceEnvFingerprint:
          typeof parsed.sourceEnvFingerprint === 'string'
            ? parsed.sourceEnvFingerprint
            : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeClaimedAdminExclusive(record: ClaimedAdminRecord): void {
  ensureDataDir();
  fs.writeFileSync(AUTH_STORE_PATH, JSON.stringify(record, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
    flag: 'wx',
  });
}

function writeAdminResetRecord(record: ClaimedAdminRecord): void {
  ensureDataDir();
  const tmpPath = `${AUTH_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, AUTH_STORE_PATH);
}

function readJsonFileWithBackup<T>(filePath: string, validator: (val: unknown) => val is T): T | null {
  for (const candidate of [filePath, `${filePath}.bak`]) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const raw = fs.readFileSync(candidate, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (validator(parsed)) return parsed;
    } catch {
      // Try backup copy
    }
  }
  return null;
}

function writeJsonFileWithBackup(filePath: string, data: unknown): void {
  ensureDataDir();
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, payload, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, filePath);

  const bakTmpPath = `${filePath}.bak.tmp`;
  fs.writeFileSync(bakTmpPath, payload, {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(bakTmpPath, `${filePath}.bak`);
}

function readStaffAccounts(): StaffAccountRecord[] {
  const parsed = readJsonFileWithBackup(STAFF_STORE_PATH, Array.isArray);
  if (!parsed) return [];
  return parsed
    .filter(
      (item): item is StaffAccountRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.username === 'string' &&
        typeof item.fullName === 'string' &&
        typeof item.salt === 'string' &&
        typeof item.passwordHash === 'string' &&
        typeof item.createdAt === 'string'
    )
    .map((item) => ({
      ...item,
      phone: typeof item.phone === 'string' ? item.phone : '',
      designation:
        typeof item.designation === 'string' ? item.designation : 'Counter Staff',
      baseSalary:
        typeof item.baseSalary === 'number' && Number.isFinite(item.baseSalary)
          ? item.baseSalary
          : 0,
      email: typeof item.email === 'string' ? item.email : '',
      dateOfBirth: typeof item.dateOfBirth === 'string' ? item.dateOfBirth : '',
      joiningDate: typeof item.joiningDate === 'string' ? item.joiningDate : '',
      bloodGroup: typeof item.bloodGroup === 'string' ? item.bloodGroup : '',
      address: typeof item.address === 'string' ? item.address : '',
      emergencyContact:
        typeof item.emergencyContact === 'string' ? item.emergencyContact : '',
      qualification:
        typeof item.qualification === 'string' ? item.qualification : '',
      bio: typeof item.bio === 'string' ? item.bio : '',
      photoDataUrl:
        typeof item.photoDataUrl === 'string' ? item.photoDataUrl : '',
      bankAccountHolderName:
        typeof item.bankAccountHolderName === 'string' ? item.bankAccountHolderName : '',
      bankName: typeof item.bankName === 'string' ? item.bankName : '',
      bankAccountNumber:
        typeof item.bankAccountNumber === 'string' ? item.bankAccountNumber : '',
      bankIfscCode: typeof item.bankIfscCode === 'string' ? item.bankIfscCode : '',
      bankBranchName: typeof item.bankBranchName === 'string' ? item.bankBranchName : '',
      bankProofFileDataUrl:
        typeof item.bankProofFileDataUrl === 'string' ? item.bankProofFileDataUrl : '',
      bankProofFileName:
        typeof item.bankProofFileName === 'string' ? item.bankProofFileName : '',
      aadhaarNumber: typeof item.aadhaarNumber === 'string' ? item.aadhaarNumber : '',
      aadhaarFileDataUrl:
        typeof item.aadhaarFileDataUrl === 'string' ? item.aadhaarFileDataUrl : '',
      aadhaarFileName:
        typeof item.aadhaarFileName === 'string' ? item.aadhaarFileName : '',
      panNumber: typeof item.panNumber === 'string' ? item.panNumber : '',
      panFileDataUrl:
        typeof item.panFileDataUrl === 'string' ? item.panFileDataUrl : '',
      panFileName: typeof item.panFileName === 'string' ? item.panFileName : '',
      profileUpdatedAt:
        typeof item.profileUpdatedAt === 'string' ? item.profileUpdatedAt : '',
    }));
}

function writeStaffAccounts(accounts: StaffAccountRecord[]): void {
  writeJsonFileWithBackup(STAFF_STORE_PATH, accounts);
}

function readCustomerAccounts(): CustomerAccountRecord[] {
  const parsed = readJsonFileWithBackup(CUSTOMER_STORE_PATH, Array.isArray);
  if (!parsed) return [];
  return parsed.filter(
    (item): item is CustomerAccountRecord =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.id === 'string' &&
      typeof item.name === 'string' &&
      typeof item.phone === 'string' &&
      typeof item.salt === 'string' &&
      typeof item.passwordHash === 'string' &&
      typeof item.createdAt === 'string'
  );
}

function writeCustomerAccounts(accounts: CustomerAccountRecord[]): void {
  writeJsonFileWithBackup(CUSTOMER_STORE_PATH, accounts);
}

function readPasswordResetRecords(): PasswordResetRecord[] {
  try {
    if (!fs.existsSync(PASSWORD_RESET_STORE_PATH)) return [];
    const raw = fs.readFileSync(PASSWORD_RESET_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PasswordResetRecord =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.tokenHash === 'string' &&
        (item.accountType === 'customer' || item.accountType === 'admin') &&
        typeof item.targetId === 'string' &&
        typeof item.email === 'string' &&
        typeof item.expiresAt === 'number' &&
        typeof item.used === 'boolean'
    );
  } catch {
    return [];
  }
}

function writePasswordResetRecords(records: PasswordResetRecord[]): void {
  ensureDataDir();
  const now = Date.now();
  const active = records
    .filter((r) => !r.used && r.expiresAt > now - 60 * 60 * 1000)
    .slice(0, 100);
  const tmpPath = `${PASSWORD_RESET_STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(active, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, PASSWORD_RESET_STORE_PATH);
}

function normalizeServerIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 160;
}

function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return email;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function resolveSafeAppOrigin(req: Request): string {
  const vercelProd = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? '').trim().replace(/\/+$/, '');
  if (vercelProd) {
    return vercelProd.startsWith('https://') || vercelProd.startsWith('http://')
      ? vercelProd
      : `https://${vercelProd}`;
  }
  const envUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  if (envUrl.startsWith('https://') || envUrl.startsWith('http://')) {
    return envUrl;
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase();
  const proto =
    forwardedProto === 'https' || req.protocol === 'https' ? 'https' : 'http';
  const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
    .split(',')[0]
    ?.trim();
  const rawHost = forwardedHost || req.get('host') || `localhost:${PORT}`;
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)
    ? rawHost
    : `localhost:${PORT}`;
  return `${proto}://${safeHost}`;
}

function isEmailProviderConfigured(): boolean {
  return Boolean((process.env.RESEND_API_KEY ?? '').trim());
}

async function sendPasswordResetEmail(params: {
  toEmail: string;
  recipientName: string;
  resetUrl: string;
  accountType: 'customer' | 'admin';
}): Promise<'sent' | 'preview'> {
  const resendKey = (process.env.RESEND_API_KEY ?? '').trim();
  const fromAddress =
    (process.env.SMTP_FROM ?? '').trim() ||
    'AM Designs & Online Services <onboarding@resend.dev>';

  if (!resendKey) {
    return 'preview';
  }

  const subject =
    params.accountType === 'admin'
      ? 'Admin Portal Password Reset — AM Designs & Online Service Centre'
      : 'Reset Your Password — AM Designs & Online Service Centre';

  const textBody = [
    `Hello ${params.recipientName},`,
    '',
    'We received a request to reset your password for AM Designs & Online Service Centre.',
    'Open the verified link below to set a New Password and Confirm Password (valid for 15 minutes):',
    params.resetUrl,
    '',
    'If you did not request this reset, please ignore this email.',
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [params.toEmail],
        subject,
        text: textBody,
      }),
    });
    return res.ok ? 'sent' : 'preview';
  } catch {
    return 'preview';
  }
}

let cachedGoogleCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (cachedGoogleCerts && cachedGoogleCerts.expiresAt > Date.now()) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!res.ok) {
    throw new Error('Unable to fetch Firebase verification certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  cachedGoogleCerts = {
    certs,
    expiresAt: Date.now() + 30 * 60 * 1000,
  };
  return certs;
}

async function verifyFirebaseOwnerIdToken(
  idToken: string
): Promise<{ email: string } | null> {
  if (!FIREBASE_PROJECT_ID || !idToken) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  try {
    const header = JSON.parse(
      Buffer.from(headerB64, 'base64url').toString('utf8')
    ) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getGoogleSecureTokenCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const sigBuffer = Buffer.from(sigB64, 'base64url');
    if (!verifier.verify(certPem, sigBuffer)) return null;

    const payload = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as {
      aud?: string;
      iss?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.aud !== FIREBASE_PROJECT_ID ||
      payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec ||
      payload.email_verified !== true ||
      typeof payload.email !== 'string' ||
      payload.email.trim().toLowerCase() !== SHOP_OWNER_EMAIL
    ) {
      return null;
    }

    return { email: payload.email.trim().toLowerCase() };
  } catch {
    return null;
  }
}

async function dispatchStaffCredentialSms(params: {
  phone: string;
  staffName: string;
  username: string;
  password: string;
  portalUrl: string;
}): Promise<'sent' | 'manual'> {
  if (!/^[6-9]\d{9}$/.test(params.phone)) return 'manual';
  const messageText = `AM Designs Staff Login: Name: ${params.staffName} | Staff ID: ${params.username} | Password: ${params.password} | Portal: ${params.portalUrl}`;

  const fast2SmsKey = (process.env.FAST2SMS_API_KEY ?? '').trim();
  if (fast2SmsKey) {
    try {
      const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: {
          authorization: fast2SmsKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          route: 'q',
          message: messageText,
          numbers: params.phone,
        }),
      });
      if (res.ok) return 'sent';
    } catch {
      // Fallback to manual SMS/WhatsApp dispatch
    }
  }

  const webhookUrl = (process.env.SMS_WEBHOOK_URL ?? '').trim();
  if (webhookUrl.startsWith('https://')) {
    try {
      const parsed = new URL(webhookUrl);
      const host = parsed.hostname.toLowerCase();
      if (
        host !== 'localhost' &&
        host !== '127.0.0.1' &&
        host !== '169.254.169.254' &&
        !host.startsWith('10.') &&
        !host.startsWith('192.168.')
      ) {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            to: `+91${params.phone}`,
            message: messageText,
          }),
        });
        if (res.ok) return 'sent';
      }
    } catch {
      // Fallback to manual SMS/WhatsApp dispatch
    }
  }

  return 'manual';
}

function readWorkspace(): WorkspaceStore {
  const parsed = readJsonFileWithBackup(
    WORKSPACE_STORE_PATH,
    (val): val is Partial<WorkspaceStore> => typeof val === 'object' && val !== null
  );
  if (!parsed) {
    return {
      credits: {},
      bills: {},
      inventory: {},
      nalavariyam: {},
      attendance: {},
      payslips: {},
      staffProfiles: {},
    };
  }
  return {
    credits:
      parsed.credits && typeof parsed.credits === 'object' ? parsed.credits : {},
    bills: parsed.bills && typeof parsed.bills === 'object' ? parsed.bills : {},
    inventory:
      parsed.inventory && typeof parsed.inventory === 'object' ? parsed.inventory : {},
    nalavariyam:
      parsed.nalavariyam && typeof parsed.nalavariyam === 'object'
        ? parsed.nalavariyam
        : {},
    attendance:
      parsed.attendance && typeof parsed.attendance === 'object' ? parsed.attendance : {},
    payslips:
      parsed.payslips && typeof parsed.payslips === 'object' ? parsed.payslips : {},
    staffProfiles:
      parsed.staffProfiles && typeof parsed.staffProfiles === 'object'
        ? parsed.staffProfiles
        : {},
  };
}

function writeWorkspace(store: WorkspaceStore): void {
  writeJsonFileWithBackup(WORKSPACE_STORE_PATH, store);
}

type ServerPaymentStatus = 'PENDING' | 'PAID' | 'PARTIALLY PAID' | 'CANCELLED';
type ServerVerificationSource = 'razorpay_webhook' | 'razorpay_api' | 'admin_manual';

interface StoredUpiQrSession {
  billNo: string;
  qrId: string;
  imageUrl: string;
  amount: number;
  provider: 'razorpay';
  createdAt: string;
  customerName: string;
  customerPhone: string;
}

interface StoredVerifiedUpiPayment {
  billNo: string;
  paymentStatus: ServerPaymentStatus;
  paidAmount: number;
  billTotal: number;
  transactionId: string;
  utr: string;
  paymentDate: string;
  verifiedAt: string;
  verificationSource: ServerVerificationSource;
  provider: 'razorpay' | 'manual';
  gatewayOrderId?: string;
  verifiedBy?: string;
}

interface UpiPaymentsStore {
  qrSessions: Record<string, StoredUpiQrSession>;
  verifiedByBill: Record<string, StoredVerifiedUpiPayment>;
  usedUtrs: Record<string, string>; // normalized UTR -> billNo
  usedTransactionIds: Record<string, string>; // normalized TxnId -> billNo
}

function readUpiPaymentsStore(): UpiPaymentsStore {
  const parsed = readJsonFileWithBackup(
    UPI_PAYMENTS_STORE_PATH,
    (val): val is Partial<UpiPaymentsStore> => typeof val === 'object' && val !== null
  );
  return {
    qrSessions:
      parsed?.qrSessions && typeof parsed.qrSessions === 'object' ? parsed.qrSessions : {},
    verifiedByBill:
      parsed?.verifiedByBill && typeof parsed.verifiedByBill === 'object'
        ? parsed.verifiedByBill
        : {},
    usedUtrs:
      parsed?.usedUtrs && typeof parsed.usedUtrs === 'object' ? parsed.usedUtrs : {},
    usedTransactionIds:
      parsed?.usedTransactionIds && typeof parsed.usedTransactionIds === 'object'
        ? parsed.usedTransactionIds
        : {},
  };
}

function writeUpiPaymentsStore(store: UpiPaymentsStore): void {
  writeJsonFileWithBackup(UPI_PAYMENTS_STORE_PATH, store);
}

function normalizeUpiRefKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function formatIstDateTimeNow(): string {
  return `${getTodayIstDate()} ${getNowIstTime()}`;
}

function isRazorpayGatewayConfigured(): boolean {
  return Boolean(
    (process.env.RAZORPAY_KEY_ID ?? '').trim() &&
      (process.env.RAZORPAY_KEY_SECRET ?? '').trim()
  );
}

function isRazorpayWebhookConfigured(): boolean {
  return Boolean((process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim());
}

function getRazorpayBasicAuthHeader(): string {
  const keyId = (process.env.RAZORPAY_KEY_ID ?? '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET ?? '').trim();
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64')}`;
}

function recordVerifiedUpiPayment(params: {
  billNo: string;
  paidAmount: number;
  billTotal: number;
  transactionId: string;
  utr: string;
  paymentDate?: string;
  verificationSource: ServerVerificationSource;
  provider: 'razorpay' | 'manual';
  gatewayOrderId?: string;
  verifiedBy?: string;
}): {
  status: 'recorded' | 'duplicate_idempotent' | 'conflict';
  record?: StoredVerifiedUpiPayment;
  error?: string;
} {
  const cleanBillNo = sanitizeDocKey(params.billNo, 64);
  const normUtr = normalizeUpiRefKey(params.utr);
  const normTxn = normalizeUpiRefKey(params.transactionId);

  if (!cleanBillNo || normUtr.length < 6 || normTxn.length < 4) {
    return { status: 'conflict', error: 'Invalid bill number, UTR, or transaction ID.' };
  }

  const store = readUpiPaymentsStore();
  const existingForBill = store.verifiedByBill[cleanBillNo];

  if (existingForBill) {
    if (
      normalizeUpiRefKey(existingForBill.utr) === normUtr ||
      normalizeUpiRefKey(existingForBill.transactionId) === normTxn
    ) {
      return { status: 'duplicate_idempotent', record: existingForBill };
    }
    if (existingForBill.paymentStatus === 'PAID') {
      return {
        status: 'conflict',
        error: `Bill ${cleanBillNo} is already verified as PAID (UTR: ${existingForBill.utr}). Duplicate confirmation blocked.`,
      };
    }
  }

  const existingUtrBill = store.usedUtrs[normUtr];
  if (existingUtrBill && existingUtrBill !== cleanBillNo) {
    return {
      status: 'conflict',
      error: `UTR ${params.utr.trim()} was already confirmed for bill ${existingUtrBill}. Duplicate UTR blocked.`,
    };
  }

  const existingTxnBill = store.usedTransactionIds[normTxn];
  if (existingTxnBill && existingTxnBill !== cleanBillNo) {
    return {
      status: 'conflict',
      error: `Transaction ID ${params.transactionId.trim()} was already confirmed for bill ${existingTxnBill}.`,
    };
  }

  const safePaid = Math.round(Math.max(0, Number(params.paidAmount) || 0) * 100) / 100;
  const safeTotal = Math.round(Math.max(0, Number(params.billTotal) || safePaid) * 100) / 100;
  const cumulativePaid =
    existingForBill && existingForBill.paymentStatus === 'PARTIALLY PAID'
      ? Math.round((existingForBill.paidAmount + safePaid) * 100) / 100
      : safePaid;

  const paymentStatus: ServerPaymentStatus =
    safeTotal > 0 && cumulativePaid + 0.01 < safeTotal ? 'PARTIALLY PAID' : 'PAID';

  const nowIst = formatIstDateTimeNow();
  const record: StoredVerifiedUpiPayment = {
    billNo: cleanBillNo,
    paymentStatus,
    paidAmount: cumulativePaid,
    billTotal: safeTotal,
    transactionId: params.transactionId.trim().slice(0, 120),
    utr: params.utr.trim().slice(0, 80),
    paymentDate: (params.paymentDate || nowIst).slice(0, 60),
    verifiedAt: new Date().toISOString(),
    verificationSource: params.verificationSource,
    provider: params.provider,
    gatewayOrderId: params.gatewayOrderId?.trim().slice(0, 120) || undefined,
    verifiedBy: params.verifiedBy?.trim().slice(0, 120) || undefined,
  };

  store.verifiedByBill[cleanBillNo] = record;
  store.usedUtrs[normUtr] = cleanBillNo;
  store.usedTransactionIds[normTxn] = cleanBillNo;
  writeUpiPaymentsStore(store);

  // Also keep cached workspace bill record in sync if present
  try {
    const workspace = readWorkspace();
    const cachedBill = workspace.bills[cleanBillNo];
    if (cachedBill && typeof cachedBill === 'object') {
      workspace.bills[cleanBillNo] = {
        ...cachedBill,
        paymentStatus: record.paymentStatus,
        paidAmount: record.paidAmount,
        paymentVerified: true,
        paymentVerificationSource: record.verificationSource,
        paymentTransactionId: record.transactionId,
        paymentUtr: record.utr,
        paymentDate: record.paymentDate,
        paymentGatewayProvider: record.provider,
        paymentGatewayOrderId: record.gatewayOrderId ?? '',
      };
      writeWorkspace(workspace);
    }
  } catch {
    // Non-fatal if workspace cache has not synced this bill yet
  }

  return { status: 'recorded', record };
}

function safeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyScryptPassword(
  password: string,
  salt: string,
  expectedHex: string
): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signShopToken(
  username: string,
  role: ShopUserRole,
  fullName?: string
): string {
  const now = Date.now();
  const payload: ShopTokenPayload = {
    sub: username,
    role,
    ...(fullName ? { fullName } : {}),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function signCustomerToken(account: CustomerAccountRecord): string {
  const now = Date.now();
  const payload: CustomerTokenPayload = {
    kind: 'customer',
    sub: account.id,
    phone: account.phone,
    ...(account.email ? { email: account.email } : {}),
    name: account.name,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyShopToken(token: string): ShopTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, sig] = parts;
  if (!encodedPayload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  if (!safeEqualStrings(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<ShopTokenPayload & { kind?: string }>;
    if (
      payload.kind === 'customer' ||
      (payload.role !== 'admin' && payload.role !== 'staff') ||
      typeof payload.sub !== 'string' ||
      typeof payload.iat !== 'number' ||
      typeof payload.exp !== 'number' ||
      payload.exp <= Date.now()
    ) {
      return null;
    }
    if (payload.role === 'admin') {
      const claimed = readClaimedAdmin();
      if (
        claimed?.passwordUpdatedAtMs &&
        payload.iat < claimed.passwordUpdatedAtMs
      ) {
        return null;
      }
    }
    return payload as ShopTokenPayload;
  } catch {
    return null;
  }
}

function requireShopBearerAuth(
  req: AuthenticatedShopRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Shop authentication required.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyShopToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.shopUser = payload;
  next();
}

function requireAdminOnly(
  req: AuthenticatedShopRequest,
  res: Response,
  next: NextFunction
): void {
  if (req.shopUser?.role !== 'admin') {
    res.status(403).json({ error: 'Admin Portal access required for this action.' });
    return;
  }
  next();
}

function sanitizeDocKey(raw: string, maxLen = 128): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, maxLen);
}

function getTodayIstDate(): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function getNowIstTime(): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date());
}

function sanitizeStaffPhotoDataUrl(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid photo format.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > 260000) {
    return {
      ok: false,
      error: 'Profile photo is too large. Please choose a smaller image.',
    };
  }
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return {
      ok: false,
      error: 'Only JPG, PNG, or WebP profile photos are allowed.',
    };
  }
  return { ok: true, value: trimmed };
}

function sanitizeStaffDocumentDataUrl(
  raw: unknown,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') {
    return { ok: false, error: `Invalid ${label} attachment format.` };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > 220000) {
    return {
      ok: false,
      error: `${label} attachment is too large (max ~160 KB PDF or compressed image).`,
    };
  }
  if (
    !/^data:(image\/(jpeg|jpg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(
      trimmed
    )
  ) {
    return {
      ok: false,
      error: `Only JPG, PNG, WebP images or PDF files are allowed for ${label}.`,
    };
  }
  return { ok: true, value: trimmed };
}

function sanitizeAttachmentFileName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9._\-\s]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 120);
}

function buildStaffProfileRecord(
  acc: StaffAccountRecord | undefined,
  stored: StaffEmployeeProfile | undefined,
  fallbackUsername: string
): StaffEmployeeProfile {
  return {
    username: acc?.username || stored?.username || fallbackUsername,
    fullName: stored?.fullName || acc?.fullName || fallbackUsername,
    phone: stored?.phone ?? acc?.phone ?? '',
    designation: stored?.designation || acc?.designation || 'Counter Staff',
    email: stored?.email ?? acc?.email ?? '',
    dateOfBirth: stored?.dateOfBirth ?? acc?.dateOfBirth ?? '',
    joiningDate: stored?.joiningDate ?? acc?.joiningDate ?? '',
    bloodGroup: stored?.bloodGroup ?? acc?.bloodGroup ?? '',
    address: stored?.address ?? acc?.address ?? '',
    emergencyContact: stored?.emergencyContact ?? acc?.emergencyContact ?? '',
    qualification: stored?.qualification ?? acc?.qualification ?? '',
    bio: stored?.bio ?? acc?.bio ?? '',
    photoDataUrl: stored?.photoDataUrl ?? acc?.photoDataUrl ?? '',
    bankAccountHolderName:
      stored?.bankAccountHolderName ?? acc?.bankAccountHolderName ?? '',
    bankName: stored?.bankName ?? acc?.bankName ?? '',
    bankAccountNumber: stored?.bankAccountNumber ?? acc?.bankAccountNumber ?? '',
    bankIfscCode: stored?.bankIfscCode ?? acc?.bankIfscCode ?? '',
    bankBranchName: stored?.bankBranchName ?? acc?.bankBranchName ?? '',
    bankProofFileDataUrl:
      stored?.bankProofFileDataUrl ?? acc?.bankProofFileDataUrl ?? '',
    bankProofFileName: stored?.bankProofFileName ?? acc?.bankProofFileName ?? '',
    aadhaarNumber: stored?.aadhaarNumber ?? acc?.aadhaarNumber ?? '',
    aadhaarFileDataUrl: stored?.aadhaarFileDataUrl ?? acc?.aadhaarFileDataUrl ?? '',
    aadhaarFileName: stored?.aadhaarFileName ?? acc?.aadhaarFileName ?? '',
    panNumber: stored?.panNumber ?? acc?.panNumber ?? '',
    panFileDataUrl: stored?.panFileDataUrl ?? acc?.panFileDataUrl ?? '',
    panFileName: stored?.panFileName ?? acc?.panFileName ?? '',
    profileUpdatedAt: stored?.profileUpdatedAt ?? acc?.profileUpdatedAt ?? '',
  };
}

function resolveStaffMetadata(
  username: string,
  store?: WorkspaceStore
): StaffEmployeeProfile & { baseSalary: number } {
  const clean = username.trim();
  const accounts = readStaffAccounts();
  const found = accounts.find(
    (acc) => acc.username.toLowerCase() === clean.toLowerCase()
  );
  const stored = (store ?? readWorkspace()).staffProfiles[clean.toLowerCase()];
  const profile = buildStaffProfileRecord(found, stored, clean);
  return {
    ...profile,
    baseSalary:
      found && typeof found.baseSalary === 'number' && Number.isFinite(found.baseSalary)
        ? found.baseSalary
        : 0,
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // If Vercel runtime pre-parsed req.body, preserve rawBody for webhook HMAC checks and mark consumed
  app.use((req, _res, next) => {
    const rawBody = (req as unknown as { body?: unknown }).body;
    if (rawBody !== undefined) {
      if (typeof rawBody === 'string') {
        (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(rawBody, 'utf8');
        try {
          (req as unknown as { body?: unknown }).body = JSON.parse(rawBody);
        } catch {
          // Leave as-is if non-JSON string
        }
      } else if (Buffer.isBuffer(rawBody)) {
        (req as unknown as { rawBody?: Buffer }).rawBody = rawBody;
        try {
          (req as unknown as { body?: unknown }).body = JSON.parse(rawBody.toString('utf8'));
        } catch {
          // Leave as-is if non-JSON buffer
        }
      }
      (req as unknown as { _body?: boolean })._body = true;
    }
    next();
  });

  const defaultJsonParser = express.json({
    limit: '512kb',
    verify: (req, _res, buf) => {
      (req as unknown as { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    },
  });
  const backupJsonParser = express.json({ limit: '6mb' });
  const profileJsonParser = express.json({ limit: '2mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/shop-data/restore-snapshot') {
      backupJsonParser(req, res, next);
    } else if (
      req.path === '/api/staff/profile' ||
      req.path.startsWith('/api/admin/staff-profile/')
    ) {
      profileJsonParser(req, res, next);
    } else {
      defaultJsonParser(req, res, next);
    }
  });

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const configuredAllowedOrigins = (() => {
    const origins = new Set<string>();
    const addOriginCandidate = (raw?: string) => {
      const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
      if (!trimmed) return;
      const withScheme =
        trimmed.startsWith('https://') || trimmed.startsWith('http://')
          ? trimmed
          : `https://${trimmed}`;
      try {
        const parsed = new URL(withScheme);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          origins.add(parsed.origin);
        }
      } catch {
        // Ignore invalid origin value
      }
    };

    addOriginCandidate(VERCEL_PRODUCTION_ORIGIN);
    addOriginCandidate(process.env.APP_URL);
    addOriginCandidate(process.env.VERCEL_URL);
    addOriginCandidate(process.env.VERCEL_PROJECT_PRODUCTION_URL);
    for (const item of (process.env.CORS_ALLOWED_ORIGINS ?? '').split(',')) {
      addOriginCandidate(item);
    }
    return origins;
  })();

  const isAllowedCorsOrigin = (originHeader: string, req: Request): boolean => {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      return false;
    }
    if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
      return false;
    }

    const forwardedHost = String(req.headers['x-forwarded-host'] ?? '')
      .split(',')[0]
      ?.trim()
      .toLowerCase();
    const requestHost = (forwardedHost || req.get('host') || '').trim().toLowerCase();
    if (requestHost && parsedOrigin.host.toLowerCase() === requestHost) {
      return true;
    }

    if (configuredAllowedOrigins.has(parsedOrigin.origin)) {
      return true;
    }

    if (
      !IS_PRODUCTION &&
      (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
    ) {
      return true;
    }

    return false;
  };

  app.use('/api', (req, res, next) => {
    res.setHeader('Vary', 'Origin');
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (originHeader && isAllowedCorsOrigin(originHeader, req)) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    next();
  });

  const getEnvAdminCredentials = (): { username: string; password: string } | null => {
    const envPass = process.env.SHOP_ADMIN_PASSWORD ?? '';
    if (!envPass) return null;
    const envUser = (process.env.SHOP_ADMIN_USERNAME ?? '').trim() || INITIAL_ADMIN_USERNAME;
    return { username: envUser, password: envPass };
  };

  const getEnvAdminFingerprint = (
    envAdmin: { username: string; password: string } | null
  ): string | undefined => {
    if (!envAdmin) return undefined;
    return crypto
      .createHash('sha256')
      .update(`${envAdmin.username}\0${envAdmin.password}`)
      .digest('hex');
  };

  const verifyActiveAdminCredentials = (
    candidateUsername: string,
    candidatePassword: string
  ): { ok: boolean; activeUsername: string; envFingerprint?: string } => {
    const envAdmin = getEnvAdminCredentials();
    const envFingerprint = getEnvAdminFingerprint(envAdmin);
    const claimed = readClaimedAdmin();

    // If the Admin has explicitly updated their own password in-app, honor it
    // unless the owner later rotated SHOP_ADMIN_USERNAME / SHOP_ADMIN_PASSWORD in env.
    const useCustomClaimed =
      Boolean(claimed) &&
      (!envAdmin ||
        (claimed?.resetByOwner === true &&
          (!claimed.sourceEnvFingerprint ||
            claimed.sourceEnvFingerprint === envFingerprint)));

    if (useCustomClaimed && claimed) {
      const ok =
        safeEqualStrings(candidateUsername, claimed.username) &&
        verifyScryptPassword(candidatePassword, claimed.salt, claimed.passwordHash);
      return { ok, activeUsername: claimed.username, envFingerprint };
    }

    if (envAdmin) {
      const ok =
        safeEqualStrings(candidateUsername, envAdmin.username) &&
        safeEqualStrings(candidatePassword, envAdmin.password);
      return { ok, activeUsername: envAdmin.username, envFingerprint };
    }

    const ok =
      safeEqualStrings(candidateUsername, INITIAL_ADMIN_USERNAME) &&
      verifyScryptPassword(
        candidatePassword,
        INITIAL_ADMIN_SALT,
        INITIAL_ADMIN_PASSWORD_HASH
      );
    return { ok, activeUsername: INITIAL_ADMIN_USERNAME, envFingerprint };
  };

  // ---------------------------------------------------------------------------
  // Health & Shop Admin Authentication Routes
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      mode: IS_VERCEL ? 'vercel' : IS_PRODUCTION ? 'production' : 'development',
      corsConfigured: configuredAllowedOrigins.size > 0,
    });
  });

  const handleShopAuthStatus = (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const envAdmin = getEnvAdminCredentials();
    const staffConfigured = readStaffAccounts().length > 0;
    const claimed = readClaimedAdmin();
    const emailDeliveryConfigured = isEmailProviderConfigured();

    res.json({
      configured: true,
      setupRequired: false,
      mode: envAdmin ? 'env' : claimed ? 'claimed' : 'claimed',
      staffConfigured,
      adminEmail: SHOP_OWNER_EMAIL,
      emailDeliveryConfigured,
    });
  };

  app.get('/api/shop-auth/status', handleShopAuthStatus);
  app.get('/api/admin/status', handleShopAuthStatus);

  app.post('/api/shop-auth/setup', (_req, res) => {
    res.status(403).json({
      error:
        'Public Admin registration is disabled. Only the authorized Shop Admin can sign in.',
    });
  });

  const handleAdminLogin = (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, '/api/admin/login')) {
      res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as { username?: unknown; password?: unknown } | undefined;
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password || username.length > 100 || password.length > 128) {
      res.status(400).json({ error: 'Please enter a valid Admin username and password.' });
      return;
    }

    const verification = verifyActiveAdminCredentials(username, password);
    if (!verification.ok) {
      res.status(401).json({ error: 'Incorrect Admin username or password.' });
      return;
    }

    const token = signShopToken(verification.activeUsername, 'admin');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token,
      username: verification.activeUsername,
      role: 'admin',
      firebaseOwnerEmail: SHOP_OWNER_EMAIL,
    });
  };

  app.post('/api/admin/login', handleAdminLogin);
  app.post('/api/shop-auth/login', handleAdminLogin);

  const handleFirebaseOwnerLogin = async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, '/api/shop-auth/firebase-owner-login')) {
      res.status(429).json({
        error: 'Too many authentication attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as { firebaseIdToken?: unknown } | undefined;
    const authHeader = req.headers.authorization;
    const bearerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    const firebaseIdToken =
      typeof body?.firebaseIdToken === 'string' && body.firebaseIdToken.trim()
        ? body.firebaseIdToken.trim()
        : bearerToken;

    if (!firebaseIdToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    const verifiedOwner = await verifyFirebaseOwnerIdToken(firebaseIdToken);
    if (!verifiedOwner) {
      res.status(403).json({
        error: `Only verified Shop Owner (${SHOP_OWNER_EMAIL}) can unlock Admin Portal backend access.`,
      });
      return;
    }

    const envAdmin = getEnvAdminCredentials();
    const claimed = readClaimedAdmin();
    const adminUsername =
      envAdmin?.username || claimed?.username || INITIAL_ADMIN_USERNAME;
    const token = signShopToken(adminUsername, 'admin');
    res.json({
      token,
      username: adminUsername,
      role: 'admin',
      email: verifiedOwner.email,
    });
  };

  app.post('/api/shop-auth/firebase-owner-login', handleFirebaseOwnerLogin);
  app.post('/api/admin/firebase-login', handleFirebaseOwnerLogin);

  const handleAdminForgotPassword = async (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, '/api/shop-auth/forgot-password')) {
      res.status(429).json({
        error: 'Too many reset requests. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | { email?: unknown; firebaseIdToken?: unknown }
      | undefined;
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const firebaseIdToken =
      typeof body?.firebaseIdToken === 'string' ? body.firebaseIdToken.trim() : '';

    if (email !== SHOP_OWNER_EMAIL) {
      res.status(403).json({
        error: `Please enter the authorized Shop Owner email address (${SHOP_OWNER_EMAIL}).`,
      });
      return;
    }

    const claimed = readClaimedAdmin();
    const targetAdminUsername = claimed?.username || INITIAL_ADMIN_USERNAME;

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashResetToken(rawToken);
    const origin = resolveSafeAppOrigin(req);
    const resetUrl = `${origin}/?resetToken=${rawToken}&type=admin`;

    if (firebaseIdToken) {
      const verifiedOwner = await verifyFirebaseOwnerIdToken(firebaseIdToken);
      if (!verifiedOwner) {
        res.status(403).json({
          error: `Owner verification failed. Please verify with ${SHOP_OWNER_EMAIL}.`,
        });
        return;
      }

      const records = readPasswordResetRecords();
      writePasswordResetRecords([
        {
          id: crypto.randomUUID(),
          tokenHash,
          accountType: 'admin',
          targetId: targetAdminUsername,
          email: SHOP_OWNER_EMAIL,
          expiresAt: Date.now() + 15 * 60 * 1000,
          used: false,
          createdAt: new Date().toISOString(),
        },
        ...records,
      ]);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        delivery: 'verified-google',
        maskedEmail: maskEmailAddress(SHOP_OWNER_EMAIL),
        resetToken: rawToken,
        expiresInMinutes: 15,
      });
      return;
    }

    if (isEmailProviderConfigured()) {
      const delivered = await sendPasswordResetEmail({
        toEmail: SHOP_OWNER_EMAIL,
        recipientName: 'Shop Admin',
        resetUrl,
        accountType: 'admin',
      });
      if (delivered === 'sent') {
        const records = readPasswordResetRecords();
        writePasswordResetRecords([
          {
            id: crypto.randomUUID(),
            tokenHash,
            accountType: 'admin',
            targetId: targetAdminUsername,
            email: SHOP_OWNER_EMAIL,
            expiresAt: Date.now() + 15 * 60 * 1000,
            used: false,
            createdAt: new Date().toISOString(),
          },
          ...records,
        ]);

        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          delivery: 'email',
          maskedEmail: maskEmailAddress(SHOP_OWNER_EMAIL),
          expiresInMinutes: 15,
        });
        return;
      }
    }

    res.status(403).json({
      error: `Email delivery could not send on this server. Click "Verify Owner Identity via Firebase (${SHOP_OWNER_EMAIL})" below to securely recover your Admin password.`,
      requiresGoogleVerification: true,
    });
  };

  app.post('/api/shop-auth/forgot-password', handleAdminForgotPassword);
  app.post('/api/admin/forgot-password', handleAdminForgotPassword);

  const handleAdminResetPassword = (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, '/api/shop-auth/reset-password')) {
      res.status(429).json({
        error: 'Too many attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | {
          token?: unknown;
          newUsername?: unknown;
          newPassword?: unknown;
          confirmPassword?: unknown;
        }
      | undefined;
    const rawToken = typeof body?.token === 'string' ? body.token.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';
    const newUsernameRaw =
      typeof body?.newUsername === 'string' ? body.newUsername.trim() : '';

    if (!rawToken) {
      res.status(400).json({ error: 'Password reset token is missing.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 100) {
      res.status(400).json({ error: 'New password must be between 6 and 100 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirm password do not match.' });
      return;
    }
    if (
      newUsernameRaw &&
      (newUsernameRaw.length < 3 ||
        newUsernameRaw.length > 60 ||
        !/^[a-zA-Z0-9_@.-]+$/.test(newUsernameRaw))
    ) {
      res.status(400).json({
        error: 'Admin username must be 3-60 characters (letters, numbers, _, ., -, @).',
      });
      return;
    }

    const tokenHash = hashResetToken(rawToken);
    const records = readPasswordResetRecords();
    const match = records.find(
      (rec) =>
        rec.accountType === 'admin' &&
        !rec.used &&
        rec.expiresAt > Date.now() &&
        safeEqualStrings(rec.tokenHash, tokenHash)
    );

    if (!match) {
      res.status(400).json({
        error: 'This Admin password reset link is invalid or has expired. Please request a new recovery token.',
      });
      return;
    }

    const targetUsername =
      newUsernameRaw.length >= 3 && /^[a-zA-Z0-9_@.-]+$/.test(newUsernameRaw)
        ? newUsernameRaw
        : match.targetId || INITIAL_ADMIN_USERNAME;

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(newPassword, salt, 64).toString('hex');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const previousClaimed = readClaimedAdmin();
    const envFingerprint = getEnvAdminFingerprint(getEnvAdminCredentials());

    writeAdminResetRecord({
      username: targetUsername,
      salt,
      passwordHash,
      claimedAt: previousClaimed?.claimedAt || nowIso,
      resetByOwner: true,
      resetAt: nowIso,
      passwordUpdatedAtMs: nowMs,
      sourceEnvFingerprint: envFingerprint,
    });

    writePasswordResetRecords(
      records.map((rec) => (rec.id === match.id ? { ...rec, used: true } : rec))
    );

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      username: targetUsername,
    });
  };

  app.post('/api/shop-auth/reset-password', handleAdminResetPassword);
  app.post('/api/admin/reset-password', handleAdminResetPassword);

  const handleAdminChangePassword = (req: Request, res: Response) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, '/api/shop-auth/change-password')) {
      res.status(429).json({
        error: 'Too many attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | {
          currentUsername?: unknown;
          currentPassword?: unknown;
          newUsername?: unknown;
          newPassword?: unknown;
          confirmPassword?: unknown;
        }
      | undefined;

    const authHeader = req.headers.authorization;
    const bearerPayload =
      authHeader && authHeader.startsWith('Bearer ')
        ? verifyShopToken(authHeader.slice('Bearer '.length).trim())
        : null;
    const isBearerAdmin = bearerPayload?.role === 'admin';

    const currentUsername =
      typeof body?.currentUsername === 'string' && body.currentUsername.trim()
        ? body.currentUsername.trim()
        : isBearerAdmin
          ? bearerPayload.sub
          : '';
    const currentPassword =
      typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newUsernameRaw =
      typeof body?.newUsername === 'string' ? body.newUsername.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

    if (!currentUsername || !currentPassword) {
      res.status(400).json({
        error: 'Please enter your current Admin username and current password.',
      });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 100) {
      res.status(400).json({ error: 'New password must be between 6 and 100 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New password and confirm password do not match.' });
      return;
    }
    if (newPassword === currentPassword && !newUsernameRaw) {
      res.status(400).json({
        error: 'New password must be different from your current password.',
      });
      return;
    }
    if (
      newUsernameRaw &&
      (newUsernameRaw.length < 3 ||
        newUsernameRaw.length > 60 ||
        !/^[a-zA-Z0-9_@.-]+$/.test(newUsernameRaw))
    ) {
      res.status(400).json({
        error: 'Admin username must be 3-60 characters (letters, numbers, _, ., -, @).',
      });
      return;
    }

    const claimed = readClaimedAdmin();
    const verification = verifyActiveAdminCredentials(currentUsername, currentPassword);

    if (!verification.ok) {
      res.status(401).json({
        error: 'Current Admin username or current password is incorrect.',
      });
      return;
    }

    const targetUsername = newUsernameRaw || verification.activeUsername;
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(newPassword, salt, 64).toString('hex');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    writeAdminResetRecord({
      username: targetUsername,
      salt,
      passwordHash,
      claimedAt: claimed?.claimedAt || nowIso,
      resetByOwner: true,
      resetAt: nowIso,
      passwordUpdatedAtMs: nowMs,
      sourceEnvFingerprint: verification.envFingerprint,
    });

    const token = isBearerAdmin ? signShopToken(targetUsername, 'admin') : undefined;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      username: targetUsername,
      ...(token ? { token } : {}),
    });
  };

  app.post('/api/shop-auth/change-password', handleAdminChangePassword);
  app.post('/api/admin/change-password', handleAdminChangePassword);

  app.post('/api/shop-auth/staff-login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, req.path)) {
      res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as { username?: unknown; password?: unknown } | undefined;
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Please enter staff username and password.' });
      return;
    }

    const staffAccounts = readStaffAccounts();

    if (staffAccounts.length === 0) {
      res.status(409).json({
        error:
          'No staff account is created yet. Ask the Shop Admin to sign in to Admin Portal and add a staff account.',
        staffSetupRequired: true,
      });
      return;
    }

    const matched = staffAccounts.find((acc) =>
      safeEqualStrings(username.toLowerCase(), acc.username.toLowerCase())
    );
    if (!matched || !verifyScryptPassword(password, matched.salt, matched.passwordHash)) {
      res.status(401).json({ error: 'Incorrect staff username or password.' });
      return;
    }

    const token = signShopToken(matched.username, 'staff', matched.fullName);
    res.json({
      token,
      username: matched.username,
      fullName: matched.fullName,
      role: 'staff',
    });
  });

  app.get(
    '/api/shop-auth/staff-accounts',
    requireShopBearerAuth,
    requireAdminOnly,
    (_req, res) => {
      const store = readWorkspace();
      const accounts = readStaffAccounts().map((acc) => {
        const profile = buildStaffProfileRecord(
          acc,
          store.staffProfiles[acc.username.toLowerCase()],
          acc.username
        );
        return {
          ...profile,
          baseSalary: typeof acc.baseSalary === 'number' ? acc.baseSalary : 0,
          createdAt: acc.createdAt,
        };
      });
      res.json({
        accounts,
        envStaffUsername: null,
      });
    }
  );

  app.post(
    '/api/shop-auth/staff-accounts',
    requireShopBearerAuth,
    requireAdminOnly,
    async (req, res) => {
      const body = req.body as
        | {
            username?: unknown;
            previousUsername?: unknown;
            fullName?: unknown;
            phone?: unknown;
            password?: unknown;
            designation?: unknown;
            baseSalary?: unknown;
          }
        | undefined;
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const previousUsername =
        typeof body?.previousUsername === 'string' ? body.previousUsername.trim() : '';
      const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
      const rawPhone = typeof body?.phone === 'string' ? normalizeServerIndianPhone(body.phone) : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const designationRaw =
        typeof body?.designation === 'string' ? body.designation.trim() : '';
      const designation = (designationRaw || 'Counter Staff').slice(0, 60);

      if (username.length < 3 || username.length > 60 || !/^[a-zA-Z0-9_@.-]+$/.test(username)) {
        res.status(400).json({
          error: 'Staff username must be 3-60 characters (letters, numbers, _, ., -, @).',
        });
        return;
      }
      if (fullName.length < 2 || fullName.length > 60) {
        res.status(400).json({
          error: 'Staff display name must be between 2 and 60 characters.',
        });
        return;
      }

      const allExisting = readStaffAccounts();
      const isRename =
        previousUsername.length > 0 &&
        previousUsername.toLowerCase() !== username.toLowerCase();
      if (
        isRename &&
        allExisting.some((acc) => acc.username.toLowerCase() === username.toLowerCase())
      ) {
        res.status(409).json({
          error: `Staff ID "${username}" already exists. Choose a different Staff ID.`,
        });
        return;
      }
      const lookupUsername = isRename ? previousUsername : username;
      const existingMatch = allExisting.find(
        (acc) => acc.username.toLowerCase() === lookupUsername.toLowerCase()
      );
      const parsedBaseSalary =
        typeof body?.baseSalary === 'number'
          ? body.baseSalary
          : typeof body?.baseSalary === 'string'
            ? Number.parseFloat(body.baseSalary)
            : existingMatch?.baseSalary ?? 0;
      const baseSalary =
        Number.isFinite(parsedBaseSalary) && parsedBaseSalary >= 0
          ? Math.round(parsedBaseSalary)
          : 0;
      const effectivePhone = rawPhone || existingMatch?.phone || '';
      if (!/^[6-9]\d{9}$/.test(effectivePhone)) {
        res.status(400).json({
          error: 'Please enter a valid 10-digit Indian mobile number for the staff member.',
        });
        return;
      }

      if (!existingMatch && (password.length < 6 || password.length > 100)) {
        res.status(400).json({
          error: 'Staff password must be between 6 and 100 characters.',
        });
        return;
      }
      if (existingMatch && password.length > 0 && (password.length < 6 || password.length > 100)) {
        res.status(400).json({
          error: 'New staff password must be between 6 and 100 characters.',
        });
        return;
      }

      let salt = existingMatch?.salt ?? '';
      let passwordHash = existingMatch?.passwordHash ?? '';
      if (password.length > 0 || !existingMatch) {
        salt = crypto.randomBytes(16).toString('hex');
        passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
      }

      const remaining = allExisting.filter(
        (acc) =>
          acc.username.toLowerCase() !== username.toLowerCase() &&
          acc.username.toLowerCase() !== lookupUsername.toLowerCase()
      );
      const nextRecord: StaffAccountRecord = {
        ...existingMatch,
        username: isRename ? username : (existingMatch?.username ?? username),
        fullName,
        phone: effectivePhone,
        designation,
        baseSalary,
        salt,
        passwordHash,
        createdAt: existingMatch?.createdAt ?? new Date().toISOString(),
      };
      writeStaffAccounts([nextRecord, ...remaining]);

      const store = readWorkspace();
      const oldProfileKey = lookupUsername.toLowerCase();
      const newProfileKey = nextRecord.username.toLowerCase();
      const existingProfile =
        store.staffProfiles[oldProfileKey] ?? store.staffProfiles[newProfileKey];
      if (existingProfile) {
        if (isRename && store.staffProfiles[oldProfileKey]) {
          delete store.staffProfiles[oldProfileKey];
        }
        store.staffProfiles[newProfileKey] = {
          ...existingProfile,
          username: nextRecord.username,
          fullName,
          phone: effectivePhone,
          designation,
        };
        writeWorkspace(store);
      }

      let smsDelivery: 'sent' | 'manual' | 'unchanged' = 'unchanged';
      if (password.length > 0) {
        smsDelivery = await dispatchStaffCredentialSms({
          phone: effectivePhone,
          staffName: fullName,
          username: nextRecord.username,
          password,
          portalUrl: resolveSafeAppOrigin(req),
        });
      }

      const mergedProfile = buildStaffProfileRecord(
        nextRecord,
        store.staffProfiles[nextRecord.username.toLowerCase()],
        nextRecord.username
      );
      res.status(201).json({
        account: {
          ...mergedProfile,
          baseSalary: nextRecord.baseSalary ?? 0,
          createdAt: nextRecord.createdAt,
        },
        smsDelivery,
      });
    }
  );

  app.delete(
    '/api/shop-auth/staff-accounts/:username',
    requireShopBearerAuth,
    requireAdminOnly,
    (req, res) => {
      const target = decodeURIComponent(req.params.username || '').trim().toLowerCase();
      if (!target) {
        res.status(400).json({ error: 'Invalid staff username.' });
        return;
      }
      const next = readStaffAccounts().filter(
        (acc) => acc.username.toLowerCase() !== target
      );
      writeStaffAccounts(next);
      const store = readWorkspace();
      if (store.staffProfiles[target]) {
        delete store.staffProfiles[target];
        writeWorkspace(store);
      }
      res.json({ ok: true });
    }
  );

  app.get(
    '/api/shop-auth/me',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      res.json({
        authenticated: true,
        username: req.shopUser?.sub ?? '',
        fullName: req.shopUser?.fullName ?? req.shopUser?.sub ?? '',
        role: req.shopUser?.role ?? 'staff',
      });
    }
  );

  // ---------------------------------------------------------------------------
  // Authenticated Shop Workspace Data Routes
  // ---------------------------------------------------------------------------
  app.get(
    '/api/shop-data/workspace',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      const store = readWorkspace();
      const isAdminSession = req.shopUser?.role === 'admin';
      const activeCredits: Record<string, Record<string, unknown>> = {};
      if (isAdminSession) {
        for (const [k, v] of Object.entries(store.credits)) {
          if (v && (v as Record<string, unknown>).isArchived !== true) {
            activeCredits[k] = v;
          }
        }
      }
      res.json({
        credits: activeCredits,
        bills: isAdminSession
          ? Object.values(store.bills).filter((b) => (b as Record<string, unknown>)?.isArchived !== true)
          : [],
        inventory: isAdminSession
          ? Object.values(store.inventory).filter((i) => (i as Record<string, unknown>)?.isArchived !== true)
          : [],
        nalavariyam: isAdminSession
          ? Object.values(store.nalavariyam).filter((n) => (n as Record<string, unknown>)?.isArchived !== true)
          : [],
      });
    }
  );

  app.put(
    '/api/shop-data/credits/:phone',
    requireShopBearerAuth,
    requireAdminOnly,
    (req, res) => {
      const key = sanitizeDocKey(req.params.phone, 20);
      const body = req.body as Record<string, unknown> | undefined;
      if (!key || !body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid credit record.' });
        return;
      }
      const store = readWorkspace();
      store.credits[key] = { ...body, phone: key };
      writeWorkspace(store);
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/shop-data/credits/:phone',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.phone, 20);
      if (!key) {
        res.status(400).json({ error: 'Invalid phone key.' });
        return;
      }
      const store = readWorkspace();
      if (store.credits[key]) {
        store.credits[key] = {
          ...store.credits[key],
          isArchived: true,
          archivedAt: new Date().toISOString(),
          archivedBy: req.shopUser?.sub ?? 'Admin',
        };
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  app.put(
    '/api/shop-data/bills/:billNo',
    requireShopBearerAuth,
    requireAdminOnly,
    (req, res) => {
      const key = sanitizeDocKey(req.params.billNo, 64);
      const body = req.body as Record<string, unknown> | undefined;
      if (!key || !body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid bill record.' });
        return;
      }
      const store = readWorkspace();
      store.bills[key] = {
        ...body,
        isArchived: false,
        createdAtMillis:
          typeof body.createdAtMillis === 'number' ? body.createdAtMillis : Date.now(),
      };
      writeWorkspace(store);
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/shop-data/bills/:billNo',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.billNo, 64);
      if (!key) {
        res.status(400).json({ error: 'Invalid bill number.' });
        return;
      }
      const store = readWorkspace();
      if (store.bills[key]) {
        store.bills[key] = {
          ...store.bills[key],
          isArchived: true,
          archivedAt: new Date().toISOString(),
          archivedBy: req.shopUser?.sub ?? 'Admin',
        };
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  app.get(
    '/api/shop-data/export-backup',
    requireShopBearerAuth,
    requireAdminOnly,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const store = readWorkspace();
      const staffAccounts = readStaffAccounts().map(({ salt: _s, passwordHash: _h, ...safe }) => safe);
      res.json({
        version: 1,
        exportedAt: new Date().toISOString(),
        credits: store.credits,
        bills: Object.values(store.bills),
        inventory: Object.values(store.inventory),
        nalavariyam: Object.values(store.nalavariyam),
        attendance: Object.values(store.attendance),
        payslips: Object.values(store.payslips),
        staffProfiles: store.staffProfiles,
        staffAccounts,
      });
    }
  );

  app.post('/api/shop-data/restore-snapshot', requireShopBearerAuth, (req: AuthenticatedShopRequest, res) => {
    const isAdminUser = req.shopUser?.role === 'admin';
    if (!isAdminUser) {
      res.status(403).json({ error: 'Admin Portal access required for this action.' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid backup snapshot payload.' });
      return;
    }

    const currentStaffLower = (req.shopUser?.sub ?? '').trim().toLowerCase();
    const store = readWorkspace();
    const restoredCounts = {
      credits: 0,
      bills: 0,
      inventory: 0,
      nalavariyam: 0,
      attendance: 0,
      payslips: 0,
      staffProfiles: 0,
    };

    if (isAdminUser && body.credits && typeof body.credits === 'object' && !Array.isArray(body.credits)) {
      for (const [rawKey, rawVal] of Object.entries(body.credits as Record<string, unknown>)) {
        const key = sanitizeDocKey(rawKey, 20);
        if (!key || !rawVal || typeof rawVal !== 'object') continue;
        if (!store.credits[key]) {
          store.credits[key] = { ...(rawVal as Record<string, unknown>), phone: key };
          restoredCounts.credits += 1;
        }
      }
    }

    if (isAdminUser && Array.isArray(body.bills)) {
      for (const item of body.bills) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const key = sanitizeDocKey(String(rec.billNo ?? ''), 64);
        if (!key || store.bills[key]) continue;
        store.bills[key] = {
          ...rec,
          billNo: key,
          createdAtMillis: typeof rec.createdAtMillis === 'number' ? rec.createdAtMillis : Date.now(),
        };
        restoredCounts.bills += 1;
      }
    }

    if (isAdminUser && Array.isArray(body.inventory)) {
      for (const item of body.inventory) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const key = sanitizeDocKey(String(rec.id ?? ''), 128);
        if (!key || store.inventory[key]) continue;
        store.inventory[key] = {
          ...rec,
          id: key,
          createdAtMillis: typeof rec.createdAtMillis === 'number' ? rec.createdAtMillis : Date.now(),
        };
        restoredCounts.inventory += 1;
      }
    }

    if (isAdminUser && Array.isArray(body.nalavariyam)) {
      for (const item of body.nalavariyam) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const key = sanitizeDocKey(String(rec.id ?? ''), 128);
        if (!key || store.nalavariyam[key]) continue;
        store.nalavariyam[key] = {
          ...rec,
          id: key,
          createdAtMillis: typeof rec.createdAtMillis === 'number' ? rec.createdAtMillis : Date.now(),
        };
        restoredCounts.nalavariyam += 1;
      }
    }

    if (isAdminUser && Array.isArray(body.attendance)) {
      for (const item of body.attendance) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<StaffAttendanceRecord>;
        const key = sanitizeDocKey(String(rec.id ?? ''), 128);
        if (
          !key ||
          store.attendance[key] ||
          typeof rec.staffUsername !== 'string' ||
          typeof rec.date !== 'string'
        ) {
          continue;
        }
        store.attendance[key] = {
          id: key,
          staffUsername: rec.staffUsername,
          staffName: typeof rec.staffName === 'string' ? rec.staffName : rec.staffUsername,
          date: rec.date,
          checkInTime: typeof rec.checkInTime === 'string' ? rec.checkInTime : '',
          checkOutTime: typeof rec.checkOutTime === 'string' ? rec.checkOutTime : '',
          status:
            rec.status === 'Present' ||
            rec.status === 'Half Day' ||
            rec.status === 'Leave' ||
            rec.status === 'Absent'
              ? rec.status
              : 'Present',
          notes: typeof rec.notes === 'string' ? rec.notes : '',
          markedBy: rec.markedBy === 'admin' ? 'admin' : 'staff',
          updatedAt:
            typeof rec.updatedAt === 'string'
              ? rec.updatedAt
              : `${getTodayIstDate()} ${getNowIstTime()}`,
          createdAtMillis: typeof rec.createdAtMillis === 'number' ? rec.createdAtMillis : Date.now(),
          locked: true,
          ...(typeof rec.correctionReason === 'string' ? { correctionReason: rec.correctionReason.slice(0, 300) } : {}),
          ...(typeof rec.lastCorrectedBy === 'string' ? { lastCorrectedBy: rec.lastCorrectedBy.slice(0, 80) } : {}),
          ...(typeof rec.lastCorrectedAt === 'string' ? { lastCorrectedAt: rec.lastCorrectedAt.slice(0, 64) } : {}),
          ...(Array.isArray(rec.auditHistory) ? { auditHistory: rec.auditHistory.slice(0, 50) } : {}),
        };
        restoredCounts.attendance += 1;
      }
    }

    if (isAdminUser && Array.isArray(body.payslips)) {
      for (const item of body.payslips) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<StaffPayslipRecord>;
        const key = sanitizeDocKey(String(rec.id ?? ''), 128);
        if (
          !key ||
          store.payslips[key] ||
          typeof rec.staffUsername !== 'string' ||
          typeof rec.month !== 'string'
        ) {
          continue;
        }
        store.payslips[key] = {
          id: key,
          payslipNo: typeof rec.payslipNo === 'string' ? rec.payslipNo : `PAY-${key}`,
          staffUsername: rec.staffUsername,
          staffName: typeof rec.staffName === 'string' ? rec.staffName : rec.staffUsername,
          designation: typeof rec.designation === 'string' ? rec.designation : 'Counter Staff',
          month: rec.month,
          workedDays: typeof rec.workedDays === 'number' ? rec.workedDays : 0,
          halfDays: typeof rec.halfDays === 'number' ? rec.halfDays : 0,
          leaveDays: typeof rec.leaveDays === 'number' ? rec.leaveDays : 0,
          totalWorkingDays: typeof rec.totalWorkingDays === 'number' ? rec.totalWorkingDays : 26,
          basicSalary: typeof rec.basicSalary === 'number' ? rec.basicSalary : 0,
          bonusAllowance: typeof rec.bonusAllowance === 'number' ? rec.bonusAllowance : 0,
          deductions: typeof rec.deductions === 'number' ? rec.deductions : 0,
          netSalary: typeof rec.netSalary === 'number' ? rec.netSalary : 0,
          paymentStatus: rec.paymentStatus === 'Paid' ? 'Paid' : 'Pending',
          paymentMode: typeof rec.paymentMode === 'string' ? rec.paymentMode : 'Cash at Counter',
          paymentDate: typeof rec.paymentDate === 'string' ? rec.paymentDate : '',
          remarks: typeof rec.remarks === 'string' ? rec.remarks : '',
          issuedBy: typeof rec.issuedBy === 'string' ? rec.issuedBy : 'admin',
          updatedAt:
            typeof rec.updatedAt === 'string'
              ? rec.updatedAt
              : `${getTodayIstDate()} ${getNowIstTime()}`,
          createdAtMillis: typeof rec.createdAtMillis === 'number' ? rec.createdAtMillis : Date.now(),
        };
        restoredCounts.payslips += 1;
      }
    }

    if (
      body.staffProfiles &&
      typeof body.staffProfiles === 'object' &&
      !Array.isArray(body.staffProfiles)
    ) {
      for (const [rawKey, rawVal] of Object.entries(
        body.staffProfiles as Record<string, unknown>
      )) {
        const key = rawKey.trim().toLowerCase();
        if (!key || !rawVal || typeof rawVal !== 'object') {
          continue;
        }
        if (!isAdminUser && key !== currentStaffLower) {
          continue;
        }
        const prof = rawVal as Partial<StaffEmployeeProfile>;
        const existingProf = store.staffProfiles[key];
        const hasIncomingProfile = Boolean(
          (typeof prof.profileUpdatedAt === 'string' && prof.profileUpdatedAt) ||
            (typeof prof.photoDataUrl === 'string' && prof.photoDataUrl)
        );
        if (existingProf && (existingProf.profileUpdatedAt || !hasIncomingProfile)) {
          continue;
        }
        const photoCheck = sanitizeStaffPhotoDataUrl(prof.photoDataUrl);
        const bankDocCheck = sanitizeStaffDocumentDataUrl(prof.bankProofFileDataUrl, 'Bank Proof');
        const aadhaarDocCheck = sanitizeStaffDocumentDataUrl(prof.aadhaarFileDataUrl, 'Aadhaar');
        const panDocCheck = sanitizeStaffDocumentDataUrl(prof.panFileDataUrl, 'PAN');
        store.staffProfiles[key] = {
          username: typeof prof.username === 'string' ? prof.username : key,
          fullName: typeof prof.fullName === 'string' ? prof.fullName.slice(0, 60) : key,
          phone: typeof prof.phone === 'string' ? prof.phone.slice(0, 15) : '',
          designation:
            typeof prof.designation === 'string'
              ? prof.designation.slice(0, 60)
              : 'Counter Staff',
          email: typeof prof.email === 'string' ? prof.email.slice(0, 160) : '',
          dateOfBirth:
            typeof prof.dateOfBirth === 'string' ? prof.dateOfBirth.slice(0, 20) : '',
          joiningDate:
            typeof prof.joiningDate === 'string' ? prof.joiningDate.slice(0, 20) : '',
          bloodGroup:
            typeof prof.bloodGroup === 'string' ? prof.bloodGroup.slice(0, 10) : '',
          address: typeof prof.address === 'string' ? prof.address.slice(0, 240) : '',
          emergencyContact:
            typeof prof.emergencyContact === 'string'
              ? prof.emergencyContact.slice(0, 20)
              : '',
          qualification:
            typeof prof.qualification === 'string'
              ? prof.qualification.slice(0, 80)
              : '',
          bio: typeof prof.bio === 'string' ? prof.bio.slice(0, 240) : '',
          photoDataUrl: photoCheck.ok ? photoCheck.value : '',
          bankAccountHolderName:
            typeof prof.bankAccountHolderName === 'string'
              ? prof.bankAccountHolderName.slice(0, 100)
              : '',
          bankName:
            typeof prof.bankName === 'string' ? prof.bankName.slice(0, 100) : '',
          bankAccountNumber:
            typeof prof.bankAccountNumber === 'string'
              ? prof.bankAccountNumber.replace(/\s+/g, '').slice(0, 30)
              : '',
          bankIfscCode:
            typeof prof.bankIfscCode === 'string'
              ? prof.bankIfscCode.trim().toUpperCase().slice(0, 15)
              : '',
          bankBranchName:
            typeof prof.bankBranchName === 'string'
              ? prof.bankBranchName.slice(0, 100)
              : '',
          bankProofFileDataUrl: bankDocCheck.ok ? bankDocCheck.value : '',
          bankProofFileName: sanitizeAttachmentFileName(prof.bankProofFileName),
          aadhaarNumber:
            typeof prof.aadhaarNumber === 'string'
              ? prof.aadhaarNumber.replace(/\D/g, '').slice(0, 12)
              : '',
          aadhaarFileDataUrl: aadhaarDocCheck.ok ? aadhaarDocCheck.value : '',
          aadhaarFileName: sanitizeAttachmentFileName(prof.aadhaarFileName),
          panNumber:
            typeof prof.panNumber === 'string'
              ? prof.panNumber.trim().toUpperCase().slice(0, 10)
              : '',
          panFileDataUrl: panDocCheck.ok ? panDocCheck.value : '',
          panFileName: sanitizeAttachmentFileName(prof.panFileName),
          profileUpdatedAt:
            typeof prof.profileUpdatedAt === 'string' ? prof.profileUpdatedAt : '',
        };
        restoredCounts.staffProfiles += 1;
      }
    }

    const totalRestored = Object.values(restoredCounts).reduce((a, b) => a + b, 0);
    if (totalRestored > 0) {
      writeWorkspace(store);
    }

    res.json({ ok: true, restoredCounts, totalRestored });
  });

  app.put(
    '/api/shop-data/inventory/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      const body = req.body as Record<string, unknown> | undefined;
      if (!key || !body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid inventory item.' });
        return;
      }
      const store = readWorkspace();
      store.inventory[key] = {
        ...body,
        id: key,
        createdAtMillis:
          typeof body.createdAtMillis === 'number' ? body.createdAtMillis : Date.now(),
      };
      writeWorkspace(store);
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/shop-data/inventory/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      if (!key) {
        res.status(400).json({ error: 'Invalid item id.' });
        return;
      }
      const store = readWorkspace();
      if (store.inventory[key]) {
        store.inventory[key] = {
          ...store.inventory[key],
          isArchived: true,
          archivedAt: new Date().toISOString(),
          archivedBy: req.shopUser?.sub ?? 'Admin',
        };
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  app.put(
    '/api/shop-data/nalavariyam/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      const body = req.body as Record<string, unknown> | undefined;
      if (!key || !body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid Nalavariyam record.' });
        return;
      }
      const store = readWorkspace();
      store.nalavariyam[key] = {
        ...body,
        id: key,
        isArchived: false,
        createdAtMillis:
          typeof body.createdAtMillis === 'number' ? body.createdAtMillis : Date.now(),
      };
      writeWorkspace(store);
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/shop-data/nalavariyam/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      if (!key) {
        res.status(400).json({ error: 'Invalid record id.' });
        return;
      }
      const store = readWorkspace();
      if (store.nalavariyam[key]) {
        store.nalavariyam[key] = {
          ...store.nalavariyam[key],
          isArchived: true,
          archivedAt: new Date().toISOString(),
          archivedBy: req.shopUser?.sub ?? 'Admin',
        };
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  // ---------------------------------------------------------------------------
  // Staff Self-Service Attendance & Payslip Portal Routes
  // ---------------------------------------------------------------------------
  app.get(
    '/api/staff/portal-data',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const store = readWorkspace();
      const username = req.shopUser?.sub ?? '';
      const role = req.shopUser?.role ?? 'staff';
      const staffProfile = resolveStaffMetadata(username, store);

      const allAttendance = Object.values(store.attendance).filter(
        (rec) => (rec as unknown as Record<string, unknown>)?.isArchived !== true
      );
      const allPayslips = Object.values(store.payslips).filter(
        (slip) => (slip as unknown as Record<string, unknown>)?.isArchived !== true
      );

      const attendance = (
        role === 'admin'
          ? allAttendance
          : allAttendance.filter(
              (rec) => rec.staffUsername.toLowerCase() === username.toLowerCase()
            )
      ).sort((a, b) => (b.date.localeCompare(a.date) || b.createdAtMillis - a.createdAtMillis));

      const payslips = (
        role === 'admin'
          ? allPayslips
          : allPayslips.filter(
              (slip) => slip.staffUsername.toLowerCase() === username.toLowerCase()
            )
      ).sort((a, b) => (b.month.localeCompare(a.month) || b.createdAtMillis - a.createdAtMillis));

      res.json({
        todayIst: getTodayIstDate(),
        staffProfile,
        attendance,
        payslips,
      });
    }
  );

  const handleUpdateStaffProfile = (
    username: string,
    rawBody: unknown,
    res: Response
  ) => {
    const body = rawBody as
      | {
          fullName?: unknown;
          phone?: unknown;
          designation?: unknown;
          email?: unknown;
          dateOfBirth?: unknown;
          joiningDate?: unknown;
          bloodGroup?: unknown;
          address?: unknown;
          emergencyContact?: unknown;
          qualification?: unknown;
          bio?: unknown;
          photoDataUrl?: unknown;
          bankAccountHolderName?: unknown;
          bankName?: unknown;
          bankAccountNumber?: unknown;
          bankIfscCode?: unknown;
          bankBranchName?: unknown;
          bankProofFileDataUrl?: unknown;
          bankProofFileName?: unknown;
          aadhaarNumber?: unknown;
          aadhaarFileDataUrl?: unknown;
          aadhaarFileName?: unknown;
          panNumber?: unknown;
          panFileDataUrl?: unknown;
          panFileName?: unknown;
        }
      | undefined;

    const fullName =
      typeof body?.fullName === 'string' ? body.fullName.trim().slice(0, 60) : '';
    if (fullName.length < 2) {
      res.status(400).json({ error: 'Please enter Full Name (min 2 letters).' });
      return;
    }

    const rawPhone = typeof body?.phone === 'string' ? body.phone.trim() : '';
    const normalizedPhone = rawPhone ? normalizeServerIndianPhone(rawPhone) : '';
    if (normalizedPhone && !/^[6-9]\d{9}$/.test(normalizedPhone)) {
      res.status(400).json({
        error: 'Please enter a valid 10-digit Indian mobile number.',
      });
      return;
    }

    const designation =
      (typeof body?.designation === 'string' ? body.designation.trim() : '') ||
      'Counter Staff';
    const email =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid Email ID.' });
      return;
    }

    const dateOfBirth =
      typeof body?.dateOfBirth === 'string' ? body.dateOfBirth.trim() : '';
    if (dateOfBirth && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      res.status(400).json({ error: 'Invalid Date of Birth format.' });
      return;
    }

    const joiningDate =
      typeof body?.joiningDate === 'string' ? body.joiningDate.trim() : '';
    if (joiningDate && !/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) {
      res.status(400).json({ error: 'Invalid Joining Date format.' });
      return;
    }

    const bloodGroup =
      typeof body?.bloodGroup === 'string' ? body.bloodGroup.trim().slice(0, 12) : '';
    const address =
      typeof body?.address === 'string' ? body.address.trim().slice(0, 240) : '';
    const rawEmergency =
      typeof body?.emergencyContact === 'string' ? body.emergencyContact.trim() : '';
    const emergencyContact = rawEmergency
      ? normalizeServerIndianPhone(rawEmergency) || rawEmergency.slice(0, 20)
      : '';
    const qualification =
      typeof body?.qualification === 'string'
        ? body.qualification.trim().slice(0, 100)
        : '';
    const bio = typeof body?.bio === 'string' ? body.bio.trim().slice(0, 240) : '';

    // Bank Account Details validation
    const bankAccountHolderName =
      typeof body?.bankAccountHolderName === 'string'
        ? body.bankAccountHolderName.trim().slice(0, 100)
        : '';
    const bankName =
      typeof body?.bankName === 'string' ? body.bankName.trim().slice(0, 100) : '';
    const bankAccountNumber =
      typeof body?.bankAccountNumber === 'string'
        ? body.bankAccountNumber.replace(/\s+/g, '').trim()
        : '';
    if (bankAccountNumber && !/^\d{9,20}$/.test(bankAccountNumber)) {
      res.status(400).json({
        error: 'Bank Account Number must contain 9 to 20 digits.',
      });
      return;
    }
    const bankIfscCode =
      typeof body?.bankIfscCode === 'string'
        ? body.bankIfscCode.replace(/\s+/g, '').trim().toUpperCase()
        : '';
    if (bankIfscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankIfscCode)) {
      res.status(400).json({
        error: 'Please enter a valid 11-character Bank IFSC Code (e.g., CIUB0000123).',
      });
      return;
    }
    const bankBranchName =
      typeof body?.bankBranchName === 'string'
        ? body.bankBranchName.trim().slice(0, 100)
        : '';

    // Aadhaar & PAN validation
    const aadhaarNumber =
      typeof body?.aadhaarNumber === 'string'
        ? body.aadhaarNumber.replace(/[\s-]+/g, '').trim()
        : '';
    if (aadhaarNumber && !/^\d{12}$/.test(aadhaarNumber)) {
      res.status(400).json({
        error: 'Aadhaar Card Number must be exactly 12 digits.',
      });
      return;
    }

    const panNumber =
      typeof body?.panNumber === 'string'
        ? body.panNumber.replace(/\s+/g, '').trim().toUpperCase()
        : '';
    if (panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
      res.status(400).json({
        error: 'PAN Card Number must be 10 characters (e.g., ABCDE1234F).',
      });
      return;
    }

    const photoCheck = sanitizeStaffPhotoDataUrl(body?.photoDataUrl);
    if (!photoCheck.ok) {
      res.status(400).json({ error: photoCheck.error });
      return;
    }

    const bankDocCheck = sanitizeStaffDocumentDataUrl(
      body?.bankProofFileDataUrl,
      'Bank Account Proof'
    );
    if (!bankDocCheck.ok) {
      res.status(400).json({ error: bankDocCheck.error });
      return;
    }

    const aadhaarDocCheck = sanitizeStaffDocumentDataUrl(
      body?.aadhaarFileDataUrl,
      'Aadhaar Card'
    );
    if (!aadhaarDocCheck.ok) {
      res.status(400).json({ error: aadhaarDocCheck.error });
      return;
    }

    const panDocCheck = sanitizeStaffDocumentDataUrl(body?.panFileDataUrl, 'PAN Card');
    if (!panDocCheck.ok) {
      res.status(400).json({ error: panDocCheck.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const store = readWorkspace();
    const accounts = readStaffAccounts();
    const existingIdx = accounts.findIndex(
      (acc) => acc.username.toLowerCase() === username.toLowerCase()
    );
    const existingAccount = existingIdx >= 0 ? accounts[existingIdx] : undefined;

    const canonicalUsername = existingAccount?.username || username;
    const finalPhone = normalizedPhone || existingAccount?.phone || '';

    const nextProfile: StaffEmployeeProfile = {
      username: canonicalUsername,
      fullName,
      phone: finalPhone,
      designation: designation.slice(0, 60),
      email,
      dateOfBirth,
      joiningDate,
      bloodGroup,
      address,
      emergencyContact,
      qualification,
      bio,
      photoDataUrl: photoCheck.value,
      bankAccountHolderName,
      bankName,
      bankAccountNumber,
      bankIfscCode,
      bankBranchName,
      bankProofFileDataUrl: bankDocCheck.value,
      bankProofFileName: bankDocCheck.value
        ? sanitizeAttachmentFileName(body?.bankProofFileName) || 'bank-proof'
        : '',
      aadhaarNumber,
      aadhaarFileDataUrl: aadhaarDocCheck.value,
      aadhaarFileName: aadhaarDocCheck.value
        ? sanitizeAttachmentFileName(body?.aadhaarFileName) || 'aadhaar-card'
        : '',
      panNumber,
      panFileDataUrl: panDocCheck.value,
      panFileName: panDocCheck.value
        ? sanitizeAttachmentFileName(body?.panFileName) || 'pan-card'
        : '',
      profileUpdatedAt: nowIso,
    };

    store.staffProfiles[canonicalUsername.toLowerCase()] = nextProfile;
    writeWorkspace(store);

    if (existingAccount && existingIdx >= 0) {
      const updatedAccounts = accounts.map((acc, idx) =>
        idx === existingIdx
          ? {
              ...acc,
              fullName: nextProfile.fullName,
              phone: nextProfile.phone,
              designation: nextProfile.designation,
              email: nextProfile.email,
              dateOfBirth: nextProfile.dateOfBirth,
              joiningDate: nextProfile.joiningDate,
              bloodGroup: nextProfile.bloodGroup,
              address: nextProfile.address,
              emergencyContact: nextProfile.emergencyContact,
              qualification: nextProfile.qualification,
              bio: nextProfile.bio,
              photoDataUrl: nextProfile.photoDataUrl,
              bankAccountHolderName: nextProfile.bankAccountHolderName,
              bankName: nextProfile.bankName,
              bankAccountNumber: nextProfile.bankAccountNumber,
              bankIfscCode: nextProfile.bankIfscCode,
              bankBranchName: nextProfile.bankBranchName,
              bankProofFileDataUrl: nextProfile.bankProofFileDataUrl,
              bankProofFileName: nextProfile.bankProofFileName,
              aadhaarNumber: nextProfile.aadhaarNumber,
              aadhaarFileDataUrl: nextProfile.aadhaarFileDataUrl,
              aadhaarFileName: nextProfile.aadhaarFileName,
              panNumber: nextProfile.panNumber,
              panFileDataUrl: nextProfile.panFileDataUrl,
              panFileName: nextProfile.panFileName,
              profileUpdatedAt: nextProfile.profileUpdatedAt,
            }
          : acc
      );
      writeStaffAccounts(updatedAccounts);
    }

    res.json({
      profile: {
        ...nextProfile,
        baseSalary: existingAccount?.baseSalary ?? 0,
      },
    });
  };

  app.put(
    '/api/staff/profile',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      const username = req.shopUser?.sub ?? '';
      if (!username) {
        res.status(401).json({ error: 'Staff session missing.' });
        return;
      }
      handleUpdateStaffProfile(username, req.body, res);
    }
  );

  app.put(
    '/api/admin/staff-profile/:username',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const rawParam = typeof req.params.username === 'string' ? req.params.username.trim() : '';
      if (!rawParam || rawParam.length < 2 || rawParam.length > 60) {
        res.status(400).json({ error: 'Valid staff username is required.' });
        return;
      }
      handleUpdateStaffProfile(rawParam, req.body, res);
    }
  );

  app.post(
    '/api/staff/attendance/check-in',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      const username = req.shopUser?.sub ?? '';
      if (!username) {
        res.status(401).json({ error: 'Staff session missing.' });
        return;
      }

      const body = req.body as
        | { status?: unknown; notes?: unknown; date?: unknown }
        | undefined;
      const allowedStaffStatuses: AttendanceStatus[] = [
        'Present',
        'Absent',
        'Half Day',
        'Leave',
      ];
      const requestedStatus: AttendanceStatus = allowedStaffStatuses.includes(
        body?.status as AttendanceStatus
      )
        ? (body?.status as AttendanceStatus)
        : 'Present';
      const notes =
        typeof body?.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

      const today = getTodayIstDate();
      const requestedDate =
        typeof body?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date.trim())
          ? body.date.trim()
          : today;

      if (requestedDate > today) {
        res.status(400).json({
          error: 'Cannot mark attendance for a future date.',
        });
        return;
      }

      const nowTime = getNowIstTime();
      const store = readWorkspace();
      const staffMeta = resolveStaffMetadata(username, store);
      const docId = sanitizeDocKey(`${staffMeta.username}__${requestedDate}`, 128);

      const existing = store.attendance[docId];
      if (existing && req.shopUser?.role !== 'admin') {
        res.status(409).json({
          error: `Attendance for ${requestedDate} (${existing.status}) is already submitted and permanently locked. Only Admin can edit or correct it.`,
          locked: true,
        });
        return;
      }

      const isPresentDay =
        requestedStatus === 'Present' || requestedStatus === 'Half Day';

      const record: StaffAttendanceRecord = {
        id: docId,
        staffUsername: staffMeta.username,
        staffName: staffMeta.fullName,
        date: requestedDate,
        checkInTime: isPresentDay
          ? existing?.checkInTime || (requestedDate === today ? nowTime : '09:30 AM')
          : '',
        checkOutTime: isPresentDay ? existing?.checkOutTime || '' : '',
        status: requestedStatus,
        notes: notes || existing?.notes || '',
        markedBy: existing?.markedBy === 'admin' ? 'admin' : 'staff',
        updatedAt: new Date().toISOString(),
        createdAtMillis: existing?.createdAtMillis ?? Date.now(),
        locked: true,
        ...(existing?.auditHistory ? { auditHistory: existing.auditHistory } : {}),
      };

      store.attendance[docId] = record;
      writeWorkspace(store);
      res.status(201).json({ record });
    }
  );

  app.post(
    '/api/staff/attendance/check-out',
    requireShopBearerAuth,
    (req: AuthenticatedShopRequest, res) => {
      if (req.shopUser?.role !== 'admin') {
        res.status(403).json({
          error:
            'Attendance is permanently locked after submission. Only Admin can edit or correct attendance entries.',
          locked: true,
        });
        return;
      }

      const username = req.shopUser?.sub ?? '';
      if (!username) {
        res.status(401).json({ error: 'Session missing.' });
        return;
      }

      const body = req.body as { notes?: unknown } | undefined;
      const notes =
        typeof body?.notes === 'string' ? body.notes.trim().slice(0, 240) : '';

      const today = getTodayIstDate();
      const nowTime = getNowIstTime();
      const store = readWorkspace();
      const staffMeta = resolveStaffMetadata(username, store);
      const docId = sanitizeDocKey(`${staffMeta.username}__${today}`, 128);

      const existing = store.attendance[docId];
      if (!existing) {
        res.status(400).json({
          error: 'Please mark Check-In first before marking Check-Out.',
        });
        return;
      }

      const updated: StaffAttendanceRecord = {
        ...existing,
        checkOutTime: nowTime,
        notes: notes || existing.notes,
        updatedAt: new Date().toISOString(),
        locked: true,
      };
      store.attendance[docId] = updated;
      writeWorkspace(store);
      res.json({ record: updated });
    }
  );

  // ---------------------------------------------------------------------------
  // Admin Staff Attendance & Salary / Payslip Management Routes
  // ---------------------------------------------------------------------------
  app.get(
    '/api/admin/payroll-overview',
    requireShopBearerAuth,
    requireAdminOnly,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const store = readWorkspace();
      const staffAccounts = readStaffAccounts().map((acc) => {
        const profile = buildStaffProfileRecord(
          acc,
          store.staffProfiles[acc.username.toLowerCase()],
          acc.username
        );
        return {
          ...profile,
          baseSalary: typeof acc.baseSalary === 'number' ? acc.baseSalary : 0,
          createdAt: acc.createdAt,
        };
      });

      const attendance = Object.values(store.attendance)
        .filter((rec) => (rec as unknown as Record<string, unknown>)?.isArchived !== true)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMillis - a.createdAtMillis);
      const payslips = Object.values(store.payslips)
        .filter((slip) => (slip as unknown as Record<string, unknown>)?.isArchived !== true)
        .sort((a, b) => b.month.localeCompare(a.month) || b.createdAtMillis - a.createdAtMillis);

      res.json({
        todayIst: getTodayIstDate(),
        staffAccounts,
        envStaffUsername: null,
        envStaffProfile: null,
        attendance,
        payslips,
      });
    }
  );

  app.put(
    '/api/admin/attendance/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const body = req.body as
        | (Partial<StaffAttendanceRecord> & { correctionReason?: unknown })
        | undefined;
      const staffUsername =
        typeof body?.staffUsername === 'string' ? body.staffUsername.trim() : '';
      const date = typeof body?.date === 'string' ? body.date.trim() : '';
      const allowedStatuses: AttendanceStatus[] = ['Present', 'Half Day', 'Leave', 'Absent'];
      const status: AttendanceStatus = allowedStatuses.includes(
        body?.status as AttendanceStatus
      )
        ? (body?.status as AttendanceStatus)
        : 'Present';

      if (!staffUsername || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        res.status(400).json({
          error: 'Valid staff username and date (YYYY-MM-DD) are required.',
        });
        return;
      }

      const staffMeta = resolveStaffMetadata(staffUsername);
      const docId =
        sanitizeDocKey(req.params.id || `${staffMeta.username}__${date}`, 128) ||
        sanitizeDocKey(`${staffMeta.username}__${date}`, 128);

      const store = readWorkspace();
      const existing = store.attendance[docId];
      const nextCheckIn =
        typeof body?.checkInTime === 'string' ? body.checkInTime.trim().slice(0, 32) : '';
      const nextCheckOut =
        typeof body?.checkOutTime === 'string'
          ? body.checkOutTime.trim().slice(0, 32)
          : '';
      const correctionReason =
        typeof body?.correctionReason === 'string'
          ? body.correctionReason.trim().slice(0, 300)
          : '';
      const adminActor = (req.shopUser?.sub || 'admin').slice(0, 80);
      const nowIso = new Date().toISOString();

      const priorHistory: AttendanceAuditEntry[] = Array.isArray(existing?.auditHistory)
        ? existing.auditHistory.slice(0, 49)
        : [];
      const auditHistory: AttendanceAuditEntry[] = existing
        ? [
            {
              correctedAt: nowIso,
              correctedBy: adminActor,
              previousStatus: existing.status,
              newStatus: status,
              previousCheckIn: existing.checkInTime || '',
              newCheckIn: nextCheckIn,
              previousCheckOut: existing.checkOutTime || '',
              newCheckOut: nextCheckOut,
              reason:
                correctionReason ||
                (existing.status !== status
                  ? `Changed status from ${existing.status} to ${status}`
                  : 'Updated attendance details by Admin'),
            },
            ...priorHistory,
          ]
        : priorHistory;

      const record: StaffAttendanceRecord = {
        id: docId,
        staffUsername: staffMeta.username,
        staffName:
          typeof body?.staffName === 'string' && body.staffName.trim()
            ? body.staffName.trim().slice(0, 80)
            : staffMeta.fullName,
        date,
        checkInTime: nextCheckIn,
        checkOutTime: nextCheckOut,
        status,
        notes: typeof body?.notes === 'string' ? body.notes.trim().slice(0, 240) : '',
        markedBy: 'admin',
        updatedAt: nowIso,
        createdAtMillis: existing?.createdAtMillis ?? Date.now(),
        locked: true,
        ...(existing
          ? {
              correctionReason:
                correctionReason ||
                `Admin updated ${existing.status} -> ${status}`,
              lastCorrectedBy: adminActor,
              lastCorrectedAt: nowIso,
            }
          : existing === undefined && correctionReason
            ? {
                correctionReason,
                lastCorrectedBy: adminActor,
                lastCorrectedAt: nowIso,
              }
            : {}),
        ...(auditHistory.length > 0 ? { auditHistory } : {}),
      };

      store.attendance[docId] = record;
      writeWorkspace(store);
      res.json({ record });
    }
  );

  app.delete(
    '/api/admin/attendance/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      if (!key) {
        res.status(400).json({ error: 'Invalid attendance record id.' });
        return;
      }
      const store = readWorkspace();
      if (store.attendance[key]) {
        (store.attendance[key] as unknown as Record<string, unknown>).isArchived = true;
        (store.attendance[key] as unknown as Record<string, unknown>).archivedAt = new Date().toISOString();
        (store.attendance[key] as unknown as Record<string, unknown>).archivedBy = req.shopUser?.sub ?? 'Admin';
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  app.put(
    '/api/admin/payslips/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      const body = req.body as Partial<StaffPayslipRecord> | undefined;
      const staffUsername =
        typeof body?.staffUsername === 'string' ? body.staffUsername.trim() : '';
      const month = typeof body?.month === 'string' ? body.month.trim() : '';

      if (!key || !staffUsername || !/^\d{4}-\d{2}$/.test(month)) {
        res.status(400).json({
          error: 'Payslip ID, staff username, and month (YYYY-MM) are required.',
        });
        return;
      }

      const toSafeNum = (val: unknown, fallback = 0): number => {
        const parsed = typeof val === 'number' ? val : Number(val);
        return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : fallback;
      };

      const staffMeta = resolveStaffMetadata(staffUsername);
      const basicSalary = toSafeNum(body?.basicSalary);
      const bonusAllowance = toSafeNum(body?.bonusAllowance);
      const deductions = toSafeNum(body?.deductions);
      const netSalary = Math.max(
        0,
        Math.round((basicSalary + bonusAllowance - deductions) * 100) / 100
      );

      const store = readWorkspace();
      const existing = store.payslips[key];
      const record: StaffPayslipRecord = {
        id: key,
        payslipNo:
          typeof body?.payslipNo === 'string' && body.payslipNo.trim()
            ? body.payslipNo.trim().slice(0, 40)
            : key,
        staffUsername: staffMeta.username,
        staffName:
          typeof body?.staffName === 'string' && body.staffName.trim()
            ? body.staffName.trim().slice(0, 80)
            : staffMeta.fullName,
        designation:
          typeof body?.designation === 'string' && body.designation.trim()
            ? body.designation.trim().slice(0, 60)
            : staffMeta.designation,
        month,
        workedDays: toSafeNum(body?.workedDays),
        halfDays: toSafeNum(body?.halfDays),
        leaveDays: toSafeNum(body?.leaveDays),
        totalWorkingDays: Math.max(1, Math.round(toSafeNum(body?.totalWorkingDays, 26))),
        basicSalary,
        bonusAllowance,
        deductions,
        netSalary,
        paymentStatus: body?.paymentStatus === 'Pending' ? 'Pending' : 'Paid',
        paymentMode:
          typeof body?.paymentMode === 'string' && body.paymentMode.trim()
            ? body.paymentMode.trim().slice(0, 60)
            : 'Cash at Counter',
        paymentDate:
          typeof body?.paymentDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.paymentDate)
            ? body.paymentDate
            : getTodayIstDate(),
        remarks:
          typeof body?.remarks === 'string' ? body.remarks.trim().slice(0, 240) : '',
        issuedBy: req.shopUser?.sub ?? 'Admin',
        updatedAt: new Date().toISOString(),
        createdAtMillis: existing?.createdAtMillis ?? Date.now(),
      };

      store.payslips[key] = record;
      writeWorkspace(store);
      res.json({ record });
    }
  );

  app.delete(
    '/api/admin/payslips/:id',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const key = sanitizeDocKey(req.params.id, 128);
      if (!key) {
        res.status(400).json({ error: 'Invalid payslip id.' });
        return;
      }
      const store = readWorkspace();
      if (store.payslips[key]) {
        (store.payslips[key] as unknown as Record<string, unknown>).isArchived = true;
        (store.payslips[key] as unknown as Record<string, unknown>).archivedAt = new Date().toISOString();
        (store.payslips[key] as unknown as Record<string, unknown>).archivedBy = req.shopUser?.sub ?? 'Admin';
        writeWorkspace(store);
      }
      res.json({ ok: true, archived: true });
    }
  );

  // ---------------------------------------------------------------------------
  // Customer Sign Up, Login & Email Password Reset Routes
  // ---------------------------------------------------------------------------
  app.post('/api/customer-auth/signup', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, req.path)) {
      res.status(429).json({
        error: 'Too many attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | {
          firstName?: unknown;
          lastName?: unknown;
          name?: unknown;
          phone?: unknown;
          email?: unknown;
          password?: unknown;
        }
      | undefined;

    const firstName =
      typeof body?.firstName === 'string' ? body.firstName.trim().slice(0, 50) : '';
    const lastName =
      typeof body?.lastName === 'string' ? body.lastName.trim().slice(0, 50) : '';
    const legacyName =
      typeof body?.name === 'string' ? body.name.trim().slice(0, 100) : '';
    const fullName = firstName
      ? `${firstName}${lastName ? ` ${lastName}` : ''}`.trim()
      : legacyName;

    const phone =
      typeof body?.phone === 'string' ? normalizeServerIndianPhone(body.phone) : '';
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (firstName ? firstName.length < 2 : fullName.length < 2) {
      res.status(400).json({ error: 'Please enter your first name (minimum 2 letters).' });
      return;
    }
    if (firstName && lastName.length < 1) {
      res.status(400).json({ error: 'Please enter your last name.' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid Email ID.' });
      return;
    }
    if (password.length < 6 || password.length > 100) {
      res.status(400).json({
        error: 'Password must be between 6 and 100 characters.',
      });
      return;
    }

    const existing = readCustomerAccounts();
    if (existing.some((acc) => acc.phone === phone)) {
      res.status(409).json({
        error: 'An account with this mobile number already exists. Please use Login instead.',
        alreadyExists: true,
      });
      return;
    }
    if (existing.some((acc) => (acc.email ?? '').toLowerCase() === email)) {
      res.status(409).json({
        error: 'An account with this Email ID already exists. Please use Login instead.',
        alreadyExists: true,
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(password, salt, 64).toString('hex');
    const createdAt = new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(new Date());

    const record: CustomerAccountRecord = {
      id: `cust-${phone}`,
      firstName: firstName || fullName,
      lastName,
      name: fullName,
      phone,
      email,
      village: '',
      salt,
      passwordHash,
      createdAt,
    };

    writeCustomerAccounts([record, ...existing]);
    res.status(201).json({
      ok: true,
      customer: {
        id: record.id,
        firstName: record.firstName,
        lastName: record.lastName,
        name: record.name,
        phone: record.phone,
        email: record.email,
        createdAt: record.createdAt,
      },
    });
  });

  app.post('/api/customer-auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, req.path)) {
      res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | { identifier?: unknown; phone?: unknown; email?: unknown; password?: unknown }
      | undefined;

    const rawIdentifier =
      typeof body?.identifier === 'string'
        ? body.identifier.trim()
        : typeof body?.phone === 'string'
          ? body.phone.trim()
          : typeof body?.email === 'string'
            ? body.email.trim()
            : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!rawIdentifier || !password) {
      res.status(400).json({
        error: 'Please enter your Mobile Number or Email ID and password.',
      });
      return;
    }

    const looksLikeEmail = rawIdentifier.includes('@');
    const cleanEmail = normalizeEmail(rawIdentifier);
    const cleanPhone = normalizeServerIndianPhone(rawIdentifier);

    if (looksLikeEmail && !isValidEmail(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid Email ID or 10-digit mobile number.' });
      return;
    }
    if (!looksLikeEmail && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      res.status(400).json({ error: 'Please enter a valid 10-digit mobile number or Email ID.' });
      return;
    }

    const accounts = readCustomerAccounts();
    const matched = accounts.find((acc) =>
      looksLikeEmail
        ? (acc.email ?? '').toLowerCase() === cleanEmail
        : acc.phone === cleanPhone
    );

    if (!matched || !verifyScryptPassword(password, matched.salt, matched.passwordHash)) {
      res.status(401).json({ error: 'Invalid Mobile Number / Email ID or password.' });
      return;
    }

    const token = signCustomerToken(matched);
    res.json({
      token,
      customer: {
        id: matched.id,
        firstName: matched.firstName,
        lastName: matched.lastName,
        name: matched.name,
        phone: matched.phone,
        email: matched.email ?? '',
        village: matched.village ?? '',
        createdAt: matched.createdAt,
      },
    });
  });

  app.post('/api/customer-auth/forgot-password', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, req.path)) {
      res.status(429).json({
        error: 'Too many reset attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as { email?: unknown; phone?: unknown } | undefined;
    const email = typeof body?.email === 'string' ? normalizeEmail(body.email) : '';
    const phone =
      typeof body?.phone === 'string' ? normalizeServerIndianPhone(body.phone) : '';

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter your registered Email ID.' });
      return;
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
      res.status(400).json({
        error: 'Please enter your registered 10-digit mobile number to verify ownership.',
      });
      return;
    }

    const accounts = readCustomerAccounts();
    const matched = accounts.find(
      (acc) => (acc.email ?? '').toLowerCase() === email && acc.phone === phone
    );

    if (!matched) {
      res.status(404).json({
        error:
          'No registered account matches both that Email ID and Mobile Number. Please check and try again.',
      });
      return;
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashResetToken(rawToken);
    const origin = resolveSafeAppOrigin(req);
    const resetUrl = `${origin}/?resetToken=${rawToken}&type=customer`;

    const existingResets = readPasswordResetRecords();
    writePasswordResetRecords([
      {
        id: crypto.randomUUID(),
        tokenHash,
        accountType: 'customer',
        targetId: matched.id,
        email,
        expiresAt: Date.now() + 15 * 60 * 1000,
        used: false,
        createdAt: new Date().toISOString(),
      },
      ...existingResets,
    ]);

    const delivery = await sendPasswordResetEmail({
      toEmail: email,
      recipientName: matched.name,
      resetUrl,
      accountType: 'customer',
    });

    if (delivery === 'sent') {
      res.json({
        ok: true,
        delivery: 'email',
        maskedEmail: maskEmailAddress(email),
        expiresInMinutes: 15,
      });
      return;
    }

    res.json({
      ok: true,
      delivery: 'preview',
      maskedEmail: maskEmailAddress(email),
      resetToken: rawToken,
      expiresInMinutes: 15,
    });
  });

  app.get('/api/auth/verify-reset-token', (req, res) => {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    const typeParam = req.query.type === 'admin' ? 'admin' : 'customer';

    if (!rawToken) {
      res.status(400).json({ valid: false, error: 'Missing password reset token.' });
      return;
    }

    const tokenHash = hashResetToken(rawToken);
    const records = readPasswordResetRecords();
    const match = records.find(
      (rec) =>
        rec.accountType === typeParam &&
        !rec.used &&
        rec.expiresAt > Date.now() &&
        safeEqualStrings(rec.tokenHash, tokenHash)
    );

    if (!match) {
      res.status(404).json({
        valid: false,
        error: 'This password reset link has expired or already been used.',
      });
      return;
    }

    res.json({
      valid: true,
      accountType: match.accountType,
      maskedEmail: maskEmailAddress(match.email),
    });
  });

  app.post('/api/customer-auth/reset-password', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkAuthRateLimit(ip, req.path)) {
      res.status(429).json({
        error: 'Too many attempts. Please wait a few minutes before retrying.',
      });
      return;
    }

    const body = req.body as
      | { token?: unknown; newPassword?: unknown; confirmPassword?: unknown }
      | undefined;
    const rawToken = typeof body?.token === 'string' ? body.token.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

    if (!rawToken) {
      res.status(400).json({ error: 'Password reset token is missing.' });
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 100) {
      res.status(400).json({
        error: 'New password must be between 6 and 100 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({
        error: 'New password and confirm password do not match.',
      });
      return;
    }

    const tokenHash = hashResetToken(rawToken);
    const records = readPasswordResetRecords();
    const match = records.find(
      (rec) =>
        rec.accountType === 'customer' &&
        !rec.used &&
        rec.expiresAt > Date.now() &&
        safeEqualStrings(rec.tokenHash, tokenHash)
    );

    if (!match) {
      res.status(400).json({
        error: 'This password reset link is invalid or expired. Please request a new reset link.',
      });
      return;
    }

    const accounts = readCustomerAccounts();
    const accountIndex = accounts.findIndex((acc) => acc.id === match.targetId);
    if (accountIndex === -1) {
      res.status(404).json({ error: 'Customer account not found.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = crypto.scryptSync(newPassword, salt, 64).toString('hex');

    const updatedAccounts = accounts.map((acc, idx) =>
      idx === accountIndex ? { ...acc, salt, passwordHash } : acc
    );
    writeCustomerAccounts(updatedAccounts);
    writePasswordResetRecords(
      records.map((rec) => (rec.id === match.id ? { ...rec, used: true } : rec))
    );

    res.json({
      ok: true,
      phone: accounts[accountIndex].phone,
      email: accounts[accountIndex].email ?? '',
    });
  });

  // =========================================================================
  // UPI PAYMENT GATEWAY (RAZORPAY QR + WEBHOOK) & VERIFIED CONFIRMATION ROUTES
  // =========================================================================

  app.get(
    '/api/upi-payments/config',
    requireShopBearerAuth,
    requireAdminOnly,
    (_req: AuthenticatedShopRequest, res) => {
      const gatewayConfigured = isRazorpayGatewayConfigured();
      const webhookConfigured = isRazorpayWebhookConfigured();
      res.json({
        gatewayConfigured,
        webhookConfigured,
        provider: gatewayConfigured ? 'razorpay' : 'none',
        webhookPath: '/api/upi-payments/webhook/razorpay',
      });
    }
  );

  app.post(
    '/api/upi-payments/create-qr',
    requireShopBearerAuth,
    requireAdminOnly,
    async (req: AuthenticatedShopRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const billNo = sanitizeDocKey(String(body.billNo ?? ''), 64);
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      const customerName = String(body.customerName ?? 'Customer').trim().slice(0, 80);
      const customerPhone = String(body.customerPhone ?? '').trim().slice(0, 20);

      if (!billNo || amount <= 0 || amount > 10000000) {
        res.status(400).json({ error: 'Valid bill number and payable amount are required.' });
        return;
      }

      const store = readUpiPaymentsStore();
      const existingPayment = store.verifiedByBill[billNo];
      if (existingPayment && existingPayment.paymentStatus === 'PAID') {
        res.status(409).json({
          error: `Bill ${billNo} is already verified as PAID (UTR: ${existingPayment.utr}).`,
          verifiedPayment: existingPayment,
        });
        return;
      }

      if (!isRazorpayGatewayConfigured()) {
        res.json({
          gatewayConfigured: false,
          provider: 'none',
          billNo,
          status: 'PENDING',
          message:
            'No UPI payment gateway is configured. Bill remains PENDING until Admin verifies payment with UTR.',
        });
        return;
      }

      try {
        const amountPaise = Math.round(amount * 100);
        const closeByEpoch = Math.floor(Date.now() / 1000) + 24 * 60 * 60;
        const rzpRes = await fetch('https://api.razorpay.com/v1/payments/qr_codes', {
          method: 'POST',
          headers: {
            Authorization: getRazorpayBasicAuthHeader(),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            type: 'upi_qr',
            name: 'AM Designs & Online Service Centre',
            usage: 'single_use',
            fixed_amount: true,
            payment_amount: amountPaise,
            description: `Bill ${billNo}${customerName ? ` - ${customerName}` : ''}`.slice(0, 250),
            close_by: closeByEpoch,
            notes: {
              billNo,
              customerName,
              customerPhone,
            },
          }),
        });

        const rzpData = (await rzpRes.json().catch(() => ({}))) as {
          id?: string;
          image_url?: string;
          error?: { description?: string };
        };

        if (!rzpRes.ok || !rzpData.id || !rzpData.image_url) {
          res.status(502).json({
            error:
              rzpData.error?.description ||
              'Unable to generate Razorpay UPI QR code. Check Razorpay API credentials.',
          });
          return;
        }

        const session: StoredUpiQrSession = {
          billNo,
          qrId: rzpData.id,
          imageUrl: rzpData.image_url,
          amount,
          provider: 'razorpay',
          createdAt: new Date().toISOString(),
          customerName,
          customerPhone,
        };
        store.qrSessions[billNo] = session;
        writeUpiPaymentsStore(store);

        res.json({
          gatewayConfigured: true,
          provider: 'razorpay',
          billNo,
          qrId: session.qrId,
          imageUrl: session.imageUrl,
          amount: session.amount,
          status: 'PENDING',
        });
      } catch (err) {
        console.error('[UPI Gateway] Razorpay QR creation error:', err);
        res.status(502).json({
          error: 'Could not reach Razorpay UPI QR API. Bill remains PENDING.',
        });
      }
    }
  );

  // Public Razorpay Webhook endpoint — cryptographically verifies HMAC-SHA256 signature over exact rawBody
  app.post('/api/upi-payments/webhook/razorpay', (req, res) => {
    const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET ?? '').trim();
    if (!webhookSecret) {
      res.status(503).json({ error: 'Razorpay webhook secret is not configured.' });
      return;
    }

    const signatureHeader = String(req.headers['x-razorpay-signature'] ?? '').trim();
    const rawBodyBuf = (req as unknown as { rawBody?: Buffer }).rawBody;
    if (!signatureHeader || !rawBodyBuf || rawBodyBuf.length === 0) {
      res.status(401).json({ error: 'Missing webhook signature or payload.' });
      return;
    }

    const expectedSig = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBodyBuf)
      .digest('hex');

    if (!safeEqualStrings(signatureHeader.toLowerCase(), expectedSig.toLowerCase())) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature.' });
      return;
    }

    const eventPayload = (req.body ?? {}) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            amount?: number;
            status?: string;
            order_id?: string;
            created_at?: number;
            acquirer_data?: { rrn?: string; upi_transaction_id?: string };
            notes?: Record<string, string>;
          };
        };
        qr_code?: {
          entity?: {
            id?: string;
            payment_amount?: number;
            notes?: Record<string, string>;
          };
        };
      };
    };

    const eventName = String(eventPayload.event ?? '').trim();
    if (eventName !== 'qr_code.credited' && eventName !== 'payment.captured') {
      res.json({ ok: true, ignored: true, event: eventName });
      return;
    }

    const paymentEntity = eventPayload.payload?.payment?.entity;
    const qrEntity = eventPayload.payload?.qr_code?.entity;

    const paymentStatusRaw = String(paymentEntity?.status ?? '').toLowerCase();
    if (paymentEntity && paymentStatusRaw && paymentStatusRaw !== 'captured') {
      res.json({ ok: true, ignored: true, reason: `Payment status is ${paymentStatusRaw}` });
      return;
    }

    const store = readUpiPaymentsStore();
    let billNo = sanitizeDocKey(
      String(qrEntity?.notes?.billNo ?? paymentEntity?.notes?.billNo ?? ''),
      64
    );

    if (!billNo && qrEntity?.id) {
      const matchedSession = Object.values(store.qrSessions).find(
        (s) => s.qrId === qrEntity.id
      );
      if (matchedSession) billNo = matchedSession.billNo;
    }

    if (!billNo) {
      res.json({ ok: true, ignored: true, reason: 'No matching billNo in webhook metadata.' });
      return;
    }

    const transactionId = String(paymentEntity?.id ?? '').trim();
    const utr = String(
      paymentEntity?.acquirer_data?.rrn ||
        paymentEntity?.acquirer_data?.upi_transaction_id ||
        transactionId
    ).trim();
    const paidAmount = Math.round(((Number(paymentEntity?.amount) || 0) / 100) * 100) / 100;
    const sessionAmount = store.qrSessions[billNo]?.amount ?? paidAmount;

    if (!transactionId || paidAmount <= 0) {
      res.status(400).json({ error: 'Incomplete payment confirmation payload.' });
      return;
    }

    const result = recordVerifiedUpiPayment({
      billNo,
      paidAmount,
      billTotal: sessionAmount,
      transactionId,
      utr,
      paymentDate: formatIstDateTimeNow(),
      verificationSource: 'razorpay_webhook',
      provider: 'razorpay',
      gatewayOrderId: qrEntity?.id || paymentEntity?.order_id,
    });

    if (result.status === 'conflict') {
      res.status(200).json({ ok: true, duplicateBlocked: true, message: result.error });
      return;
    }

    res.json({
      ok: true,
      billNo,
      status: result.status,
      paymentStatus: result.record?.paymentStatus ?? 'PAID',
    });
  });

  app.get(
    '/api/upi-payments/status/:billNo',
    requireShopBearerAuth,
    requireAdminOnly,
    async (req: AuthenticatedShopRequest, res) => {
      const billNo = sanitizeDocKey(String(req.params.billNo ?? ''), 64);
      if (!billNo) {
        res.status(400).json({ error: 'Invalid bill number.' });
        return;
      }

      const gatewayConfigured = isRazorpayGatewayConfigured();
      const store = readUpiPaymentsStore();
      const existing = store.verifiedByBill[billNo];

      if (existing) {
        res.json({
          billNo,
          verified: true,
          gatewayConfigured,
          paymentStatus: existing.paymentStatus,
          paidAmount: existing.paidAmount,
          transactionId: existing.transactionId,
          utr: existing.utr,
          paymentDate: existing.paymentDate,
          verificationSource: existing.verificationSource,
          provider: existing.provider,
          gatewayOrderId: existing.gatewayOrderId ?? '',
        });
        return;
      }

      // If Razorpay gateway is configured and a QR session exists for this bill, verify directly via Razorpay API
      const qrSession = store.qrSessions[billNo];
      if (gatewayConfigured && qrSession?.qrId) {
        try {
          const rzpRes = await fetch(
            `https://api.razorpay.com/v1/payments/qr_codes/${encodeURIComponent(qrSession.qrId)}/payments`,
            {
              method: 'GET',
              headers: { Authorization: getRazorpayBasicAuthHeader() },
            }
          );

          if (rzpRes.ok) {
            const payload = (await rzpRes.json().catch(() => ({}))) as {
              items?: Array<{
                id?: string;
                amount?: number;
                status?: string;
                order_id?: string;
                acquirer_data?: { rrn?: string; upi_transaction_id?: string };
              }>;
            };
            const captured = (payload.items ?? []).find(
              (item) => String(item.status ?? '').toLowerCase() === 'captured' && item.id
            );

            if (captured && captured.id) {
              const paidAmount = Math.round(((Number(captured.amount) || 0) / 100) * 100) / 100;
              const utr = String(
                captured.acquirer_data?.rrn ||
                  captured.acquirer_data?.upi_transaction_id ||
                  captured.id
              ).trim();

              const recorded = recordVerifiedUpiPayment({
                billNo,
                paidAmount,
                billTotal: qrSession.amount,
                transactionId: captured.id,
                utr,
                paymentDate: formatIstDateTimeNow(),
                verificationSource: 'razorpay_api',
                provider: 'razorpay',
                gatewayOrderId: qrSession.qrId,
              });

              if (recorded.record) {
                res.json({
                  billNo,
                  verified: true,
                  gatewayConfigured,
                  paymentStatus: recorded.record.paymentStatus,
                  paidAmount: recorded.record.paidAmount,
                  transactionId: recorded.record.transactionId,
                  utr: recorded.record.utr,
                  paymentDate: recorded.record.paymentDate,
                  verificationSource: recorded.record.verificationSource,
                  provider: recorded.record.provider,
                  gatewayOrderId: recorded.record.gatewayOrderId ?? '',
                });
                return;
              }
            }
          }
        } catch (err) {
          console.warn('[UPI Gateway] Razorpay status poll failed:', err);
        }
      }

      res.json({
        billNo,
        verified: false,
        gatewayConfigured,
        paymentStatus: 'PENDING',
        hasGatewayQr: Boolean(qrSession?.qrId),
        qrId: qrSession?.qrId ?? '',
        imageUrl: qrSession?.imageUrl ?? '',
      });
    }
  );

  app.post(
    '/api/upi-payments/manual-confirm',
    requireShopBearerAuth,
    requireAdminOnly,
    (req: AuthenticatedShopRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const billNo = sanitizeDocKey(String(body.billNo ?? ''), 64);
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      const billTotal = Math.round((Number(body.billTotal) || amount) * 100) / 100;
      const utr = String(body.utr ?? '').trim();
      const transactionId =
        String(body.transactionId ?? '').trim() || `MANUAL-${normalizeUpiRefKey(utr)}`;

      if (!billNo) {
        res.status(400).json({ error: 'Valid bill number is required.' });
        return;
      }
      if (amount <= 0 || amount > 10000000) {
        res.status(400).json({ error: 'Enter a valid verified payment amount greater than 0.' });
        return;
      }
      if (normalizeUpiRefKey(utr).length < 6) {
        res.status(400).json({
          error:
            'Enter the verified UPI UTR / Bank Reference Number (at least 6 letters/digits) before confirming payment.',
        });
        return;
      }

      const result = recordVerifiedUpiPayment({
        billNo,
        paidAmount: amount,
        billTotal,
        transactionId,
        utr,
        paymentDate: formatIstDateTimeNow(),
        verificationSource: 'admin_manual',
        provider: 'manual',
        verifiedBy: req.shopUser?.sub ?? 'admin',
      });

      if (result.status === 'conflict' || !result.record) {
        res.status(409).json({ error: result.error || 'Duplicate payment confirmation blocked.' });
        return;
      }

      res.json({
        ok: true,
        duplicateIdempotent: result.status === 'duplicate_idempotent',
        payment: result.record,
      });
    }
  );

  // Ensure unknown /api/* requests return JSON 404 instead of SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Shop API endpoint not found.' });
  });

  return app;
}

const sharedApiApp = createApiApp();

export type VercelNodeRequest = IncomingMessage & {
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
  url?: string;
};

export function dispatchToExpress(
  req: VercelNodeRequest,
  res: ServerResponse,
  forcedApiPath?: string
): Promise<void> {
  return new Promise<void>((resolve) => {
    const parsedUrl = new URL(req.url || '/', 'https://vercel.local');
    const extractPathParam = (val: string | string[] | undefined): string =>
      typeof val === 'string' ? val : Array.isArray(val) ? val.join('/') : '';

    const queryApiPathRaw =
      extractPathParam(req.query?.__api_path) ||
      extractPathParam(req.query?.path) ||
      parsedUrl.searchParams.get('__api_path') ||
      parsedUrl.searchParams.get('path') ||
      '';

    const cleanParams = new URLSearchParams(parsedUrl.searchParams);
    cleanParams.delete('__api_path');
    cleanParams.delete('path');
    if (req.query) {
      for (const [key, value] of Object.entries(req.query)) {
        if (key === '__api_path' || key === 'path' || cleanParams.has(key) || value === undefined) {
          continue;
        }
        if (Array.isArray(value)) {
          for (const item of value) {
            cleanParams.append(key, item);
          }
        } else {
          cleanParams.set(key, value);
        }
      }
    }
    const qs = cleanParams.toString();

    if (forcedApiPath) {
      req.url = `${forcedApiPath}${qs ? `?${qs}` : ''}`;
    } else if (queryApiPathRaw) {
      const cleanSubpath = queryApiPathRaw.replace(/^\/+/, '');
      req.url = `/api/${cleanSubpath}${qs ? `?${qs}` : ''}`;
    } else if (!parsedUrl.pathname.startsWith('/api/')) {
      req.url = `/api${parsedUrl.pathname.startsWith('/') ? '' : '/'}${parsedUrl.pathname}${qs ? `?${qs}` : ''}`;
    }

    const resolvedRoute = (req.url || '').split('?')[0];
    res.once('finish', () => {
      if (
        res.statusCode >= 400 &&
        (resolvedRoute.startsWith('/api/admin') || resolvedRoute.startsWith('/api/shop-auth'))
      ) {
        console.warn(
          `[Shop API] ${req.method || 'GET'} ${resolvedRoute} -> HTTP ${res.statusCode}`
        );
      }
      resolve();
    });
    res.once('close', () => resolve());

    sharedApiApp(req as unknown as Request, res as unknown as Response, () => {
      if (!res.writableEnded) {
        console.warn(`[Shop API] Unmatched route: ${req.method || 'GET'} ${resolvedRoute}`);
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify({ error: 'Shop API endpoint not found.' }));
      }
      resolve();
    });
  });
}
