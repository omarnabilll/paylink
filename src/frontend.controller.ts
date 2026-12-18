import { Controller, Get, Header } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

@Controller('app')
export class FrontendController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  async index(): Promise<string> {
    return readFile(join(process.cwd(), 'frontend', 'index.html'), 'utf8');
  }
}
