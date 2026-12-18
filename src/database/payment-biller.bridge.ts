import { Injectable } from '@nestjs/common';
import { BillersService } from '../billers/billers.service';
import { PaymentBillerPort, PaymentRecord, PaymentInquiry, BillerResult } from '../payments/payments.service';

@Injectable()
export class PaymentBillerBridge implements PaymentBillerPort {
  constructor(private readonly billers: BillersService) {}
  inquire(serviceId: string, inputs: Record<string, string>) { return this.billers.inquire(serviceId, inputs); }
  pay(payment: PaymentRecord, inquiry: PaymentInquiry): Promise<BillerResult> { return this.billers.pay(payment, inquiry); }
}
