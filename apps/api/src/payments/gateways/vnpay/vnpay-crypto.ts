import {createHmac, timingSafeEqual} from 'node:crypto';

export function formatVnpayDate(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}${map.month}${map.day}${hour}${map.minute}${map.second}`;
}

export function parseVnpayPayDate(raw: string | undefined): Date | undefined {
  if (!raw || !/^\d{14}$/.test(raw)) return undefined;
  const iso = `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(8, 10)}:${raw.slice(10, 12)}:${raw.slice(12, 14)}+07:00`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function sortAndEncodeVnpayParams(params: Record<string, string | number>): string {
  const sortedKeys = Object.keys(params)
    .filter((key) => params[key] !== '' && params[key] !== undefined && params[key] !== null)
    .sort();
  return sortedKeys
    .map((key) => {
      const encodedKey = encodeURIComponent(key);
      const encodedVal = encodeURIComponent(String(params[key])).replace(/%20/g, '+');
      return `${encodedKey}=${encodedVal}`;
    })
    .join('&');
}

export function signVnpayParams(params: Record<string, string | number>, hashSecret: string): string {
  const signData = sortAndEncodeVnpayParams(params);
  return createHmac('sha512', hashSecret).update(Buffer.from(signData, 'utf-8')).digest('hex');
}

export function verifyVnpaySignature(
  rawParams: Record<string, unknown>,
  hashSecret: string,
): {valid: boolean; receivedHash: string} {
  const receivedHash = typeof rawParams.vnp_SecureHash === 'string' ? rawParams.vnp_SecureHash : '';
  if (!/^[a-fA-F0-9]{128}$/.test(receivedHash) || !hashSecret) {
    return {valid: false, receivedHash};
  }
  const unsigned: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawParams)) {
    if (!key.startsWith('vnp_')) continue;
    if (key === 'vnp_SecureHash' || key === 'vnp_SecureHashType') continue;
    if (typeof value === 'string' || typeof value === 'number') {
      unsigned[key] = String(value);
    }
  }
  const expectedHex = signVnpayParams(unsigned, hashSecret);
  const a = Buffer.from(receivedHash.toLowerCase(), 'hex');
  const b = Buffer.from(expectedHex.toLowerCase(), 'hex');
  const valid = a.length === b.length && timingSafeEqual(a, b);
  return {valid, receivedHash};
}
