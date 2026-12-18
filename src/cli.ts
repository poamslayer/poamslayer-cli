#!/usr/bin/env node
import { Command } from 'commander';
import { createRequire } from 'node:module';

const { version } = createRequire(import.meta.url)('../package.json');
const program = new Command()
  .name('poamslayer')
  .description('CMMC Level 2 assessment tools. Commands are placeholders in this release.')
  .version(version)
  .option('--pretty', 'Indent JSON output')
  .option('--dry-run', 'Preview changes without writing files')
  .showSuggestionAfterError();

const commands = [
  ['search <query>', 'Search objectives and guidance'],
  ['get <id>', 'Look up a control or objective'],
  ['stack <products...>', 'Inspect product coverage'],
  ['schema', 'Show data schemas'],
  ['init <client>', 'Create a client workspace'],
  ['set', 'Update assessment data'],
  ['check', 'Validate a workspace'],
  ['render', 'Generate assessment documents'],
];

for (const [signature, description] of commands) {
  const command = program.command(signature).description(description)
    .configureHelp({ showGlobalOptions: true });
  command.action(() => command.error(`error: ${command.name()} is not implemented yet`));
}

program.parse();
