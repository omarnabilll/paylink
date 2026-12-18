import type { PaymentRecord } from '../payments/payments.service';

export type NotificationChannel = 'SMS' | 'PUSH';
export type NotificationEventType = 'PAYMENT_COMPLETED' | 'PAYMENT_FAILED';
export type NotificationDeliveryStatus = 'PENDING' | 'SENT' | 'UNDELIVERED';

export interface NotificationRecipient {
  phoneNumber?: string;
  pushToken?: string;
}

export interface NotificationLog {
  notificationId: string;
  idempotencyKey: string;
  transactionId: string;
  customerId: string;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  recipient: string;
  content: string;
  status: NotificationDeliveryStatus;
  retryCount: number;
  nextAttemptAt: string;
  leaseUntil: string | null;
  lastError?: string;
  createdAt: string;
}

export interface NotificationLogInput {
  idempotencyKey: string;
  transactionId: string;
  customerId: string;
  eventType: NotificationEventType;
  channel: NotificationChannel;
  recipient: string;
  content: string;
}

export interface NotificationLogRepositoryPort {
  /** Unique on idempotencyKey; duplicate outcome events must not create duplicate sends. */
  createPending(input: NotificationLogInput, now: Date): Promise<NotificationLog>;
  /** Atomically claims only pending, due records; sent and undelivered records return null. */
  claimById(notificationId: string, now: Date, leaseMilliseconds: number): Promise<NotificationLog | null>;
  claimDue(now: Date, limit: number, leaseMilliseconds: number): Promise<NotificationLog[]>;
  markSent(notificationId: string, sentAt: Date): Promise<void>;
  markFailed(input: {
    notificationId: string;
    failedAt: Date;
    retryAt: Date;
    maxRetries: number;
    error: string;
  }): Promise<'PENDING' | 'UNDELIVERED'>;
}

export interface NotificationRecipientPort {
  findRecipient(customerId: string): Promise<NotificationRecipient | null>;
}

export interface SmsGatewayPort {
  send(phoneNumber: string, message: string, idempotencyKey: string): Promise<void>;
}

export interface PushGatewayPort {
  send(pushToken: string, message: string, idempotencyKey: string): Promise<void>;
}

export interface PaymentOutcomeNotificationPort {
  sendReceipt(payment: PaymentRecord): Promise<void>;
  sendRefundAlert(payment: PaymentRecord): Promise<void>;
}
