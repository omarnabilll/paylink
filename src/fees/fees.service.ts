import {
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import * as feePolicy from './fee-policy';
import { FeeStrategy, FeeStrategyType } from './fee-strategy.interface';
import { applyPercentage, fromMinorUnits, toMinorUnits } from './money';
import { PromotionFeeDecorator } from './promotion-fee.decorator';

export const FEE_POLICY_REPOSITORY = Symbol('FEE_POLICY_REPOSITORY');
export const FEE_STRATEGIES = Symbol('FEE_STRATEGIES');

@Injectable()
export class FeesService {
  private readonly strategiesByType: ReadonlyMap<FeeStrategyType, FeeStrategy>;

  constructor(
    @Inject(FEE_POLICY_REPOSITORY)
    private readonly policies: feePolicy.FeePolicyRepositoryPort,
    @Inject(FEE_STRATEGIES) strategies: FeeStrategy[],
  ) {
    this.strategiesByType = new Map(
      strategies.map((strategy) => [strategy.type, strategy]),
    );
  }

  /** Implements the payment module's fee calculation port. Policy is read on every call. */
  async calculate(
    serviceId: string,
    billAmount: string,
    _customerId: string,
  ): Promise<string> {
    const policy = await this.policies.findServiceFeePolicy(serviceId);
    if (!policy || !policy.isActive)
      throw new NotFoundException('Active fee policy was not found');

    try {
      const amountMinorUnits = toMinorUnits(billAmount);
      if (amountMinorUnits <= 0n)
        throw new Error('Bill amount must be positive');
      const strategy = this.strategiesByType.get(policy.rule.type);
      if (!strategy) throw new Error(`No fee strategy for ${policy.rule.type}`);

      const promotionalStrategy = new PromotionFeeDecorator(
        strategy,
        this.isPromotionActive(
          policy.promotionStartsAt,
          policy.promotionEndsAt,
        ),
      );
      return fromMinorUnits(
        promotionalStrategy.calculate(amountMinorUnits, policy.rule),
      );
    } catch {
      throw new InternalServerErrorException('Fee policy is invalid');
    }
  }

  /** FR-17: agents receive 40% of the collected service fee. */
  calculateAgentCommission(feeAmount: string, commissionRate = '40'): string {
    try {
      return fromMinorUnits(
        applyPercentage(toMinorUnits(feeAmount), commissionRate),
      );
    } catch {
      throw new InternalServerErrorException(
        'Service fee cannot be used to calculate commission',
      );
    }
  }

  private isPromotionActive(
    startsAt: string | null,
    endsAt: string | null,
  ): boolean {
    if (startsAt === null && endsAt === null) return false;
    if (!startsAt || !endsAt)
      throw new Error('Promotion window must have both boundaries');

    const start = Date.parse(startsAt);
    const end = Date.parse(endsAt);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new Error('Promotion window is invalid');
    }
    const now = Date.now();
    return now >= start && now < end;
  }
}
