import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InsufficientFundsError } from '../common/insufficient-funds.error';
import { PaymentState } from './payment-state';
import { PaymentsService } from './payments.service';
import type { PaymentInquiry, PaymentRecord } from './payments.service';

describe('payment rejection', () => {
  function setup() {
    const inquiry: PaymentInquiry = {
      inquiryId: 'inquiry-1', customerId: 'customer-1', serviceId: 'service-1',
      serviceInputs: { meter: '123' }, billAmount: '350.00', feeAmount: '2.50',
      totalAmount: '352.50', currency: 'EGP', expiresAt: '2099-01-01T00:00:00Z',
    };
    const saved: PaymentRecord[] = [];
    const store = {
      saveInquiry: jest.fn(async () => {}),
      findInquiry: jest.fn(async () => inquiry as PaymentInquiry | null),
      findByIdempotencyKey: jest.fn(async () => saved[0] ?? null),
      createPayment: jest.fn(async (p: PaymentRecord) => { saved.push({ ...p }); }),
      updatePayment: jest.fn(async (p: PaymentRecord) => { saved[0] = { ...p }; }),
      findPayment: jest.fn(async () => saved[0] ?? null),
      findPaymentByExternalReference: jest.fn(async () => saved[0] ?? null),
    };
    const wallet = {
      placeHold: jest.fn(async (): Promise<string> => 'hold-1'),
      captureHold: jest.fn(async () => {}),
      releaseHold: jest.fn(async () => {}),
      creditFeeRevenue: jest.fn(async () => {}),
    };
    const biller = {
      inquire: jest.fn(async () => ({ billerCode: 'ELECTROCO', billAmount: '350.00' })),
      pay: jest.fn(async () => ({ outcome: 'PAID' as const })),
    };
    const fraud = { evaluate: jest.fn(async (): Promise<{ allowed: boolean; reason?: string }> => ({ allowed: true })) };
    const notifications = { sendReceipt: jest.fn(async () => {}) };
    const service = new PaymentsService(store, wallet, biller, { calculate: async () => '2.50' }, fraud, notifications);
    const execute = () => service.executePayment({ customerId: 'customer-1', inquiryId: 'inquiry-1', idempotencyKey: 'key-1' });
    return { inquiry, saved, store, wallet, biller, fraud, notifications, execute };
  }
  it('rejects a failed limit check before holding funds', async () => {
    const { execute, fraud, wallet, biller } = setup();
    fraud.evaluate.mockResolvedValue({ allowed: false, reason: 'Daily limit exceeded' });
    expect(await execute()).toMatchObject({ status: PaymentState.Rejected, reason: 'Daily limit exceeded' });
    expect(wallet.placeHold).not.toHaveBeenCalled();
    expect(biller.pay).not.toHaveBeenCalled();
  });
  it('rejects insufficient funds without contacting the biller', async () => {
    const { execute, wallet, biller } = setup();
    wallet.placeHold.mockRejectedValue(new InsufficientFundsError());
    expect((await execute()).status).toBe(PaymentState.Rejected);
    expect(wallet.captureHold).not.toHaveBeenCalled();
    expect(biller.pay).not.toHaveBeenCalled();
  });
  it('requires a current inquiry belonging to the customer', async () => {
    const { execute, inquiry, store, wallet } = setup();
    inquiry.expiresAt = '2000-01-01T00:00:00Z';
    await expect(execute()).rejects.toBeInstanceOf(BadRequestException);
    store.findInquiry.mockResolvedValue(null);
    await expect(execute()).rejects.toBeInstanceOf(NotFoundException);
    expect(wallet.placeHold).not.toHaveBeenCalled();
  });
});
