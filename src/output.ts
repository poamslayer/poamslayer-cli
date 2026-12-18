export function output(value: unknown, pretty = false) {
  process.stdout.write(JSON.stringify(value, null, pretty ? 2 : undefined) + '\n');
}

export function status(message: string) {
  process.stderr.write(message + '\n');
}

export function mutate<T>(dryRun: boolean, preview: T, apply: () => T): T {
  if (!dryRun) return apply();
  status('Dry run. No changes written.');
  return preview;
}
