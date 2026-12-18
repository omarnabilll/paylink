import { ConflictException } from '@nestjs/common';
import { FundHoldService } from './fund-hold.service';
import type { WalletPersistencePort, WalletUnitOfWork } from './wallet.persistence';
import type { FundHold, LedgerEntry, WalletAccount } from './wallet.types';

describe('fund hold lifecycle', () => {
  function setup() {
    let wallet: WalletAccount = {
      walletId: 'wallet-1', accountId: 'customer-1',
      availableBalance: '100.00', heldBalance: '0.00', version: 0,
    };
    const holds = new Map<string, FundHold>();
    const entries: LedgerEntry[] = [];
    const unit = {
      lockWalletByAccountId: async () => ({ ...wallet }),
      lockWalletById: async () => ({ ...wallet }),
      findHoldByTransactionId: async (id: string) => holds.get(id) ?? null,
      lockHoldByTransactionId: async (id: string) => holds.get(id) ?? null,
      insertHold: async (hold: FundHold) => { holds.set(hold.transactionId, hold); },
      updateHold: async (hold: FundHold) => { holds.set(hold.transactionId, hold); },
      appendLedgerEntry: async (entry: LedgerEntry) => { entries.push(entry); },
      updateBalances: async (_id: string, version: number, availableBalance: string, heldBalance: string) => {
        wallet = { ...wallet, availableBalance, heldBalance, version: version + 1 };
      },
    } as unknown as WalletUnitOfWork;
    const persistence: WalletPersistencePort = {
      findWalletByAccountId: async () => ({ ...wallet }),
      transaction: async work => work(unit),
    };
    return { service: new FundHoldService(persistence), wallet: () => wallet, holds, entries };
  }
  it('releases a failed payment hold once', async () => {
    const { service, wallet, holds, entries } = setup();
    const id = await service.placeHold('customer-1', '75.00', 'payment-1');
    expect(wallet()).toMatchObject({ availableBalance: '25.00', heldBalance: '75.00' });
    await service.releaseHold(id, 'payment-1');
    await service.releaseHold(id, 'payment-1');
    expect(wallet()).toMatchObject({ availableBalance: '100.00', heldBalance: '0.00' });
    expect(holds.get('payment-1')?.status).toBe('RELEASED');
    expect(entries).toHaveLength(1);
  });
  it('captures a hold once and prevents later release', async () => {
    const { service, wallet, entries } = setup();
    const id = await service.placeHold('customer-1', '75.00', 'payment-1');
    await service.captureHold(id, 'payment-1');
    await service.captureHold(id, 'payment-1');
    await expect(service.releaseHold(id, 'payment-1')).rejects.toBeInstanceOf(ConflictException);
    expect(wallet()).toMatchObject({ availableBalance: '25.00', heldBalance: '0.00' });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entryType: 'PAYMENT_DEBIT', amount: '75.00' });
  });
  it('reuses an active hold for the same payment', async () => {
    const { service, wallet, holds } = setup();
    const id = await service.placeHold('customer-1', '75.00', 'payment-1');
    expect(await service.placeHold('customer-1', '75.00', 'payment-1')).toBe(id);
    expect(wallet().availableBalance).toBe('25.00');
    expect(holds.size).toBe(1);
  });
});
