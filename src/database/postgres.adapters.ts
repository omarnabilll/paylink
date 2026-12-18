import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PoolClient, QueryResultRow } from 'pg';
import { PostgresDatabase } from './database.module';
import { WalletPersistencePort, WalletUnitOfWork, WalletConcurrencyError } from '../wallet/wallet.persistence';
import { FundHold, LedgerEntry, WalletAccount } from '../wallet/wallet.types';
import { PaymentInquiry, PaymentRecord, PaymentStorePort } from '../payments/payments.service';
import { BillerCatalogPort, BillerDefinition, BillerServiceDefinition } from '../billers/biller-adapter.interface';
import { FeePolicyRepositoryPort, ServiceFeePolicy, FeeRule } from '../fees/fee-policy';
import { FraudAccountSnapshot, FraudDataPort, VelocityAttemptResult } from '../fraud/fraud.types';
import { NotificationLog, NotificationLogInput, NotificationLogRepositoryPort, NotificationRecipient, NotificationRecipientPort } from '../notifications/notification.types';
import { DiscrepancyReport, PaymentForReconciliation, SettlementFile, SettlementFileClaim, SettlementFileRepositoryPort } from '../reconciliation/reconciliation.types';

const walletFrom = (r: QueryResultRow): WalletAccount => ({ walletId: r.wallet_id, accountId: r.account_id, availableBalance: String(r.available_balance), heldBalance: String(r.held_balance), version: Number(r.version) });
const holdFrom = (r: QueryResultRow): FundHold => ({ holdId: r.hold_id, walletId: r.wallet_id, transactionId: r.transaction_id, amount: String(r.amount), status: r.status, createdAt: new Date(r.created_at).toISOString() });
const ledgerFrom = (r: QueryResultRow): LedgerEntry => ({ entryId: r.entry_id, walletId: r.wallet_id, transactionId: r.transaction_id ?? undefined, idempotencyKey: r.idempotency_key, entryType: r.entry_type, direction: r.direction, amount: String(r.amount), createdAt: new Date(r.created_at).toISOString() });

@Injectable()
export class PostgresWalletPersistence implements WalletPersistencePort {
  constructor(private readonly db: PostgresDatabase) {}
  async findWalletByAccountId(accountId: string): Promise<WalletAccount | null> {
    const { rows } = await this.db.query('SELECT * FROM wallets WHERE account_id=$1', [accountId]);
    return rows[0] ? walletFrom(rows[0]) : null;
  }
  transaction<T>(work: (unitOfWork: WalletUnitOfWork) => Promise<T>): Promise<T> {
    return this.db.transaction(async (client) => {
      const uow: WalletUnitOfWork = {
        lockWalletByAccountId: async (id) => { const q = await client.query('SELECT * FROM wallets WHERE account_id=$1 FOR UPDATE', [id]); return q.rows[0] ? walletFrom(q.rows[0]) : null; },
        lockWalletById: async (id) => { const q = await client.query('SELECT * FROM wallets WHERE wallet_id=$1 FOR UPDATE', [id]); return q.rows[0] ? walletFrom(q.rows[0]) : null; },
        findHoldByTransactionId: async (id) => { const q = await client.query('SELECT * FROM fund_holds WHERE transaction_id=$1', [id]); return q.rows[0] ? holdFrom(q.rows[0]) : null; },
        lockHoldByTransactionId: async (id) => { const q = await client.query('SELECT * FROM fund_holds WHERE transaction_id=$1 FOR UPDATE', [id]); return q.rows[0] ? holdFrom(q.rows[0]) : null; },
        insertHold: async (h) => { await client.query('INSERT INTO fund_holds(hold_id,wallet_id,transaction_id,amount,status,created_at) VALUES($1,$2,$3,$4,$5,$6)', [h.holdId,h.walletId,h.transactionId,h.amount,h.status,h.createdAt]); },
        updateHold: async (h) => { await client.query('UPDATE fund_holds SET status=$2 WHERE hold_id=$1', [h.holdId,h.status]); },
        findLedgerEntryByIdempotencyKey: async (key) => { const q = await client.query('SELECT * FROM ledger_entries WHERE idempotency_key=$1', [key]); return q.rows[0] ? ledgerFrom(q.rows[0]) : null; },
        appendLedgerEntry: async (e) => { await client.query('INSERT INTO ledger_entries(entry_id,wallet_id,transaction_id,entry_type,amount,created_at,direction,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [e.entryId,e.walletId,e.transactionId ?? null,e.entryType,e.amount,e.createdAt,e.direction,e.idempotencyKey]); },
        updateBalances: async (id, version, available, held) => { const q = await client.query('UPDATE wallets SET available_balance=$3,held_balance=$4,version=version+1 WHERE wallet_id=$1 AND version=$2', [id,version,available,held]); if (q.rowCount !== 1) throw new WalletConcurrencyError(); },
      };
      return work(uow);
    });
  }
}

@Injectable()
export class PostgresPaymentStore implements PaymentStorePort {
  constructor(private readonly db: PostgresDatabase) {}
  async saveInquiry(i: PaymentInquiry): Promise<void> {
    await this.db.query(`INSERT INTO bill_inquiries(inquiry_id,customer_id,service_id,service_inputs,biller_inquiry_ref,bill_amount,fee_amount,total_amount,expires_at) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9)`, [i.inquiryId,i.customerId,i.serviceId,JSON.stringify(i.serviceInputs),i.billerInquiryRef ?? null,i.billAmount,i.feeAmount,i.totalAmount,i.expiresAt]);
  }
  async findInquiry(id: string): Promise<PaymentInquiry | null> {
    const { rows } = await this.db.query('SELECT * FROM bill_inquiries WHERE inquiry_id=$1', [id]); const r=rows[0];
    return r ? { inquiryId:r.inquiry_id, customerId:r.customer_id, serviceId:r.service_id, serviceInputs:r.service_inputs, billerInquiryRef:r.biller_inquiry_ref ?? undefined, billAmount:String(r.bill_amount), feeAmount:String(r.fee_amount), totalAmount:String(r.total_amount), currency:'EGP', expiresAt:new Date(r.expires_at).toISOString() } : null;
  }
  async findByIdempotencyKey(key: string): Promise<PaymentRecord | null> { const { rows }=await this.db.query('SELECT * FROM payment_transactions WHERE idempotency_key=$1',[key]); return rows[0] ? this.toRecord(rows[0]) : null; }
  async createPayment(p: PaymentRecord): Promise<void> {
    await this.db.transaction(async (client) => {
      if (p.agentId) {
        const agent = await client.query(`SELECT a.account_id FROM accounts a JOIN wallets w ON w.account_id=a.account_id WHERE a.account_id=$1 AND a.role='AGENT' AND a.status='ACTIVE'`, [p.agentId]);
        if (!agent.rowCount) throw new BadRequestException('agentId must reference an active AGENT account with a wallet');
      }
      const inserted = await client.query(`INSERT INTO payment_transactions(transaction_id,customer_id,agent_id,service_id,inquiry_id,idempotency_key,external_reference,status,bill_amount,fee_amount,total_amount,created_at,reason,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT(idempotency_key) DO NOTHING RETURNING transaction_id`,[p.transactionId,p.customerId,p.agentId ?? null,p.serviceId,p.inquiryId,p.idempotencyKey,p.externalReference,p.status,p.billAmount,p.feeAmount,p.totalAmount,p.createdAt,p.reason ?? null,p.completedAt ?? null]);
      if (inserted.rowCount) await client.query(`INSERT INTO audit_logs(actor_id,action_type,entity_id,change_details) VALUES($1,'PAYMENT_CREATED',$2,$3::jsonb)`,[p.customerId,p.transactionId,JSON.stringify({status:p.status,totalAmount:p.totalAmount,externalReference:p.externalReference})]);
    });
  }
  async updatePayment(p: PaymentRecord): Promise<void> {
    await this.db.transaction(async (client) => {
      const updated = await client.query(`UPDATE payment_transactions SET status=$2,reason=$3,completed_at=$4,retry_count=GREATEST(retry_count,0) WHERE transaction_id=$1 RETURNING customer_id,status,reason`,[p.transactionId,p.status,p.reason ?? null,p.completedAt ?? null]);
      if (updated.rowCount) await client.query(`INSERT INTO audit_logs(actor_id,action_type,entity_id,change_details) VALUES($1,'PAYMENT_STATUS_CHANGED',$2,$3::jsonb)`,[updated.rows[0].customer_id,p.transactionId,JSON.stringify({status:p.status,reason:p.reason ?? null})]);
    });
  }
  async findPayment(id: string): Promise<PaymentRecord | null> { const { rows }=await this.db.query('SELECT p.*,h.hold_id FROM payment_transactions p LEFT JOIN fund_holds h USING(transaction_id) WHERE p.transaction_id=$1',[id]); return rows[0] ? this.toRecord(rows[0]) : null; }
  async findPaymentByExternalReference(ref: string): Promise<PaymentRecord | null> { const { rows }=await this.db.query('SELECT p.*,h.hold_id FROM payment_transactions p LEFT JOIN fund_holds h USING(transaction_id) WHERE p.external_reference=$1',[ref]); return rows[0] ? this.toRecord(rows[0]) : null; }
  private toRecord(r: QueryResultRow): PaymentRecord { return { transactionId:r.transaction_id, externalReference:r.external_reference, customerId:r.customer_id, agentId:r.agent_id ?? undefined, serviceId:r.service_id, inquiryId:r.inquiry_id ?? '', idempotencyKey:r.idempotency_key, holdId:r.hold_id ?? undefined, status:r.status, billAmount:String(r.bill_amount), feeAmount:String(r.fee_amount), totalAmount:String(r.total_amount), currency:'EGP', reason:r.reason ?? undefined, completedAt:r.completed_at ? new Date(r.completed_at).toISOString() : undefined, createdAt:new Date(r.created_at).toISOString() }; }
}

@Injectable()
export class PostgresBillerCatalog implements BillerCatalogPort {
  constructor(private readonly db: PostgresDatabase) {}
  async listActiveBillers(): Promise<BillerDefinition[]> { const {rows}=await this.db.query('SELECT code,name,is_active,protocol,processing_mode,integration_notes FROM billers WHERE is_active=true ORDER BY name'); return rows.map(r=>({code:r.code,name:r.name,isActive:r.is_active,protocol:r.protocol ?? undefined,processingMode:r.processing_mode ?? undefined,integrationNotes:r.integration_notes ?? undefined})); }
  async listActiveServices(code: string): Promise<BillerServiceDefinition[]> { const {rows}=await this.db.query(`SELECT s.*,b.code AS biller_code,b.name AS biller_name FROM biller_services s JOIN billers b USING(biller_id) WHERE b.code=$1 AND b.is_active=true AND s.is_active=true ORDER BY s.name`,[code]); return rows.map(r=>this.service(r)); }
  async findService(id: string): Promise<BillerServiceDefinition | null> { const {rows}=await this.db.query('SELECT s.*,b.code AS biller_code,b.name AS biller_name,b.is_active AS biller_is_active FROM biller_services s JOIN billers b USING(biller_id) WHERE s.service_id=$1',[id]); return rows[0] ? this.service(rows[0]) : null; }
  private service(r: QueryResultRow): BillerServiceDefinition { return {serviceId:r.service_id,serviceCode:r.service_code,billerCode:r.biller_code,name:r.name,minAmount:String(r.min_amount),maxAmount:String(r.max_amount),isActive:r.is_active && r.biller_is_active !== false,requiredInputs:r.required_inputs ?? []}; }
}

@Injectable()
export class PostgresFeePolicyRepository implements FeePolicyRepositoryPort {
  constructor(private readonly db: PostgresDatabase) {}
  async findServiceFeePolicy(id: string): Promise<ServiceFeePolicy | null> { const {rows}=await this.db.query(`SELECT s.service_id,s.fee_type,s.fee_config,s.is_active,b.is_active AS biller_is_active,b.code,b.promo_start,b.promo_end FROM biller_services s JOIN billers b USING(biller_id) WHERE s.service_id=$1`,[id]); const r=rows[0]; if(!r)return null; return {serviceId:r.service_id,billerCode:r.code,rule:this.rule(r.fee_type,r.fee_config),promotionStartsAt:r.promo_start ? new Date(r.promo_start).toISOString() : null,promotionEndsAt:r.promo_end ? new Date(r.promo_end).toISOString() : null,isActive:r.is_active && r.biller_is_active}; }
  private rule(type: string, config: any): FeeRule { if(type==='FIXED') return {type:'FIXED',fixedAmount:String(config.fixedAmount ?? config.amount ?? '0.00')}; if(type==='PERCENTAGE') return {type:'PERCENTAGE',ratePercent:String(config.ratePercent ?? config.rate ?? '0'),minimumFeeAmount:String(config.minimumFeeAmount ?? config.minimum ?? '0.00')}; return {type:'TIERED',tiers:Array.isArray(config.tiers)?config.tiers.map((t:any)=>({upToAmount:t.upToAmount == null ? null : String(t.upToAmount),feeAmount:String(t.feeAmount)})):[]}; }
}

@Injectable()
export class PostgresFraudData implements FraudDataPort {
  constructor(private readonly db: PostgresDatabase) {}
  async loadAccountSnapshot(id: string, at: Date, excludePaymentId: string): Promise<FraudAccountSnapshot | null> { const {rows}=await this.db.query(`SELECT a.status,a.blocked_until,a.verification_level,COALESCE(SUM(p.total_amount),0) AS daily_total FROM accounts a LEFT JOIN payment_transactions p ON p.customer_id=a.account_id AND p.created_at >= date_trunc('day',$2::timestamptz) AND p.created_at < date_trunc('day',$2::timestamptz)+interval '1 day' AND p.transaction_id<>$3 AND p.status NOT IN ('REJECTED','FAILED','REFUNDED') WHERE a.account_id=$1 GROUP BY a.account_id`,[id,at,excludePaymentId]); const r=rows[0]; return r?{isBlocked:r.status==='BLOCKED',blockedUntil:r.blocked_until?new Date(r.blocked_until).toISOString():null,verificationLevel:r.verification_level,dailyPaymentTotal:String(r.daily_total)}:null; }
  registerVelocityAttempt(input: {accountId:string;paymentId:string;at:Date;windowMilliseconds:number;maximumAllowedAttempts:number;lockoutMilliseconds:number}): Promise<VelocityAttemptResult> { return this.db.transaction(async c=>{ await c.query('INSERT INTO payment_velocity_attempts(account_id,payment_id,attempted_at) VALUES($1,$2,$3) ON CONFLICT(payment_id) DO NOTHING',[input.accountId,input.paymentId,input.at]); const q=await c.query('SELECT COUNT(*)::int AS attempts FROM payment_velocity_attempts WHERE account_id=$1 AND attempted_at >= $2',[input.accountId,new Date(input.at.getTime()-input.windowMilliseconds)]); const count=Number(q.rows[0].attempts); let blockedUntil:Date|null=null; if(count>input.maximumAllowedAttempts){ blockedUntil=new Date(input.at.getTime()+input.lockoutMilliseconds); await c.query(`UPDATE accounts SET blocked_until=GREATEST(COALESCE(blocked_until,'epoch'::timestamptz),$2) WHERE account_id=$1`,[input.accountId,blockedUntil]); } else { const b=await c.query('SELECT blocked_until FROM accounts WHERE account_id=$1',[input.accountId]); blockedUntil=b.rows[0]?.blocked_until ?? null; } return {attemptsInWindow:count,blockedUntil:blockedUntil?new Date(blockedUntil).toISOString():null}; }); }
}

@Injectable()
export class PostgresNotificationRepository implements NotificationLogRepositoryPort, NotificationRecipientPort {
  constructor(private readonly db: PostgresDatabase) {}
  async findRecipient(customerId:string):Promise<NotificationRecipient|null>{const {rows}=await this.db.query('SELECT phone_number,push_token FROM accounts WHERE account_id=$1',[customerId]);const r=rows[0];return r?{phoneNumber:r.phone_number??undefined,pushToken:r.push_token??undefined}:null;}
  async createPending(i:NotificationLogInput,now:Date):Promise<NotificationLog>{const id=randomUUID();const {rows}=await this.db.query(`INSERT INTO notification_logs(notification_id,transaction_id,channel,delivery_status,retry_count,idempotency_key,customer_id,event_type,recipient,content,next_attempt_at,created_at) VALUES($1,$2,$3,'PENDING',0,$4,$5,$6,$7,$8,$9,$9) ON CONFLICT(idempotency_key) DO UPDATE SET idempotency_key=EXCLUDED.idempotency_key RETURNING *`,[id,i.transactionId,i.channel,i.idempotencyKey,i.customerId,i.eventType,i.recipient,i.content,now]);return this.log(rows[0]);}
  async claimById(id:string,now:Date,lease:number):Promise<NotificationLog|null>{return this.db.transaction(async c=>{const q=await c.query(`UPDATE notification_logs SET lease_until=$2 + ($3 * interval '1 millisecond') WHERE notification_id=$1 AND delivery_status='PENDING' AND next_attempt_at<=$2 AND (lease_until IS NULL OR lease_until<=$2) RETURNING *`,[id,now,lease]);return q.rows[0]?this.log(q.rows[0]):null;});}
  async claimDue(now:Date,limit:number,lease:number):Promise<NotificationLog[]>{return this.db.transaction(async c=>{const q=await c.query(`WITH due AS (SELECT notification_id FROM notification_logs WHERE delivery_status='PENDING' AND next_attempt_at<=$1 AND (lease_until IS NULL OR lease_until<=$1) ORDER BY next_attempt_at FOR UPDATE SKIP LOCKED LIMIT $2) UPDATE notification_logs n SET lease_until=$1 + ($3 * interval '1 millisecond') FROM due WHERE n.notification_id=due.notification_id RETURNING n.*`,[now,Math.max(1,Math.min(limit,500)),lease]);return q.rows.map(r=>this.log(r));});}
  async markSent(id:string,sentAt:Date):Promise<void>{await this.db.query(`UPDATE notification_logs SET delivery_status='SENT',sent_at=$2,lease_until=NULL,last_error=NULL WHERE notification_id=$1`,[id,sentAt]);}
  async markFailed(i:{notificationId:string;failedAt:Date;retryAt:Date;maxRetries:number;error:string}):Promise<'PENDING'|'UNDELIVERED'>{const {rows}=await this.db.query(`UPDATE notification_logs SET retry_count=retry_count+1,delivery_status=CASE WHEN retry_count+1 >= $3 THEN 'UNDELIVERED' ELSE 'PENDING' END,next_attempt_at=$2,lease_until=NULL,last_error=$4 WHERE notification_id=$1 RETURNING delivery_status`,[i.notificationId,i.retryAt,i.maxRetries,i.error]);return rows[0]?.delivery_status??'UNDELIVERED';}
  private log(r:QueryResultRow):NotificationLog{return {notificationId:r.notification_id,idempotencyKey:r.idempotency_key,transactionId:r.transaction_id,customerId:r.customer_id,eventType:r.event_type,channel:r.channel,recipient:r.recipient,content:r.content,status:r.delivery_status,retryCount:r.retry_count,nextAttemptAt:new Date(r.next_attempt_at).toISOString(),leaseUntil:r.lease_until?new Date(r.lease_until).toISOString():null,lastError:r.last_error??undefined,createdAt:new Date(r.created_at).toISOString()};}
}

@Injectable()
export class PostgresSettlementRepository implements SettlementFileRepositoryPort {
  constructor(private readonly db:PostgresDatabase){}
  async claimFile(file:Omit<SettlementFile,'fileId'>):Promise<SettlementFileClaim>{return this.db.transaction(async c=>{const b=await c.query('SELECT biller_id FROM billers WHERE code=$1',[file.billerCode]);if(!b.rows[0])throw new Error(`Unknown biller ${file.billerCode}`);const id=randomUUID();const q=await c.query(`INSERT INTO settlement_files(file_id,biller_id,settlement_date,file_checksum) VALUES($1,$2,$3,$4) ON CONFLICT(file_checksum) DO NOTHING RETURNING file_id`,[id,b.rows[0].biller_id,file.settlementDate,file.checksum]);if(q.rows[0])return {fileId:id,alreadyProcessed:false};const old=await c.query('SELECT file_id,processing_status,report FROM settlement_files WHERE file_checksum=$1',[file.checksum]);const r=old.rows[0];return {fileId:r.file_id,alreadyProcessed:true,report:r.processing_status==='COMPLETED'?r.report:undefined};});}
  async findPaymentByExternalReference(ref:string):Promise<PaymentForReconciliation|null>{const {rows}=await this.db.query(`SELECT p.transaction_id,p.external_reference,p.bill_amount,p.status,b.code AS biller_code FROM payment_transactions p JOIN biller_services s USING(service_id) JOIN billers b USING(biller_id) WHERE p.external_reference=$1`,[ref]);return rows[0]?this.payment(rows[0]):null;}
  async findPaymentsForSettlementPeriod(code:string,date:string):Promise<PaymentForReconciliation[]>{const {rows}=await this.db.query(`SELECT p.transaction_id,p.external_reference,p.bill_amount,p.status,b.code AS biller_code FROM payment_transactions p JOIN biller_services s USING(service_id) JOIN billers b USING(biller_id) WHERE b.code=$1 AND COALESCE(p.completed_at,p.created_at) >= $2::date AND COALESCE(p.completed_at,p.created_at) < $2::date + interval '1 day' AND p.status IN ('COMPLETED','REFUNDED','FAILED','UNKNOWN','SENT_TO_BILLER')`,[code,date]);return rows.map(r=>this.payment(r));}
  async completeFile(fileId:string,report:DiscrepancyReport):Promise<void>{await this.db.transaction(async c=>{await c.query(`UPDATE settlement_files SET processing_status='COMPLETED',report=$2::jsonb WHERE file_id=$1`,[fileId,JSON.stringify(report)]);for(const d of report.discrepancies){const p=await c.query('SELECT transaction_id FROM payment_transactions WHERE external_reference=$1',[d.externalReference]);await c.query(`INSERT INTO discrepancy_items(item_id,file_id,transaction_id,external_reference,discrepancy_type,paylink_amount,biller_amount,details) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[d.itemId,fileId,p.rows[0]?.transaction_id??null,d.externalReference,d.type,d.paylinkAmount??null,d.billerAmount??null,d.details??null]);}});}
  async failFile(id:string,reason:string):Promise<void>{await this.db.query(`UPDATE settlement_files SET processing_status='FAILED',failure_reason=$2 WHERE file_id=$1`,[id,reason]);}
  private payment(r:QueryResultRow):PaymentForReconciliation{return {transactionId:r.transaction_id,externalReference:r.external_reference,billerCode:r.biller_code,billAmount:String(r.bill_amount),status:r.status};}
}

@Injectable()
export class PostgresAuditLogger {
  constructor(private readonly db:PostgresDatabase){}
  async record(input:{actorId?:string|null;actionType:string;entityId?:string|null;changeDetails?:Record<string,unknown>}):Promise<void>{await this.db.query('INSERT INTO audit_logs(actor_id,action_type,entity_id,change_details) VALUES($1,$2,$3,$4::jsonb)',[input.actorId??null,input.actionType,input.entityId??null,JSON.stringify(input.changeDetails??{})]);}
}
