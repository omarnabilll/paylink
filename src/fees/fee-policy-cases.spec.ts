import { InternalServerErrorException } from '@nestjs/common';
import { FeesService } from './fees.service';
import type { ServiceFeePolicy } from './fee-policy';
import { FixedFeeStrategy } from './strategies/fixed-fee.strategy';
import { PercentageFeeStrategy } from './strategies/percentage-fee.strategy';
import { TieredFeeStrategy } from './strategies/tiered-fee.strategy';

describe('configured biller fees', () => {
  function serviceFor(rule: ServiceFeePolicy['rule'], window: Partial<ServiceFeePolicy> = {}) {
    const policy: ServiceFeePolicy = {
      serviceId: 'service-1', billerCode: 'BILLER', rule, isActive: true,
      promotionStartsAt: null, promotionEndsAt: null, ...window,
    };
    return new FeesService({ findServiceFeePolicy: async () => policy }, [
      new FixedFeeStrategy(), new PercentageFeeStrategy(), new TieredFeeStrategy(),
    ]);
  }
  it.each([
    ['5.00', '1.00'], ['100.00', '1.50'], ['101.00', '1.52'], ['200.00', '3.00'],
  ])('calculates mobile top-up fee for %s EGP', async (amount, expected) => {
    const service = serviceFor({ type: 'PERCENTAGE', ratePercent: '1.5', minimumFeeAmount: '1.00' });
    expect(await service.calculate('service-1', amount, 'customer-1')).toBe(expected);
  });
  it.each([
    ['199.99', '2.00'], ['200.00', '2.00'], ['200.01', '4.00'],
  ])('calculates internet fee for %s EGP', async (amount, expected) => {
    const service = serviceFor({ type: 'TIERED', tiers: [
      { upToAmount: null, feeAmount: '4.00' }, { upToAmount: '200.00', feeAmount: '2.00' },
    ] });
    expect(await service.calculate('service-1', amount, 'customer-1')).toBe(expected);
  });
  it('rejects an incomplete promotion window', async () => {
    const service = serviceFor({ type: 'FIXED', fixedAmount: '2.50' }, {
      promotionStartsAt: '2026-12-01T00:00:00Z', promotionEndsAt: null,
    });
    await expect(service.calculate('service-1', '350.00', 'customer-1')).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
