import { DynamicModule, Module, Provider } from '@nestjs/common';
import { FundHoldService } from './fund-hold.service';
import { LedgerService } from './ledger.service';
import {
  WALLET_PERSISTENCE,
  WALLET_TREASURY_WALLET_ID,
} from './wallet.persistence';
import { WalletService } from './wallet.service';

@Module({})
export class WalletModule {
  /**
   * The database adapter must bind WALLET_PERSISTENCE to an implementation
   * that uses one DB transaction, row locks, unique idempotency keys, and
   * version-checked balance updates.
   */
  static register(
    persistenceProviders: Provider[],
    treasuryWalletId: string,
  ): DynamicModule {
    return {
      module: WalletModule,
      providers: [
        ...persistenceProviders,
        { provide: WALLET_TREASURY_WALLET_ID, useValue: treasuryWalletId },
        LedgerService,
        FundHoldService,
        WalletService,
      ],
      exports: [WalletService, LedgerService, FundHoldService, WALLET_PERSISTENCE],
    };
  }
}
