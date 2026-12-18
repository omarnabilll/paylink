import { BadRequestException } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import type { PaymentInquiry } from './payments.service';

describe('bill inquiry', () => {
  function setup() {
    const saveInquiry = jest.fn(async (_inquiry: PaymentInquiry) => {});
    const inquire = jest.fn(async () => ({
      billerCode: 'ELECTROCO', billAmount: '350.00', billerInquiryRef: 'bill-1',
    }));
    const calculate = jest.fn(async () => '2.50');
    const service = new PaymentsService(
      { saveInquiry } as unknown as ConstructorParameters<typeof PaymentsService>[0],
      {} as ConstructorParameters<typeof PaymentsService>[1],
      { inquire } as unknown as ConstructorParameters<typeof PaymentsService>[2],
      { calculate },
      {} as ConstructorParameters<typeof PaymentsService>[4],
      {} as ConstructorParameters<typeof PaymentsService>[5],
    );
    return { service, saveInquiry, inquire, calculate };
  }
  it('returns and stores the exact bill, fee and total', async () => {
    const { service, saveInquiry, calculate } = setup();
    const result = await service.inquireBill({
      customerId: 'customer-1', serviceId: 'service-1', serviceInputs: { meter: '123' },
    });
    expect(result).toMatchObject({ billAmount: '350.00', feeAmount: '2.50', totalAmount: '352.50', currency: 'EGP' });
    expect(calculate).toHaveBeenCalledWith('service-1', '350.00', 'customer-1');
    expect(saveInquiry).toHaveBeenCalledWith(expect.objectContaining({ inquiryId: result.inquiryId, customerId: 'customer-1' }));
  });
  it('expires the inquiry after five minutes', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-17T12:00:00Z'));
    try {
      const result = await setup().service.inquireBill({
        customerId: 'customer-1', serviceId: 'service-1', serviceInputs: { meter: '123' },
      });
      expect(result.expiresAt).toBe('2026-12-17T12:05:00.000Z');
    } finally { jest.useRealTimers(); }
  });
  it('rejects missing input before contacting the biller', async () => {
    const { service, inquire } = setup();
    await expect(service.inquireBill({
      customerId: '', serviceId: 'service-1', serviceInputs: {},
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(inquire).not.toHaveBeenCalled();
  });
});
