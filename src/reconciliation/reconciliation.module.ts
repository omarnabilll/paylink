import { DynamicModule, Module, Provider } from '@nestjs/common';
import { CsvSettlementParser } from './parsers/csv-settlement.parser';
import { ReconciliationService } from './reconciliation.service';
import { SETTLEMENT_FILE_PARSERS } from './reconciliation.tokens';
import { SettlementParserRegistry } from './settlement-parser.registry';
import { SettlementFileParser } from './reconciliation.types';

@Module({})
export class ReconciliationModule {
  /** Providers must bind repository and payment-resolution ports. */
  static register(providers: Provider[]): DynamicModule {
    return {
      module: ReconciliationModule,
      providers: [
        ...providers,
        CsvSettlementParser,
        {
          provide: SETTLEMENT_FILE_PARSERS,
          useFactory: (csvParser: CsvSettlementParser) => [csvParser],
          inject: [CsvSettlementParser],
        },
        {
          provide: SettlementParserRegistry,
          useFactory: (parsers: SettlementFileParser[]) => new SettlementParserRegistry(parsers),
          inject: [SETTLEMENT_FILE_PARSERS],
        },
        ReconciliationService,
      ],
      exports: [ReconciliationService],
    };
  }
}
