import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PostgresDatabase } from '../database/database.module';
import { WalletService } from '../wallet/wallet.service';

@Injectable()
export class OperationsService {
  constructor(private readonly db: PostgresDatabase, private readonly wallets: WalletService) {}

  private uuid(value: string): string {
    if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
      throw new BadRequestException('A valid UUID is required');
    return value;
  }

  private text(value: string, field: string): string {
    if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(field + ' is required');
    return value.trim();
  }

  private money(value: string): string {
    if (typeof value !== 'string' || !/^\d{1,15}(\.\d{1,2})?$/.test(value))
      throw new BadRequestException('Amount must be a decimal string');
    return value;
  }

  async register(phoneNumber: string) {
    const phone = this.text(phoneNumber, 'phoneNumber');
    if (phone.length > 32) throw new BadRequestException('Phone number is too long');
    return this.db.transaction(async c => {
      const id = randomUUID(), walletId = randomUUID();
      const inserted = await c.query("INSERT INTO accounts(account_id,role,phone_number) VALUES($1,'CUSTOMER',$2) ON CONFLICT(phone_number) DO NOTHING RETURNING account_id", [id, phone]);
      if (!inserted.rowCount) throw new ConflictException('Phone number already registered');
      await c.query('INSERT INTO wallets(wallet_id,account_id) VALUES($1,$2)', [walletId,id]);
      await c.query("INSERT INTO audit_logs(actor_id,action_type,entity_id) VALUES($1,'ACCOUNT_REGISTERED',$1)", [id]);
      return { accountId: id, walletId, verificationLevel: 'BASIC', availableBalance: '0.00', heldBalance: '0.00', currency: 'EGP' };
    });
  }

  async account(id: string) {
    const { rows } = await this.db.query('SELECT account_id, role, verification_level, status, blocked_until FROM accounts WHERE account_id=$1', [this.uuid(id)]);
    if (!rows[0]) throw new NotFoundException('Account not found');
    return rows[0];
  }

  async accountByPhone(phoneNumber: string) {
    const phone = this.text(phoneNumber, 'phoneNumber');
    const { rows } = await this.db.query(
      `SELECT account_id, phone_number, role, verification_level, status
       FROM accounts WHERE phone_number=$1 AND role='CUSTOMER'`,
      [phone],
    );
    const account = rows[0];
    if (!account) throw new NotFoundException('No customer account was found for this phone number');
    const wallet = await this.wallets.getSummary(account.account_id);
    return {
      accountId: account.account_id,
      phoneNumber: account.phone_number,
      role: account.role,
      verificationLevel: account.verification_level,
      status: account.status,
      wallet,
    };
  }

  wallet(id: string) { return this.wallets.getSummary(this.uuid(id)); }

  async history(id: string) {
    await this.wallet(id);
    const { rows } = await this.db.query('SELECT l.entry_id,l.transaction_id,l.entry_type,l.direction,l.amount,l.created_at FROM ledger_entries l JOIN wallets w USING(wallet_id) WHERE w.account_id=$1 ORDER BY l.created_at,l.entry_id', [id]);
    return rows;
  }

  async topup(id: string, amount: string, reference: string) {
    await this.wallets.creditTopUp(this.uuid(id), this.money(amount), this.text(reference, 'reference'));
    return this.wallet(id);
  }

  private async audit(c: import('pg').PoolClient, actor: string, action: string, id: string, details: object) {
    await c.query('INSERT INTO audit_logs(actor_id,action_type,entity_id,change_details) VALUES($1,$2,$3,$4::jsonb)', [this.uuid(actor),action,id,JSON.stringify(details)]);
  }

  async createBiller(input: { actorId: string; code: string; name: string }) {
    const code = this.text(input.code,'code').toUpperCase(), name = this.text(input.name,'name');
    return this.db.transaction(async c => {
      const id = randomUUID();
      const q = await c.query('INSERT INTO billers(biller_id,code,name) VALUES($1,$2,$3) ON CONFLICT(code) DO NOTHING RETURNING *',[id,code,name]);
      if (!q.rowCount) throw new ConflictException('Biller code already exists');
      await this.audit(c,input.actorId,'BILLER_CREATED',id,{code,name});
      return q.rows[0];
    });
  }

  async updateBiller(id: string, input: { actorId: string; name?: string; isActive?: boolean }) {
    this.uuid(id);
    if (input.name !== undefined) this.text(input.name,'name');
    if (input.isActive !== undefined && typeof input.isActive !== 'boolean') throw new BadRequestException('isActive must be boolean');
    if (input.name === undefined && input.isActive === undefined) throw new BadRequestException('No changes supplied');
    return this.db.transaction(async c => {
      const q = await c.query('UPDATE billers SET name=COALESCE($2,name),is_active=COALESCE($3,is_active) WHERE biller_id=$1 RETURNING *',[id,input.name ?? null,input.isActive ?? null]);
      if (!q.rowCount) throw new NotFoundException('Biller not found');
      await this.audit(c,input.actorId,'BILLER_UPDATED',id,input);
      return q.rows[0];
    });
  }

  async createService(id: string, input: { actorId: string; serviceCode: string; name: string; minAmount: string; maxAmount: string; feeType: string; feeConfig: object; requiredInputs: object[] }) {
    this.uuid(id); this.text(input.serviceCode,'serviceCode'); this.text(input.name,'name');
    this.money(input.minAmount); this.money(input.maxAmount);
    if (!['FIXED','PERCENTAGE','TIERED'].includes(input.feeType) || !input.feeConfig || !Array.isArray(input.requiredInputs))
      throw new BadRequestException('Invalid fee policy or inputs');
    return this.db.transaction(async c => {
      const sid = randomUUID();
      const q = await c.query('INSERT INTO biller_services(service_id,biller_id,service_code,name,min_amount,max_amount,fee_type,fee_config,required_inputs) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb) ON CONFLICT(service_code) DO NOTHING RETURNING *',
        [sid,id,input.serviceCode,input.name,input.minAmount,input.maxAmount,input.feeType,JSON.stringify(input.feeConfig),JSON.stringify(input.requiredInputs)]);
      if (!q.rowCount) throw new ConflictException('Service code already exists');
      await this.audit(c,input.actorId,'SERVICE_CREATED',sid,input);
      return q.rows[0];
    });
  }

  async updateService(id: string, input: { actorId: string; name?: string; isActive?: boolean; minAmount?: string; maxAmount?: string; feeType?: string; feeConfig?: object; requiredInputs?: object[] }) {
    this.uuid(id);
    if (input.name !== undefined) this.text(input.name,'name');
    if (input.minAmount !== undefined) this.money(input.minAmount);
    if (input.maxAmount !== undefined) this.money(input.maxAmount);
    if (input.isActive !== undefined && typeof input.isActive !== 'boolean') throw new BadRequestException('isActive must be boolean');
    if (input.feeType !== undefined && !['FIXED','PERCENTAGE','TIERED'].includes(input.feeType)) throw new BadRequestException('Invalid fee type');
    return this.db.transaction(async c => {
      const q = await c.query('UPDATE biller_services SET name=COALESCE($2,name),is_active=COALESCE($3,is_active),min_amount=COALESCE($4,min_amount),max_amount=COALESCE($5,max_amount),fee_type=COALESCE($6,fee_type),fee_config=COALESCE($7::jsonb,fee_config),required_inputs=COALESCE($8::jsonb,required_inputs) WHERE service_id=$1 RETURNING *',
        [id,input.name ?? null,input.isActive ?? null,input.minAmount ?? null,input.maxAmount ?? null,input.feeType ?? null,input.feeConfig ? JSON.stringify(input.feeConfig) : null,input.requiredInputs ? JSON.stringify(input.requiredInputs) : null]);
      if (!q.rowCount) throw new NotFoundException('Service not found');
      await this.audit(c,input.actorId,'SERVICE_UPDATED',id,input);
      return q.rows[0];
    });
  }

  async service(id: string) {
    const { rows } = await this.db.query('SELECT * FROM biller_services WHERE service_id=$1', [this.uuid(id)]);
    if (!rows[0]) throw new NotFoundException('Service not found');
    return rows[0];
  }

  async paymentHistory(reference: string) {
    const { rows } = await this.db.query('SELECT * FROM payment_transactions WHERE external_reference=$1', [this.text(reference,'reference')]);
    if (!rows[0]) throw new NotFoundException('Payment not found');
    const id = rows[0].transaction_id;
    const [audit, ledger] = await Promise.all([
      this.db.query('SELECT action_type,change_details,created_at FROM audit_logs WHERE entity_id=$1 ORDER BY created_at',[id]),
      this.db.query('SELECT entry_id,entry_type,direction,amount,created_at FROM ledger_entries WHERE transaction_id=$1 ORDER BY created_at',[id]),
    ]);
    return { payment: rows[0], audit: audit.rows, ledger: ledger.rows };
  }

  async setBlocked(id: string, blocked: boolean, actor: string) {
    this.uuid(id);
    return this.db.transaction(async c => {
      const q = await c.query('UPDATE accounts SET status=$2,blocked_until=NULL WHERE account_id=$1 AND role=\'CUSTOMER\' RETURNING account_id,status',[id,blocked?'BLOCKED':'ACTIVE']);
      if (!q.rowCount) throw new NotFoundException('Customer not found');
      await this.audit(c,actor,blocked?'ACCOUNT_BLOCKED':'ACCOUNT_UNBLOCKED',id,{});
      return q.rows[0];
    });
  }

  async report(id: string) {
    const { rows } = await this.db.query('SELECT processing_status,report FROM settlement_files WHERE file_id=$1',[this.uuid(id)]);
    if (!rows[0]) throw new NotFoundException('Settlement file not found');
    return rows[0];
  }
}
