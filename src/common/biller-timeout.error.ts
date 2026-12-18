export class BillerTimeoutError extends Error {
  constructor(message = 'The biller did not respond before the timeout') {
    super(message);
    this.name = 'BillerTimeoutError';
  }
}
