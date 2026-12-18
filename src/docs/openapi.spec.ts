import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AppController } from '../app.controller';
import { BillersController } from '../billers/billers.controller';
import { OperationsController } from '../operations/operations.controller';
import { PaymentsController } from '../payments/payments.controller';
import { ReconciliationController } from '../reconciliation/reconciliation.controller';

type Operation = { operationId?: string; parameters?: Array<{ name: string; in: string; required: boolean }> };
const specification = JSON.parse(readFileSync(join(__dirname, 'openapi.yaml'), 'utf8')) as {
  paths: Record<string, Record<string, Operation>>;
};
const normalize = (path: string) => path.replace(/\{[^}]+\}|:[A-Za-z0-9_]+/g, ':param');

describe('OpenAPI application routes', () => {
  it('documents each application route and at least 20 operations', () => {
    const documented = new Set<string>();
    for (const [path, operations] of Object.entries(specification.paths)) {
      for (const method of Object.keys(operations)) documented.add(`${method} ${normalize(path)}`);
    }
    const actual = new Set<string>();
    for (const controller of [AppController, BillersController, OperationsController, PaymentsController, ReconciliationController]) {
      const prefix = (Reflect.getMetadata(PATH_METADATA, controller) as string) ?? '';
      for (const key of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = Object.getOwnPropertyDescriptor(controller.prototype, key)?.value;
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined;
        if (method === undefined) continue;
        const suffix = (Reflect.getMetadata(PATH_METADATA, handler) as string) ?? '';
        const path = '/' + [prefix, suffix].filter(part => part && part !== '/').join('/');
        const route = `${RequestMethod[method].toLowerCase()} ${normalize(path)}`;
        actual.add(route);
        expect(documented.has(route)).toBe(true);
      }
    }
    expect(actual.size).toBeGreaterThanOrEqual(20);
    expect(documented).toEqual(actual);
  });

  it('declares each path parameter and uses unique operation IDs', () => {
    const ids = new Set<string>();
    for (const [path, operations] of Object.entries(specification.paths)) {
      const names = [...path.matchAll(/\{([^}]+)\}/g)].map(match => match[1]);
      for (const operation of Object.values(operations)) {
        expect(operation.operationId).toBeTruthy();
        expect(ids.has(operation.operationId!)).toBe(false);
        ids.add(operation.operationId!);
        for (const name of names) {
          expect(operation.parameters?.some(p => p.name === name && p.in === 'path' && p.required)).toBe(true);
        }
      }
    }
  });
});
