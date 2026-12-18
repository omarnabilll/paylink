import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { BillersController } from '../src/billers/billers.controller';
import { BillersService } from '../src/billers/billers.service';
import { PaymentsController } from '../src/payments/payments.controller';
import { PaymentsService } from '../src/payments/payments.service';

describe('PayLink HTTP API contracts', () => {
  let app: INestApplication;
  const billers = { listActiveBillers: jest.fn(), listActiveServices: jest.fn() };
  const payments = { inquireBill: jest.fn(), executePayment: jest.fn(), getPayment: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [BillersController, PaymentsController],
      providers: [
        { provide: BillersService, useValue: billers },
        { provide: PaymentsService, useValue: payments },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  beforeEach(() => jest.resetAllMocks());
  afterAll(async () => { await app?.close(); });

  it('serves active billers and their service definitions', async () => {
    const catalog = [{ code: 'ELECTROCO', name: 'Electricity', isActive: true }];
    const services = [{ serviceId: 'service-1', serviceCode: 'ELEC', billerCode: 'ELECTROCO',
      minAmount: '5.00', maxAmount: '10000.00', requiredInputs: [{ key: 'meter', isRequired: true }] }];
    billers.listActiveBillers.mockResolvedValue(catalog);
    billers.listActiveServices.mockResolvedValue(services);
    await request(app.getHttpServer()).get('/billers').expect(200).expect(catalog);
    await request(app.getHttpServer()).get('/billers/ELECTROCO/services').expect(200).expect(services);
    expect(billers.listActiveServices).toHaveBeenCalledWith('ELECTROCO');
  });

  it('returns inquiry amounts and the payment result over HTTP', async () => {
    const input = { customerId: 'customer-1', serviceId: 'service-1', serviceInputs: { meter: '123' } };
    const inquiry = { inquiryId: 'inquiry-1', serviceId: 'service-1', billAmount: '350.00',
      feeAmount: '2.50', totalAmount: '352.50', currency: 'EGP', expiresAt: '2026-12-18T12:00:00Z' };
    const paymentInput = { customerId: 'customer-1', inquiryId: 'inquiry-1', idempotencyKey: 'key-1' };
    const payment = { transactionId: 'tx-1', externalReference: 'ref-1', status: 'COMPLETED',
      billAmount: '350.00', feeAmount: '2.50', totalAmount: '352.50', currency: 'EGP' };
    payments.inquireBill.mockResolvedValue(inquiry);
    payments.executePayment.mockResolvedValue(payment);
    payments.getPayment.mockResolvedValue(payment);
    await request(app.getHttpServer()).post('/payments/inquiries').send(input).expect(201).expect(inquiry);
    await request(app.getHttpServer()).post('/payments').send(paymentInput).expect(201).expect(payment);
    await request(app.getHttpServer()).get('/payments/tx-1').expect(200).expect(payment);
    expect(payments.inquireBill).toHaveBeenCalledWith(input);
    expect(payments.executePayment).toHaveBeenCalledWith(paymentInput);
    expect(payments.getPayment).toHaveBeenCalledWith('tx-1');
  });
});
