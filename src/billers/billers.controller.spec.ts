import { BillersController } from './billers.controller';
import type { BillersService } from './billers.service';

describe('BillersController catalog routes', () => {
  const service = { listActiveBillers: jest.fn(), listActiveServices: jest.fn() };
  const controller = new BillersController(service as unknown as BillersService);
  beforeEach(() => jest.resetAllMocks());

  it('returns the active billers', async () => {
    const billers = [{ code: 'WATER', name: 'Water', isActive: true }];
    service.listActiveBillers.mockResolvedValue(billers);
    await expect(controller.listActiveBillers()).resolves.toBe(billers);
    expect(service.listActiveBillers).toHaveBeenCalledTimes(1);
  });

  it('returns services for the selected biller', async () => {
    const services = [{ serviceId: 's1', billerCode: 'WATER' }];
    service.listActiveServices.mockResolvedValueOnce(services).mockResolvedValueOnce([]);
    await expect(controller.listActiveServices('WATER')).resolves.toBe(services);
    await expect(controller.listActiveServices('missing')).resolves.toEqual([]);
    expect(service.listActiveServices).toHaveBeenCalledWith('WATER');
    expect(service.listActiveServices).toHaveBeenCalledWith('missing');
  });
});
