import { DynamicModule, Module, Provider } from '@nestjs/common';
import { AccountBlockedRule } from './account-blocked.rule';
import { DailyLimitRule } from './daily-limit.rule';
import { FraudRule } from './fraud-rule';
import { FraudService } from './fraud.service';
import { FRAUD_DATA, FRAUD_RULE_CHAIN } from './fraud.tokens';
import { PaymentAmountRule } from './payment-amount.rule';
import { VelocityRule } from './velocity.rule';

@Module({})
export class FraudModule {
  /** The data provider must bind FRAUD_DATA to a transactional persistence adapter. */
  static register(fraudDataProvider: Provider): DynamicModule {
    return {
      module: FraudModule,
      providers: [
        fraudDataProvider,
        AccountBlockedRule,
        PaymentAmountRule,
        DailyLimitRule,
        VelocityRule,
        {
          provide: FRAUD_RULE_CHAIN,
          useFactory: (
            accountBlocked: AccountBlockedRule,
            paymentAmount: PaymentAmountRule,
            dailyLimit: DailyLimitRule,
            velocity: VelocityRule,
          ): FraudRule => {
            accountBlocked
              .setNext(paymentAmount)
              .setNext(dailyLimit)
              .setNext(velocity);
            return accountBlocked;
          },
          inject: [AccountBlockedRule, PaymentAmountRule, DailyLimitRule, VelocityRule],
        },
        FraudService,
      ],
      exports: [FraudService],
    };
  }
}
