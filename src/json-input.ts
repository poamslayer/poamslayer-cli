import { parseDocument } from 'yaml';

export function jsonInput(bytes: Buffer): unknown {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const value: unknown = JSON.parse(source);
  // JSON.parse discards duplicate keys. Check the original tokens before using the result.
  const document = parseDocument(source, { schema: 'json', uniqueKeys: true });
  if (document.errors.length) throw new Error('Ambiguous JSON input');
  return value;
}
