import { FraudContext, FraudResult } from './fraud.types';

export abstract class FraudRule {
  private nextRule?: FraudRule;

  setNext(next: FraudRule): FraudRule {
    this.nextRule = next;
    return next;
  }

  async evaluate(context: FraudContext): Promise<FraudResult> {
    const result = await this.check(context);
    if (!result.allowed) return result;
    return this.nextRule ? this.nextRule.evaluate(context) : result;
  }

  protected abstract check(context: FraudContext): Promise<FraudResult>;
}
