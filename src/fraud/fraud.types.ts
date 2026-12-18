export type VerificationLevel = 'BASIC' | 'VERIFIED' | 'MERCHANT';

export interface FraudAccountSnapshot {
  isBlocked: boolean;
  blockedUntil: string | null;
  verificationLevel: VerificationLevel;
  dailyPaymentTotal: string;
}

export interface FraudContext extends FraudAccountSnapshot {
  accountId: string;
  paymentId: string;
  amount: string;
  now: Date;
}

export interface FraudResult {
  allowed: boolean;
  reason?: string;
}

export interface VelocityAttemptResult {
  attemptsInWindow: number;
  blockedUntil: string | null;
}

export interface FraudDataPort {
  /** Return isBlocked=false for an expired timed velocity lock. */
  loadAccountSnapshot(
    accountId: string,
    at: Date,
    excludePaymentId: string,
  ): Promise<FraudAccountSnapshot | null>;
  /** Must atomically deduplicate by paymentId, count recent attempts, and set the lockout. */
  registerVelocityAttempt(input: {
    accountId: string;
    paymentId: string;
    at: Date;
    windowMilliseconds: number;
    maximumAllowedAttempts: number;
    lockoutMilliseconds: number;
  }): Promise<VelocityAttemptResult>;
}
