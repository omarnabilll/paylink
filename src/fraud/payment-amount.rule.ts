import { Injectable } from '@nestjs/common';
import { FraudContext, FraudResult } from './fraud.types';
import { FraudRule } from './fraud-rule';
import { toMinorUnits } from './money';

@Injectable()
export class PaymentAmountRule extends FraudRule {
  protected async check(context: FraudContext): Promise<FraudResult> {
    try {
      const amount = toMinorUnits(context.amount);
      if (amount < 500n) return { allowed: false, reason: 'Payment must be at least 5.00 EGP' };
      if (amount > 1_000_000n) {
        return { allowed: false, reason: 'Payment cannot exceed 10,000.00 EGP' };
      }
      return { allowed: true };
    } catch {
      return { allowed: false, reason: 'Payment amount is invalid' };
    }
  }
}
