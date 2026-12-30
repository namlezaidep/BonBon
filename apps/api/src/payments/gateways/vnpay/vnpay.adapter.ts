import {Injectable} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import type {
  GatewayCreateRequest,
  GatewayCreateResult,
  PaymentGatewayAdapter,
  VerifiedGatewayEvent,
} from '../../payment.gateway.interface';
import {sanitizePayload} from '../../payment-state';
import {
  formatVnpayDate,
  parseVnpayPayDate,
  signVnpayParams,
  sortAndEncodeVnpayParams,
  verifyVnpaySignature,
} from './vnpay-crypto';

export {formatVnpayDate, parseVnpayPayDate, signVnpayParams, sortAndEncodeVnpayParams, verifyVnpaySignature};

const VNPAY_VERSION = '2.1.0';
const VNPAY_COMMAND = 'pay';
const DEFAULT_SANDBOX_URL = 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html';

export const VNPAY_IPN_RESPONSE = {
  SUCCESS: {RspCode: '00', Message: 'Confirm Success'},
  ORDER_NOT_FOUND: {RspCode: '01', Message: 'Order not found'},
  ALREADY_CONFIRMED: {RspCode: '02', Message: 'Order already confirmed'},
  INVALID_AMOUNT: {RspCode: '04', Message: 'Invalid amount'},
  INVALID_SIGNATURE: {RspCode: '97', Message: 'Invalid signature'},
  UNKNOWN_ERROR: {RspCode: '99', Message: 'Unknown error'},
} as const;

export interface VnpayConfig {
  tmnCode: string;
  hashSecret: string;
  paymentUrl: string;
  returnUrl: string;
  environment: 'sandbox' | 'production';
}

@Injectable()
export class VnpayAdapter implements PaymentGatewayAdapter {
  readonly gateway = 'VNPAY' as const;

  constructor(private readonly config: ConfigService) {}

  private readConfig(): VnpayConfig | null {
    const tmnCode = this.config.get<string>('VNPAY_TMN_CODE')?.trim();
    const hashSecret = this.config.get<string>('VNPAY_HASH_SECRET')?.trim();
    const returnUrl = this.config.get<string>('VNPAY_RETURN_URL')?.trim();
    const envRaw = this.config.get<string>('VNPAY_ENV')?.trim() || 'sandbox';
    const paymentUrl = this.config.get<string>('VNPAY_URL')?.trim() || DEFAULT_SANDBOX_URL;
    if (!tmnCode || !hashSecret || !returnUrl) return null;
    return {
      tmnCode,
      hashSecret,
      paymentUrl,
      returnUrl,
      environment: envRaw === 'production' ? 'production' : 'sandbox',
    };
  }

  isConfigured(): boolean {
    return this.readConfig() !== null;
  }

  getEnvironmentStatus() {
    const cfg = this.readConfig();
    return {
      gateway: 'VNPAY' as const,
      configured: cfg !== null,
      environment: cfg?.environment ?? 'unconfigured',
      productionEnabled: cfg?.environment === 'production',
    };
  }

  async createPaymentUrl(input: GatewayCreateRequest): Promise<GatewayCreateResult> {
    const cfg = this.readConfig();
    if (!cfg) throw new Error('VNPAY_NOT_CONFIGURED');
    if (input.currency !== 'VND') throw new Error('UNSUPPORTED_CURRENCY');
    if (input.amountVnd <= 0n) throw new Error('INVALID_AMOUNT');

    // VNPay requires vnp_Amount = VND * 100
    const vnpAmount = (input.amountVnd * 100n).toString();
    const params: Record<string, string | number> = {
      vnp_Version: VNPAY_VERSION,
      vnp_Command: VNPAY_COMMAND,
      vnp_TmnCode: cfg.tmnCode,
      vnp_Locale: input.locale ?? 'vn',
      vnp_CurrCode: 'VND',
      vnp_TxnRef: input.gatewayOrderId,
      vnp_OrderInfo: input.orderInfo.slice(0, 255),
      vnp_OrderType: 'other',
      vnp_Amount: vnpAmount,
      vnp_ReturnUrl: input.returnUrl || cfg.returnUrl,
      vnp_IpAddr: input.ipAddr || '127.0.0.1',
      vnp_CreateDate: formatVnpayDate(input.createdAt),
      vnp_ExpireDate: formatVnpayDate(input.expiresAt),
    };

    const secureHash = signVnpayParams(params, cfg.hashSecret);
    const query = sortAndEncodeVnpayParams(params);
    const paymentUrl = `${cfg.paymentUrl}?${query}&vnp_SecureHash=${secureHash}`;

    return {
      paymentUrl,
      gatewayOrderId: input.gatewayOrderId,
      sanitizedRequestPayload: sanitizePayload(params) as Record<string, unknown>,
    };
  }

  verifyCallback(payload: Record<string, unknown>): VerifiedGatewayEvent {
    const cfg = this.readConfig();
    const txnRef = typeof payload.vnp_TxnRef === 'string' ? payload.vnp_TxnRef.trim() : '';
    const transactionNo =
      typeof payload.vnp_TransactionNo === 'string' ? payload.vnp_TransactionNo.trim() : undefined;
    const responseCode =
      typeof payload.vnp_ResponseCode === 'string' ? payload.vnp_ResponseCode.trim() : '';
    const transactionStatus =
      typeof payload.vnp_TransactionStatus === 'string' ? payload.vnp_TransactionStatus.trim() : '';
    const merchantCode =
      typeof payload.vnp_TmnCode === 'string' ? payload.vnp_TmnCode.trim() : undefined;
    const rawAmount = typeof payload.vnp_Amount === 'string' ? payload.vnp_Amount.trim() : '';
    const payDateRaw = typeof payload.vnp_PayDate === 'string' ? payload.vnp_PayDate.trim() : undefined;

    const gatewayEventId = [
      'vnpay',
      txnRef || 'missing',
      transactionNo || 'notxn',
      responseCode || 'noresp',
      payDateRaw || 'nodate',
    ].join(':');

    const sanitizedSummary = sanitizePayload({
      vnp_TmnCode: merchantCode,
      vnp_TxnRef: txnRef,
      vnp_TransactionNo: transactionNo,
      vnp_Amount: rawAmount,
      vnp_ResponseCode: responseCode,
      vnp_TransactionStatus: transactionStatus,
      vnp_BankCode: typeof payload.vnp_BankCode === 'string' ? payload.vnp_BankCode : undefined,
      vnp_CardType: typeof payload.vnp_CardType === 'string' ? payload.vnp_CardType : undefined,
      vnp_PayDate: payDateRaw,
      vnp_OrderInfo: typeof payload.vnp_OrderInfo === 'string' ? payload.vnp_OrderInfo : undefined,
    }) as Record<string, unknown>;

    if (!cfg) {
      return {
        gateway: 'VNPAY',
        gatewayEventId,
        gatewayOrderId: txnRef,
        gatewayTransactionId: transactionNo,
        merchantCode,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: false,
        errorCode: 'VNPAY_NOT_CONFIGURED',
        sanitizedSummary,
      };
    }

    const {valid} = verifyVnpaySignature(payload, cfg.hashSecret);
    if (!valid) {
      return {
        gateway: 'VNPAY',
        gatewayEventId,
        gatewayOrderId: txnRef,
        gatewayTransactionId: transactionNo,
        merchantCode,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: false,
        errorCode: 'INVALID_SIGNATURE',
        sanitizedSummary,
      };
    }

    if (merchantCode !== cfg.tmnCode) {
      return {
        gateway: 'VNPAY',
        gatewayEventId,
        gatewayOrderId: txnRef,
        gatewayTransactionId: transactionNo,
        merchantCode,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: true,
        errorCode: 'MERCHANT_MISMATCH',
        sanitizedSummary,
      };
    }

    let amountVnd: bigint | undefined;
    if (/^\d+$/.test(rawAmount)) {
      const scaled = BigInt(rawAmount);
      if (scaled > 0n && scaled % 100n === 0n) {
        amountVnd = scaled / 100n;
      }
    }
    if (amountVnd === undefined) {
      return {
        gateway: 'VNPAY',
        gatewayEventId,
        gatewayOrderId: txnRef,
        gatewayTransactionId: transactionNo,
        merchantCode,
        responseCode,
        outcome: 'UNKNOWN',
        signatureValid: true,
        errorCode: 'INVALID_AMOUNT',
        sanitizedSummary,
      };
    }

    const succeeded = responseCode === '00' && (transactionStatus === '' || transactionStatus === '00');
    return {
      gateway: 'VNPAY',
      gatewayEventId,
      gatewayOrderId: txnRef,
      gatewayTransactionId: transactionNo,
      merchantCode,
      currency: 'VND',
      amountVnd,
      outcome: succeeded ? 'SUCCEEDED' : 'FAILED',
      responseCode: responseCode || '99',
      signatureValid: true,
      paidAt: succeeded ? parseVnpayPayDate(payDateRaw) : undefined,
      sanitizedSummary,
    };
  }
}
