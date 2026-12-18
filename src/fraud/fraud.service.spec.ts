import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { AccountBlockedRule } from './account-blocked.rule';
import { DailyLimitRule } from './daily-limit.rule';
import { FraudService } from './fraud.service';
import { PaymentAmountRule } from './payment-amount.rule';
import type { FraudAccountSnapshot, FraudDataPort } from './fraud.types';

describe('fraud checks', () => {
  const snapshot: FraudAccountSnapshot = {
    isBlocked: false, blockedUntil: null, verificationLevel: 'BASIC', dailyPaymentTotal: '4995.00',
  };
  const input = { accountId: 'customer-1', paymentId: 'payment-1', amount: '5.00' };
  function setup() {
    const data: FraudDataPort = {
      loadAccountSnapshot: jest.fn(async (): Promise<FraudAccountSnapshot | null> => snapshot),
      registerVelocityAttempt: async () => ({ attemptsInWindow: 1, blockedUntil: null }),
    };
    const chain = new AccountBlockedRule();
    chain.setNext(new PaymentAmountRule()).setNext(new DailyLimitRule());
    return { data, service: new FraudService(data, chain) };
  }
  it('allows a payment at the daily limit and rejects one above it', async () => {
    const { service } = setup();
    expect((await service.evaluate(input)).allowed).toBe(true);
    expect((await service.evaluate({ ...input, amount: '5.01' })).allowed).toBe(false);
  });
  it('rejects a blocked account before later rules', async () => {
    const { service, data } = setup();
    jest.spyOn(data, 'loadAccountSnapshot').mockResolvedValue({ ...snapshot, isBlocked: true });
    expect(await service.evaluate(input)).toMatchObject({ allowed: false, reason: 'Account is blocked from making payments' });
  });
  it('reports missing accounts and unavailable checks', async () => {
    const { service, data } = setup();
    const load = jest.spyOn(data, 'loadAccountSnapshot').mockResolvedValue(null);
    await expect(service.evaluate(input)).rejects.toBeInstanceOf(NotFoundException);
    load.mockRejectedValue(new Error('Unavailable'));
    await expect(service.evaluate(input)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
