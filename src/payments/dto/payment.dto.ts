import { PaymentState } from '../payment-state';

export class InquireBillDto {
  customerId!: string;
  serviceId!: string;
  serviceInputs!: Record<string, string>;
}

export class ExecutePaymentDto {
  customerId!: string;
  agentId?: string;
  inquiryId!: string;
  idempotencyKey!: string;
}

export interface BillInquiryResponse {
  inquiryId: string;
  serviceId: string;
  billAmount: string;
  feeAmount: string;
  totalAmount: string;
  currency: 'EGP';
  expiresAt: string;
  billerInquiryRef?: string;
}

export interface PaymentResponse {
  transactionId: string;
  externalReference: string;
  status: PaymentState;
  billAmount: string;
  feeAmount: string;
  totalAmount: string;
  currency: 'EGP';
  reason?: string;
  completedAt?: string;
}
