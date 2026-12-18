import { DynamicModule, Module, Provider } from '@nestjs/common';
import { FixedFeeStrategy } from './strategies/fixed-fee.strategy';
import { PercentageFeeStrategy } from './strategies/percentage-fee.strategy';
import { TieredFeeStrategy } from './strategies/tiered-fee.strategy';
import { FeeStrategy } from './fee-strategy.interface';
import { FEE_STRATEGIES, FeesService } from './fees.service';

@Module({})
export class FeesModule {
  /** The provider must bind FEE_POLICY_REPOSITORY to the live policy store. */
  static register(policyRepositoryProvider: Provider): DynamicModule {
    const strategies = [FixedFeeStrategy, PercentageFeeStrategy, TieredFeeStrategy];
    return {
      module: FeesModule,
      providers: [
        policyRepositoryProvider,
        ...strategies,
        {
          provide: FEE_STRATEGIES,
          useFactory: (...registeredStrategies: FeeStrategy[]) => registeredStrategies,
          inject: strategies,
        },
        FeesService,
      ],
      exports: [FeesService],
    };
  }
}
