import { createHmac, timingSafeEqual } from 'node:crypto';
import { parsePhoneNumberFromString } from 'libphonenumber-js/min';
import { refugeFieldOrder, type RefugeFormData } from './refugeForm';

export function normalizeRecoveryPhone(value: string) {
  if (value.length > 40 || !/^\+?[\d\s().-]+$/.test(value)) return null;
  const digits = value.replace(/\D/g, '');
  const input = !value.startsWith('+') && /^(65|60)\d{8,10}$/.test(digits) ? `+${digits}` : value;
  const phone = parsePhoneNumberFromString(input, 'SG');
  return phone?.isValid() ? phone.number : null;
}

export function recoveryPhonePattern(phone: string) {
  const spaced = (digits: string) => digits.split('').join('[ .()\\-]*');
  const international = spaced(phone.slice(1));
  const local = phone.startsWith('+65') ? `|${spaced(phone.slice(3))}` : '';
  return new RegExp(`^\\s*(?:\\+?[ .()\\-]*${international}${local})\\s*$`);
}

function sign(value: string) {
  const secret = process.env.CLERK_SECRET_KEY;
  if (!secret) throw new Error('Refuge recovery signing key unavailable');
  return createHmac('sha256', secret).update(`refuge-recovery:v1:${value}`).digest('hex');
}

export function recoveryRateKey(scope: string, value: string) {
  return sign(JSON.stringify(['rate', scope, value]));
}

function signature(id: string, expiry: number, fields: RefugeFormData) {
  return sign(JSON.stringify(['edit', id, expiry, ...refugeFieldOrder.map(key => fields[key])]));
}

export function issueRecoveryToken(id: string, fields: RefugeFormData) {
  const expiry = Date.now() + 15 * 60_000;
  return `${expiry}.${signature(id, expiry, fields)}`;
}

export function validRecoveryToken(token: unknown, id: string, fields: RefugeFormData) {
  if (typeof token !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [expiry, digest] = token.split('.');
  const expiresAt = Number(expiry);
  if (expiresAt <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(digest, 'hex'), Buffer.from(signature(id, expiresAt, fields), 'hex'));
}

export function recoveryFields(record: RefugeFormData) {
  return Object.fromEntries(refugeFieldOrder.map(key => [key, record[key]])) as RefugeFormData;
}
