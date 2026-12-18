import { PostgresBillerCatalog, PostgresFeePolicyRepository, PostgresWalletPersistence, PostgresAuditLogger } from './postgres.adapters';
import type { PostgresDatabase } from './database.module';
import { WalletConcurrencyError } from '../wallet/wallet.persistence';

describe('PostgreSQL business mappings', () => {
  function setup() {
    const query = jest.fn(async (): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> => ({ rows: [], rowCount: 0 }));
    const db = { query, transaction: async (work: (client: { query: typeof query }) => Promise<unknown>) => work({ query }) };
    return { query, db: db as unknown as PostgresDatabase };
  }
  it('maps active billers and service input definitions', async () => {
    const { db, query } = setup();
    const catalog = new PostgresBillerCatalog(db);
    query.mockResolvedValueOnce({ rows: [{ code: 'WATER', name: 'Water', is_active: true }], rowCount: 1 });
    expect(await catalog.listActiveBillers()).toEqual([{ code: 'WATER', name: 'Water', isActive: true }]);
    query.mockResolvedValueOnce({ rows: [{ service_id: 's1', service_code: 'W1', biller_code: 'WATER',
      name: 'Water', min_amount: '5.00', max_amount: '10000.00', is_active: true,
      biller_is_active: false, required_inputs: [{ key: 'meter', isRequired: true }] }], rowCount: 1 });
    expect(await catalog.findService('s1')).toMatchObject({ serviceId: 's1', isActive: false,
      minAmount: '5.00', requiredInputs: [{ key: 'meter', isRequired: true }] });
    expect(await catalog.findService('missing')).toBeNull();
  });
  it.each([
    ['FIXED', { fixedAmount: '2.50' }, { type: 'FIXED', fixedAmount: '2.50' }],
    ['PERCENTAGE', { ratePercent: '1.5', minimumFeeAmount: '1.00' }, { type: 'PERCENTAGE', ratePercent: '1.5', minimumFeeAmount: '1.00' }],
    ['TIERED', { tiers: [{ upToAmount: null, feeAmount: '4.00' }] }, { type: 'TIERED', tiers: [{ upToAmount: null, feeAmount: '4.00' }] }],
  ])('maps %s fee policies', async (feeType, config, expected) => {
    const { db, query } = setup();
    query.mockResolvedValueOnce({ rows: [{ service_id: 's1', fee_type: feeType, fee_config: config,
      is_active: true, biller_is_active: true, code: 'WATER', promo_start: null, promo_end: null }], rowCount: 1 });
    const repository = new PostgresFeePolicyRepository(db);
    expect(await repository.findServiceFeePolicy('s1')).toMatchObject({ rule: expected, isActive: true });
    expect(await repository.findServiceFeePolicy('missing')).toBeNull();
  });
  it('maps wallet balances and rejects a stale balance update', async () => {
    const { db, query } = setup();
    const persistence = new PostgresWalletPersistence(db);
    query.mockResolvedValueOnce({ rows: [{ wallet_id: 'w1', account_id: 'a1', available_balance: '20.50', held_balance: '5.00', version: '3' }], rowCount: 1 });
    expect(await persistence.findWalletByAccountId('a1')).toMatchObject({ availableBalance: '20.50', version: 3 });
    await expect(persistence.transaction(unit => unit.updateBalances('w1', 3, '10.50', '15.00')))
      .rejects.toBeInstanceOf(WalletConcurrencyError);
  });
  it('records audit details', async () => {
    const { db, query } = setup();
    await new PostgresAuditLogger(db).record({ actorId: 'a1', actionType: 'BILLER_UPDATED', entityId: 'b1', changeDetails: { isActive: false } });
    expect(query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO audit_logs'),
      ['a1', 'BILLER_UPDATED', 'b1', '{"isActive":false}']);
  });
});
