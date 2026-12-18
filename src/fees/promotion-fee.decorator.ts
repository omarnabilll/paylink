import { FeeRule } from './fee-policy';
import { FeeStrategy } from './fee-strategy.interface';

/** An active biller promotion waives the fee, as required by FR-16. */
export class PromotionFeeDecorator implements FeeStrategy {
  constructor(
    private readonly wrapped: FeeStrategy,
    private readonly promotionActive: boolean,
  ) {}

  get type(): FeeStrategy['type'] {
    return this.wrapped.type;
  }

  calculate(amountMinorUnits: bigint, rule: FeeRule): bigint {
    return this.promotionActive ? 0n : this.wrapped.calculate(amountMinorUnits, rule);
  }
}
