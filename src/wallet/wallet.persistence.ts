import { LedgerEntry, WalletAccount, WalletId, FundHold } from './wallet.types';

export const WALLET_PERSISTENCE = Symbol('WALLET_PERSISTENCE');
export const WALLET_TREASURY_WALLET_ID = Symbol('WALLET_TREASURY_WALLET_ID');

/** All operations in a callback must commit or roll back together. */
export interface WalletUnitOfWork {
  lockWalletByAccountId(accountId: string): Promise<WalletAccount | null>;
  lockWalletById(walletId: WalletId): Promise<WalletAccount | null>;
  findHoldByTransactionId(transactionId: string): Promise<FundHold | null>;
  lockHoldByTransactionId(transactionId: string): Promise<FundHold | null>;
  insertHold(hold: FundHold): Promise<void>;
  updateHold(hold: FundHold): Promise<void>;
  findLedgerEntryByIdempotencyKey(key: string): Promise<LedgerEntry | null>;
  appendLedgerEntry(entry: LedgerEntry): Promise<void>;
  /** Must update balances only when version matches, then increment version. */
  updateBalances(
    walletId: WalletId,
    expectedVersion: number,
    availableBalance: string,
    heldBalance: string,
  ): Promise<void>;
}

export interface WalletPersistencePort {
  transaction<T>(work: (unitOfWork: WalletUnitOfWork) => Promise<T>): Promise<T>;
  findWalletByAccountId(accountId: string): Promise<WalletAccount | null>;
}

export class WalletConcurrencyError extends Error {
  constructor(message = 'Wallet changed concurrently; retry the operation') {
    super(message);
    this.name = 'WalletConcurrencyError';
  }
}
