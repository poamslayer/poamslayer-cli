#!/usr/bin/env node
import { Command, Option } from 'commander';
import { createRequire } from 'node:module';
import { scopeGuide } from './scope.js';
import { render } from './render.js';
import { check } from './check.js';
import { sync } from './sync.js';
import { setBatch, setObjective } from './set.js';
import { objectivePatchSchema, objectiveStateSchema } from './workspace-schema.js';
import { loadDataset, loadProfiles, roleSchema, type Role } from './data.js';
import { get, schema, search } from './lookup.js';
import { output, status } from './output.js';
import { isStackPreset, matchProducts, stack } from './stack.js';
import { init, workspaceDirectory } from './workspace.js';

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

program.command('scope')
  .description('Show the CMMC Level 2 asset categorization guide')
  .action(() => print(scopeGuide));

program.command('schema [type]')
  .description('Show data schemas')
  .action((type?: string) => print(schema(type)));

program.command('init <client>')
  .description('Create a client workspace')
  .option('--stack <preset|products>', 'Named preset or list of products', 'm365-gcch')
  .option('--dir <path>', 'Workspace directory')
  .option('--git', 'Initialize Git when scaffolding into an existing directory')
  .option('--sample', 'Include example machine-shop assets')
  .action((client: string, options: { stack: string; dir?: string; git?: boolean; sample?: boolean }) => {
    const selection = options.stack.trim().toLowerCase();
    const preset = isStackPreset(selection) ? selection : undefined;
    const products = matchProducts(loadProfiles(), preset ? [] : [options.stack], preset);
    print(init(loadDataset(), products, {
      client, dir: options.dir, git: options.git, preset, sample: !!options.sample, dryRun: !!program.opts().dryRun,
    }));
  });

program.command('sync')
  .description('Reconcile control files with the current workspace asset graph')
  .option('--dir <path>', 'Workspace directory (auto-detected by default)')
  .action(({ dir }) => print(sync(loadDataset(), workspaceDirectory(dir), !!program.opts().dryRun)));

function collect(value: string, previous: string[] = []) {
  return [...previous, value];
}

function fields(value: string, names: string[], flag: string) {
  const parts = value.split('::');
  if (parts.length !== names.length) throw new Error(`--${flag} expects ${names.join('::')}.`);
  return Object.fromEntries(names.map((name, index) => [name, parts[index].trim()]));
}

program.command('set [objective-id]')
  .description('Update one objective or a batch of objectives')
  .option('--batch', 'Read a batch of objective patches from standard input')
  .option('--dir <path>', 'Workspace directory (auto-detected by default)')
  .option('--stdin', 'Read an objective-set JSON patch from standard input')
  .option('--odp <value>', 'Organization-defined parameter value')
  .option('--mechanism <text>', 'Implementation mechanism')
  .option('--owner <text>', 'Control owner')
  .option('--operator <text>', 'Control operator')
  .addOption(new Option('--status <status>', 'Implementation status').choices(objectiveStateSchema.shape.status.options))
  .addOption(new Option('--responsibility <type>', 'Implementation responsibility').choices(objectivePatchSchema.shape.responsibility.unwrap().options))
  .option('--narrative <text>', 'Conformity narrative')
  .option('--target-assets <csv>', 'Comma-separated asset list')
  .option('--evidence <path::description>', 'Evidence link (repeatable)', collect)
  .option('--exception <asset_id::reason::mechanism::status>', 'Asset exception (repeatable)', collect)
  .action((id: string | undefined, { dir, batch, stdin, odp, targetAssets, evidence, exception, ...options }) => {
    const patch = {
      ...options,
      ...(odp !== undefined && { odp_value: odp }),
      ...(targetAssets !== undefined && { target_assets: targetAssets === '' ? [] : targetAssets.split(',') }),
      ...(evidence && { evidence: evidence.map((value: string) => fields(value, ['path', 'description'], 'evidence')) }),
      ...(exception && {
        exceptions: exception.map((value: string) => fields(value, ['asset_id', 'reason', 'mechanism', 'status'], 'exception')),
      }),
    };
    const dryRun = !!program.opts().dryRun;
    if (batch) {
      if (!stdin || id !== undefined || Object.keys(patch).length) {
        throw new Error('Use set --batch --stdin without an objective ID or field flags.');
      }
      print(setBatch(loadDataset(), workspaceDirectory(dir), dryRun));
      return;
    }
    if (id === undefined) throw new Error('Provide an objective ID or use --batch --stdin.');
    print(setObjective(loadDataset(), id, workspaceDirectory(dir), patch, !!stdin, dryRun));
  });

program.command('check')
  .description('Validate and audit a workspace')
  .option('--dir <path>', 'Workspace directory (auto-detected by default)')
  .addOption(new Option('--group-by <group>', 'Include a grouped discovery agenda').choices(['stakeholder']))
  .option('--strict-evidence', 'Treat invalid evidence links as errors')
  .action(({ dir, groupBy, strictEvidence }) => {
    const result = check(loadDataset(), workspaceDirectory(dir), !!strictEvidence, groupBy === 'stakeholder');
    print(result);
    if (result.errors.length) {
      status(`error: Workspace audit found ${result.errors.length} error(s).`);
      process.exitCode = 1;
    }
  });

program.command('render <target>')
  .description('Generate assessment documents (ssp, evidence-matrix, matrix, build-plan)')
  .option('--format <format>', 'Output format (md, html, docx, pdf)')
  .option('--dir <path>', 'Workspace directory (auto-detected by default)')
  .option('--out <path>', 'Override the output file path')
  .action(async (target: string, options) => {
    print(await render(loadDataset(), target, { ...options, dir: workspaceDirectory(options.dir), dryRun: !!program.opts().dryRun }));
  });

try {
  await program.parseAsync();
} catch (error) {
  status(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
