import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ElectroCoRestAdapter } from '../src/billers/adapters/electroco-rest.adapter';
import { expectOpenApiResponse } from './openapi-response';

// Opt in with a PostgreSQL connection that can create and drop schemas.
// Each run creates its own schema and removes it after the application closes.
const databaseUrl = process.env.PAYLINK_TEST_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;

suite('PayLink API with PostgreSQL', () => {
  const schema = `paylink_test_${randomUUID().replace(/-/g, '')}`;
  const previousUrl = process.env.DATABASE_URL;
  const previousMigrate = process.env.DB_AUTO_MIGRATE;
  let admin: Pool;
  let app: INestApplication;
  let created = false;

  beforeAll(async () => {
    admin = new Pool({ connectionString: databaseUrl });
    await admin.query(`CREATE SCHEMA ${schema}`);
    created = true;
    const isolatedUrl = new URL(databaseUrl!);
    isolatedUrl.searchParams.set('options', `-c search_path=${schema}`);
    process.env.DATABASE_URL = isolatedUrl.toString();
    process.env.DB_AUTO_MIGRATE = 'true';
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ElectroCoRestAdapter)
      .useValue({ code: 'ELECTROCO',
        inquire: async () => ({ billAmount: '350.00', billerInquiryRef: 'inquiry-provider-1' }),
        pay: async () => ({ outcome: 'PAID' }),
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  }, 30_000);

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      if (previousUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previousUrl;
      if (previousMigrate === undefined) delete process.env.DB_AUTO_MIGRATE;
      else process.env.DB_AUTO_MIGRATE = previousMigrate;
      if (admin) {
        try { if (created) await admin.query(`DROP SCHEMA ${schema} CASCADE`); }
        finally { await admin.end(); }
      }
    }
  });

  it('registers, tops up, inquires, pays and returns the persisted ledger once', async () => {
    const http = request(app.getHttpServer());
    const actorId = '00000000-0000-0000-0000-000000000001';
    const registration = await http.post('/accounts').send({ phoneNumber: '01012345678' }).expect(201);
    expect(registration.body).toMatchObject({ verificationLevel: 'BASIC', availableBalance: '0.00', heldBalance: '0.00', currency: 'EGP' });
    expectOpenApiResponse('/accounts', 'post', 201, registration.body);
    const customerId: string = registration.body.accountId;
    await http.get(`/accounts/${customerId}`).expect(200).expect(res => {
      expect(res.body).toMatchObject({ account_id: customerId, role: 'CUSTOMER', verification_level: 'BASIC' });
      expectOpenApiResponse('/accounts/{id}', 'get', 200, res.body);
    });
    const topup = await http.post(`/wallets/${customerId}/topups`).send({ amount: '500.00', reference: 'test-topup-1' }).expect(201);
    expect(topup.body).toMatchObject({ availableBalance: '500.00', heldBalance: '0.00', currency: 'EGP' });
    expectOpenApiResponse('/wallets/{accountId}/topups', 'post', 201, topup.body);
    await http.post(`/wallets/${customerId}/topups`).send({ amount: '500.00', reference: 'test-topup-1' }).expect(201);

    const biller = await http.post('/billers').send({ actorId, code: 'ELECTROCO', name: 'Electricity' }).expect(201);
    const service = await http.post(`/billers/${biller.body.biller_id}/services`).send({
      actorId, serviceCode: 'ELEC_TEST', name: 'Electricity', minAmount: '5.00', maxAmount: '10000.00',
      feeType: 'FIXED', feeConfig: { fixedAmount: '2.50' }, requiredInputs: [{ key: 'meter', isRequired: true }],
    }).expect(201);
    const serviceId: string = service.body.service_id;
    expectOpenApiResponse('/billers', 'post', 201, biller.body);
    expectOpenApiResponse('/billers/{id}/services', 'post', 201, service.body);
    await http.get('/billers/ELECTROCO/services').expect(200).expect(res => {
      expect(res.body[0]).toMatchObject({ serviceId, requiredInputs: [{ key: 'meter', isRequired: true }] });
      expectOpenApiResponse('/billers/{id}/services', 'get', 200, res.body);
    });
    const inquiry = await http.post('/payments/inquiries').send({ customerId, serviceId, serviceInputs: { meter: '123' } }).expect(201);
    expect(inquiry.body).toMatchObject({ billAmount: '350.00', feeAmount: '2.50', totalAmount: '352.50', currency: 'EGP' });
    expectOpenApiResponse('/payments/inquiries', 'post', 201, inquiry.body);
    const input = { customerId, inquiryId: inquiry.body.inquiryId, idempotencyKey: 'test-payment-1' };
    const payment = await http.post('/payments').send(input).expect(201);
    expect(payment.body).toMatchObject({ status: 'COMPLETED', totalAmount: '352.50' });
    expectOpenApiResponse('/payments', 'post', 201, payment.body);
    const duplicate = await http.post('/payments').send(input).expect(201);
    expect(duplicate.body).toEqual(payment.body);
    await http.get(`/payments/${payment.body.transactionId}`).expect(200).expect(payment.body);
    await http.get(`/wallets/${customerId}`).expect(200).expect(res => {
      expect(res.body).toMatchObject({ availableBalance: '147.50', heldBalance: '0.00', currency: 'EGP' });
      expectOpenApiResponse('/wallets/{accountId}', 'get', 200, res.body);
    });
    await http.get(`/wallets/${customerId}/transactions`).expect(200).expect(res => {
      expect(res.body.map((entry: { entry_type: string }) => entry.entry_type)).toEqual(['TOPUP', 'PAYMENT_DEBIT']);
      expectOpenApiResponse('/wallets/{accountId}/transactions', 'get', 200, res.body);
    });
  }, 30_000);
});
