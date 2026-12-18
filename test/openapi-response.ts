import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Schema = {
  $ref?: string; type?: string; nullable?: boolean; enum?: unknown[]; pattern?: string;
  required?: string[]; properties?: Record<string, Schema>; items?: Schema;
};
type Specification = {
  paths: Record<string, Record<string, { responses: Record<string, { content?: Record<string, { schema: Schema }> }> }>>;
  components: { schemas: Record<string, Schema> };
};
const spec = JSON.parse(readFileSync(join(__dirname, '../src/docs/openapi.yaml'), 'utf8')) as Specification;

/** Check the OpenAPI schema subset used by the acceptance responses. */
export function expectOpenApiResponse(path: string, method: string, status: number, value: unknown): void {
  const schema = spec.paths[path]?.[method]?.responses[String(status)]?.content?.['application/json']?.schema;
  if (!schema) throw new Error(`Missing response schema: ${method} ${path} ${status}`);
  function check(current: Schema, data: unknown, location: string): void {
    if (current.$ref) {
      const resolved = spec.components.schemas[current.$ref.split('/').pop()!];
      if (!resolved) throw new Error(`Unknown schema ${current.$ref}`);
      check(resolved, data, location);
      return;
    }
    if (data === null && current.nullable) return;
    if (current.enum && !current.enum.includes(data)) throw new Error(`${location}: unexpected enum value`);
    if (current.type === 'object') {
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${location}: expected object`);
      const record = data as Record<string, unknown>;
      for (const key of current.required ?? []) {
        if (!(key in record)) throw new Error(`${location}.${key}: missing`);
      }
      for (const [key, child] of Object.entries(current.properties ?? {})) {
        if (key in record) check(child, record[key], `${location}.${key}`);
      }
    } else if (current.type === 'array') {
      if (!Array.isArray(data)) throw new Error(`${location}: expected array`);
      if (current.items) data.forEach((item, index) => check(current.items!, item, `${location}[${index}]`));
    } else if (current.type === 'integer') {
      if (!Number.isInteger(data)) throw new Error(`${location}: expected integer`);
    } else if (current.type && typeof data !== current.type) {
      throw new Error(`${location}: expected ${current.type}`);
    }
    if (current.pattern && typeof data === 'string' && !new RegExp(current.pattern).test(data))
      throw new Error(`${location}: pattern mismatch`);
  }
  check(schema, value, `${method} ${path}`);
}
