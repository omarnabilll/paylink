import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { LedgerService } from './ledger.service';
import * as walletPersistence from './wallet.persistence';
import { fromMinorUnits, toMinorUnits, WalletSummary } from './wallet.types';
import { FundHoldService } from './fund-hold.service';

@Injectable()
export class WalletService {
  constructor(
    @Inject(walletPersistence.WALLET_PERSISTENCE)
    private readonly persistence: walletPersistence.WalletPersistencePort,
    @Inject(walletPersistence.WALLET_TREASURY_WALLET_ID)
    private readonly treasuryWalletId: string,
    private readonly ledger: LedgerService,
    private readonly fundHolds: FundHoldService,
  ) {}

  async getSummary(accountId: string): Promise<WalletSummary> {
    const wallet = await this.persistence.findWalletByAccountId(accountId);
    if (!wallet) throw new NotFoundException('Wallet was not found');
    return {
      walletId: wallet.walletId,
      availableBalance: wallet.availableBalance,
      heldBalance: wallet.heldBalance,
      currency: 'EGP',
      version: wallet.version,
    };
  }

  /** Apply a confirmed top-up once; the provider should use a stable source reference. */
  async creditTopUp(
    accountId: string,
    amount: string,
    sourceReference: string,
  ): Promise<void> {
    const amountInMinorUnits = this.requirePositiveAmount(amount);
    if (!sourceReference.trim())
      throw new BadRequestException('sourceReference is required');

    await this.persistence.transaction(async (unitOfWork) => {
      const wallet = await unitOfWork.lockWalletByAccountId(accountId);
      if (!wallet) throw new NotFoundException('Wallet was not found');
      const applied = await this.ledger.append(unitOfWork, {
        walletId: wallet.walletId,
        idempotencyKey: `topup:${sourceReference}`,
        entryType: 'TOPUP',
        direction: 'CREDIT',
        amount: fromMinorUnits(amountInMinorUnits),
      });
      if (!applied) return;

      await unitOfWork.updateBalances(
        wallet.walletId,
        wallet.version,
        fromMinorUnits(
          toMinorUnits(wallet.availableBalance) + amountInMinorUnits,
        ),
        wallet.heldBalance,
      );
    });
  }

  placeHold(
    accountId: string,
    amount: string,
    transactionId: string,
  ): Promise<string> {
    return this.fundHolds.placeHold(accountId, amount, transactionId);
  }

  captureHold(holdId: string, transactionId: string): Promise<void> {
    return this.fundHolds.captureHold(holdId, transactionId);
  }

  releaseHold(holdId: string, transactionId: string): Promise<void> {
    return this.fundHolds.releaseHold(holdId, transactionId);
  }

  async creditFeeRevenue(amount: string, transactionId: string): Promise<void> {
    let amountInMinorUnits: bigint;
    try {
      amountInMinorUnits = toMinorUnits(amount);
    } catch {
      throw new BadRequestException('Amount must be a valid EGP decimal');
    }
    if (amountInMinorUnits === 0n) return;
    await this.persistence.transaction(async (unitOfWork) => {
      const wallet = await unitOfWork.lockWalletById(this.treasuryWalletId);
      if (!wallet) throw new NotFoundException('Treasury wallet was not found');
      const applied = await this.ledger.append(unitOfWork, {
        walletId: wallet.walletId,
        transactionId,
        idempotencyKey: `fee-credit:${transactionId}`,
        entryType: 'FEE_CREDIT',
        direction: 'CREDIT',
        amount: fromMinorUnits(amountInMinorUnits),
      });
      if (!applied) return;

      await unitOfWork.updateBalances(
        wallet.walletId,
        wallet.version,
        fromMinorUnits(
          toMinorUnits(wallet.availableBalance) + amountInMinorUnits,
        ),
        wallet.heldBalance,
      );
    });
  }

  async creditAgentCommission(
    agentAccountId: string,
    amount: string,
    transactionId: string,
  ): Promise<void> {
    const amountInMinorUnits = this.requirePositiveAmount(amount);
    await this.persistence.transaction(async (unitOfWork) => {
      const wallet = await unitOfWork.lockWalletByAccountId(agentAccountId);
      if (!wallet) throw new NotFoundException('Agent wallet was not found');
      const applied = await this.ledger.append(unitOfWork, {
        walletId: wallet.walletId,
        transactionId,
        idempotencyKey: `agent-commission:${transactionId}`,
        entryType: 'COMMISSION',
        direction: 'CREDIT',
        amount: fromMinorUnits(amountInMinorUnits),
      });
      if (!applied) return;

      await unitOfWork.updateBalances(
        wallet.walletId,
        wallet.version,
        fromMinorUnits(
          toMinorUnits(wallet.availableBalance) + amountInMinorUnits,
        ),
        wallet.heldBalance,
      );
    });
  }

  private requirePositiveAmount(amount: string): bigint {
    let minorUnits: bigint;
    try {
      minorUnits = toMinorUnits(amount);
    } catch {
      throw new BadRequestException('Amount must be a valid EGP decimal');
    }
    if (minorUnits <= 0n)
      throw new BadRequestException('Amount must be greater than zero');
    return minorUnits;
  }
}
