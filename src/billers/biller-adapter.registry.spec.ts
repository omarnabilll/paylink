import { BillerAdapter } from './biller-adapter.interface';
import { BillerAdapterRegistry } from './biller-adapter.registry';

describe('biller adapter registry', () => {
  it('routes a new biller through its adapter', async () => {
    const existing: BillerAdapter = {
      code: 'ELECTROCO',
      inquire: async () => ({ billAmount: '350.00', billerInquiryRef: 'electric-1' }),
      pay: async () => ({ outcome: 'PAID' }),
    };
    const newBiller: BillerAdapter = {
      code: 'NEW_BILLER',
      inquire: jest.fn(async () => ({ billAmount: '80.00', billerInquiryRef: 'new-1' })),
      pay: async () => ({ outcome: 'PAID' }),
    };
    const registry = new BillerAdapterRegistry([existing, newBiller]);
    const adapter = registry.getAdapter('NEW_BILLER');
    const result = await adapter.inquire({
      service: {
        serviceId: 'service-1', serviceCode: 'NEW_SERVICE', billerCode: 'NEW_BILLER',
        name: 'New service', minAmount: '5.00', maxAmount: '10000.00',
        isActive: true, requiredInputs: [],
      },
      inputs: { reference: '123' },
    });
    expect(result).toEqual({ billAmount: '80.00', billerInquiryRef: 'new-1' });
    expect(newBiller.inquire).toHaveBeenCalledTimes(1);
    expect(registry.getAdapter('ELECTROCO')).toBe(existing);
  });
});
