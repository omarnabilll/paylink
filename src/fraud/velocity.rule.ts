import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as fraudTypes from './fraud.types';
import { FRAUD_DATA } from './fraud.tokens';
import { FraudRule } from './fraud-rule';

@Injectable()
export class VelocityRule extends FraudRule {
  private static readonly WINDOW_MILLISECONDS = 60_000;
  private static readonly MAXIMUM_ALLOWED_ATTEMPTS = 5;
  private static readonly LOCKOUT_MILLISECONDS = 10 * 60_000;

  constructor(
    @Inject(FRAUD_DATA) private readonly fraudData: fraudTypes.FraudDataPort,
  ) {
    super();
  }

  protected async check(
    context: fraudTypes.FraudContext,
  ): Promise<fraudTypes.FraudResult> {
    let attempt;
    try {
      attempt = await this.fraudData.registerVelocityAttempt({
        accountId: context.accountId,
        paymentId: context.paymentId,
        at: context.now,
        windowMilliseconds: VelocityRule.WINDOW_MILLISECONDS,
        maximumAllowedAttempts: VelocityRule.MAXIMUM_ALLOWED_ATTEMPTS,
        lockoutMilliseconds: VelocityRule.LOCKOUT_MILLISECONDS,
      });
    } catch {
      throw new ServiceUnavailableException(
        'Payment velocity check is unavailable',
      );
    }

    if (attempt.attemptsInWindow > VelocityRule.MAXIMUM_ALLOWED_ATTEMPTS) {
      return {
        allowed: false,
        reason:
          'More than 5 payment attempts within 60 seconds; account blocked for 10 minutes',
      };
    }
    if (
      attempt.blockedUntil &&
      Date.parse(attempt.blockedUntil) > context.now.getTime()
    ) {
      return {
        allowed: false,
        reason: 'Account is blocked from making payments',
      };
    }
    return { allowed: true };
  }
}
