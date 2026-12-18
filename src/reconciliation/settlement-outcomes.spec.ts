import { PaymentState } from '../payments/payment-state';
import { CsvSettlementParser } from './parsers/csv-settlement.parser';
import { ReconciliationService } from './reconciliation.service';
import { SettlementParserRegistry } from './settlement-parser.registry';
import type { PaymentForReconciliation } from './reconciliation.types';

describe('settlement outcomes', () => {
  function setup(status: PaymentState) {
    const payment: PaymentForReconciliation = {
      transactionId: 'payment-1', externalReference: 'ref-1',
      billerCode: 'ELECTROCO', billAmount: '350.00', status,
    };
    const repository = {
      claimFile: jest.fn(async () => ({ fileId: 'file-1', alreadyProcessed: false })),
      findPaymentByExternalReference: jest.fn(async (ref: string) => ref === 'ref-1' ? payment : null),
      findPaymentsForSettlementPeriod: jest.fn(async () => [payment]),
      completeFile: jest.fn(async () => {}),
      failFile: jest.fn(async () => {}),
    };
    const payments = { handleCallback: jest.fn(async () => {}) };
    const service = new ReconciliationService(
      repository, new SettlementParserRegistry([new CsvSettlementParser()]), payments,
    );
    const run = (row: string) => service.run({
      billerCode: 'ELECTROCO', settlementDate: '2026-12-17', format: 'CSV',
      content: 'external_reference,amount,status,settled_at\n' + row,
    });
    return { run, repository, payments };
  }
  it('resolves an unknown payment when the biller confirms payment', async () => {
    const { run, payments } = setup(PaymentState.Unknown);
    const report = await run('ref-1,350.00,PAID,2026-12-17T12:00:00Z');
    expect(report.totalMatched).toBe(1);
    expect(report.totalMismatched).toBe(0);
    expect(payments.handleCallback).toHaveBeenCalledWith('ref-1', { outcome: 'PAID', reason: undefined });
  });
  it('reports an amount mismatch without resolving the payment', async () => {
    const { run, payments } = setup(PaymentState.Unknown);
    const report = await run('ref-1,351.00,PAID,2026-12-17T12:00:00Z');
    expect(report.discrepancies[0]).toMatchObject({ type: 'AMOUNT_MISMATCH', paylinkAmount: '350.00', billerAmount: '351.00' });
    expect(payments.handleCallback).not.toHaveBeenCalled();
  });
  it('reports a reference missing from PayLink', async () => {
    const { run } = setup(PaymentState.Completed);
    const report = await run('other-ref,350.00,PAID,2026-12-17T12:00:00Z');
    expect(report.discrepancies.map(d => d.type)).toEqual(['MISSING_IN_PAYLINK', 'MISSING_IN_BILLER']);
  });
});
