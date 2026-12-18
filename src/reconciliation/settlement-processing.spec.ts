import { PaymentState } from '../payments/payment-state';
import { CsvSettlementParser } from './parsers/csv-settlement.parser';
import { ReconciliationService } from './reconciliation.service';
import { SettlementParserRegistry } from './settlement-parser.registry';
import type { DiscrepancyReport, PaymentForReconciliation, SettlementFileInput, SettlementFileClaim } from './reconciliation.types';

describe('settlement processing lifecycle', () => {
  const input: SettlementFileInput = {
    billerCode: 'WATER', settlementDate: '2026-12-01', format: 'CSV',
    content: 'external_reference,amount,status,settled_at\nref-1,100.00,PAID,2026-12-01T12:00:00Z',
  };
  const payment: PaymentForReconciliation = {
    transactionId: 'tx-1', externalReference: 'ref-1', billerCode: 'WATER', billAmount: '100.00', status: PaymentState.Completed,
  };
  function setup() {
    const repository = {
      claimFile: jest.fn<Promise<SettlementFileClaim>, []>().mockResolvedValue({ fileId: 'file-1', alreadyProcessed: false }),
      findPaymentByExternalReference: jest.fn<Promise<PaymentForReconciliation | null>, []>().mockResolvedValue(payment),
      findPaymentsForSettlementPeriod: jest.fn<Promise<PaymentForReconciliation[]>, []>().mockResolvedValue([payment]),
      completeFile: jest.fn(async () => {}), failFile: jest.fn(async () => {}),
    };
    const payments = { handleCallback: jest.fn(async () => {}) };
    return { repository, payments, service: new ReconciliationService(repository, new SettlementParserRegistry([new CsvSettlementParser()]), payments) };
  }

  it('returns the saved report for a completed duplicate', async () => {
    const { service, repository } = setup();
    const report: DiscrepancyReport = { reportId: 'r1', fileId: 'file-1', billerCode: 'WATER', settlementDate: input.settlementDate,
      generatedAt: '2026-12-02T00:00:00Z', totalMatched: 1, totalMismatched: 0, discrepancies: [] };
    repository.claimFile.mockResolvedValue({ fileId: 'file-1', alreadyProcessed: true, report });
    await expect(service.run(input)).resolves.toBe(report);
    expect(repository.completeFile).not.toHaveBeenCalled();
  });

  it('defers a duplicate that is still processing', async () => {
    const { service, repository } = setup();
    repository.claimFile.mockResolvedValue({ fileId: 'file-1', alreadyProcessed: true });
    await expect(service.run(input)).rejects.toThrow('already being processed');
    expect(repository.failFile).not.toHaveBeenCalled();
  });

  it('marks the file failed when resolving a pending payment fails', async () => {
    const { service, repository, payments } = setup();
    repository.findPaymentByExternalReference.mockResolvedValue({ ...payment, status: PaymentState.Unknown });
    payments.handleCallback.mockRejectedValue(new Error('Unavailable'));
    await expect(service.run(input)).rejects.toThrow('Could not resolve payment ref-1');
    expect(repository.failFile).toHaveBeenCalledWith('file-1', expect.stringContaining('ref-1'));
    expect(repository.completeFile).not.toHaveBeenCalled();
  });

  it('resolves a missing pending payment as refused', async () => {
    const { service, repository, payments } = setup();
    repository.findPaymentsForSettlementPeriod.mockResolvedValue([payment, { ...payment, externalReference: 'ref-2', status: PaymentState.SentToBiller }]);
    const report = await service.run(input);
    expect(report.totalMatched).toBe(1);
    expect(report.discrepancies).toMatchObject([{ externalReference: 'ref-2', type: 'MISSING_IN_BILLER' }]);
    expect(payments.handleCallback).toHaveBeenCalledWith('ref-2', { outcome: 'REFUSED', reason: 'Biller settlement confirmed non-payment' });
  });

  it('rejects invalid dates before claiming a file', async () => {
    const { service, repository } = setup();
    await expect(service.run({ ...input, settlementDate: '2026-02-30' })).rejects.toThrow('Settlement date is invalid');
    await expect(service.run({ ...input, settlementDate: '01/12/2026' })).rejects.toThrow('YYYY-MM-DD');
    expect(repository.claimFile).not.toHaveBeenCalled();
  });
});
