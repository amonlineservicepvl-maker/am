/**
 * Utilities for validating and formatting Indian (+91) mobile numbers
 * for Firebase Phone Authentication (E.164 format).
 */

export function normalizeIndianPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 14 && digits.startsWith('0091')) {
    return digits.slice(4);
  }
  if (digits.length === 13 && digits.startsWith('910')) {
    return digits.slice(3);
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

export function isValidIndianMobile(input: string): boolean {
  const clean = normalizeIndianPhone(input);
  return /^[6-9]\d{9}$/.test(clean);
}

export function getIndianMobileValidationError(input: string): string | null {
  const clean = normalizeIndianPhone(input);
  if (!clean) {
    return 'Please enter your 10-digit Indian mobile number.';
  }
  if (clean.length !== 10) {
    return 'Mobile number must be 10 digits (for example: 9876543210).';
  }
  if (!/^[6-9]\d{9}$/.test(clean)) {
    return 'Indian mobile numbers must start with 6, 7, 8, or 9 (10 digits).';
  }
  return null;
}

export function formatIndianE164(input: string): string | null {
  const clean = normalizeIndianPhone(input);
  if (!/^[6-9]\d{9}$/.test(clean)) {
    return null;
  }
  return `+91${clean}`;
}

export function formatIndianDisplay(input: string): string {
  const clean = normalizeIndianPhone(input);
  if (/^[6-9]\d{9}$/.test(clean)) {
    return `+91 ${clean.slice(0, 5)} ${clean.slice(5)}`;
  }
  return input.trim();
}
