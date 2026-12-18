import { BillerTimeoutError } from '../common/biller-timeout.error';
import { PaymentState } from './payment-state';
import { PaymentInquiry, PaymentRecord, PaymentsService } from './payments.service';

describe('payment outcomes', () => {
  const inquiry: PaymentInquiry = {
    inquiryId: 'inquiry-1', customerId: 'customer-1', serviceId: 'service-1',
    serviceInputs: { meter: '123' }, billAmount: '350.00', feeAmount: '2.50',
    totalAmount: '352.50', currency: 'EGP', expiresAt: '2099-01-01T00:00:00.000Z',
  };

  function setup() {
    const records = new Map<string, PaymentRecord>();
    const store = {
      saveInquiry: jest.fn(),
      findInquiry: jest.fn(async () => inquiry),
      findByIdempotencyKey: jest.fn(async (key: string) =>
        [...records.values()].find(p => p.idempotencyKey === key) ?? null),
      createPayment: jest.fn(async (p: PaymentRecord) => { records.set(p.transactionId, { ...p }); }),
      updatePayment: jest.fn(async (p: PaymentRecord) => { records.set(p.transactionId, { ...p }); }),
      findPayment: jest.fn(async (id: string) => records.get(id) ?? null),
      findPaymentByExternalReference: jest.fn(async (ref: string) =>
        [...records.values()].find(p => p.externalReference === ref) ?? null),
    };
    const wallet = {
      placeHold: jest.fn(async () => 'hold-1'),
      captureHold: jest.fn(async () => {}),
      releaseHold: jest.fn(async () => {}),
      creditFeeRevenue: jest.fn(async () => {}),
      recordAgentCommission: jest.fn(async () => {}),
    };
    const biller = {
      inquire: jest.fn(async () => ({ billerCode: 'ELECTROCO', billAmount: '350.00' })),
      pay: jest.fn<Promise<{ outcome: 'PAID' | 'REFUSED'; reason?: string }>, []>()
        .mockResolvedValue({ outcome: 'PAID' }),
    };
    const notifications = {
      sendReceipt: jest.fn(async () => {}),
      sendRefundAlert: jest.fn(async () => {}),
    };
    const service = new PaymentsService(
      store, wallet, biller, { calculate: async () => '2.50' },
      { evaluate: async () => ({ allowed: true }) }, notifications,
    );
    const execute = () => service.executePayment({
      customerId: 'customer-1', inquiryId: 'inquiry-1', idempotencyKey: 'key-1',
    });
    return { service, execute, store, wallet, biller, notifications };
  }

  it('captures the hold and credits the fee when the biller confirms', async () => {
    const { execute, wallet, notifications } = setup();
    const result = await execute();
    expect(result.status).toBe(PaymentState.Completed);
    expect(wallet.placeHold).toHaveBeenCalledWith('customer-1', '352.50', result.transactionId);
    expect(wallet.captureHold).toHaveBeenCalledTimes(1);
    expect(wallet.creditFeeRevenue).toHaveBeenCalledWith('2.50', result.transactionId);
    expect(wallet.releaseHold).not.toHaveBeenCalled();
    expect(notifications.sendReceipt).toHaveBeenCalledTimes(1);
  });

  it('releases the hold when the biller refuses', async () => {
    const { execute, wallet, biller, notifications } = setup();
    biller.pay.mockResolvedValue({ outcome: 'REFUSED', reason: 'Biller refused' });
    const result = await execute();
    expect(result.status).toBe(PaymentState.Refunded);
    expect(wallet.releaseHold).toHaveBeenCalledWith('hold-1', result.transactionId);
    expect(wallet.captureHold).not.toHaveBeenCalled();
    expect(notifications.sendRefundAlert).toHaveBeenCalledTimes(1);
  });

  it('keeps funds held on timeout until the outcome is known', async () => {
    const { execute, wallet, biller } = setup();
    biller.pay.mockRejectedValue(new BillerTimeoutError());
    const result = await execute();
    expect(result.status).toBe(PaymentState.Unknown);
    expect(wallet.releaseHold).not.toHaveBeenCalled();
    expect(wallet.captureHold).not.toHaveBeenCalled();
  });

  it('returns the original result for a repeated payment key', async () => {
    const { execute, wallet, biller } = setup();
    const first = await execute();
    const second = await execute();
    expect(second).toEqual(first);
    expect(wallet.placeHold).toHaveBeenCalledTimes(1);
    expect(wallet.captureHold).toHaveBeenCalledTimes(1);
    expect(biller.pay).toHaveBeenCalledTimes(1);
  });

  it('does not settle a repeated callback twice', async () => {
    const { execute, service, wallet, biller } = setup();
    biller.pay.mockRejectedValue(new BillerTimeoutError());
    const pending = await execute();
    await service.handleCallback(pending.externalReference, { outcome: 'PAID' });
    await service.handleCallback(pending.externalReference, { outcome: 'PAID' });
    expect(wallet.captureHold).toHaveBeenCalledTimes(1);
    expect(wallet.creditFeeRevenue).toHaveBeenCalledTimes(1);
  });
});
