import { DynamicModule, Module, Provider } from '@nestjs/common';
import { NotificationsService } from './notifications.service';

@Module({})
export class NotificationsModule {
  /** Providers must bind the log store, recipient lookup, SMS gateway and push gateway tokens. */
  static register(providers: Provider[]): DynamicModule {
    return {
      module: NotificationsModule,
      providers: [...providers, NotificationsService],
      exports: [NotificationsService],
    };
  }
}
