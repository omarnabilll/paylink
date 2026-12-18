import { PostgresSettlementRepository } from './postgres.adapters';
import { PostgresDatabase } from './database.module';
import { DiscrepancyReport, SettlementFile } from '../reconciliation/reconciliation.types';

describe('PostgresSettlementRepository', () => {
  const file: Omit<SettlementFile, 'fileId'> = {
    billerCode: 'UTIL', settlementDate: '2026-12-01', checksum: 'checksum-1', records: [],
  };
  const report: DiscrepancyReport = {
    reportId: 'report-1', fileId: 'file-1', billerCode: 'UTIL', settlementDate: file.settlementDate,
    generatedAt: '2026-12-02T00:00:00.000Z', totalMatched: 1, totalMismatched: 1,
    discrepancies: [{ itemId: 'item-1', externalReference: 'ref-1', type: 'AMOUNT_MISMATCH', paylinkAmount: '100.00', billerAmount: '90.00' }],
  };
  let query: jest.Mock;
  let clientQuery: jest.Mock;
  let repository: PostgresSettlementRepository;
  beforeEach(() => {
    query = jest.fn();
    clientQuery = jest.fn();
    const db = { query, transaction: (work: (client: unknown) => Promise<unknown>) => work({ query: clientQuery }) };
    repository = new PostgresSettlementRepository(db as unknown as PostgresDatabase);
  });

  it('claims a new file and returns a completed report for a duplicate', async () => {
    clientQuery.mockResolvedValueOnce({ rows: [{ biller_id: 'biller-1' }] }).mockResolvedValueOnce({ rows: [{ file_id: 'new' }] });
    const claim = await repository.claimFile(file);
    expect(claim).toEqual({ fileId: expect.any(String), alreadyProcessed: false });
    expect(clientQuery.mock.calls[1][1].slice(1)).toEqual(['biller-1', file.settlementDate, file.checksum]);
    clientQuery.mockResolvedValueOnce({ rows: [{ biller_id: 'biller-1' }] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ file_id: 'file-1', processing_status: 'COMPLETED', report }] });
    await expect(repository.claimFile(file)).resolves.toEqual({ fileId: 'file-1', alreadyProcessed: true, report });
  });

  it('rejects an unknown biller and exposes a duplicate still processing', async () => {
    clientQuery.mockResolvedValueOnce({ rows: [] });
    await expect(repository.claimFile(file)).rejects.toThrow('Unknown biller UTIL');
    clientQuery.mockResolvedValueOnce({ rows: [{ biller_id: 'biller-1' }] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ file_id: 'file-1', processing_status: 'PROCESSING' }] });
    await expect(repository.claimFile(file)).resolves.toEqual({ fileId: 'file-1', alreadyProcessed: true, report: undefined });
  });

  it('maps payments for a reference and settlement date', async () => {
    const row = { transaction_id: 'tx-1', external_reference: 'ref-1', biller_code: 'UTIL', bill_amount: '100.00', status: 'COMPLETED' };
    const payment = { transactionId: 'tx-1', externalReference: 'ref-1', billerCode: 'UTIL', billAmount: '100.00', status: 'COMPLETED' };
    query.mockResolvedValue({ rows: [row] });
    await expect(repository.findPaymentByExternalReference('ref-1')).resolves.toEqual(payment);
    await expect(repository.findPaymentsForSettlementPeriod('UTIL', file.settlementDate)).resolves.toEqual([payment]);
    expect(query.mock.calls[1][1]).toEqual(['UTIL', file.settlementDate]);
    query.mockResolvedValue({ rows: [] });
    await expect(repository.findPaymentByExternalReference('missing')).resolves.toBeNull();
  });

  it('stores discrepancy details and records a failed file separately', async () => {
    clientQuery.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ transaction_id: 'tx-1' }] }).mockResolvedValueOnce({});
    await repository.completeFile('file-1', report);
    expect(clientQuery.mock.calls[2][1]).toEqual(['item-1', 'file-1', 'tx-1', 'ref-1', 'AMOUNT_MISMATCH', '100.00', '90.00', null]);
    await repository.failFile('file-2', 'Invalid file');
    expect(query.mock.calls[0][1]).toEqual(['file-2', 'Invalid file']);
  });
});
