export class InsufficientFundsError extends Error {
  constructor(message = 'Wallet has insufficient available funds') {
    super(message);
    this.name = 'InsufficientFundsError';
  }
}
