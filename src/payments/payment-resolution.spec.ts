import { BillerTimeoutError } from '../common/biller-timeout.error';
import { PaymentState } from './payment-state';
import { PaymentsService } from './payments.service';
import type { PaymentInquiry, PaymentRecord } from './payments.service';

describe('delayed payment resolution', () => {
  function setup() {
    const inquiry: PaymentInquiry = {
      inquiryId: 'i1', customerId: 'c1', serviceId: 's1', serviceInputs: { meter: '123' },
      billAmount: '350.00', feeAmount: '2.50', totalAmount: '352.50',
      currency: 'EGP', expiresAt: '2099-01-01T00:00:00Z',
    };
    const records = new Map<string, PaymentRecord>();
    const store = {
      saveInquiry: async () => {},
      findInquiry: async () => inquiry,
      findByIdempotencyKey: async (key: string) => [...records.values()].find(p => p.idempotencyKey === key) ?? null,
      createPayment: async (p: PaymentRecord) => { records.set(p.transactionId, { ...p }); },
      updatePayment: async (p: PaymentRecord) => { records.set(p.transactionId, { ...p }); },
      findPayment: async (id: string) => records.get(id) ?? null,
      findPaymentByExternalReference: async (ref: string) =>
        [...records.values()].find(p => p.externalReference === ref) ?? null,
    };
    const wallet = {
      placeHold: jest.fn(async () => 'hold-1'), captureHold: jest.fn(async () => {}),
      releaseHold: jest.fn(async () => {}), creditFeeRevenue: jest.fn(async () => {}),
    };
    const biller = {
      inquire: async () => ({ billerCode: 'ELECTROCO', billAmount: '350.00' }),
      pay: jest.fn(async (): Promise<{ outcome: 'PAID' | 'REFUSED' }> => { throw new BillerTimeoutError(); }),
    };
    const notifications = {
      sendReceipt: jest.fn(async () => {}), sendRefundAlert: jest.fn(async () => {}),
    };
    const service = new PaymentsService(store, wallet, biller, { calculate: async () => '2.50' },
      { evaluate: async () => ({ allowed: true }) }, notifications);
    const execute = () => service.executePayment({ customerId: 'c1', inquiryId: 'i1', idempotencyKey: 'k1' });
    return { service, execute, wallet, notifications };
  }
  it('releases funds after a timed out payment is confirmed refused', async () => {
    const { service, execute, wallet } = setup();
    const pending = await execute();
    expect(pending.status).toBe(PaymentState.Unknown);
    const result = await service.handleCallback(pending.externalReference, { outcome: 'REFUSED' });
    await service.handleCallback(pending.externalReference, { outcome: 'REFUSED' });
    expect(result.status).toBe(PaymentState.Refunded);
    expect(wallet.releaseHold).toHaveBeenCalledTimes(1);
    expect(wallet.captureHold).not.toHaveBeenCalled();
  });
  it('keeps a confirmed payment completed when notification delivery fails', async () => {
    const { service, execute, wallet, notifications } = setup();
    notifications.sendReceipt.mockRejectedValue(new Error('Notification unavailable'));
    const pending = await execute();
    const result = await service.handleCallback(pending.externalReference, { outcome: 'PAID' });
    expect(result.status).toBe(PaymentState.Completed);
    expect((await service.getPayment(result.transactionId)).status).toBe(PaymentState.Completed);
    expect(wallet.captureHold).toHaveBeenCalledTimes(1);
  });
});
