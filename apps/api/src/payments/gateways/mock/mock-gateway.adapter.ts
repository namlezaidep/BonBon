import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomBytes} from 'node:crypto';
import type {
  ComponentOutcome,
  GatewayCreateRequest,
  GatewayCreateResult,
  PaymentGatewayAdapter,
  VerifiedGatewayEvent,
} from '../../payment.gateway.interface';
import {sanitizePayload} from '../../payment-state';
import {signMockWebhook, verifyMockWebhookSignature} from './mock-crypto';

export {signMockWebhook, verifyMockWebhookSignature};

/**
 * Local-only Mock Gateway adapter for unit, integration, and browser E2E testing.
 * Strictly disabled outside synthetic development/test environments.
 */
@Injectable()
export class MockGatewayAdapter implements PaymentGatewayAdapter {
  readonly gateway = 'MOCK' as const;
  private readonly runtimeSecret: string;

  constructor(private readonly config: ConfigService) {
    const configured = this.config.get<string>('MOCK_PAYMENT_WEBHOOK_SECRET')?.trim();
    this.runtimeSecret = configured || randomBytes(32).toString('hex');
  }

  isConfigured(): boolean {
    const synthetic = this.config.get<string>('BONBON_SYNTHETIC_ONLY') === 'true';
    const env = String(this.config.get<string>('NODE_ENV') || 'development');
    return synthetic && ['development', 'test'].includes(env);
  }

  getSigningSecretForLocalTest(): string {
    if (!this.isConfigured()) throw new Error('MOCK_GATEWAY_DISABLED');
    return this.runtimeSecret;
  }

  signPayload(payload: Record<string, unknown>): string {
    if (!this.isConfigured()) throw new Error('MOCK_GATEWAY_DISABLED');
    return signMockWebhook(JSON.stringify(payload), this.runtimeSecret);
  }

  async createPaymentUrl(input: GatewayCreateRequest): Promise<GatewayCreateResult> {
    if (!this.isConfigured()) throw new Error('MOCK_GATEWAY_DISABLED');
    const webOrigin = this.config.get<string>('WEB_ORIGIN') || 'http://localhost:4101';
    const paymentUrl = `${webOrigin}/thanh-toan/mock/${encodeURIComponent(input.attemptId)}`;
    return {
      paymentUrl,
      gatewayOrderId: input.gatewayOrderId,
      sanitizedRequestPayload: sanitizePayload({
        gateway: 'MOCK',
        gatewayOrderId: input.gatewayOrderId,
        amountVnd: input.amountVnd.toString(),
        currency: input.currency,
        bookingCode: input.bookingCode,
        expiresAt: input.expiresAt.toISOString(),
      }) as Record<string, unknown>,
    };
  }

  verifyCallback(
    payload: Record<string, unknown>,
    headers?: Record<string, string | string[] | undefined>,
  ): VerifiedGatewayEvent {
    const rawHeader = headers?.['x-bonbon-mock-signature'];
    const signature = typeof rawHeader === 'string' ? rawHeader.trim() : '';
    const gatewayEventId =
      typeof payload.eventId === 'string' ? payload.eventId.trim() : '';
    const gatewayOrderId =
      typeof payload.gatewayOrderId === 'string' ? payload.gatewayOrderId.trim() : '';
    const gatewayTransactionId =
      typeof payload.gatewayTransactionId === 'string'
        ? payload.gatewayTransactionId.trim()
        : undefined;
    const responseCode =
      typeof payload.responseCode === 'string' ? payload.responseCode.trim() : '99';
    const currency = typeof payload.currency === 'string' ? payload.currency.trim() : undefined;
    const merchantCode =
      typeof payload.merchantCode === 'string' ? payload.merchantCode.trim() : 'BONBON_MOCK';

    const sanitizedSummary = sanitizePayload(payload) as Record<string, unknown>;

    if (!this.isConfigured()) {
      return {
        gateway: 'MOCK',
        gatewayEventId: gatewayEventId || `mock-disabled:${Date.now()}`,
        gatewayOrderId,
        gatewayTransactionId,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: false,
        errorCode: 'MOCK_GATEWAY_DISABLED',
        sanitizedSummary,
      };
    }

    const signatureValid = verifyMockWebhookSignature(
      JSON.stringify(payload),
      signature,
      this.runtimeSecret,
    );
    if (!signatureValid) {
      return {
        gateway: 'MOCK',
        gatewayEventId: gatewayEventId || `mock-invalid:${gatewayOrderId}`,
        gatewayOrderId,
        gatewayTransactionId,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: false,
        errorCode: 'INVALID_SIGNATURE',
        sanitizedSummary,
      };
    }

    let amountVnd: bigint | undefined;
    if (typeof payload.amountVnd === 'string' && /^\d+$/.test(payload.amountVnd)) {
      amountVnd = BigInt(payload.amountVnd);
    }

    let componentOutcomes: ComponentOutcome[] | undefined;
    if (Array.isArray(payload.componentOutcomes)) {
      componentOutcomes = payload.componentOutcomes.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const entry = item as Record<string, unknown>;
        if (entry.componentType !== 'RENTAL_FEE' && entry.componentType !== 'DEPOSIT') return [];
        if (entry.status !== 'SUCCEEDED' && entry.status !== 'FAILED' && entry.status !== 'UNKNOWN') {
          return [];
        }
        const paidRaw = typeof entry.paidAmountVnd === 'string' && /^\d+$/.test(entry.paidAmountVnd)
          ? BigInt(entry.paidAmountVnd)
          : 0n;
        return [
          {
            componentType: entry.componentType,
            status: entry.status,
            paidAmountVnd: paidRaw,
            gatewayTransactionId:
              typeof entry.gatewayTransactionId === 'string' ? entry.gatewayTransactionId : undefined,
          },
        ];
      });
    }

    const rawOutcome = payload.outcome;
    const outcome =
      rawOutcome === 'SUCCEEDED' ||
      rawOutcome === 'FAILED' ||
      rawOutcome === 'PARTIAL' ||
      rawOutcome === 'UNKNOWN'
        ? rawOutcome
        : 'UNKNOWN';

    return {
      gateway: 'MOCK',
      gatewayEventId: gatewayEventId || `mock:${gatewayOrderId}:${gatewayTransactionId ?? 'none'}:${responseCode}`,
      gatewayOrderId,
      gatewayTransactionId,
      merchantCode,
      currency,
      amountVnd,
      outcome,
      responseCode,
      signatureValid: true,
      paidAt:
        typeof payload.paidAt === 'string' && !Number.isNaN(Date.parse(payload.paidAt))
          ? new Date(payload.paidAt)
          : undefined,
      componentOutcomes,
      sanitizedSummary,
    };
  }
}
