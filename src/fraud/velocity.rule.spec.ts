import { ServiceUnavailableException } from '@nestjs/common';
import { VelocityRule } from './velocity.rule';
import { AccountBlockedRule } from './account-blocked.rule';
import type { FraudContext, FraudDataPort } from './fraud.types';

describe('payment velocity and account blocks', () => {
  const context: FraudContext = {
    accountId: 'customer-1', paymentId: 'payment-1', amount: '10.00',
    isBlocked: false, blockedUntil: null, verificationLevel: 'BASIC',
    dailyPaymentTotal: '0.00', now: new Date('2026-12-17T12:00:00Z'),
  };
  function setup(attemptsInWindow: number, blockedUntil: string | null = null) {
    const registerVelocityAttempt = jest.fn(async () => ({ attemptsInWindow, blockedUntil }));
    const data: FraudDataPort = {
      loadAccountSnapshot: async () => null, registerVelocityAttempt,
    };
    return { rule: new VelocityRule(data), registerVelocityAttempt };
  }
  it('allows the fifth attempt and rejects the sixth with a ten minute lock', async () => {
    expect((await setup(5).rule.evaluate(context)).allowed).toBe(true);
    const { rule, registerVelocityAttempt } = setup(6, '2026-12-17T12:10:00Z');
    expect((await rule.evaluate(context)).allowed).toBe(false);
    expect(registerVelocityAttempt).toHaveBeenCalledWith({
      accountId: 'customer-1', paymentId: 'payment-1', at: context.now,
      windowMilliseconds: 60000, maximumAllowedAttempts: 5, lockoutMilliseconds: 600000,
    });
  });
  it('rejects active blocks and permits expired timed blocks', async () => {
    const rule = new AccountBlockedRule();
    expect((await rule.evaluate({ ...context, isBlocked: true })).allowed).toBe(false);
    expect((await rule.evaluate({ ...context, blockedUntil: '2026-12-17T12:10:00Z' })).allowed).toBe(false);
    expect((await rule.evaluate({ ...context, blockedUntil: '2026-12-17T11:59:00Z' })).allowed).toBe(true);
  });
  it('fails closed when the velocity store is unavailable', async () => {
    const { rule, registerVelocityAttempt } = setup(0);
    registerVelocityAttempt.mockRejectedValue(new Error('Unavailable'));
    await expect(rule.evaluate(context)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
