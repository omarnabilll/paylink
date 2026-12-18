import { PaymentAmountRule } from './payment-amount.rule';
import { DailyLimitRule } from './daily-limit.rule';
import type { FraudContext } from './fraud.types';

describe('payment limits', () => {
  const context: FraudContext = {
    accountId: 'customer-1', paymentId: 'payment-1', amount: '5.00',
    isBlocked: false, blockedUntil: null, verificationLevel: 'BASIC',
    dailyPaymentTotal: '0.00', now: new Date('2026-12-17T12:00:00Z'),
  };

  it.each([
    ['4.99', false], ['5.00', true], ['10000.00', true], ['10000.01', false],
  ])('checks the single payment amount %s', async (amount, allowed) => {
    const result = await new PaymentAmountRule().evaluate({ ...context, amount });
    expect(result.allowed).toBe(allowed);
  });

  it.each([
    ['BASIC' as const, '4995.00', '5.00', true],
    ['BASIC' as const, '4995.00', '5.01', false],
    ['VERIFIED' as const, '29995.00', '5.00', true],
    ['VERIFIED' as const, '29995.00', '5.01', false],
  ])('checks the %s daily limit', async (verificationLevel, dailyPaymentTotal, amount, allowed) => {
    const result = await new DailyLimitRule().evaluate({
      ...context, verificationLevel, dailyPaymentTotal, amount,
    });
    expect(result.allowed).toBe(allowed);
  });
});
