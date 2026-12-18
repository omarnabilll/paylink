import { DynamicModule, Module, Provider } from '@nestjs/common';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

/**
 * Register the persistence, wallet, biller, fee, fraud and notification adapters
 * from their owning modules. Keeping those ports outside this module preserves
 * the dependency direction and lets each adapter be replaced independently.
 */
@Module({})
export class PaymentsModule {
  static register(
    adapters: Provider[],
    imports: NonNullable<DynamicModule['imports']> = [],
  ): DynamicModule {
    return {
      module: PaymentsModule,
      imports,
      controllers: [PaymentsController],
      providers: [PaymentsService, ...adapters],
      exports: [PaymentsService],
    };
  }
}
