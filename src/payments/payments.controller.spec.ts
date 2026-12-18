import { PaymentsController } from './payments.controller';
import type { PaymentsService } from './payments.service';
import type { InquireBillDto, ExecutePaymentDto } from './dto/payment.dto';

describe('PaymentsController', () => {
  const service = { inquireBill: jest.fn(), executePayment: jest.fn(), getPayment: jest.fn() };
  const controller = new PaymentsController(service as unknown as PaymentsService);
  beforeEach(() => jest.resetAllMocks());

  it('returns the bill inquiry result', async () => {
    const input = { customerId: 'c1', serviceId: 's1', serviceInputs: { account: '123' } } as InquireBillDto;
    const result = { inquiryId: 'i1', totalAmount: '105.00' };
    service.inquireBill.mockResolvedValue(result);
    await expect(controller.inquire(input)).resolves.toBe(result);
    expect(service.inquireBill).toHaveBeenCalledWith(input);
  });

  it('returns the payment execution result', async () => {
    const input = { inquiryId: 'i1', customerId: 'c1', idempotencyKey: 'k1' } as ExecutePaymentDto;
    const result = { transactionId: 'tx1', status: 'COMPLETED' };
    service.executePayment.mockResolvedValue(result);
    await expect(controller.execute(input)).resolves.toBe(result);
    expect(service.executePayment).toHaveBeenCalledWith(input);
  });

  it('returns the requested payment and propagates missing payment errors', async () => {
    const result = { transactionId: 'tx1', status: 'COMPLETED' };
    service.getPayment.mockResolvedValueOnce(result).mockRejectedValueOnce(new Error('Payment not found'));
    await expect(controller.getPayment('tx1')).resolves.toBe(result);
    await expect(controller.getPayment('missing')).rejects.toThrow('Payment not found');
    expect(service.getPayment).toHaveBeenCalledWith('missing');
  });
});
