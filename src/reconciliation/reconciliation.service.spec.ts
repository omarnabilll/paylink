import { PaymentState } from '../payments/payment-state';
import { CsvSettlementParser } from './parsers/csv-settlement.parser';
import { ReconciliationService } from './reconciliation.service';
import { PaymentForReconciliation } from './reconciliation.types';
import { SettlementParserRegistry } from './settlement-parser.registry';

describe('settlement reconciliation', () => {
  it('flags a payment marked failed locally but paid by the biller', async () => {
    const payment: PaymentForReconciliation = {
      transactionId: 'transaction-1',
      externalReference: 'ref-1',
      billerCode: 'ELECTROCO',
      billAmount: '350.00',
      status: PaymentState.Failed,
    };
    const repository = {
      claimFile: jest.fn(async () => ({ fileId: 'file-1', alreadyProcessed: false })),
      findPaymentByExternalReference: jest.fn(async () => payment),
      findPaymentsForSettlementPeriod: jest.fn(async () => [payment]),
      completeFile: jest.fn(async () => {}),
      failFile: jest.fn(async () => {}),
    };
    const payments = { handleCallback: jest.fn(async () => {}) };
    const service = new ReconciliationService(
      repository, new SettlementParserRegistry([new CsvSettlementParser()]), payments,
    );

    const report = await service.run({
      billerCode: 'ELECTROCO',
      settlementDate: '2026-12-17',
      format: 'CSV',
      content: 'external_reference,amount,status,settled_at\nref-1,350.00,PAID,2026-12-17T12:00:00Z',
    });

    expect(report.totalMatched).toBe(0);
    expect(report.totalMismatched).toBe(1);
    expect(report.discrepancies).toEqual([
      expect.objectContaining({ externalReference: 'ref-1', type: 'STATUS_MISMATCH' }),
    ]);
    expect(payments.handleCallback).not.toHaveBeenCalled();
    expect(repository.completeFile).toHaveBeenCalledWith('file-1', report);
  });
});
