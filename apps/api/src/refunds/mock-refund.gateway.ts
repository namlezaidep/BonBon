import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {randomUUID} from 'node:crypto';
import {sanitizePayload} from '../payments/payment-state';

export interface RefundGatewayResult {
  status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  gatewayTransactionId?: string;
  responseCode: string;
  sanitizedRequestPayload: Record<string, unknown>;
  sanitizedResponsePayload: Record<string, unknown>;
}

/**
 * Local dev/test Mock Refund Gateway.
 * Real VNPay refund API is NOT activated until merchant credentials & approval exist.
 */
@Injectable()
export class MockRefundGateway {
  constructor(private readonly config: ConfigService) {}

  isEnabled(): boolean {
    const synthetic = this.config.get<string>('BONBON_SYNTHETIC_ONLY') === 'true';
    const env = String(this.config.get<string>('NODE_ENV') || 'development');
    return synthetic && ['development', 'test'].includes(env);
  }

  async execute(input: {
    refundCode: string;
    gatewayOrderId: string;
    amountVnd: bigint;
    scenario?: 'SUCCEED' | 'FAIL' | 'TIMEOUT';
  }): Promise<RefundGatewayResult> {
    if (!this.isEnabled()) throw new Error('MOCK_REFUND_GATEWAY_DISABLED');
    const scenario = input.scenario ?? 'SUCCEED';
    const sanitizedRequestPayload = sanitizePayload({
      gateway: 'MOCK',
      refundCode: input.refundCode,
      gatewayOrderId: input.gatewayOrderId,
      amountVnd: input.amountVnd.toString(),
      currency: 'VND',
    }) as Record<string, unknown>;

    if (scenario === 'FAIL') {
      return {
        status: 'FAILED',
        responseCode: '91',
        sanitizedRequestPayload,
        sanitizedResponsePayload: {status: 'FAILED', responseCode: '91', message: 'Mock bank rejected refund'},
      };
    }
    if (scenario === 'TIMEOUT') {
      return {
        status: 'UNKNOWN',
        responseCode: '99',
        sanitizedRequestPayload,
        sanitizedResponsePayload: {status: 'UNKNOWN', responseCode: '99', message: 'Mock gateway timeout'},
      };
    }
    const txnId = 'MOCKRFD-' + randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
    return {
      status: 'SUCCEEDED',
      gatewayTransactionId: txnId,
      responseCode: '00',
      sanitizedRequestPayload,
      sanitizedResponsePayload: {status: 'SUCCEEDED', responseCode: '00', gatewayTransactionId: txnId},
    };
  }
}
