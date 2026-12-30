import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomUUID} from 'node:crypto';
import {sanitizePayload} from '../payments/payment-state';

export interface PayoutGatewayResult {
  status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  externalReference?: string;
  responseCode: string;
  sanitizedRequestPayload: Record<string, unknown>;
  sanitizedResponsePayload: Record<string, unknown>;
}

/**
 * Local dev/test Mock Payout Gateway.
 * Real bank-transfer payout provider is NOT configured or enabled in production.
 */
@Injectable()
export class MockPayoutGateway {
  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    const synthetic = this.config.get<string>('BONBON_SYNTHETIC_ONLY') === 'true';
    const env = String(this.config.get<string>('NODE_ENV') || 'development');
    return synthetic && ['development', 'test'].includes(env);
  }

  async transfer(input: {
    internalReference: string;
    amountVnd: bigint;
    bankCode: string;
    accountLast4: string;
    scenario?: 'SUCCEED' | 'FAIL' | 'TIMEOUT';
  }): Promise<PayoutGatewayResult> {
    if (!this.isEnabled()) throw new Error('MOCK_PAYOUT_GATEWAY_DISABLED');
    const scenario = input.scenario ?? 'SUCCEED';
    const sanitizedRequestPayload = sanitizePayload({
      gateway: 'MOCK',
      internalReference: input.internalReference,
      amountVnd: input.amountVnd.toString(),
      currency: 'VND',
      bankCode: input.bankCode,
      accountMasked: `****${input.accountLast4}`,
    }) as Record<string, unknown>;

    if (scenario === 'FAIL') {
      return {
        status: 'FAILED',
        responseCode: 'BANK_REJECTED',
        sanitizedRequestPayload,
        sanitizedResponsePayload: {status: 'FAILED', responseCode: 'BANK_REJECTED'},
      };
    }
    if (scenario === 'TIMEOUT') {
      return {
        status: 'UNKNOWN',
        responseCode: 'GATEWAY_TIMEOUT',
        sanitizedRequestPayload,
        sanitizedResponsePayload: {status: 'UNKNOWN', responseCode: 'GATEWAY_TIMEOUT'},
      };
    }
    const extRef = 'MOCKPAY-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
    return {
      status: 'SUCCEEDED',
      externalReference: extRef,
      responseCode: '00',
      sanitizedRequestPayload,
      sanitizedResponsePayload: {status: 'SUCCEEDED', responseCode: '00', externalReference: extRef},
    };
  }
}
