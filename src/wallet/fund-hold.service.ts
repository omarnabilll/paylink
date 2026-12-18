import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { InsufficientFundsError } from '../common/insufficient-funds.error';
import * as walletPersistence from './wallet.persistence';
import { FundHold, fromMinorUnits, toMinorUnits } from './wallet.types';

@Injectable()
export class FundHoldService {
  constructor(
    @Inject(walletPersistence.WALLET_PERSISTENCE)
    private readonly persistence: walletPersistence.WalletPersistencePort,
  ) {}

  async placeHold(
    accountId: string,
    amount: string,
    transactionId: string,
  ): Promise<string> {
    const amountInMinorUnits = toMinorUnits(amount);
    if (amountInMinorUnits <= 0n)
      throw new ConflictException('Hold amount must be positive');

    return this.persistence.transaction(async (unitOfWork) => {
      const wallet = await unitOfWork.lockWalletByAccountId(accountId);
      if (!wallet) throw new NotFoundException('Wallet was not found');
      const existing = await unitOfWork.findHoldByTransactionId(transactionId);

      if (existing) {
        if (
          existing.walletId !== wallet.walletId ||
          toMinorUnits(existing.amount) !== amountInMinorUnits
        ) {
          throw new ConflictException(
            'Transaction already has a different fund hold',
          );
        }
        if (existing.status !== 'ACTIVE') {
          throw new ConflictException(
            `Fund hold is already ${existing.status.toLowerCase()}`,
          );
        }
        return existing.holdId;
      }

      const available = toMinorUnits(wallet.availableBalance);
      if (available < amountInMinorUnits) throw new InsufficientFundsError();

      const hold: FundHold = {
        holdId: randomUUID(),
        walletId: wallet.walletId,
        transactionId,
        amount: fromMinorUnits(amountInMinorUnits),
        status: 'ACTIVE',
        createdAt: new Date().toISOString(),
      };
      await unitOfWork.insertHold(hold);
      await unitOfWork.updateBalances(
        wallet.walletId,
        wallet.version,
        fromMinorUnits(available - amountInMinorUnits),
        fromMinorUnits(toMinorUnits(wallet.heldBalance) + amountInMinorUnits),
      );
      return hold.holdId;
    });
  }

  async captureHold(holdId: string, transactionId: string): Promise<void> {
    await this.changeActiveHold(holdId, transactionId, 'CAPTURED');
  }

  async releaseHold(holdId: string, transactionId: string): Promise<void> {
    await this.changeActiveHold(holdId, transactionId, 'RELEASED');
  }

  private async changeActiveHold(
    holdId: string,
    transactionId: string,
    targetStatus: 'CAPTURED' | 'RELEASED',
  ): Promise<void> {
    await this.persistence.transaction(async (unitOfWork) => {
      const observedHold =
        await unitOfWork.findHoldByTransactionId(transactionId);
      if (!observedHold || observedHold.holdId !== holdId)
        throw new NotFoundException('Fund hold was not found');
      // Always lock wallet first, then hold, matching placeHold's lock order.
      const wallet = await unitOfWork.lockWalletById(observedHold.walletId);
      if (!wallet) throw new NotFoundException('Wallet was not found');
      const hold = await unitOfWork.lockHoldByTransactionId(transactionId);
      if (!hold || hold.holdId !== holdId)
        throw new NotFoundException('Fund hold was not found');
      if (hold.status === targetStatus) return;
      if (hold.status !== 'ACTIVE') {
        throw new ConflictException(
          `Cannot ${targetStatus.toLowerCase()} a ${hold.status.toLowerCase()} hold`,
        );
      }
      const held = toMinorUnits(wallet.heldBalance);
      const amount = toMinorUnits(hold.amount);
      if (held < amount)
        throw new ConflictException('Wallet held balance is inconsistent');

      await unitOfWork.appendLedgerEntry({
        entryId: randomUUID(),
        walletId: wallet.walletId,
        transactionId,
        idempotencyKey:
          targetStatus === 'CAPTURED'
            ? `payment-debit:${transactionId}`
            : `payment-refund:${transactionId}`,
        entryType: targetStatus === 'CAPTURED' ? 'PAYMENT_DEBIT' : 'REFUND',
        direction: targetStatus === 'CAPTURED' ? 'DEBIT' : 'CREDIT',
        amount: hold.amount,
        createdAt: new Date().toISOString(),
      });

      hold.status = targetStatus;
      await unitOfWork.updateHold(hold);
      await unitOfWork.updateBalances(
        wallet.walletId,
        wallet.version,
        targetStatus === 'RELEASED'
          ? fromMinorUnits(toMinorUnits(wallet.availableBalance) + amount)
          : wallet.availableBalance,
        fromMinorUnits(held - amount),
      );
    });
  }
}
