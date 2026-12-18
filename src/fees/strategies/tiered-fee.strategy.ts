import { Injectable } from '@nestjs/common';
import { FeeRule } from '../fee-policy';
import { FeeStrategy } from '../fee-strategy.interface';
import { toMinorUnits } from '../money';

@Injectable()
export class TieredFeeStrategy implements FeeStrategy {
  readonly type = 'TIERED' as const;

  calculate(amountMinorUnits: bigint, rule: FeeRule): bigint {
    if (rule.type !== this.type || rule.tiers.length === 0) {
      throw new Error('Tiered fee rule is invalid');
    }

    const tiers = [...rule.tiers].sort((left, right) => {
      if (left.upToAmount === null) return 1;
      if (right.upToAmount === null) return -1;
      const leftLimit = toMinorUnits(left.upToAmount);
      const rightLimit = toMinorUnits(right.upToAmount);
      return leftLimit < rightLimit ? -1 : leftLimit > rightLimit ? 1 : 0;
    });
    const selectedTier = tiers.find(
      (tier) => tier.upToAmount === null || amountMinorUnits <= toMinorUnits(tier.upToAmount),
    );
    if (!selectedTier) throw new Error('Tiered fee rule has no matching tier');
    return toMinorUnits(selectedTier.feeAmount);
  }
}
