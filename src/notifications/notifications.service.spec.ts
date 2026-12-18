import { PaymentState } from '../payments/payment-state';
import type { PaymentRecord } from '../payments/payments.service';
import { NotificationsService } from './notifications.service';
import type { NotificationLog, NotificationLogInput } from './notification.types';

describe('payment notifications', () => {
  it('retries an unavailable SMS provider without changing a completed payment', async () => {
    const payment: PaymentRecord = {
      transactionId: 'transaction-1', externalReference: 'ref-1',
      customerId: 'customer-1', serviceId: 'service-1', inquiryId: 'inquiry-1',
      idempotencyKey: 'key-1', status: PaymentState.Completed,
      billAmount: '350.00', feeAmount: '2.50', totalAmount: '352.50',
      currency: 'EGP', createdAt: '2026-12-17T12:00:00Z',
    };
    let log: NotificationLog;
    const logs = {
      createPending: jest.fn(async (input: NotificationLogInput, now: Date) => {
        log = { ...input, notificationId: 'notification-1', status: 'PENDING',
          retryCount: 0, nextAttemptAt: now.toISOString(), leaseUntil: null,
          createdAt: now.toISOString() };
        return { ...log };
      }),
      claimById: jest.fn(async () => ({ ...log })),
      claimDue: jest.fn(async () => log.status === 'PENDING' ? [{ ...log }] : []),
      markSent: jest.fn(async () => {}),
      markFailed: jest.fn(async (input: { retryAt: Date; maxRetries: number }) => {
        log.retryCount += 1;
        log.nextAttemptAt = input.retryAt.toISOString();
        log.status = log.retryCount >= input.maxRetries ? 'UNDELIVERED' : 'PENDING';
        return log.status as 'PENDING' | 'UNDELIVERED';
      }),
    };
    const sms = { send: jest.fn(async () => { throw new Error('Provider unavailable'); }) };
    const service = new NotificationsService(
      logs, { findRecipient: async () => ({ phoneNumber: 'test-phone' }) },
      sms, { send: jest.fn(async () => {}) },
    );
    await service.sendReceipt(payment);
    expect(log!.status).toBe('PENDING');
    await service.retryPending();
    await service.retryPending();
    expect(log!.status).toBe('UNDELIVERED');
    expect(sms.send).toHaveBeenCalledTimes(3);
    expect(payment.status).toBe(PaymentState.Completed);
  });
});
