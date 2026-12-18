/** Payment lifecycle from the PayLink state diagram. */
export enum PaymentState {
  Initiated = 'INITIATED',
  Rejected = 'REJECTED',
  FundsHeld = 'FUNDS_HELD',
  SentToBiller = 'SENT_TO_BILLER',
  Completed = 'COMPLETED',
  Failed = 'FAILED',
  Unknown = 'UNKNOWN',
  Refunded = 'REFUNDED',
}

const allowedTransitions: Readonly<Record<PaymentState, readonly PaymentState[]>> = {
  [PaymentState.Initiated]: [PaymentState.FundsHeld, PaymentState.Rejected],
  [PaymentState.FundsHeld]: [PaymentState.SentToBiller],
  [PaymentState.SentToBiller]: [
    PaymentState.Completed,
    PaymentState.Failed,
    PaymentState.Unknown,
  ],
  [PaymentState.Unknown]: [PaymentState.Completed, PaymentState.Failed],
  [PaymentState.Failed]: [PaymentState.Refunded],
  [PaymentState.Rejected]: [],
  [PaymentState.Completed]: [],
  [PaymentState.Refunded]: [],
};

export function canTransitionPayment(
  current: PaymentState,
  next: PaymentState,
): boolean {
  return allowedTransitions[current].includes(next);
}

export function transitionPayment(
  current: PaymentState,
  next: PaymentState,
): PaymentState {
  if (!canTransitionPayment(current, next)) {
    throw new Error(`Invalid payment state transition: ${current} -> ${next}`);
  }

  return next;
}
