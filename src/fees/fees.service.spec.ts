import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { FeesService } from './fees.service';
import type { ServiceFeePolicy } from './fee-policy';
import { FixedFeeStrategy } from './strategies/fixed-fee.strategy';
import { PercentageFeeStrategy } from './strategies/percentage-fee.strategy';
import { TieredFeeStrategy } from './strategies/tiered-fee.strategy';

describe('fee service', () => {
  const policy: ServiceFeePolicy = {
    serviceId: 'service-1', billerCode: 'ELECTROCO',
    rule: { type: 'FIXED', fixedAmount: '2.50' },
    promotionStartsAt: null, promotionEndsAt: null, isActive: true,
  };

  function setup(current: ServiceFeePolicy | null) {
    const repository = { findServiceFeePolicy: jest.fn(async () => current) };
    const service = new FeesService(repository, [
      new FixedFeeStrategy(), new PercentageFeeStrategy(), new TieredFeeStrategy(),
    ]);
    return { service, repository };
  }

  afterEach(() => jest.useRealTimers());

  it('reads the current policy for each calculation', async () => {
    const { service, repository } = setup(policy);
    expect(await service.calculate('service-1', '350.00', 'customer-1')).toBe('2.50');
    repository.findServiceFeePolicy.mockResolvedValue({
      ...policy, rule: { type: 'FIXED', fixedAmount: '3.00' },
    });
    expect(await service.calculate('service-1', '350.00', 'customer-1')).toBe('3.00');
  });

  it('waives fees only during the configured promotion window', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-17T12:00:00Z'));
    const { service } = setup({
      ...policy, promotionStartsAt: '2026-12-17T12:00:00Z',
      promotionEndsAt: '2026-12-17T13:00:00Z',
    });
    expect(await service.calculate('service-1', '350.00', 'customer-1')).toBe('0.00');
    jest.setSystemTime(new Date('2026-12-17T13:00:00Z'));
    expect(await service.calculate('service-1', '350.00', 'customer-1')).toBe('2.50');
  });

  it('rejects missing or inactive policies and invalid amounts', async () => {
    await expect(setup(null).service.calculate('service-1', '350.00', 'customer-1'))
      .rejects.toBeInstanceOf(NotFoundException);
    await expect(setup({ ...policy, isActive: false }).service.calculate('service-1', '350.00', 'customer-1'))
      .rejects.toBeInstanceOf(NotFoundException);
    await expect(setup(policy).service.calculate('service-1', '0.00', 'customer-1'))
      .rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('calculates the required 40 percent agent commission', () => {
    expect(setup(policy).service.calculateAgentCommission('2.50')).toBe('1.00');
    expect(setup(policy).service.calculateAgentCommission('0.00')).toBe('0.00');
  });
});
