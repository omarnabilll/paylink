import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { OperationsService } from './operations.service';

@Controller()
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Post('accounts')
  register(@Body() body: { phoneNumber: string }) {
    return this.operations.register(body.phoneNumber);
  }

  @Get('accounts/by-phone/:phoneNumber')
  accountByPhone(@Param('phoneNumber') phoneNumber: string) {
    return this.operations.accountByPhone(phoneNumber);
  }

  @Get('accounts/:id')
  account(@Param('id') id: string) { return this.operations.account(id); }

  @Get('wallets/:accountId')
  wallet(@Param('accountId') id: string) { return this.operations.wallet(id); }

  @Get('wallets/:accountId/transactions')
  history(@Param('accountId') id: string) { return this.operations.history(id); }

  @Post('wallets/:accountId/topups')
  topup(@Param('accountId') id: string, @Body() body: { amount: string; reference: string }) {
    return this.operations.topup(id, body.amount, body.reference);
  }

  @Post('billers')
  createBiller(@Body() body: Parameters<OperationsService['createBiller']>[0]) {
    return this.operations.createBiller(body);
  }

  @Patch('billers/:id')
  updateBiller(@Param('id') id: string, @Body() body: Parameters<OperationsService['updateBiller']>[1]) {
    return this.operations.updateBiller(id, body);
  }

  @Post('billers/:id/services')
  createService(@Param('id') id: string, @Body() body: Parameters<OperationsService['createService']>[1]) {
    return this.operations.createService(id, body);
  }

  @Patch('services/:id')
  updateService(@Param('id') id: string, @Body() body: Parameters<OperationsService['updateService']>[1]) {
    return this.operations.updateService(id, body);
  }

  @Get('services/:id')
  service(@Param('id') id: string) { return this.operations.service(id); }

  @Get('support/payments/:reference')
  paymentHistory(@Param('reference') reference: string) { return this.operations.paymentHistory(reference); }

  @Post('support/accounts/:id/block')
  block(@Param('id') id: string, @Body() body: { actorId: string }) {
    return this.operations.setBlocked(id, true, body.actorId);
  }

  @Post('support/accounts/:id/unblock')
  unblock(@Param('id') id: string, @Body() body: { actorId: string }) {
    return this.operations.setBlocked(id, false, body.actorId);
  }

  @Get('reconciliation/files/:id')
  report(@Param('id') id: string) { return this.operations.report(id); }
}
