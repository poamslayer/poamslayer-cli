import { z } from 'zod';
import { jsonInput } from '../json-input.js';

export const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,159}$/);
export const maxBytes = 2 * 1024 * 1024;

export function readReport<T>(bytes: Buffer, schema: z.ZodType<T>, format: string): T {
  if (bytes.length > maxBytes) throw new Error('Integration report too large');
  let input: unknown;
  try { input = jsonInput(bytes); } catch { throw new Error('Expected unambiguous UTF-8 JSON'); }
  const checked = schema.safeParse(input);
  if (!checked.success) {
    const issue = checked.error.issues[0];
    throw new Error('Invalid ' + format + ' report at ' + (issue.path.join('.') || 'root') + ' (' + issue.code + ')');
  }
  return checked.data;
}
