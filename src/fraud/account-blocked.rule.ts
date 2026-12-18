import { Injectable } from '@nestjs/common';
import { FraudContext, FraudResult } from './fraud.types';
import { FraudRule } from './fraud-rule';

@Injectable()
export class AccountBlockedRule extends FraudRule {
  protected async check(context: FraudContext): Promise<FraudResult> {
    const activeLock = context.blockedUntil !== null &&
      Date.parse(context.blockedUntil) > context.now.getTime();
    if (context.isBlocked || activeLock) {
      return { allowed: false, reason: 'Account is blocked from making payments' };
    }
    return { allowed: true };
  }
}
