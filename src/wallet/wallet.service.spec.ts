import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FundHoldService } from './fund-hold.service';
import { LedgerService } from './ledger.service';
import { WalletService } from './wallet.service';
import type { WalletPersistencePort, WalletUnitOfWork } from './wallet.persistence';
import type { LedgerEntry, WalletAccount } from './wallet.types';

describe('wallet accounting', () => {
  function setup() {
    const wallets = new Map<string, WalletAccount>([
      ['customer', { walletId: 'w1', accountId: 'customer', availableBalance: '0.00', heldBalance: '0.00', version: 0 }],
      ['treasury', { walletId: 'w2', accountId: 'treasury', availableBalance: '0.00', heldBalance: '0.00', version: 0 }],
      ['agent', { walletId: 'w3', accountId: 'agent', availableBalance: '0.00', heldBalance: '0.00', version: 0 }],
    ]);
    const entries = new Map<string, LedgerEntry>();
    const unit = {
      lockWalletByAccountId: async (id: string) => wallets.get(id) ?? null,
      lockWalletById: async (id: string) => [...wallets.values()].find(w => w.walletId === id) ?? null,
      findLedgerEntryByIdempotencyKey: async (key: string) => entries.get(key) ?? null,
      appendLedgerEntry: async (entry: LedgerEntry) => { entries.set(entry.idempotencyKey, entry); },
      updateBalances: async (id: string, version: number, availableBalance: string, heldBalance: string) => {
        const wallet = [...wallets.values()].find(w => w.walletId === id)!;
        expect(wallet.version).toBe(version);
        Object.assign(wallet, { availableBalance, heldBalance, version: version + 1 });
      },
    } as unknown as WalletUnitOfWork;
    const persistence: WalletPersistencePort = {
      findWalletByAccountId: async id => wallets.get(id) ?? null,
      transaction: async work => work(unit),
    };
    return { service: new WalletService(persistence, 'w2', new LedgerService(), new FundHoldService(persistence)), wallets, entries };
  }
  it('credits a top-up once and exposes the balance', async () => {
    const { service, entries } = setup();
    await service.creditTopUp('customer', '100.25', 'card-1');
    await service.creditTopUp('customer', '100.25', 'card-1');
    expect(await service.getSummary('customer')).toMatchObject({ availableBalance: '100.25', heldBalance: '0.00' });
    expect(entries.size).toBe(1);
  });
  it('credits fee revenue and agent commission once each', async () => {
    const { service, entries } = setup();
    for (let i = 0; i < 2; i++) {
      await service.creditFeeRevenue('2.50', 'payment-1');
      await service.creditAgentCommission('agent', '1.00', 'payment-1');
    }
    expect((await service.getSummary('treasury')).availableBalance).toBe('2.50');
    expect((await service.getSummary('agent')).availableBalance).toBe('1.00');
    expect(entries.size).toBe(2);
  });
  it('rejects invalid top-ups and missing wallets', async () => {
    const { service } = setup();
    await expect(service.creditTopUp('customer', '0.00', 'card-1')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.getSummary('missing')).rejects.toBeInstanceOf(NotFoundException);
  });
});
