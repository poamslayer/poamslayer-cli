#!/usr/bin/env node
import { Command, InvalidArgumentError, Option } from 'commander';
import { createRequire } from 'node:module';
import { catalog, globals } from './catalog.js';
import { output, status } from './output.js';

const { version } = createRequire(import.meta.url)('../package.json');
const program = new Command()
  .name('poamslayer')
  .description('CMMC Level 2 assessment tools')
  .version(version)
  .addHelpText('after', '\nFind commands with poamslayer cli search "<query>" or use <resource> --help.')
  .showSuggestionAfterError()
  .configureHelp({ showGlobalOptions: true });

for (const { syntax, description } of globals) program.option(syntax, description);

for (const op of catalog) {
  const names = op.path.split(' ');
  const action = names.pop()!;
  let parent = program;
  for (const name of names) {
    parent = parent.commands.find(command => command.name() === name) ?? parent.command(name);
  }
  const command = parent.command(action).description(op.summary);
  for (const arg of op.args) command.argument(arg);
  for (const flag of op.flags) {
    const option = new Option(flag.syntax, flag.description);
    if (flag.choices) {
      option.choices(flag.choices);
      if (flag.caseInsensitive) {
        const choices = flag.choices;
        option.argParser(value => {
          const matched = choices.find(choice => choice.toLowerCase() === value.toLowerCase());
          if (!matched) throw new InvalidArgumentError(`Allowed choices are ${choices.join(', ')}.`);
          return matched;
        });
      }
    }
    if (flag.fallback !== undefined) option.default(flag.fallback);
    if (flag.repeat) option.argParser((value, previous: string[] = []) => [...previous, value]);
    command.addOption(option);
  }
  command.addHelpText('after', '\nExamples:\n' + op.examples.map(example => '  poamslayer ' + example).join('\n'));
  command.action(async () => {
    const { pretty, dryRun } = program.opts();
    output(await op.run(command.args, command.opts(), !!dryRun), pretty);
  });
}

try {
  await program.parseAsync();
} catch (error) {
  status(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
