export interface FixedFeePolicy {
  type: 'FIXED';
  fixedAmount: string;
}

export interface PercentageFeePolicy {
  type: 'PERCENTAGE';
  ratePercent: string;
  minimumFeeAmount: string;
}

export interface TieredFeePolicy {
  type: 'TIERED';
  tiers: Array<{
    /** Inclusive upper bound; null means no upper bound. */
    upToAmount: string | null;
    feeAmount: string;
  }>;
}

export type FeeRule = FixedFeePolicy | PercentageFeePolicy | TieredFeePolicy;

export interface ServiceFeePolicy {
  serviceId: string;
  billerCode: string;
  rule: FeeRule;
  promotionStartsAt: string | null;
  promotionEndsAt: string | null;
  isActive: boolean;
}

export interface FeePolicyRepositoryPort {
  findServiceFeePolicy(serviceId: string): Promise<ServiceFeePolicy | null>;
}
