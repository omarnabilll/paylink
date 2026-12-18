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
export class AquaCoSoapAdapter implements BillerAdapter {
  readonly code = 'AQUACO';

  async inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult> {
    if (process.env.BILLER_DEMO_MODE === 'true' && !process.env.AQUACO_SOAP_URL) {
      // Simulate AquaCo's slower SOAP response (normally 2-4 seconds).
      await new Promise((resolve) => setTimeout(resolve, 2500));
      return { billAmount: '80.00', billerInquiryRef: `DEMO-AQUA-${request.inputs.accountNumber ?? 'ACCOUNT'}` };
    }
    const xml = await this.request('InquireBill', {
      serviceCode: request.service.serviceCode,
      inputs: request.inputs,
    });
    return {
      billAmount: this.xmlField(xml, 'BillAmount'),
      billerInquiryRef: this.xmlField(xml, 'Reference'),
    };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    if (process.env.BILLER_DEMO_MODE === 'true' && !process.env.AQUACO_SOAP_URL) {
      return { outcome: 'PAID' };
    }
    const xml = await this.request('PayBill', {
      serviceCode: request.service.serviceCode,
      externalReference: request.externalReference,
      amount: request.billAmount,
      inputs: request.inputs,
    });
    const status = this.xmlField(xml, 'Status');
    if (status === 'PAID') return { outcome: 'PAID' };
    if (status === 'REFUSED') return { outcome: 'REFUSED', reason: this.optionalXmlField(xml, 'Reason') };
    throw new Error('AquaCo returned an unsupported payment status');
  }

  private async request(
    operation: string,
    values: Record<string, unknown>,
  ): Promise<string> {
    const endpoint = process.env.AQUACO_SOAP_URL;
    if (!endpoint) throw new Error('AQUACO_SOAP_URL is not configured');
    const body = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${operation}>${this.toXml(values)}</${operation}></soap:Body></soap:Envelope>`;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'text/xml; charset=utf-8', SOAPAction: operation },
      body,
      signal: AbortSignal.timeout(5_000),
    }).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new BillerTimeoutError();
      }
      throw error;
    });
    if (!response.ok) throw new Error(`AquaCo returned HTTP ${response.status}`);
    return response.text();
  }

  private toXml(values: Record<string, unknown>): string {
    return Object.entries(values)
      .map(([key, value]) => {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          const children = Object.entries(value as Record<string, unknown>)
            .map(([childKey, childValue]) =>
              `<${childKey}>${this.escapeXml(String(childValue))}</${childKey}>`,
            )
            .join('');
          return `<${key}>${children}</${key}>`;
        }
        return `<${key}>${this.escapeXml(String(value))}</${key}>`;
      })
      .join('');
  }

  private xmlField(xml: string, field: string): string {
    const value = this.optionalXmlField(xml, field);
    if (!value) throw new Error(`AquaCo response is missing ${field}`);
    return value;
  }

  private optionalXmlField(xml: string, field: string): string | undefined {
    const match = new RegExp(`<${field}>(.*?)</${field}>`, 's').exec(xml);
    return match?.[1]?.trim();
  }

  private escapeXml(value: string): string {
    return value
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&apos;');
  }
}
