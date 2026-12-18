import { OperationsController } from './operations.controller';
import type { OperationsService } from './operations.service';

describe('operations routes', () => {
  const operations = {
    register: jest.fn(), account: jest.fn(), accountByPhone: jest.fn(), wallet: jest.fn(), history: jest.fn(),
    topup: jest.fn(), createBiller: jest.fn(), updateBiller: jest.fn(),
    createService: jest.fn(), updateService: jest.fn(), service: jest.fn(),
    paymentHistory: jest.fn(), setBlocked: jest.fn(), report: jest.fn(),
  };

  const controller = new OperationsController(
    operations as unknown as OperationsService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('forwards account and wallet requests', async () => {
    await controller.register({ phoneNumber: '01234567890' });
    await controller.account('a1');
    await controller.accountByPhone('01234567890');
    await controller.wallet('a1');
    await controller.history('a1');
    await controller.topup('a1', { amount: '10.00', reference: 'r1' });

    expect(operations.register).toHaveBeenCalledWith('01234567890');
    expect(operations.account).toHaveBeenCalledWith('a1');
    expect(operations.accountByPhone).toHaveBeenCalledWith('01234567890');
    expect(operations.wallet).toHaveBeenCalledWith('a1');
    expect(operations.history).toHaveBeenCalledWith('a1');
    expect(operations.topup).toHaveBeenCalledWith('a1', '10.00', 'r1');
  });

  it('forwards catalog requests', async () => {
    const biller = { actorId: 'a1', code: 'WATER', name: 'Water' };
    const update = { actorId: 'a1', isActive: false };
    const service = {
      actorId: 'a1',
      serviceCode: 'W1',
      name: 'Water',
      minAmount: '5.00',
      maxAmount: '10000.00',
      feeType: 'FIXED',
      feeConfig: { fixedAmount: '2.50' },
      requiredInputs: [],
    };

    await controller.createBiller(biller);
    await controller.updateBiller('b1', update);
    await controller.createService('b1', service);
    await controller.updateService('s1', update);
    await controller.service('s1');

    expect(operations.createBiller).toHaveBeenCalledWith(biller);
    expect(operations.updateBiller).toHaveBeenCalledWith('b1', update);
    expect(operations.createService).toHaveBeenCalledWith('b1', service);
    expect(operations.updateService).toHaveBeenCalledWith('s1', update);
    expect(operations.service).toHaveBeenCalledWith('s1');
  });

  it('forwards support and settlement requests', async () => {
    await controller.paymentHistory('r1');
    await controller.block('a1', { actorId: 's1' });
    await controller.unblock('a1', { actorId: 's1' });
    await controller.report('f1');

    expect(operations.paymentHistory).toHaveBeenCalledWith('r1');
    expect(operations.setBlocked).toHaveBeenCalledWith('a1', true, 's1');
    expect(operations.setBlocked).toHaveBeenCalledWith('a1', false, 's1');
    expect(operations.report).toHaveBeenCalledWith('f1');
  });
});