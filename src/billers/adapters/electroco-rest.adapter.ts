import { Injectable } from '@nestjs/common';
import {
  BillerAdapter,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPaymentRequest,
  BillerPaymentResult,
} from '../biller-adapter.interface';
import { BillerTimeoutError } from '../../common/biller-timeout.error';

@Injectable()
export class ElectroCoRestAdapter implements BillerAdapter {
  readonly code = 'ELECTROCO';

  async inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    if (process.env.BILLER_DEMO_MODE === 'true' && !process.env.ELECTROCO_BASE_URL) {
      return { billAmount: '350.00', billerInquiryRef: `DEMO-ELECTRO-${request.inputs.meterNumber ?? 'METER'}` };
    }
    const result = await this.request('/inquiries', {
      serviceCode: request.service.serviceCode,
      inputs: request.inputs,
    });
    return {
      billAmount: this.stringField(result, 'billAmount'),
      billerInquiryRef: this.stringField(result, 'reference'),
    };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    if (process.env.BILLER_DEMO_MODE === 'true' && !process.env.ELECTROCO_BASE_URL) {
      return { outcome: 'PAID' };
    }
    const result = await this.request('/payments', {
      serviceCode: request.service.serviceCode,
      externalReference: request.externalReference,
      amount: request.billAmount,
      inputs: request.inputs,
    });
    return this.paymentResult(result);
  }

  private async request(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const baseUrl = process.env.ELECTROCO_BASE_URL;
    if (!baseUrl) throw new Error('ELECTROCO_BASE_URL is not configured');
    const response = await fetch(new URL(path, baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(900),
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new BillerTimeoutError();
      }
      throw error;
    });
    if (!response.ok) throw new Error(`ElectroCo returned HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  private stringField(response: Record<string, unknown>, key: string): string {
    const value = response[key];
    if (typeof value !== 'string') {
      throw new Error(`ElectroCo response is missing ${key}`);
    }
    return value;
  }

  private paymentResult(response: Record<string, unknown>): BillerPaymentResult {
    const status = response.status;
    if (status === 'PAID') return { outcome: 'PAID' };
    if (status === 'REFUSED') return { outcome: 'REFUSED', reason: String(response.reason ?? '') };
    if (status === 'PENDING') return { outcome: 'PENDING' };
    throw new Error('ElectroCo returned an unsupported payment status');
  }
}
