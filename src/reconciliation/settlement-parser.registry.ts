import { Injectable, NotFoundException } from '@nestjs/common';
import { SettlementFileParser } from './reconciliation.types';

@Injectable()
export class SettlementParserRegistry {
  private readonly parsersByFormat: ReadonlyMap<string, SettlementFileParser>;

  constructor(parsers: SettlementFileParser[]) {
    const parserMap = new Map<string, SettlementFileParser>();
    for (const parser of parsers) {
      const format = parser.format.trim().toUpperCase();
      if (!format || parserMap.has(format)) {
        throw new Error(
          `Invalid or duplicate settlement parser format: ${format}`,
        );
      }
      parserMap.set(format, parser);
    }
    this.parsersByFormat = parserMap;
  }

  getParser(format: string): SettlementFileParser {
    const parser = this.parsersByFormat.get(format.trim().toUpperCase());
    if (!parser)
      throw new NotFoundException(`No settlement parser for format ${format}`);
    return parser;
  }
}
