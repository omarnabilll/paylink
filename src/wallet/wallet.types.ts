export type WalletId = string;
export type AccountId = string;

export interface WalletAccount {
  walletId: WalletId;
  accountId: AccountId;
  /** Cached projection; the append-only ledger remains the source of truth. */
  availableBalance: string;
  /** Cached sum of ACTIVE holds. */
  heldBalance: string;
  version: number;
}

export type FundHoldStatus = 'ACTIVE' | 'CAPTURED' | 'RELEASED';

export interface FundHold {
  holdId: string;
  walletId: WalletId;
  transactionId: string;
  amount: string;
  status: FundHoldStatus;
  createdAt: string;
}

export type LedgerEntryType =
  | 'TOPUP'
  | 'PAYMENT_DEBIT'
  | 'FEE_CREDIT'
  | 'COMMISSION'
  | 'REFUND';

export type LedgerDirection = 'DEBIT' | 'CREDIT';

export interface LedgerEntry {
  entryId: string;
  walletId: WalletId;
  transactionId?: string;
  idempotencyKey: string;
  entryType: LedgerEntryType;
  direction: LedgerDirection;
  amount: string;
  createdAt: string;
}

export interface WalletSummary {
  walletId: WalletId;
  availableBalance: string;
  heldBalance: string;
  currency: 'EGP';
  version: number;
}

export function toMinorUnits(amount: string): bigint {
  if (typeof amount !== 'string' || !/^\d+(\.\d{1,2})?$/.test(amount)) {
    throw new Error('Amount must be a non-negative decimal with at most two places');
  }

  const [whole, fraction = ''] = amount.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function fromMinorUnits(amount: bigint): string {
  if (amount < 0n) throw new Error('Money amount cannot be negative');
  return `${amount / 100n}.${(amount % 100n).toString().padStart(2, '0')}`;
}
