import { PaymentState } from '../payments/payment-state';

export type SettlementStatus = 'PAID' | 'REFUSED';
export type DiscrepancyType =
  | 'MISSING_IN_PAYLINK'
  | 'MISSING_IN_BILLER'
  | 'AMOUNT_MISMATCH'
  | 'STATUS_MISMATCH';

export interface SettlementRecord {
  externalReference: string;
  amount: string;
  status: SettlementStatus;
  settledAt: string;
}

export interface SettlementFileInput {
  billerCode: string;
  settlementDate: string;
  format: string;
  content: string;
}

export interface SettlementFile {
  fileId: string;
  billerCode: string;
  settlementDate: string;
  checksum: string;
  records: SettlementRecord[];
}

export interface PaymentForReconciliation {
  transactionId: string;
  externalReference: string;
  billerCode: string;
  billAmount: string;
  status: PaymentState;
}

export interface DiscrepancyItem {
  itemId: string;
  externalReference: string;
  type: DiscrepancyType;
  paylinkAmount?: string;
  billerAmount?: string;
  details?: string;
}

export interface DiscrepancyReport {
  reportId: string;
  fileId: string;
  billerCode: string;
  settlementDate: string;
  generatedAt: string;
  totalMatched: number;
  totalMismatched: number;
  discrepancies: DiscrepancyItem[];
}

export interface SettlementFileClaim {
  fileId: string;
  alreadyProcessed: boolean;
  report?: DiscrepancyReport;
}

export interface SettlementFileRepositoryPort {
  /** Atomically deduplicates by checksum and returns a processing claim. */
  claimFile(file: Omit<SettlementFile, 'fileId'>): Promise<SettlementFileClaim>;
  findPaymentByExternalReference(
    externalReference: string,
  ): Promise<PaymentForReconciliation | null>;
  findPaymentsForSettlementPeriod(
    billerCode: string,
    settlementDate: string,
  ): Promise<PaymentForReconciliation[]>;
  completeFile(fileId: string, report: DiscrepancyReport): Promise<void>;
  failFile(fileId: string, reason: string): Promise<void>;
}

export interface SettlementFileParser {
  readonly format: string;
  parse(content: string): Promise<SettlementRecord[]> | SettlementRecord[];
}

export interface PaymentReconciliationHandlerPort {
  handleCallback(
    externalReference: string,
    outcome: { outcome: 'PAID' | 'REFUSED'; reason?: string },
  ): Promise<unknown>;
}
