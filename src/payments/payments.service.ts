import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  BillInquiryResponse,
  InquireBillDto,
  PaymentResponse,
} from './dto/payment.dto';
import { PaymentState, transitionPayment } from './payment-state';
import { InsufficientFundsError } from '../common/insufficient-funds.error';
import { BillerTimeoutError } from '../common/biller-timeout.error';

export const PAYMENT_STORE = Symbol('PAYMENT_STORE');
export const PAYMENT_WALLET = Symbol('PAYMENT_WALLET');
export const PAYMENT_BILLER = Symbol('PAYMENT_BILLER');
export const PAYMENT_FEES = Symbol('PAYMENT_FEES');
export const PAYMENT_FRAUD = Symbol('PAYMENT_FRAUD');
export const PAYMENT_NOTIFICATIONS = Symbol('PAYMENT_NOTIFICATIONS');

export interface PaymentInquiry extends BillInquiryResponse {
  customerId: string;
  serviceInputs: Record<string, string>;
}

export interface PaymentRecord extends PaymentResponse {
  customerId: string;
  agentId?: string;
  serviceId: string;
  inquiryId: string;
  idempotencyKey: string;
  holdId?: string;
  createdAt: string;
}

export interface BillerResult {
  outcome: 'PAID' | 'REFUSED';
  reason?: string;
}

export interface PaymentStorePort {
  saveInquiry(inquiry: PaymentInquiry): Promise<void>;
  findInquiry(inquiryId: string): Promise<PaymentInquiry | null>;
  findByIdempotencyKey(key: string): Promise<PaymentRecord | null>;
  createPayment(payment: PaymentRecord): Promise<void>;
  updatePayment(payment: PaymentRecord): Promise<void>;
  findPayment(transactionId: string): Promise<PaymentRecord | null>;
  findPaymentByExternalReference(reference: string): Promise<PaymentRecord | null>;
}

export interface PaymentWalletPort {
  placeHold(customerId: string, amount: string, transactionId: string): Promise<string>;
  captureHold(holdId: string, transactionId: string): Promise<void>;
  releaseHold(holdId: string, transactionId: string): Promise<void>;
  creditFeeRevenue(amount: string, transactionId: string): Promise<void>;
  recordAgentCommission?(transactionId: string): Promise<void>;
}

export interface PaymentBillerPort {
  inquire(
    serviceId: string,
    inputs: Record<string, string>,
  ): Promise<{ billerCode: string; billAmount: string; billerInquiryRef?: string }>;
  pay(payment: PaymentRecord, inquiry: PaymentInquiry): Promise<BillerResult>;
}

export interface PaymentFeePort {
  calculate(serviceId: string, billAmount: string, customerId: string): Promise<string>;
}

export interface PaymentFraudPort {
  evaluate(context: {
    accountId: string;
    paymentId: string;
    amount: string;
  }): Promise<{ allowed: boolean; reason?: string }>;
}

export interface PaymentNotificationPort {
  sendReceipt(payment: PaymentRecord): Promise<void>;
  sendRefundAlert?(payment: PaymentRecord): Promise<void>;
}

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PAYMENT_STORE) private readonly store: PaymentStorePort,
    @Inject(PAYMENT_WALLET) private readonly wallet: PaymentWalletPort,
    @Inject(PAYMENT_BILLER) private readonly biller: PaymentBillerPort,
    @Inject(PAYMENT_FEES) private readonly fees: PaymentFeePort,
    @Inject(PAYMENT_FRAUD) private readonly fraud: PaymentFraudPort,
    @Inject(PAYMENT_NOTIFICATIONS)
    private readonly notifications: PaymentNotificationPort,
  ) {}

  async inquireBill(input: InquireBillDto): Promise<BillInquiryResponse> {
    this.requireText(input.customerId, 'customerId');
    this.requireText(input.serviceId, 'serviceId');
    if (!input.serviceInputs || typeof input.serviceInputs !== 'object') {
      throw new BadRequestException('serviceInputs must be an object');
    }
    if (Object.values(input.serviceInputs).some((value) => typeof value !== 'string')) {
      throw new BadRequestException('serviceInputs values must be strings');
    }

    const bill = await this.biller.inquire(input.serviceId, input.serviceInputs);
    const feeAmount = await this.fees.calculate(
      input.serviceId,
      bill.billAmount,
      input.customerId,
    );
    const inquiry: PaymentInquiry = {
      inquiryId: crypto.randomUUID(),
      customerId: input.customerId,
      serviceId: input.serviceId,
      serviceInputs: input.serviceInputs,
      billAmount: bill.billAmount,
      billerInquiryRef: bill.billerInquiryRef,
      feeAmount,
      totalAmount: this.addMoney(bill.billAmount, feeAmount),
      currency: 'EGP',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    };

    await this.store.saveInquiry(inquiry);
    return this.toInquiryResponse(inquiry);
  }

  async executePayment(input: {
    customerId: string;
    agentId?: string;
    inquiryId: string;
    idempotencyKey: string;
  }): Promise<PaymentResponse> {
    this.requireText(input.customerId, 'customerId');
    if (input.agentId) this.requireText(input.agentId, 'agentId');
    this.requireText(input.inquiryId, 'inquiryId');
    this.requireText(input.idempotencyKey, 'idempotencyKey');

    const existing = await this.store.findByIdempotencyKey(input.idempotencyKey);
    if (existing) {
      if (existing.customerId !== input.customerId) {
        throw new ConflictException('Idempotency key belongs to another customer');
      }
      return this.toPaymentResponse(existing);
    }

    const inquiry = await this.store.findInquiry(input.inquiryId);
    if (!inquiry || inquiry.customerId !== input.customerId) {
      throw new NotFoundException('Bill inquiry was not found');
    }
    if (Date.parse(inquiry.expiresAt) <= Date.now()) {
      throw new BadRequestException('Bill inquiry has expired; inquire again');
    }

    const transactionId = crypto.randomUUID();
    const payment: PaymentRecord = {
      transactionId,
      externalReference: crypto.randomUUID(),
      customerId: input.customerId,
      agentId: input.agentId,
      serviceId: inquiry.serviceId,
      inquiryId: inquiry.inquiryId,
      idempotencyKey: input.idempotencyKey,
      status: PaymentState.Initiated,
      billAmount: inquiry.billAmount,
      feeAmount: inquiry.feeAmount,
      totalAmount: inquiry.totalAmount,
      currency: 'EGP',
      createdAt: new Date().toISOString(),
    };
    await this.store.createPayment(payment);
    // A concurrent request may have won the unique idempotency-key insert.
    const persisted = await this.store.findByIdempotencyKey(input.idempotencyKey);
    if (persisted && persisted.transactionId !== payment.transactionId) {
      if (persisted.customerId !== input.customerId) {
        throw new ConflictException('Idempotency key belongs to another customer');
      }
      return this.toPaymentResponse(persisted);
    }

    const fraudResult = await this.fraud.evaluate({
      accountId: payment.customerId,
      paymentId: payment.transactionId,
      amount: payment.totalAmount,
    });
    if (!fraudResult.allowed) {
      payment.status = transitionPayment(payment.status, PaymentState.Rejected);
      payment.reason = fraudResult.reason ?? 'Payment rejected by fraud checks';
      await this.store.updatePayment(payment);
      return this.toPaymentResponse(payment);
    }

    try {
      payment.holdId = await this.wallet.placeHold(
        payment.customerId,
        payment.totalAmount,
        payment.transactionId,
      );
    } catch (error) {
      if (!(error instanceof InsufficientFundsError)) throw error;
      payment.status = transitionPayment(payment.status, PaymentState.Rejected);
      payment.reason = error.message;
      await this.store.updatePayment(payment);
      return this.toPaymentResponse(payment);
    }
    payment.status = transitionPayment(payment.status, PaymentState.FundsHeld);
    await this.store.updatePayment(payment);

    payment.status = transitionPayment(payment.status, PaymentState.SentToBiller);
    await this.store.updatePayment(payment);

    try {
      const result = await this.biller.pay(payment, inquiry);
      if (result.outcome === 'REFUSED') {
        payment.status = transitionPayment(payment.status, PaymentState.Failed);
        payment.reason = result.reason ?? 'Biller refused the payment';
        await this.store.updatePayment(payment);
        await this.refundFailedPayment(payment);
        return this.toPaymentResponse(payment);
      }

      await this.completePayment(payment);
    } catch (error) {
      if (!(error instanceof BillerTimeoutError)) throw error;
      payment.status = transitionPayment(payment.status, PaymentState.Unknown);
      payment.reason = 'Biller response is pending; funds remain on hold';
      await this.store.updatePayment(payment);
    }

    return this.toPaymentResponse(payment);
  }

  async getPayment(transactionId: string): Promise<PaymentResponse> {
    const payment = await this.store.findPayment(transactionId);
    if (!payment) throw new NotFoundException('Payment was not found');
    return this.toPaymentResponse(payment);
  }

  /** Resolve a timed-out payment after a verified callback or reconciliation result. */
  async resolveUnknownPayment(
    transactionId: string,
    outcome: BillerResult,
  ): Promise<PaymentResponse> {
    const payment = await this.store.findPayment(transactionId);
    if (!payment) throw new NotFoundException('Payment was not found');
    if (payment.status !== PaymentState.Unknown) {
      throw new ConflictException('Only an unknown payment can be resolved');
    }

    if (outcome.outcome === 'PAID') {
      await this.completePayment(payment);
      return this.toPaymentResponse(payment);
    }

    payment.status = transitionPayment(payment.status, PaymentState.Failed);
    payment.reason = outcome.reason ?? 'Biller confirmed that payment failed';
    await this.store.updatePayment(payment);
    await this.refundFailedPayment(payment);
    return this.toPaymentResponse(payment);
  }

  /** Entry point for a biller adapter after it has authenticated and normalized a callback. */
  async handleCallback(
    externalReference: string,
    outcome: BillerResult,
  ): Promise<PaymentResponse> {
    this.requireText(externalReference, 'externalReference');
    const payment = await this.store.findPaymentByExternalReference(externalReference);
    if (!payment) throw new NotFoundException('Payment reference was not found');

    if (payment.status === PaymentState.Unknown) {
      return this.resolveUnknownPayment(payment.transactionId, outcome);
    }
    if (payment.status === PaymentState.SentToBiller) {
      if (outcome.outcome === 'PAID') {
        await this.completePayment(payment);
      } else {
        payment.status = transitionPayment(payment.status, PaymentState.Failed);
        payment.reason = outcome.reason ?? 'Biller confirmed that payment failed';
        await this.store.updatePayment(payment);
        await this.refundFailedPayment(payment);
      }
      return this.toPaymentResponse(payment);
    }

    // A duplicate callback with the already applied result is safe to acknowledge.
    if (
      (outcome.outcome === 'PAID' && payment.status === PaymentState.Completed) ||
      (outcome.outcome === 'REFUSED' && payment.status === PaymentState.Refunded)
    ) {
      return this.toPaymentResponse(payment);
    }
    throw new ConflictException(`Payment callback conflicts with state ${payment.status}`);
  }

  private async completePayment(payment: PaymentRecord): Promise<void> {
    if (!payment.holdId) throw new Error('Completed payment has no active fund hold');
    await this.wallet.captureHold(payment.holdId, payment.transactionId);
    await this.wallet.creditFeeRevenue(payment.feeAmount, payment.transactionId);
    await this.wallet.recordAgentCommission?.(payment.transactionId);
    payment.status = transitionPayment(payment.status, PaymentState.Completed);
    payment.completedAt = new Date().toISOString();
    payment.reason = undefined;
    await this.store.updatePayment(payment);
    await this.sendReceiptSafely(payment);
  }

  private async refundFailedPayment(payment: PaymentRecord): Promise<void> {
    if (!payment.holdId) throw new Error('Failed payment has no fund hold to release');
    await this.wallet.releaseHold(payment.holdId, payment.transactionId);
    payment.status = transitionPayment(payment.status, PaymentState.Refunded);
    await this.store.updatePayment(payment);
    await this.sendRefundAlertSafely(payment);
  }

  private async sendReceiptSafely(payment: PaymentRecord): Promise<void> {
    try {
      await this.notifications.sendReceipt(payment);
    } catch {
      // Notification delivery is retried by the notification module and must
      // never change the result of a financial transaction.
    }
  }

  private async sendRefundAlertSafely(payment: PaymentRecord): Promise<void> {
    try {
      await this.notifications.sendRefundAlert?.(payment);
    } catch {
      // See sendReceiptSafely: alerts are independent of payment settlement.
    }
  }

  private requireText(value: string, field: string): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new BadRequestException(`${field} is required`);
    }
  }

  private addMoney(left: string, right: string): string {
    const toCents = (value: string): bigint => {
      if (!/^\d+(\.\d{1,2})?$/.test(value)) {
        throw new BadRequestException('Amounts must be non-negative EGP decimals');
      }
      const [whole, fraction = ''] = value.split('.');
      return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    };
    const cents = toCents(left) + toCents(right);
    return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
  }

  private toInquiryResponse(inquiry: PaymentInquiry): BillInquiryResponse {
    const { customerId: _customerId, serviceInputs: _serviceInputs, ...response } = inquiry;
    return response;
  }

  private toPaymentResponse(payment: PaymentRecord): PaymentResponse {
    const {
      customerId: _customerId,
      agentId: _agentId,
      serviceId: _serviceId,
      inquiryId: _inquiryId,
      idempotencyKey: _idempotencyKey,
      holdId: _holdId,
      createdAt: _createdAt,
      ...response
    } = payment;
    return response;
  }
}
