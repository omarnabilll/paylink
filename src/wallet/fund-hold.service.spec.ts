import { InsufficientFundsError } from '../common/insufficient-funds.error';
import { FundHoldService } from './fund-hold.service';
import { WalletConcurrencyError, WalletPersistencePort, WalletUnitOfWork } from './wallet.persistence';
import { FundHold, WalletAccount } from './wallet.types';

describe('fund holds', () => {
  it('allows only one of two payments when the wallet can cover one', async () => {
    let wallet: WalletAccount = {
      walletId: 'wallet-1', accountId: 'customer-1',
      availableBalance: '100.00', heldBalance: '0.00', version: 0,
    };
    const holds = new Map<string, FundHold>();
    let previous: Promise<unknown> = Promise.resolve();
    // Model the exclusive wallet lock supplied by the PostgreSQL adapter.
    const unit: WalletUnitOfWork = {
      lockWalletByAccountId: async id => id === wallet.accountId ? { ...wallet } : null,
      lockWalletById: async id => id === wallet.walletId ? { ...wallet } : null,
      findHoldByTransactionId: async id => holds.get(id) ?? null,
      lockHoldByTransactionId: async id => holds.get(id) ?? null,
      insertHold: async hold => { holds.set(hold.transactionId, hold); },
      updateHold: async hold => { holds.set(hold.transactionId, hold); },
      findLedgerEntryByIdempotencyKey: async () => null,
      appendLedgerEntry: async () => {},
      updateBalances: async (_id, version, availableBalance, heldBalance) => {
        if (wallet.version !== version) throw new WalletConcurrencyError();
        wallet = { ...wallet, availableBalance, heldBalance, version: version + 1 };
      },
    };
    const persistence: WalletPersistencePort = {
      findWalletByAccountId: async () => ({ ...wallet }),
      transaction: <T>(work: (u: WalletUnitOfWork) => Promise<T>): Promise<T> => {
        const result = previous.then(() => work(unit));
        previous = result.then(() => undefined, () => undefined);
        return result;
      },
    };
    const service = new FundHoldService(persistence);
    const results = await Promise.allSettled([
      service.placeHold('customer-1', '75.00', 'payment-1'),
      service.placeHold('customer-1', '75.00', 'payment-2'),
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(r => r.status === 'rejected');
    expect(rejected?.status === 'rejected' && rejected.reason).toBeInstanceOf(InsufficientFundsError);
    expect(wallet.availableBalance).toBe('25.00');
    expect(wallet.heldBalance).toBe('75.00');
    expect(holds.size).toBe(1);
  });
});
