import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import * as billerAdapterInterface from './biller-adapter.interface';
import { BillersService } from './billers.service';

@Controller('billers')
export class BillersController {
  constructor(private readonly billersService: BillersService) {}

  @Get()
  listActiveBillers() {
    return this.billersService.listActiveBillers();
  }

  @Get(':billerCode/services')
  listActiveServices(@Param('billerCode') billerCode: string) {
    return this.billersService.listActiveServices(billerCode);
  }

  /** The selected adapter must authenticate and normalize the provider callback. */
  @Post(':billerCode/callback')
  handleCallback(
    @Param('billerCode') billerCode: string,
    @Body() payload: unknown,
    @Headers() headers: billerAdapterInterface.BillerCallbackHeaders,
  ) {
    return this.billersService.handleCallback(billerCode, payload, headers);
  }
}
