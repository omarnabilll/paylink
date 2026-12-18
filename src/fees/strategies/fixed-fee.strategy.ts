import { Injectable } from '@nestjs/common';
import { FeeRule } from '../fee-policy';
import { FeeStrategy } from '../fee-strategy.interface';
import { toMinorUnits } from '../money';

@Injectable()
export class FixedFeeStrategy implements FeeStrategy {
  readonly type = 'FIXED' as const;

  calculate(_amountMinorUnits: bigint, rule: FeeRule): bigint {
    if (rule.type !== this.type) throw new Error('Fixed fee rule type mismatch');
    return toMinorUnits(rule.fixedAmount);
  }
}
