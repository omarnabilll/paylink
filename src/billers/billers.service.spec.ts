import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BillerAdapterRegistry } from './biller-adapter.registry';
import type { BillerAdapter, BillerServiceDefinition } from './biller-adapter.interface';
import { BillersService } from './billers.service';

describe('biller catalog', () => {
  const serviceDefinition: BillerServiceDefinition = {
    serviceId: 'service-1', serviceCode: 'ELECTRICITY', billerCode: 'ELECTROCO',
    name: 'Electricity', minAmount: '5.00', maxAmount: '10000.00', isActive: true,
    requiredInputs: [{ key: 'meter', isRequired: true }],
  };
  function setup(active = true) {
    const catalog = {
      listActiveBillers: async () => [{ code: 'ELECTROCO', name: 'Electricity', isActive: true }],
      listActiveServices: async () => [serviceDefinition],
      findService: async () => ({ ...serviceDefinition, isActive: active }),
    };
    const adapter: BillerAdapter = {
      code: 'ELECTROCO',
      inquire: jest.fn(async () => ({ billAmount: '350.00', billerInquiryRef: 'ref-1' })),
      pay: async () => ({ outcome: 'PAID' }),
    };
    const service = new BillersService(catalog, new BillerAdapterRegistry([adapter]), {
      handleCallback: async () => undefined,
    });
    return { service, adapter };
  }
  it('lists active services with required fields and limits', async () => {
    expect(await setup().service.listActiveServices('ELECTROCO')).toEqual([serviceDefinition]);
  });
  it('rejects an inquiry for a disabled service', async () => {
    const { service, adapter } = setup(false);
    await expect(service.inquire('service-1', { meter: '123' })).rejects.toBeInstanceOf(NotFoundException);
    expect(adapter.inquire).not.toHaveBeenCalled();
  });
  it('requires the catalog input before asking the biller', async () => {
    const { service, adapter } = setup();
    await expect(service.inquire('service-1', {})).rejects.toBeInstanceOf(BadRequestException);
    expect(adapter.inquire).not.toHaveBeenCalled();
    expect(await service.inquire('service-1', { meter: '123' })).toMatchObject({ billAmount: '350.00' });
  });
});
