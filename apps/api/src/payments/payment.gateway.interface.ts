import type {AllocationComponent, PaymentGateway} from './payment-state';

export interface GatewayCreateRequest {
  gatewayOrderId: string;
  attemptId: string;
  paymentId: string;
  bookingCode: string;
  amountVnd: bigint;
  currency: 'VND';
  orderInfo: string;
  ipAddr: string;
  createdAt: Date;
  expiresAt: Date;
  returnUrl: string;
  locale?: 'vn' | 'en';
}

export interface GatewayCreateResult {
  paymentUrl: string;
  gatewayOrderId: string;
  sanitizedRequestPayload: Record<string, unknown>;
}

export interface ComponentOutcome {
  componentType: AllocationComponent;
  status: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
  paidAmountVnd: bigint;
  gatewayTransactionId?: string;
}

export interface VerifiedGatewayEvent {
  gateway: PaymentGateway;
  gatewayEventId: string;
  gatewayOrderId: string;
  gatewayTransactionId?: string;
  merchantCode?: string;
  currency?: string;
  amountVnd?: bigint;
  outcome: 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'PARTIAL';
  responseCode: string;
  signatureValid: boolean;
  paidAt?: Date;
  componentOutcomes?: ComponentOutcome[];
  sanitizedSummary: Record<string, unknown>;
  errorCode?: string;
}

export interface PaymentGatewayAdapter {
  readonly gateway: PaymentGateway;
  isConfigured(): boolean;
  createPaymentUrl(input: GatewayCreateRequest): Promise<GatewayCreateResult>;
  verifyCallback(
    payload: Record<string, unknown>,
    headers?: Record<string, string | string[] | undefined>,
  ): VerifiedGatewayEvent;
}
