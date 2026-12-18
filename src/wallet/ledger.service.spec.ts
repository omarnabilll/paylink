import { BadRequestException, ConflictException } from '@nestjs/common';
import { LedgerService } from './ledger.service';
import type { WalletUnitOfWork } from './wallet.persistence';
import type { LedgerEntry } from './wallet.types';

describe('ledger entries', () => {
  const input = {
    walletId: 'wallet-1', idempotencyKey: 'topup:ref-1',
    entryType: 'TOPUP' as const, direction: 'CREDIT' as const, amount: '10.50',
  };
  function setup() {
    const entries = new Map<string, LedgerEntry>();
    const unit = {
      findLedgerEntryByIdempotencyKey: jest.fn(async (key: string) => entries.get(key) ?? null),
      appendLedgerEntry: jest.fn(async (entry: LedgerEntry) => { entries.set(entry.idempotencyKey, entry); }),
    } as unknown as WalletUnitOfWork;
    return { entries, unit, service: new LedgerService() };
  }
  it('appends an exact credit once for a repeated reference', async () => {
    const { entries, unit, service } = setup();
    expect(await service.append(unit, input)).toBe(true);
    expect(await service.append(unit, input)).toBe(false);
    expect(entries.size).toBe(1);
    expect(entries.get(input.idempotencyKey)).toMatchObject(input);
  });
  it('rejects reuse of a reference with a different amount', async () => {
    const { unit, service } = setup();
    await service.append(unit, input);
    await expect(service.append(unit, { ...input, amount: '11.00' })).rejects.toBeInstanceOf(ConflictException);
  });
  it.each(['0.00', '-1.00', '1.001'])('rejects invalid amount %s', async amount => {
    const { unit, service } = setup();
    await expect(service.append(unit, { ...input, amount })).rejects.toBeInstanceOf(BadRequestException);
    expect(unit.appendLedgerEntry).not.toHaveBeenCalled();
  });
});
