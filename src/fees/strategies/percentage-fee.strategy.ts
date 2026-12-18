import { Injectable } from '@nestjs/common';
import { FeeRule } from '../fee-policy';
import { FeeStrategy } from '../fee-strategy.interface';
import { applyPercentage, toMinorUnits } from '../money';

@Injectable()
export class PercentageFeeStrategy implements FeeStrategy {
  readonly type = 'PERCENTAGE' as const;

  calculate(amountMinorUnits: bigint, rule: FeeRule): bigint {
    if (rule.type !== this.type) throw new Error('Percentage fee rule type mismatch');
    const calculated = applyPercentage(amountMinorUnits, rule.ratePercent);
    return calculated > toMinorUnits(rule.minimumFeeAmount)
      ? calculated
      : toMinorUnits(rule.minimumFeeAmount);
  }
}
