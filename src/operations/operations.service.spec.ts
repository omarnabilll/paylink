import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { OperationsService } from './operations.service';
import type { PostgresDatabase } from '../database/database.module';
import type { WalletService } from '../wallet/wallet.service';

describe('account and catalog operations', () => {
  const id = '00000000-0000-0000-0000-000000000001';
  function setup() {
    const query = jest.fn(async (): Promise<{ rows: unknown[]; rowCount: number }> => ({ rows: [{ id }], rowCount: 1 }));
    const db = { query, transaction: jest.fn(async (work: (c: { query: typeof query }) => Promise<unknown>) => work({ query })) };
    const wallets = {
      getSummary: jest.fn(async () => ({ availableBalance: '100.00' })),
      creditTopUp: jest.fn(async () => {}),
    };
    return { query, wallets, service: new OperationsService(db as unknown as PostgresDatabase, wallets as unknown as WalletService) };
  }
  it('registers a basic account and its empty wallet in one transaction', async () => {
    const { service, query } = setup();
    expect(await service.register('01234567890')).toMatchObject({
      verificationLevel: 'BASIC', availableBalance: '0.00', heldBalance: '0.00',
    });
    expect(query).toHaveBeenCalledTimes(3);
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(service.register('01234567890')).rejects.toBeInstanceOf(ConflictException);
  });
  it('finds a customer account and wallet using the phone number', async () => {
    const { service, wallets, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ account_id: id, phone_number: '01234567890', role: 'CUSTOMER', verification_level: 'BASIC', status: 'ACTIVE' }], rowCount: 1 });
    wallets.getSummary.mockResolvedValueOnce({ walletId: 'wallet-1', availableBalance: '25.00', heldBalance: '0.00', currency: 'EGP', version: 1 });
    expect(await service.accountByPhone('01234567890')).toMatchObject({
      accountId: id, phoneNumber: '01234567890', role: 'CUSTOMER',
      wallet: { availableBalance: '25.00', currency: 'EGP' },
    });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('WHERE phone_number=$1'), ['01234567890']);
    await expect(service.accountByPhone('')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('reads account, wallet and ordered ledger history', async () => {
    const { service, wallets, query } = setup();
    expect(await service.account(id)).toEqual({ id });
    expect(await service.wallet(id)).toEqual({ availableBalance: '100.00' });
    expect(await service.history(id)).toEqual([{ id }]);
    expect(wallets.getSummary).toHaveBeenCalledWith(id);
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('records a top-up through the wallet service', async () => {
    const { service, wallets } = setup();
    await service.topup(id, '20.50', 'card-1');
    expect(wallets.creditTopUp).toHaveBeenCalledWith(id, '20.50', 'card-1');
    await expect(service.topup(id, '1.001', 'card-1')).rejects.toBeInstanceOf(BadRequestException);
  });
  it('creates and updates catalog records with an audit entry', async () => {
    const { service, query } = setup();
    await service.createBiller({ actorId: id, code: 'water', name: 'Water' });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO audit_logs'), expect.any(Array));
    await service.updateBiller(id, { actorId: id, isActive: false });
    const input = { actorId: id, serviceCode: 'WATER', name: 'Water', minAmount: '5.00',
      maxAmount: '10000.00', feeType: 'FIXED', feeConfig: { fixedAmount: '2.50' }, requiredInputs: [] };
    await service.createService(id, input);
    await service.updateService(id, { actorId: id, isActive: false });
    expect(await service.service(id)).toEqual({ id });
  });
  it('returns payment history and reconciliation reports', async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ transaction_id: id }], rowCount: 1 });
    expect(await service.paymentHistory('ref-1')).toEqual({
      payment: { transaction_id: id }, audit: [{ id }], ledger: [{ id }],
    });
    expect(await service.report(id)).toEqual({ id });
  });
  it('blocks and unblocks a customer with an audit entry', async () => {
    const { service, query } = setup();
    await service.setBlocked(id, true, id);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE accounts'), [id, 'BLOCKED']);
    await service.setBlocked(id, false, id);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE accounts'), [id, 'ACTIVE']);
  });
  it('rejects invalid inputs and reports missing records', async () => {
    const { service, query } = setup();
    await expect(service.account('invalid')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.register('')).rejects.toBeInstanceOf(BadRequestException);
    query.mockResolvedValue({ rows: [], rowCount: 0 });
    await expect(service.account(id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.service(id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.report(id)).rejects.toBeInstanceOf(NotFoundException);
  });
});
