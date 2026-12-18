import { PostgresPaymentStore } from './postgres.adapters';
import { PostgresDatabase } from './database.module';
import { PaymentInquiry, PaymentRecord } from '../payments/payments.service';
import { PaymentState } from '../payments/payment-state';

describe('PostgresPaymentStore', () => {
  const date = '2026-12-01T10:00:00.000Z';
  const inquiry: PaymentInquiry = {
    inquiryId: 'inq-1', customerId: 'customer-1', serviceId: 'service-1',
    serviceInputs: { account: '123' }, billerInquiryRef: 'bill-1',
    billAmount: '100.00', feeAmount: '5.00', totalAmount: '105.00', currency: 'EGP', expiresAt: date,
  };
  const payment: PaymentRecord = {
    transactionId: 'tx-1', externalReference: 'ref-1', customerId: 'customer-1',
    serviceId: 'service-1', inquiryId: 'inq-1', idempotencyKey: 'key-1', status: PaymentState.Initiated,
    billAmount: '100.00', feeAmount: '5.00', totalAmount: '105.00', currency: 'EGP', createdAt: date,
  };
  const paymentRow = {
    transaction_id: 'tx-1', external_reference: 'ref-1', customer_id: 'customer-1', agent_id: null,
    service_id: 'service-1', inquiry_id: 'inq-1', idempotency_key: 'key-1', hold_id: null,
    status: 'INITIATED', bill_amount: '100.00', fee_amount: '5.00', total_amount: '105.00',
    reason: null, completed_at: null, created_at: date,
  };
  let query: jest.Mock;
  let clientQuery: jest.Mock;
  let store: PostgresPaymentStore;
  beforeEach(() => {
    query = jest.fn();
    clientQuery = jest.fn();
    const db = { query, transaction: (work: (client: unknown) => Promise<unknown>) => work({ query: clientQuery }) };
    store = new PostgresPaymentStore(db as unknown as PostgresDatabase);
  });

  it('saves and reads an inquiry with its amounts and inputs', async () => {
    await store.saveInquiry(inquiry);
    expect(query.mock.calls[0][1]).toEqual(['inq-1', 'customer-1', 'service-1', '{"account":"123"}', 'bill-1', '100.00', '5.00', '105.00', date]);
    query.mockResolvedValueOnce({ rows: [{ inquiry_id: 'inq-1', customer_id: 'customer-1', service_id: 'service-1', service_inputs: { account: '123' }, biller_inquiry_ref: 'bill-1', bill_amount: '100.00', fee_amount: '5.00', total_amount: '105.00', expires_at: date }] });
    await expect(store.findInquiry('inq-1')).resolves.toEqual(inquiry);
    query.mockResolvedValueOnce({ rows: [] });
    await expect(store.findInquiry('missing')).resolves.toBeNull();
  });

  it('maps payment lookups and returns null for missing records', async () => {
    query.mockResolvedValue({ rows: [paymentRow] });
    await expect(store.findPayment('tx-1')).resolves.toEqual(payment);
    await expect(store.findByIdempotencyKey('key-1')).resolves.toEqual(payment);
    await expect(store.findPaymentByExternalReference('ref-1')).resolves.toEqual(payment);
    query.mockResolvedValue({ rows: [] });
    await expect(store.findPayment('missing')).resolves.toBeNull();
    await expect(store.findByIdempotencyKey('missing')).resolves.toBeNull();
    await expect(store.findPaymentByExternalReference('missing')).resolves.toBeNull();
  });

  it('records a creation audit only when a payment was inserted', async () => {
    clientQuery.mockResolvedValueOnce({ rowCount: 1 }).mockResolvedValueOnce({});
    await store.createPayment(payment);
    expect(clientQuery.mock.calls[1][0]).toContain('PAYMENT_CREATED');
    clientQuery.mockClear();
    clientQuery.mockResolvedValueOnce({ rowCount: 0 });
    await store.createPayment(payment);
    expect(clientQuery).toHaveBeenCalledTimes(1);
  });

  it('records status changes for existing payments', async () => {
    clientQuery.mockResolvedValueOnce({ rowCount: 1, rows: [{ customer_id: 'customer-1' }] }).mockResolvedValueOnce({});
    await store.updatePayment(payment);
    expect(clientQuery.mock.calls[1][0]).toContain('PAYMENT_STATUS_CHANGED');
    clientQuery.mockClear();
    clientQuery.mockResolvedValueOnce({ rowCount: 0 });
    await store.updatePayment(payment);
    expect(clientQuery).toHaveBeenCalledTimes(1);
  });
});
