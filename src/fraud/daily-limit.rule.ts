import { Injectable } from '@nestjs/common';
import { FraudContext, FraudResult } from './fraud.types';
import { FraudRule } from './fraud-rule';
import { fromMinorUnits, toMinorUnits } from './money';

@Injectable()
export class DailyLimitRule extends FraudRule {
  protected async check(context: FraudContext): Promise<FraudResult> {
    try {
      const dailyLimit = context.verificationLevel === 'BASIC' ? 500_000n : 3_000_000n;
      const totalAfterPayment =
        toMinorUnits(context.dailyPaymentTotal) + toMinorUnits(context.amount);
      if (totalAfterPayment > dailyLimit) {
        return {
          allowed: false,
          reason: `Payment exceeds the ${fromMinorUnits(dailyLimit)} EGP daily limit`,
        };
      }
      return { allowed: true };
    } catch {
      return { allowed: false, reason: 'Daily payment limit could not be verified' };
    }
  }
}
