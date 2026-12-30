import {createHmac, timingSafeEqual} from 'node:crypto';

export function signMockWebhook(body: string, secret: string): string {
  return createHmac('sha256', secret).update(Buffer.from(body, 'utf-8')).digest('hex');
}

export function verifyMockWebhookSignature(body: string, signature: string, secret: string): boolean {
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(signature)) return false;
  const expected = signMockWebhook(body, secret);
  const a = Buffer.from(signature.toLowerCase(), 'hex');
  const b = Buffer.from(expected.toLowerCase(), 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
