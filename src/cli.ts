#!/usr/bin/env node
import { Command, Option } from 'commander';
import { createRequire } from 'node:module';
import { loadDataset, loadProfiles, roleSchema, type Role } from './data.js';
import { get, schema, search } from './lookup.js';
import { output, status } from './output.js';
import { isStackPreset, matchProducts, stack } from './stack.js';
import { init } from './workspace.js';

const { version } = createRequire(import.meta.url)('../package.json');
const program = new Command()
  .name('poamslayer')
  .description('CMMC Level 2 assessment tools')
  .version(version)
  .option('--pretty', 'Indent JSON output')
  .option('--dry-run', 'Preview changes without writing files')
  .showSuggestionAfterError()
  .configureHelp({ showGlobalOptions: true });

function print(value: unknown) {
  output(value, program.opts().pretty);
}

program.command('search <query>')
  .description('Search objectives and guidance')
  .option('--limit <n>', 'Maximum results', '10')
  .action((query: string, { limit }: { limit: string }) => {
    print(search(loadDataset(), query, /^\d+$/.test(limit) ? Number(limit) : NaN));
  });

program.command('get <id>')
  .description('Look up a control or objective')
  .option('--guidance', 'Include practitioner guidance')
  .action((id: string, { guidance }: { guidance?: boolean }) => {
    print(get(loadDataset(), id, guidance ?? false));
  });

program.command('stack [products...]')
  .description('Inspect product coverage')
  .option('--preset <name>', 'Use a named stack preset')
  .addOption(new Option('--role <role>', 'Show matches with this role').choices(roleSchema.options))
  .action((products: string[], { preset, role }: { preset?: string; role?: Role }) => {
    print(stack(loadDataset(), matchProducts(loadProfiles(), products, preset), role));
  });

program.command('schema [type]')
  .description('Show data schemas')
  .action((type?: string) => print(schema(type)));

program.command('init <client>')
  .description('Create a client workspace')
  .option('--stack <preset|products>', 'Named preset or list of products', 'm365-gcch')
  .option('--dir <path>', 'Workspace directory')
  .action((client: string, options: { stack: string; dir?: string }) => {
    const selection = options.stack.trim().toLowerCase();
    const preset = isStackPreset(selection) ? selection : undefined;
    const products = matchProducts(loadProfiles(), preset ? [] : [options.stack], preset);
    print(init(loadDataset(), products, { client, dir: options.dir, preset, dryRun: !!program.opts().dryRun }));
  });

for (const [signature, description] of [
  ['set', 'Update assessment data'],
  ['check', 'Validate a workspace'],
  ['render', 'Generate assessment documents'],
]) {
  const command = program.command(signature).description(description);
  command.action(() => command.error(`error: ${command.name()} is not implemented yet`));
}

try {
  program.parse();
} catch (error) {
  status(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
