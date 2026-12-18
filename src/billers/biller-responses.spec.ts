import { ElectroCoRestAdapter } from './adapters/electroco-rest.adapter';
import { AquaCoSoapAdapter } from './adapters/aquaco-soap.adapter';
import { TopUpNetRestAdapter } from './adapters/topupnet-rest.adapter';
import type { BillerServiceDefinition } from './biller-adapter.interface';

describe('biller response formats', () => {
  const service: BillerServiceDefinition = {
    serviceId: 's1', serviceCode: 'UTILITY', billerCode: 'ELECTROCO',
    name: 'Utility', minAmount: '5.00', maxAmount: '10000.00', isActive: true, requiredInputs: [],
  };
  const inputs = { meter: '123' };
  const originalFetch = globalThis.fetch;
  const env = { ...process.env };
  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...env };
  });

  it('reads an ElectroCo inquiry and confirmed payment from JSON', async () => {
    process.env.ELECTROCO_BASE_URL = 'http://electroco.test';
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ billAmount: '350.00', reference: 'e1' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'PAID' }) });
    const adapter = new ElectroCoRestAdapter();
    expect(await adapter.inquire({ service, inputs })).toEqual({ billAmount: '350.00', billerInquiryRef: 'e1' });
    expect(await adapter.pay({ service, inputs, externalReference: 'p1', billAmount: '350.00' }))
      .toMatchObject({ outcome: 'PAID' });
  });
  it('reads an AquaCo inquiry and refusal from XML', async () => {
    process.env.AQUACO_SOAP_URL = 'http://aquaco.test';
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, text: async () => '<BillAmount>80.00</BillAmount><Reference>a1</Reference>' })
      .mockResolvedValueOnce({ ok: true, text: async () => '<Status>REFUSED</Status><Reason>Amount rejected</Reason>' });
    const adapter = new AquaCoSoapAdapter();
    expect(await adapter.inquire({ service, inputs })).toEqual({ billAmount: '80.00', billerInquiryRef: 'a1' });
    expect(await adapter.pay({ service, inputs, externalReference: 'p1', billAmount: '80.00' }))
      .toEqual({ outcome: 'REFUSED', reason: 'Amount rejected' });
  });
  it('recognizes a TopUpNet payment awaiting confirmation', async () => {
    process.env.TOPUPNET_BASE_URL = 'http://topupnet.test';
    globalThis.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ billAmount: '50.00', reference: 't1' }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ACCEPTED' }) });
    const adapter = new TopUpNetRestAdapter();
    expect(await adapter.inquire({ service, inputs })).toEqual({ billAmount: '50.00', billerInquiryRef: 't1' });
    expect(await adapter.pay({ service, inputs, externalReference: 'p1', billAmount: '50.00' }))
      .toEqual({ outcome: 'PENDING' });
  });
});
