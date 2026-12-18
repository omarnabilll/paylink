import { BadRequestException } from '@nestjs/common';
import { CsvSettlementParser } from './parsers/csv-settlement.parser';

describe('settlement CSV', () => {
  const parser = new CsvSettlementParser();
  const header = 'external_reference,amount,status,settled_at\n';
  const row = 'ref-1,350.00,PAID,2026-12-17T12:00:00Z';
  it('reads paid and refused settlement records', () => {
    expect(parser.parse(header + row + '\nref-2,5.00,FAILED,2026-12-17T12:00:00Z')).toEqual([
      { externalReference: 'ref-1', amount: '350.00', status: 'PAID', settledAt: '2026-12-17T12:00:00Z' },
      { externalReference: 'ref-2', amount: '5.00', status: 'REFUSED', settledAt: '2026-12-17T12:00:00Z' },
    ]);
  });
  it('rejects duplicate references', () => {
    expect(() => parser.parse(header + row + '\n' + row)).toThrow(BadRequestException);
  });
  it.each([
    'ref-1,-1.00,PAID,2026-12-17T12:00:00Z',
    'ref-1,350.00,UNKNOWN,2026-12-17T12:00:00Z',
    'ref-1,350.00,PAID,invalid-date',
  ])('rejects invalid settlement row %s', invalid => {
    expect(() => parser.parse(header + invalid)).toThrow(BadRequestException);
  });
});
