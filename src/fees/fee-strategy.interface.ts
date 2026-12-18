import { FeeRule } from './fee-policy';

export type FeeStrategyType = FeeRule['type'];

export interface FeeStrategy {
  readonly type: FeeStrategyType;
  calculate(amountMinorUnits: bigint, rule: FeeRule): bigint;
}
