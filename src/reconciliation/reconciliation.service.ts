import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { PaymentState } from '../payments/payment-state';
import * as reconciliationTypes from './reconciliation.types';
import {
  PAYMENT_RECONCILIATION_HANDLER,
  SETTLEMENT_FILE_PARSERS,
  SETTLEMENT_FILE_REPOSITORY,
} from './reconciliation.tokens';
import { SettlementParserRegistry } from './settlement-parser.registry';

@Injectable()
export class ReconciliationService {
  constructor(
    @Inject(SETTLEMENT_FILE_REPOSITORY)
    private readonly repository: reconciliationTypes.SettlementFileRepositoryPort,
    private readonly parsers: SettlementParserRegistry,
    @Inject(PAYMENT_RECONCILIATION_HANDLER)
    private readonly payments: reconciliationTypes.PaymentReconciliationHandlerPort,
  ) {}

  async run(
    input: reconciliationTypes.SettlementFileInput,
  ): Promise<reconciliationTypes.DiscrepancyReport> {
    this.validateFileMetadata(input);
    const records = await this.parsers
      .getParser(input.format)
      .parse(input.content);
    const checksum = createHash('sha256').update(input.content).digest('hex');
    const claim: reconciliationTypes.SettlementFileClaim =
      await this.repository.claimFile({
        billerCode: input.billerCode,
        settlementDate: input.settlementDate,
        checksum,
        records,
      });
    if (claim.alreadyProcessed && claim.report) return claim.report;
    if (claim.alreadyProcessed) {
      throw new ServiceUnavailableException(
        'Settlement file is already being processed',
      );
    }

    try {
      const report = await this.reconcile(claim.fileId, input, records);
      await this.repository.completeFile(claim.fileId, report);
      return report;
    } catch (error) {
      await this.repository.failFile(
        claim.fileId,
        error instanceof Error ? error.message : 'Unknown reconciliation error',
      );
      throw error;
    }
  }

  private async reconcile(
    fileId: string,
    input: reconciliationTypes.SettlementFileInput,
    records: reconciliationTypes.SettlementRecord[],
  ): Promise<reconciliationTypes.DiscrepancyReport> {
    const discrepancies: reconciliationTypes.DiscrepancyItem[] = [];
    const matchedReferences = new Set<string>();
    let totalMatched = 0;

    for (const record of records) {
      const payment = await this.repository.findPaymentByExternalReference(
        record.externalReference,
      );
      if (!payment) {
        discrepancies.push(
          this.discrepancy(record.externalReference, 'MISSING_IN_PAYLINK', {
            billerAmount: record.amount,
            details:
              'Biller settlement contains a reference not found in PayLink',
          }),
        );
        continue;
      }
      matchedReferences.add(record.externalReference);

      if (payment.billerCode.toUpperCase() !== input.billerCode.toUpperCase()) {
        discrepancies.push(
          this.discrepancy(record.externalReference, 'STATUS_MISMATCH', {
            paylinkAmount: payment.billAmount,
            billerAmount: record.amount,
            details: 'Payment belongs to a different biller',
          }),
        );
        continue;
      }
      if (!this.amountsEqual(payment.billAmount, record.amount)) {
        discrepancies.push(
          this.discrepancy(record.externalReference, 'AMOUNT_MISMATCH', {
            paylinkAmount: payment.billAmount,
            billerAmount: record.amount,
          }),
        );
        continue;
      }

      if (
        payment.status === PaymentState.Unknown ||
        payment.status === PaymentState.SentToBiller
      ) {
        await this.resolvePayment(record);
        totalMatched += 1;
        continue;
      }

      if (this.statusMatches(payment, record)) {
        totalMatched += 1;
      } else {
        discrepancies.push(
          this.discrepancy(record.externalReference, 'STATUS_MISMATCH', {
            paylinkAmount: payment.billAmount,
            billerAmount: record.amount,
            details: `PayLink status ${payment.status} does not match biller status ${record.status}`,
          }),
        );
      }
    }

    const localPayments = await this.repository.findPaymentsForSettlementPeriod(
      input.billerCode,
      input.settlementDate,
    );
    for (const payment of localPayments) {
      if (matchedReferences.has(payment.externalReference)) continue;
      discrepancies.push(
        this.discrepancy(payment.externalReference, 'MISSING_IN_BILLER', {
          paylinkAmount: payment.billAmount,
          details: 'PayLink payment is absent from the biller settlement file',
        }),
      );

      if (
        payment.status === PaymentState.Unknown ||
        payment.status === PaymentState.SentToBiller
      ) {
        await this.resolvePayment({
          externalReference: payment.externalReference,
          amount: payment.billAmount,
          status: 'REFUSED',
          settledAt: new Date().toISOString(),
        });
      }
    }

    return {
      reportId: randomUUID(),
      fileId,
      billerCode: input.billerCode,
      settlementDate: input.settlementDate,
      generatedAt: new Date().toISOString(),
      totalMatched,
      totalMismatched: discrepancies.length,
      discrepancies,
    };
  }

  private async resolvePayment(
    record: reconciliationTypes.SettlementRecord,
  ): Promise<void> {
    try {
      await this.payments.handleCallback(record.externalReference, {
        outcome: record.status,
        reason:
          record.status === 'REFUSED'
            ? 'Biller settlement confirmed non-payment'
            : undefined,
      });
    } catch {
      throw new ServiceUnavailableException(
        `Could not resolve payment ${record.externalReference} from settlement data`,
      );
    }
  }

  private statusMatches(
    payment: reconciliationTypes.PaymentForReconciliation,
    record: reconciliationTypes.SettlementRecord,
  ): boolean {
    if (record.status === 'PAID')
      return payment.status === PaymentState.Completed;
    return (
      payment.status === PaymentState.Refunded ||
      payment.status === PaymentState.Failed
    );
  }

  private discrepancy(
    externalReference: string,
    type: reconciliationTypes.DiscrepancyItem['type'],
    details: Pick<
      reconciliationTypes.DiscrepancyItem,
      'paylinkAmount' | 'billerAmount' | 'details'
    >,
  ): reconciliationTypes.DiscrepancyItem {
    return { itemId: randomUUID(), externalReference, type, ...details };
  }

  private amountsEqual(left: string, right: string): boolean {
    const toCents = (amount: string): bigint => {
      if (!/^\d+(\.\d{1,2})?$/.test(amount))
        throw new Error('Invalid money amount');
      const [whole, fraction = ''] = amount.split('.');
      return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    };
    try {
      return toCents(left) === toCents(right);
    } catch {
      return false;
    }
  }

  private validateFileMetadata(
    input: reconciliationTypes.SettlementFileInput,
  ): void {
    if (
      !input.billerCode.trim() ||
      !input.format.trim() ||
      !input.content.trim()
    ) {
      throw new BadRequestException(
        'Biller code, format and file content are required',
      );
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.settlementDate)) {
      throw new BadRequestException(
        'Settlement date must use YYYY-MM-DD format',
      );
    }
    const date = new Date(`${input.settlementDate}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== input.settlementDate
    ) {
      throw new BadRequestException('Settlement date is invalid');
    }
  }
}
