import { Body, Controller, Post } from '@nestjs/common';
import { ReconciliationService } from './reconciliation.service';
import * as reconciliationTypes from './reconciliation.types';

@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly service: ReconciliationService) {}

  @Post('files')
  processSettlementFile(
    @Body() input: reconciliationTypes.SettlementFileInput,
  ) {
    return this.service.run(input);
  }
}
