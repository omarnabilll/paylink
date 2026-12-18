import { Module } from '@nestjs/common';
import { ApiDocsController } from './api-docs.controller';
import { FrontendController } from './frontend.controller';
import { OperationsController } from './operations/operations.controller';
import { OperationsService } from './operations/operations.service';
import { ModuleRef } from '@nestjs/core';
import { PostgresDatabase } from './database/database.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import {
  PostgresAuditLogger,
  PostgresBillerCatalog,
  PostgresFeePolicyRepository,
  PostgresFraudData,
  PostgresNotificationRepository,
  PostgresPaymentStore,
  PostgresSettlementRepository,
  PostgresWalletPersistence,
} from './database/postgres.adapters';
import { HttpPushGateway, HttpSmsGateway } from './database/notification-gateways';
import { PaymentBillerBridge } from './database/payment-biller.bridge';
import { PaymentsController } from './payments/payments.controller';
import {
  PAYMENT_BILLER, PAYMENT_FEES, PAYMENT_FRAUD, PAYMENT_NOTIFICATIONS,
  PAYMENT_STORE, PAYMENT_WALLET, PaymentsService,
} from './payments/payments.service';
import { BillersController } from './billers/billers.controller';
import { BILLER_ADAPTERS, BILLER_CALLBACK_HANDLER, BILLER_CATALOG, BillersService } from './billers/billers.service';
import { BillerAdapter } from './billers/biller-adapter.interface';
import { BillerAdapterRegistry } from './billers/biller-adapter.registry';
import { ElectroCoRestAdapter } from './billers/adapters/electroco-rest.adapter';
import { AquaCoSoapAdapter } from './billers/adapters/aquaco-soap.adapter';
import { TopUpNetRestAdapter } from './billers/adapters/topupnet-rest.adapter';
import { FEE_POLICY_REPOSITORY, FEE_STRATEGIES, FeesService } from './fees/fees.service';
import { FeeStrategy } from './fees/fee-strategy.interface';
import { FixedFeeStrategy } from './fees/strategies/fixed-fee.strategy';
import { PercentageFeeStrategy } from './fees/strategies/percentage-fee.strategy';
import { TieredFeeStrategy } from './fees/strategies/tiered-fee.strategy';
import { FRAUD_DATA, FRAUD_RULE_CHAIN } from './fraud/fraud.tokens';
import { FraudService } from './fraud/fraud.service';
import { FraudRule } from './fraud/fraud-rule';
import { AccountBlockedRule } from './fraud/account-blocked.rule';
import { PaymentAmountRule } from './fraud/payment-amount.rule';
import { DailyLimitRule } from './fraud/daily-limit.rule';
import { VelocityRule } from './fraud/velocity.rule';
import { WalletService } from './wallet/wallet.service';
import { WalletPersistencePort, WALLET_PERSISTENCE, WALLET_TREASURY_WALLET_ID } from './wallet/wallet.persistence';
import { FundHoldService } from './wallet/fund-hold.service';
import { LedgerService } from './wallet/ledger.service';
import { NotificationsService } from './notifications/notifications.service';
import { NOTIFICATION_LOG_REPOSITORY, NOTIFICATION_RECIPIENTS, PUSH_GATEWAY, SMS_GATEWAY } from './notifications/notification.tokens';
import { NotificationLogRepositoryPort, NotificationRecipientPort, PushGatewayPort, SmsGatewayPort } from './notifications/notification.types';
import { ReconciliationController } from './reconciliation/reconciliation.controller';
import { ReconciliationService } from './reconciliation/reconciliation.service';
import { PAYMENT_RECONCILIATION_HANDLER, SETTLEMENT_FILE_PARSERS, SETTLEMENT_FILE_REPOSITORY } from './reconciliation/reconciliation.tokens';
import { SettlementParserRegistry } from './reconciliation/settlement-parser.registry';
import { CsvSettlementParser } from './reconciliation/parsers/csv-settlement.parser';
import { SettlementFileParser, SettlementFileRepositoryPort } from './reconciliation/reconciliation.types';
import { FeePolicyRepositoryPort } from './fees/fee-policy';
import { FraudDataPort } from './fraud/fraud.types';
import { PaymentWalletPort, PaymentFeePort, PaymentFraudPort, PaymentNotificationPort } from './payments/payments.service';
import { PaymentReconciliationHandlerPort } from './reconciliation/reconciliation.types';
import { BillerCatalogPort, BillerCallbackHandlerPort } from './billers/biller-adapter.interface';

const billerAdapterClasses = [ElectroCoRestAdapter, AquaCoSoapAdapter, TopUpNetRestAdapter];
const feeStrategyClasses = [FixedFeeStrategy, PercentageFeeStrategy, TieredFeeStrategy];

@Module({
  imports: [DatabaseModule],
  controllers: [AppController, ApiDocsController, FrontendController, OperationsController, PaymentsController, BillersController, ReconciliationController],
  providers: [
    AppService,
    OperationsService,
    PostgresAuditLogger,
    PostgresWalletPersistence,
    { provide: WALLET_PERSISTENCE, useExisting: PostgresWalletPersistence },
    { provide: WALLET_TREASURY_WALLET_ID, useFactory: () => process.env.TREASURY_WALLET_ID ?? '00000000-0000-0000-0000-000000000002' },
    LedgerService, FundHoldService, WalletService,

    PostgresPaymentStore,
    { provide: PAYMENT_STORE, useExisting: PostgresPaymentStore },

    PostgresBillerCatalog,
    { provide: BILLER_CATALOG, useExisting: PostgresBillerCatalog },
    ...billerAdapterClasses,
    { provide: BILLER_ADAPTERS, useFactory: (...items: BillerAdapter[]) => items, inject: billerAdapterClasses },
    { provide: BillerAdapterRegistry, useFactory: (items: BillerAdapter[]) => new BillerAdapterRegistry(items), inject: [BILLER_ADAPTERS] },
    BillersService,
    { provide: BILLER_CALLBACK_HANDLER, useFactory: (moduleRef: ModuleRef): BillerCallbackHandlerPort => ({ handleCallback: (ref, outcome) => moduleRef.get<PaymentsService>(PaymentsService, { strict: false }).handleCallback(ref, outcome) }), inject: [ModuleRef] },

    PostgresFeePolicyRepository,
    { provide: FEE_POLICY_REPOSITORY, useExisting: PostgresFeePolicyRepository },
    ...feeStrategyClasses,
    { provide: FEE_STRATEGIES, useFactory: (...items: FeeStrategy[]) => items, inject: feeStrategyClasses },
    FeesService,

    PostgresFraudData,
    { provide: FRAUD_DATA, useExisting: PostgresFraudData },
    AccountBlockedRule, PaymentAmountRule, DailyLimitRule, VelocityRule,
    { provide: FRAUD_RULE_CHAIN, useFactory: (a: AccountBlockedRule, p: PaymentAmountRule, d: DailyLimitRule, v: VelocityRule): FraudRule => { a.setNext(p).setNext(d).setNext(v); return a; }, inject: [AccountBlockedRule, PaymentAmountRule, DailyLimitRule, VelocityRule] },
    FraudService,

    PostgresNotificationRepository,
    { provide: NOTIFICATION_LOG_REPOSITORY, useExisting: PostgresNotificationRepository },
    { provide: NOTIFICATION_RECIPIENTS, useExisting: PostgresNotificationRepository },
    HttpSmsGateway, HttpPushGateway,
    { provide: SMS_GATEWAY, useExisting: HttpSmsGateway },
    { provide: PUSH_GATEWAY, useExisting: HttpPushGateway },
    NotificationsService,

    PaymentBillerBridge,
    { provide: PAYMENT_BILLER, useExisting: PaymentBillerBridge },
    { provide: PAYMENT_WALLET, useFactory: (wallet: WalletService, db: PostgresDatabase, fees: FeesService): PaymentWalletPort => ({
      placeHold: (a,m,t)=>wallet.placeHold(a,m,t), captureHold:(h,t)=>wallet.captureHold(h,t), releaseHold:(h,t)=>wallet.releaseHold(h,t), creditFeeRevenue:(a,t)=>wallet.creditFeeRevenue(a,t),
      recordAgentCommission: async (transactionId) => {
        const result = await db.query(`SELECT p.agent_id, p.fee_amount, a.commission_rate FROM payment_transactions p JOIN accounts a ON a.account_id=p.agent_id WHERE p.transaction_id=$1 AND p.agent_id IS NOT NULL AND a.role='AGENT'`, [transactionId]);
        const agent = result.rows[0];
        if (!agent) return;
        const rate = agent.commission_rate == null ? '40' : String(agent.commission_rate);
        const commission = fees.calculateAgentCommission(String(agent.fee_amount), rate);
        if (commission !== '0.00') await wallet.creditAgentCommission(agent.agent_id, commission, transactionId);
      },
    }), inject: [WalletService, PostgresDatabase, FeesService] },
    { provide: PAYMENT_FEES, useFactory: (fees: FeesService): PaymentFeePort => ({ calculate: (s,a,c)=>fees.calculate(s,a,c) }), inject: [FeesService] },
    { provide: PAYMENT_FRAUD, useFactory: (fraud: FraudService): PaymentFraudPort => ({ evaluate: (context)=>fraud.evaluate(context) }), inject: [FraudService] },
    { provide: PAYMENT_NOTIFICATIONS, useFactory: (notifications: NotificationsService): PaymentNotificationPort => ({ sendReceipt: p=>notifications.sendReceipt(p), sendRefundAlert:p=>notifications.sendRefundAlert(p) }), inject: [NotificationsService] },
    PaymentsService,

    PostgresSettlementRepository,
    { provide: SETTLEMENT_FILE_REPOSITORY, useExisting: PostgresSettlementRepository },
    CsvSettlementParser,
    { provide: SETTLEMENT_FILE_PARSERS, useFactory: (csv: CsvSettlementParser): SettlementFileParser[] => [csv], inject: [CsvSettlementParser] },
    { provide: SettlementParserRegistry, useFactory: (parsers: SettlementFileParser[]) => new SettlementParserRegistry(parsers), inject: [SETTLEMENT_FILE_PARSERS] },
    { provide: PAYMENT_RECONCILIATION_HANDLER, useFactory: (moduleRef: ModuleRef): PaymentReconciliationHandlerPort => ({ handleCallback: (ref, outcome) => moduleRef.get<PaymentsService>(PaymentsService, { strict: false }).handleCallback(ref, outcome) }), inject: [ModuleRef] },
    ReconciliationService,
  ],
})
export class AppModule {}
