import { canTransitionPayment, PaymentState as S, transitionPayment } from './payment-state';

describe('payment lifecycle', () => {
  const allowed: Array<[S, S]> = [
    [S.Initiated, S.FundsHeld],
    [S.Initiated, S.Rejected],
    [S.FundsHeld, S.SentToBiller],
    [S.SentToBiller, S.Completed],
    [S.SentToBiller, S.Failed],
    [S.SentToBiller, S.Unknown],
    [S.Unknown, S.Completed],
    [S.Unknown, S.Failed],
    [S.Failed, S.Refunded],
  ];

  it.each(allowed)('allows %s to %s', (from, to) => {
    expect(canTransitionPayment(from, to)).toBe(true);
    expect(transitionPayment(from, to)).toBe(to);
  });

  it('rejects every transition outside the brief', () => {
    for (const from of Object.values(S)) {
      for (const to of Object.values(S)) {
        if (allowed.some(([a, b]) => a === from && b === to)) continue;
        expect(canTransitionPayment(from, to)).toBe(false);
        expect(() => transitionPayment(from, to)).toThrow('Invalid payment state transition');
      }
    }
  });

  it('keeps unknown funds unresolved until the biller outcome is known', () => {
    expect(() => transitionPayment(S.Unknown, S.Refunded)).toThrow();
    expect(() => transitionPayment(S.Unknown, S.Completed)).not.toThrow();
    expect(transitionPayment(transitionPayment(S.Unknown, S.Failed), S.Refunded)).toBe(S.Refunded);
  });
});
