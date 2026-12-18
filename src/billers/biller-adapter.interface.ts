export interface BillerServiceDefinition {
  serviceId: string;
  serviceCode: string;
  billerCode: string;
  name: string;
  minAmount: string;
  maxAmount: string;
  isActive: boolean;
  requiredInputs: Array<{
    key: string;
    isRequired: boolean;
    validationRegex?: string;
  }>;
}

export interface BillerDefinition {
  code: string;
  name: string;
  isActive: boolean;
}

export interface BillerInquiryRequest {
  service: BillerServiceDefinition;
  inputs: Record<string, string>;
}

export interface BillerInquiryResult {
  billAmount: string;
  billerInquiryRef: string;
}

export interface BillerPaymentRequest {
  service: BillerServiceDefinition;
  externalReference: string;
  billAmount: string;
  inputs: Record<string, string>;
}

export interface BillerPaymentResult {
  outcome: 'PAID' | 'REFUSED' | 'PENDING';
  reason?: string;
}

export interface NormalizedBillerCallback {
  externalReference: string;
  outcome: 'PAID' | 'REFUSED';
  reason?: string;
}

export type BillerCallbackHeaders = Record<string, string | string[] | undefined>;

/** Each provider protocol stays behind this port; core payment code uses normalized results. */
export interface BillerAdapter {
  readonly code: string;
  inquire(request: BillerInquiryRequest): Promise<BillerInquiryResult>;
  pay(request: BillerPaymentRequest): Promise<BillerPaymentResult>;
  parseCallback?(
    payload: unknown,
    headers: BillerCallbackHeaders,
  ): NormalizedBillerCallback;
}

export interface BillerCatalogPort {
  listActiveBillers(): Promise<BillerDefinition[]>;
  listActiveServices(billerCode: string): Promise<BillerServiceDefinition[]>;
  findService(serviceId: string): Promise<BillerServiceDefinition | null>;
}

export interface BillerCallbackHandlerPort {
  handleCallback(
    externalReference: string,
    outcome: { outcome: 'PAID' | 'REFUSED'; reason?: string },
  ): Promise<unknown>;
}
