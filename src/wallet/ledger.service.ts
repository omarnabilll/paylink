import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { WalletUnitOfWork } from './wallet.persistence';
import {
  fromMinorUnits,
  LedgerDirection,
  LedgerEntry,
  LedgerEntryType,
  toMinorUnits,
} from './wallet.types';

@Injectable()
export class LedgerService {
  /**
   * Appends an immutable ledger entry inside the caller's transaction.
   * Returns false when the same idempotency key was already recorded.
   */
  async append(
    unitOfWork: WalletUnitOfWork,
    input: {
      walletId: string;
      transactionId?: string;
      idempotencyKey: string;
      entryType: LedgerEntryType;
      direction: LedgerDirection;
      amount: string;
    },
  ): Promise<boolean> {
    let normalizedAmount: string;
    try {
      const minorUnits = toMinorUnits(input.amount);
      if (minorUnits <= 0n) throw new Error('Amount must be positive');
      normalizedAmount = fromMinorUnits(minorUnits);
    } catch {
      throw new BadRequestException('Ledger amount must be a positive EGP decimal');
    }

    const existing = await unitOfWork.findLedgerEntryByIdempotencyKey(
      input.idempotencyKey,
    );
    if (existing) {
      if (
        existing.walletId !== input.walletId ||
        toMinorUnits(existing.amount) !== toMinorUnits(normalizedAmount) ||
        existing.direction !== input.direction ||
        existing.entryType !== input.entryType
      ) {
        throw new ConflictException('Ledger idempotency key was reused with different data');
      }
      return false;
    }

    const entry: LedgerEntry = {
      entryId: randomUUID(),
      walletId: input.walletId,
      transactionId: input.transactionId,
      idempotencyKey: input.idempotencyKey,
      entryType: input.entryType,
      direction: input.direction,
      amount: normalizedAmount,
      createdAt: new Date().toISOString(),
    };
    await unitOfWork.appendLedgerEntry(entry);
    return true;
  }
}
