import { Injectable, NotFoundException } from '@nestjs/common';
import { BillerAdapter } from './biller-adapter.interface';

@Injectable()
export class BillerAdapterRegistry {
  private readonly adaptersByCode: ReadonlyMap<string, BillerAdapter>;

  constructor(adapters: BillerAdapter[]) {
    const adapterMap = new Map<string, BillerAdapter>();
    for (const adapter of adapters) {
      const code = adapter.code.trim().toUpperCase();
      if (!code) throw new Error('Biller adapters must define a code');
      if (adapterMap.has(code)) throw new Error(`Duplicate biller adapter: ${code}`);
      adapterMap.set(code, adapter);
    }
    this.adaptersByCode = adapterMap;
  }

  getAdapter(billerCode: string): BillerAdapter {
    const adapter = this.adaptersByCode.get(billerCode.trim().toUpperCase());
    if (!adapter) {
      throw new NotFoundException(`No adapter is configured for biller ${billerCode}`);
    }
    return adapter;
  }
}
