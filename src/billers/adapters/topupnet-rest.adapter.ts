import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import {
  BillerAdapter,
  BillerCallbackHeaders,
  BillerInquiryRequest,
  BillerInquiryResult,
  BillerPaymentRequest,
  BillerPaymentResult,
  NormalizedBillerCallback,
} from '../biller-adapter.interface';
import { BillerTimeoutError } from '../../common/biller-timeout.error';

@Injectable()
export class TopUpNetRestAdapter implements BillerAdapter {
  readonly code = 'TOPUPNET';

  async inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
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
    const result = await this.request('/payments', {
      serviceCode: request.service.serviceCode,
      externalReference: request.externalReference,
      amount: request.billAmount,
      inputs: request.inputs,
    });
    if (result.status === 'ACCEPTED' || result.status === 'PENDING') {
      return { outcome: 'PENDING' };
    }
    if (result.status === 'PAID') return { outcome: 'PAID' };
    if (result.status === 'REFUSED') {
      return { outcome: 'REFUSED', reason: String(result.reason ?? '') };
    }
    throw new Error('TopUpNet returned an unsupported payment status');
  }

  parseCallback(payload: unknown, headers: BillerCallbackHeaders): NormalizedBillerCallback {
    const secret = process.env.TOPUPNET_WEBHOOK_SECRET;
    const signature = headers['x-topup-signature'];
    if (!secret || typeof signature !== 'string' || !this.isValidSignature(payload, secret, signature)) {
      throw new UnauthorizedException('Invalid TopUpNet callback signature');
    }
    if (!payload || typeof payload !== 'object') {
      throw new UnauthorizedException('Invalid TopUpNet callback payload');
    }
    const callback = payload as Record<string, unknown>;
    if (typeof callback.externalReference !== 'string') {
      throw new UnauthorizedException('Callback externalReference is missing');
    }
    const status = String(callback.status).toUpperCase();
    if (!['PAID', 'REFUSED', 'SUCCESS', 'FAILED'].includes(status)) {
      throw new UnauthorizedException('Callback status is invalid');
    }
    return {
      externalReference: callback.externalReference,
      outcome: status === 'PAID' || status === 'SUCCESS' ? 'PAID' : 'REFUSED',
      reason: typeof callback.reason === 'string' ? callback.reason : undefined,
    };
  }

  private async request(path: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const baseUrl = process.env.TOPUPNET_BASE_URL;
    if (!baseUrl) throw new Error('TOPUPNET_BASE_URL is not configured');
    const response = await fetch(new URL(path, baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new BillerTimeoutError();
      }
      throw error;
    });
    if (!response.ok) throw new Error(`TopUpNet returned HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  }

  private stringField(response: Record<string, unknown>, key: string): string {
    const value = response[key];
    if (typeof value !== 'string') {
      throw new Error(`TopUpNet response is missing ${key}`);
    }
    return value;
  }

  private isValidSignature(payload: unknown, secret: string, signature: string): boolean {
    const expected = createHmac('sha256', secret)
      .update(JSON.stringify(payload))
      .digest('hex');
    const provided = signature.replace(/^sha256=/, '');
    const expectedBuffer = Buffer.from(expected, 'hex');
    const providedBuffer = Buffer.from(provided, 'hex');
    return (
      expectedBuffer.length === providedBuffer.length &&
      timingSafeEqual(expectedBuffer, providedBuffer)
    );
  }
}
