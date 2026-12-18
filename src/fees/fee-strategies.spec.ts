import { FixedFeeStrategy } from './strategies/fixed-fee.strategy';
import { PercentageFeeStrategy } from './strategies/percentage-fee.strategy';
import { TieredFeeStrategy } from './strategies/tiered-fee.strategy';
import { PromotionFeeDecorator } from './promotion-fee.decorator';
import { fromMinorUnits, toMinorUnits } from './money';

describe('PayLink fee rules', () => {
  const fixed = new FixedFeeStrategy();
  const percentage = new PercentageFeeStrategy();
  const tiered = new TieredFeeStrategy();
  const fixedRule = { type: 'FIXED' as const, fixedAmount: '2.50' };
  const percentageRule = { type: 'PERCENTAGE' as const, ratePercent: '1.5', minimumFeeAmount: '1.00' };
  const tieredRule = {
    type: 'TIERED' as const,
    tiers: [{ upToAmount: '200.00', feeAmount: '2.00' }, { upToAmount: null, feeAmount: '4.00' }],
  };

  it('charges 2.50 EGP for electricity and water', () => {
    expect(fixed.calculate(toMinorUnits('350.00'), fixedRule)).toBe(250n);
  });

  it('applies 1.5 percent with a 1 EGP minimum', () => {
    expect(percentage.calculate(toMinorUnits('20.00'), percentageRule)).toBe(100n);
    expect(percentage.calculate(toMinorUnits('200.00'), percentageRule)).toBe(300n);
    expect(percentage.calculate(toMinorUnits('101.00'), percentageRule)).toBe(152n);
  });

  it('uses the inclusive 200 EGP internet threshold', () => {
    expect(tiered.calculate(toMinorUnits('200.00'), tieredRule)).toBe(200n);
    expect(tiered.calculate(toMinorUnits('200.01'), tieredRule)).toBe(400n);
  });

  it('waives the fee during a promotion', () => {
    expect(new PromotionFeeDecorator(fixed, true).calculate(35000n, fixedRule)).toBe(0n);
    expect(new PromotionFeeDecorator(fixed, false).calculate(35000n, fixedRule)).toBe(250n);
  });

  it('preserves exact decimal amounts and rejects invalid money', () => {
    expect(fromMinorUnits(toMinorUnits('123.45'))).toBe('123.45');
    expect(() => toMinorUnits('1.001')).toThrow();
    expect(() => toMinorUnits('-1.00')).toThrow();
  });
});
