import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { FraudRule } from './fraud-rule';
import { FRAUD_DATA, FRAUD_RULE_CHAIN } from './fraud.tokens';
import * as fraudTypes from './fraud.types';

@Injectable()
export class FraudService {
  constructor(
    @Inject(FRAUD_DATA) private readonly fraudData: fraudTypes.FraudDataPort,
    @Inject(FRAUD_RULE_CHAIN) private readonly ruleChain: FraudRule,
  ) {}

  async evaluate(input: {
    accountId: string;
    paymentId: string;
    amount: string;
  }): Promise<fraudTypes.FraudResult> {
    const now = new Date();
    let snapshot: fraudTypes.FraudAccountSnapshot | null;
    try {
      snapshot = await this.fraudData.loadAccountSnapshot(
        input.accountId,
        now,
        input.paymentId,
      );
    } catch {
      throw new ServiceUnavailableException('Fraud checks are unavailable');
    }
    if (!snapshot) throw new NotFoundException('Account was not found');

    const context: fraudTypes.FraudContext = { ...input, ...snapshot, now };
    return this.ruleChain.evaluate(context);
  }
}
