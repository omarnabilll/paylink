import { PostgresNotificationRepository } from './postgres.adapters';
import type { PostgresDatabase } from './database.module';
import type { NotificationLogInput } from '../notifications/notification.types';

describe('PostgresNotificationRepository', () => {
  const now = new Date('2026-12-01T10:00:00.000Z');
  const input: NotificationLogInput = {
    idempotencyKey: 'tx-1:SMS', transactionId: 'tx-1', customerId: 'customer-1',
    eventType: 'PAYMENT_COMPLETED', channel: 'SMS', recipient: '5550100', content: 'Payment received',
  };
  const row = {
    notification_id: 'n1', idempotency_key: input.idempotencyKey, transaction_id: input.transactionId,
    customer_id: input.customerId, event_type: input.eventType, channel: input.channel,
    recipient: input.recipient, content: input.content, delivery_status: 'PENDING', retry_count: 0,
    next_attempt_at: now, lease_until: null, last_error: null, created_at: now,
  };
  let query: jest.Mock;
  let clientQuery: jest.Mock;
  let repository: PostgresNotificationRepository;
  beforeEach(() => {
    query = jest.fn();
    clientQuery = jest.fn();
    const db = { query, transaction: (work: (client: unknown) => Promise<unknown>) => work({ query: clientQuery }) };
    repository = new PostgresNotificationRepository(db as unknown as PostgresDatabase);
  });

  it('maps recipient details and handles a missing account', async () => {
    query.mockResolvedValueOnce({ rows: [{ phone_number: '5550100', push_token: null }] }).mockResolvedValueOnce({ rows: [] });
    await expect(repository.findRecipient('customer-1')).resolves.toEqual({ phoneNumber: '5550100', pushToken: undefined });
    await expect(repository.findRecipient('missing')).resolves.toBeNull();
  });

  it('maps a pending notification and claims only returned records', async () => {
    query.mockResolvedValueOnce({ rows: [row] });
    await expect(repository.createPending(input, now)).resolves.toMatchObject({
      ...input, notificationId: 'n1', status: 'PENDING', nextAttemptAt: now.toISOString(), leaseUntil: null,
    });
    clientQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ ...row, lease_until: now }] });
    await expect(repository.claimById('n1', now, 1000)).resolves.toBeNull();
    await expect(repository.claimDue(now, 10, 1000)).resolves.toMatchObject([{ notificationId: 'n1', leaseUntil: now.toISOString() }]);
  });

  it('returns retry and final delivery outcomes', async () => {
    const failure = { notificationId: 'n1', failedAt: now, retryAt: new Date(now.getTime() + 1000), maxRetries: 3, error: 'Gateway unavailable' };
    query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ delivery_status: 'PENDING' }] })
      .mockResolvedValueOnce({ rows: [{ delivery_status: 'UNDELIVERED' }] });
    await repository.markSent('n1', now);
    await expect(repository.markFailed(failure)).resolves.toBe('PENDING');
    await expect(repository.markFailed(failure)).resolves.toBe('UNDELIVERED');
    expect(query.mock.calls[1][1]).toEqual(['n1', failure.retryAt, 3, failure.error]);
  });
});
