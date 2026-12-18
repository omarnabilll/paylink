import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import {
  ExecutePaymentDto,
  InquireBillDto,
  BillInquiryResponse,
  PaymentResponse,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('inquiries')
  inquire(@Body() input: InquireBillDto): Promise<BillInquiryResponse> {
    return this.paymentsService.inquireBill(input);
  }

  @Post()
  execute(@Body() input: ExecutePaymentDto): Promise<PaymentResponse> {
    return this.paymentsService.executePayment(input);
  }

  @Get(':transactionId')
  getPayment(@Param('transactionId') transactionId: string): Promise<PaymentResponse> {
    return this.paymentsService.getPayment(transactionId);
  }
}
