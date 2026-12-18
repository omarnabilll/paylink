import { BadRequestException, Injectable } from '@nestjs/common';
import { SettlementFileParser, SettlementRecord } from '../reconciliation.types';

@Injectable()
export class CsvSettlementParser implements SettlementFileParser {
  readonly format = 'CSV';

  parse(content: string): SettlementRecord[] {
    const rows = this.readRows(content);
    if (rows.length < 2) throw new BadRequestException('Settlement CSV has no records');

    const headers = rows[0].map((header) => header.replace(/^\uFEFF/, '').trim().toLowerCase());
    const required = ['external_reference', 'amount', 'status', 'settled_at'];
    const indexes = new Map(headers.map((header, index) => [header, index]));
    for (const header of required) {
      if (!indexes.has(header)) {
        throw new BadRequestException(`Settlement CSV is missing the ${header} column`);
      }
    }

    const seenReferences = new Set<string>();
    return rows.slice(1).filter((row) => row.some((field) => field.trim() !== '')).map((row) => {
      const externalReference = this.field(row, indexes, 'external_reference').trim();
      const amount = this.field(row, indexes, 'amount').trim();
      const status = this.parseStatus(this.field(row, indexes, 'status'));
      const settledAt = this.field(row, indexes, 'settled_at').trim();
      if (!externalReference) throw new BadRequestException('Settlement reference cannot be empty');
      if (seenReferences.has(externalReference)) {
        throw new BadRequestException(`Duplicate settlement reference ${externalReference}`);
      }
      seenReferences.add(externalReference);
      if (!/^\d+(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || Number.isNaN(Date.parse(settledAt))) {
        throw new BadRequestException(`Settlement record ${externalReference} is invalid`);
      }
      return { externalReference, amount, status, settledAt };
    });
  }

  private field(row: string[], indexes: Map<string, number>, name: string): string {
    const index = indexes.get(name);
    if (index === undefined || row[index] === undefined) {
      throw new BadRequestException(`Settlement row is missing ${name}`);
    }
    return row[index];
  }

  private parseStatus(rawStatus: string): 'PAID' | 'REFUSED' {
    switch (rawStatus.trim().toUpperCase()) {
      case 'PAID':
      case 'SUCCESS':
      case 'COMPLETED':
        return 'PAID';
      case 'REFUSED':
      case 'FAILED':
      case 'REJECTED':
        return 'REFUSED';
      default:
        throw new BadRequestException(`Unsupported settlement status ${rawStatus}`);
    }
  }

  private readRows(content: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;

    for (let index = 0; index < content.length; index += 1) {
      const character = content[index];
      if (quoted) {
        if (character === '"' && content[index + 1] === '"') {
          field += '"';
          index += 1;
        } else if (character === '"') {
          quoted = false;
        } else {
          field += character;
        }
      } else if (character === '"' && field.length === 0) {
        quoted = true;
      } else if (character === ',') {
        row.push(field);
        field = '';
      } else if (character === '\n') {
        row.push(field.replace(/\r$/, ''));
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += character;
      }
    }

    if (quoted) throw new BadRequestException('Settlement CSV has an unterminated quoted field');
    if (field.length > 0 || row.length > 0) {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
    }
    return rows;
  }
}
