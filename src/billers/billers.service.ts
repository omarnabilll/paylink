import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BillerTimeoutError } from '../common/biller-timeout.error';
import * as billerAdapterInterface from './biller-adapter.interface';
import { BillerAdapterRegistry } from './biller-adapter.registry';

export const BILLER_CATALOG = Symbol('BILLER_CATALOG');
export const BILLER_ADAPTERS = Symbol('BILLER_ADAPTERS');
export const BILLER_CALLBACK_HANDLER = Symbol('BILLER_CALLBACK_HANDLER');

@Injectable()
export class BillersService {
  constructor(
    @Inject(BILLER_CATALOG)
    private readonly catalog: billerAdapterInterface.BillerCatalogPort,
    private readonly registry: BillerAdapterRegistry,
    @Inject(BILLER_CALLBACK_HANDLER)
    private readonly callbackHandler: billerAdapterInterface.BillerCallbackHandlerPort,
  ) {}

  listActiveBillers(): Promise<billerAdapterInterface.BillerDefinition[]> {
    return this.catalog.listActiveBillers();
  }

  async listActiveServices(
    billerCode: string,
  ): Promise<billerAdapterInterface.BillerServiceDefinition[]> {
    const biller = (await this.catalog.listActiveBillers()).find(
      (item) => item.code.toUpperCase() === billerCode.toUpperCase(),
    );
    if (!biller) throw new NotFoundException('Active biller was not found');
    return this.catalog.listActiveServices(biller.code);
  }

  async inquire(
    serviceId: string,
    inputs: Record<string, string>,
  ): Promise<{
    billerCode: string;
    billAmount: string;
    billerInquiryRef: string;
  }> {
    const service = await this.getActiveService(serviceId);
    this.validateInputs(service, inputs);
    const adapter = this.registry.getAdapter(service.billerCode);
    try {
      const result = await adapter.inquire({ service, inputs });
      this.validateAmount(result.billAmount, service);
      return { billerCode: service.billerCode, ...result };
    } catch (error) {
      if (error instanceof BillerTimeoutError) throw error;
      throw new BadGatewayException('Biller inquiry failed');
    }
  }

  async pay(
    payment: {
      externalReference: string;
      billAmount: string;
      serviceId: string;
    },
    inquiry: { serviceInputs: Record<string, string> },
  ): Promise<{ outcome: 'PAID' | 'REFUSED'; reason?: string }> {
    const service = await this.getActiveService(payment.serviceId);
    this.validateAmount(payment.billAmount, service);
    const adapter = this.registry.getAdapter(service.billerCode);
    try {
      const result = await adapter.pay({
        service,
        externalReference: payment.externalReference,
        billAmount: payment.billAmount,
        inputs: inquiry.serviceInputs,
      });
      if (result.outcome === 'PENDING') throw new BillerTimeoutError();
      return {
        outcome: result.outcome as 'PAID' | 'REFUSED',
        reason: result.reason,
      };
    } catch (error) {
      if (error instanceof BillerTimeoutError) throw error;
      throw new BadGatewayException('Biller payment request failed');
    }
  }

  async handleCallback(
    billerCode: string,
    payload: unknown,
    headers: billerAdapterInterface.BillerCallbackHeaders,
  ): Promise<unknown> {
    const adapter = this.registry.getAdapter(billerCode);
    if (!adapter.parseCallback) {
      throw new BadRequestException(
        `Biller ${billerCode} does not support callbacks`,
      );
    }

    const callback = adapter.parseCallback(payload, headers);
    return this.callbackHandler.handleCallback(callback.externalReference, {
      outcome: callback.outcome,
      reason: callback.reason,
    });
  }

  private async getActiveService(
    serviceId: string,
  ): Promise<billerAdapterInterface.BillerServiceDefinition> {
    const service = await this.catalog.findService(serviceId);
    if (!service || !service.isActive)
      throw new NotFoundException('Active service was not found');
    return service;
  }

  private validateInputs(
    service: billerAdapterInterface.BillerServiceDefinition,
    inputs: Record<string, string>,
  ): void {
    for (const field of service.requiredInputs) {
      const value = inputs[field.key];
      if (field.isRequired && (!value || !value.trim())) {
        throw new BadRequestException(`${field.key} is required`);
      }
      if (
        value &&
        field.validationRegex &&
        !new RegExp(field.validationRegex).test(value)
      ) {
        throw new BadRequestException(`${field.key} has an invalid format`);
      }
    }
  }

  private validateAmount(
    value: string,
    service: billerAdapterInterface.BillerServiceDefinition,
  ): void {
    const toMinorUnits = (amount: string): bigint => {
      if (!/^\d+(\.\d{1,2})?$/.test(amount)) throw new Error('invalid money');
      const [whole, fraction = ''] = amount.split('.');
      return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
    };

    try {
      const amount = toMinorUnits(value);
      if (
        amount <= 0n ||
        amount < toMinorUnits(service.minAmount) ||
        amount > toMinorUnits(service.maxAmount)
      ) {
        throw new Error('amount outside limits');
      }
    } catch {
      throw new ServiceUnavailableException(
        'Biller amount is invalid or outside service limits',
      );
    }
  }
}
