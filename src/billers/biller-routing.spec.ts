import { BillerTimeoutError } from '../common/biller-timeout.error';
import { BillerAdapterRegistry } from './biller-adapter.registry';
import type { BillerAdapter, BillerServiceDefinition } from './biller-adapter.interface';
import { BillersService } from './billers.service';

describe('biller payment routing', () => {
  const service: BillerServiceDefinition = {
    serviceId: 's1', serviceCode: 'WATER', billerCode: 'AQUACO', name: 'Water',
    minAmount: '5.00', maxAmount: '10000.00', isActive: true, requiredInputs: [],
  };
  function setup() {
    const adapter: BillerAdapter = {
      code: 'AQUACO',
      inquire: async () => ({ billAmount: '350.00', billerInquiryRef: 'r1' }),
      pay: jest.fn(async () => ({ outcome: 'PAID' as const })),
    };
    const catalog = {
      listActiveBillers: async () => [{ code: 'AQUACO', name: 'Water', isActive: true }],
      listActiveServices: async () => [service], findService: async () => service,
    };
    const handler = { handleCallback: jest.fn(async () => undefined) };
    return { adapter, handler, billers: new BillersService(catalog, new BillerAdapterRegistry([adapter]), handler) };
  }
  const payment = { externalReference: 'r1', billAmount: '350.00', serviceId: 's1' };
  const inquiry = { serviceInputs: { meter: '123' } };
  it('sends payment through the selected adapter', async () => {
    const { billers, adapter } = setup();
    expect(await billers.pay(payment, inquiry)).toMatchObject({ outcome: 'PAID' });
    expect(adapter.pay).toHaveBeenCalledWith({ service, externalReference: 'r1', billAmount: '350.00', inputs: inquiry.serviceInputs });
  });
  it('keeps a pending biller response unresolved', async () => {
    const { billers, adapter } = setup();
    jest.spyOn(adapter, 'pay').mockResolvedValue({ outcome: 'PENDING' });
    await expect(billers.pay(payment, inquiry)).rejects.toBeInstanceOf(BillerTimeoutError);
  });
  it('preserves a biller refusal reason', async () => {
    const { billers, adapter } = setup();
    jest.spyOn(adapter, 'pay').mockResolvedValue({ outcome: 'REFUSED', reason: 'Amount rejected' });
    expect(await billers.pay(payment, inquiry)).toEqual({ outcome: 'REFUSED', reason: 'Amount rejected' });
  });
});
