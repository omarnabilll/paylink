import { DynamicModule, Module, Provider } from '@nestjs/common';
import { AquaCoSoapAdapter } from './adapters/aquaco-soap.adapter';
import { ElectroCoRestAdapter } from './adapters/electroco-rest.adapter';
import { TopUpNetRestAdapter } from './adapters/topupnet-rest.adapter';
import { BillerAdapter } from './biller-adapter.interface';
import { BillerAdapterRegistry } from './biller-adapter.registry';
import { BillersController } from './billers.controller';
import {
  BILLER_ADAPTERS,
  BillersService,
} from './billers.service';

@Module({})
export class BillersModule {
  /** Supply persistence and payment callback providers from their owning modules. */
  static register(options: {
    catalogProvider: Provider;
    callbackHandlerProvider: Provider;
    imports?: NonNullable<DynamicModule['imports']>;
  }): DynamicModule {
    const adapters = [ElectroCoRestAdapter, AquaCoSoapAdapter, TopUpNetRestAdapter];
    return {
      module: BillersModule,
      imports: options.imports,
      controllers: [BillersController],
      providers: [
        options.catalogProvider,
        options.callbackHandlerProvider,
        ...adapters,
        {
          provide: BILLER_ADAPTERS,
          useFactory: (...registeredAdapters: BillerAdapter[]) =>
            registeredAdapters,
          inject: adapters,
        },
        {
          provide: BillerAdapterRegistry,
          useFactory: (registeredAdapters: BillerAdapter[]) =>
            new BillerAdapterRegistry(registeredAdapters),
          inject: [BILLER_ADAPTERS],
        },
        BillersService,
      ],
      exports: [BillersService, BillerAdapterRegistry],
    };
  }
}
