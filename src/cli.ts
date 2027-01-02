#!/usr/bin/env node
import { registerIntegrations } from './integrations/cli.js';
import { Refusal, writer } from './writer.js';
import { isatty } from 'node:tty';
import { isDeepStrictEqual } from 'node:util';
import { registerAssessments } from './assessment-cli.js';
import { registerAssurance } from './assurance-cli.js';
import { assurance, verifyArtifacts } from './assurance.js';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Command } from 'commander';
import { parse } from 'yaml';
import { z } from 'zod';
import { explainBoundary, type Topology } from './topology.js';
import { capabilities, suggestionsFor } from './data.js';
import { elementTypes } from './capabilities.js';
import { cam } from './cam.js';
import { schema, schemas } from './catalog.js';
import { getDefinition, listDefinitions } from './definitions.js';
import { get, listObjectives, requirementSummaries, search } from './lookup.js';
import { output, status } from './output.js';
import { render } from './render.js';
import { stack } from './stack.js';
import { workspaceInput, validateFiles, type Workspace } from './workspace-schema.js';
import { directory, init, readWorkspace, setImplementation, update, upsert } from './workspace.js';

const { version } = createRequire(import.meta.url)('../package.json');
const cli = new Command('poamslayer')
  .description('Query the CMMC catalog and manage explicit customer records.')
  .version(version)
  .option('--dir <directory>', 'Use this workspace directory')
  .option('--pretty', 'Indent JSON output')
  .option('--dry-run', 'Validate writes without saving changes')
  .configureHelp({ showGlobalOptions: true })
  .showSuggestionAfterError();

const options = () => cli.opts<{ dir?: string; pretty?: boolean; dryRun?: boolean }>();
const dir = () => directory(options().dir);
const workspace = () => readWorkspace(dir());
const send = (data: unknown) => output(data, options().pretty);
function stdin(): unknown {
  if (isatty(0)) throw new Error('Pipe a YAML or JSON record to stdin.');
  return parse(readFileSync(0, 'utf8'));
}

function find<T>(rows: readonly T[], key: keyof T, id: string) {
  const match = rows.find(row => row[key] === id);
  if (!match) throw new Error(`No record with ${String(key)}=${id}`);
  return match;
}

function lookup(id: string, kind: 'objective' | 'requirement') {
  const row = get(id);
  if (('objective_id' in row) !== (kind === 'objective')) throw new Error('Expected a ' + kind + ' ID.');
  send(row);
}

function getObjective(id: string) {
  const objective = get(id);
  if (!('objective_id' in objective)) throw new Error('Expected an objective ID.');
  return objective;
}

const kinds = cli.command('element-types').description('Reference vocabulary for capability participants');
kinds.command('list').description('List element types').action(() => send(elementTypes));
kinds.command('get <type>').description('Describe one element type')
  .action(type => send(find(elementTypes, 'element_type', type)));

const library = cli.command('capabilities').description('Vendor-independent capability library');
library.command('get <id>').description('Read one capability and its suggested mappings')
  .action(id => send(find(capabilities, 'capability_id', id)));
library.command('list').description('List capability definitions, optionally filtered by objective and element type')
  .option('--objective <id>', 'Require a suggested mapping to this objective')
  .option('--element <type>', 'Require this element type')
  .action(flags => {
    const id = flags.objective === undefined ? undefined : getObjective(flags.objective).objective_id;
    const type = flags.element === undefined ? undefined : find(elementTypes, 'element_type', flags.element).element_type;
    send(capabilities.filter(c =>
      (id === undefined || c.suggested_mappings.some(m => m.objective_id === id)) &&
      (type === undefined || c.element_types.includes(type))));
  });

const matrix = cli.command('cam').description('Read the workspace control allocation matrix');
matrix.command('list').description('List all objectives with candidates and assignments')
  .action(() => send(cam(workspace()).list()));
matrix.command('gaps').description('List unresolved allocations and explicitly missing evidence')
  .action(() => send(cam(workspace()).list().filter(row => row.gaps.length)));
matrix.command('service-impact <provider-id> <service-id>').description('List objectives explicitly relying on a provider service')
  .action((provider, service) => send(cam(workspace()).list().filter(row =>
    row.allocations?.some(a => a.provider_id === provider && a.service_id === service))));
matrix.command('impact <component-id>').description('List candidate and assigned objectives for a component')
  .action(id => {
    const data = workspace();
    find(data.components, 'component_id', id);
    send(cam(data).list().filter(row => row.assigned_ids.includes(id) || row.candidate_ids.includes(id)));
  });
for (const verb of ['get', 'explain']) {
  matrix.command(verb + ' <objective-id>')
    .description(verb === 'get' ? 'Read one allocation row' : 'Show category matches, suggested capabilities and recorded implementation')
    .action(id => {
      const objective = getObjective(id);
      const result = cam(workspace()).explain(objective);
      if (verb === 'get') return send(result.row);
      send({ ...result, suggested_capabilities: suggestionsFor(objective.objective_id) });
    });
}

const req = cli.command('requirements').description('Security requirement catalog');
req.command('list').description('List all security requirements').action(() => send(requirementSummaries));
req.command('get <id>').description('Read a requirement').action(id => lookup(id, 'requirement'));

const obj = cli.command('objectives').description('Assessment objectives and control allocation matrix');
obj.command('list').description('Filter objective classifications and categories')
  .option('--requirement <id>', 'Parent requirement ID')
  .option('--family <id>', 'Family prefix, e.g. 3.1')
  .option('--category <category>', 'Component capability, e.g. idp_directory')
  .option('--pptdf <value>', 'People, Process, Technology, Data or Facility')
  .action(flags => send(listObjectives(flags)));
obj.command('get <id>').description('Read one objective').action(id => lookup(id, 'objective'));
cli.command('search <query>').description('Search requirements and objectives').action(query => send(search(query)));
const glossary = cli.command('definitions').description('Sourced terms and citations');
glossary.command('list').description('List or filter glossary entries').option('--query <text>').action(flags => send(listDefinitions(flags.query)));
glossary.command('get <slug>').description('Read a glossary entry').action(slug => send(getDefinition(slug)));
cli.command('stack').description('Product profile lookup').command('inspect [products...]')
  .option('--preset <name>', 'Include a product preset, e.g. m365-gcch')
  .description('Match product capabilities to objective categories').action((products, flags) => send(stack(products, flags.preset)));
cli.command('schema [name]').description('List record types or print a JSON Schema').action(name => send(schema(name)));

cli.command('init <customer>').description('Create workspace.yaml in --dir or the current directory')
  .action(customer => send(init(customer, options().dir, !!options().dryRun)));
function topology(): Topology {
  return workspace().topology ?? { stacks: [], boundaries: [] };
}

const structure = cli.command('topology').description('Stack ownership and assessment boundaries');
structure.command('get').description('Read the complete topology').action(() => send(topology()));
structure.command('put').description('Replace the topology from stdin, preserving other workspace records').action(() => {
  const input = schemas.topology.parse(stdin());
  send(update(dir(), !!options().dryRun, current => ({ ...current, topology: input })).topology);
});
const stacks = cli.command('stacks').description('Operational owners and services');
stacks.command('list').description('List workspace stacks').action(() => send(topology().stacks));
stacks.command('get <id>').description('Read a stack by ID')
  .action(id => send(find(topology().stacks, 'stack_id', id)));
const boundaries = cli.command('boundaries').description('Explicit assessment scope and inheritance');
boundaries.command('list').description('List assessment boundaries').action(() => send(topology().boundaries));
boundaries.command('get <id>').description('Read one boundary by ID')
  .action(id => send(find(topology().boundaries, 'boundary_id', id)));
boundaries.command('explain <id>').description('Resolve inherited services, owner names and local duties').action(id => {
  const data = topology();
  send(explainBoundary(data, find(data.boundaries, 'boundary_id', id)));
});

const ws = cli.command('workspace').description('Full workspace records');
cli.command('writer').description('Handle one authenticated JSON request on stdin for a protected workspace').action(() => {
  try {
    if (!options().dir) throw new Refusal(2, 'explicit_directory_required');
    send(writer(dir(), JSON.parse(readFileSync(0, 'utf8')), !!options().dryRun));
  } catch (e) {
    const invalid = e instanceof SyntaxError || e instanceof z.ZodError;
    const error = e instanceof Refusal ? e : invalid ? new Refusal(2, 'invalid_input') : new Refusal(5, 'operation_failed');
    process.exitCode = error.code;
    status(JSON.stringify({ error: error.message, retry: error.code === 4 ? 'read_current_state' : 'check_with_operator' }));
  }
});
ws.command('history').description('Read superseded records by revision').action(() => send(workspace().history ?? []));
ws.command('get').description('Read the workspace').action(() => send(workspace()));
ws.command('put').description('Replace the entire workspace from stdin').action(() => {
  const input = stdin();
  const next = workspaceInput.parse(input);
  send(update(dir(), !!options().dryRun, current => {
    const old = assurance(current);
    const proposed = assurance(next);
    if (!isDeepStrictEqual(old.artifacts, proposed.artifacts) || !isDeepStrictEqual(old.runs, proposed.runs)) {
      throw new Error('Cannot replace artifact or validation history through workspace put.');
    }
    return next;
  }));
});
cli.command('check').description('Validate records, references and evidence files').action(() => {
  const root = dir();
  const data = readWorkspace(root);
  validateFiles(data, root);
  verifyArtifacts(root, data);
  send({ valid: true, components: data.components.length, implementations: data.implementations.length,
    evidence: data.evidence.length, poams: data.poams.length });
});
cli.command('get <objective-id>').description('Read a recorded objective implementation')
  .action(id => send(find(workspace().implementations, 'objective_id', id)));
cli.command('set <objective-id>').description('Merge a YAML or JSON implementation patch from stdin').action(id => {
  const input = stdin();
  const result = update(dir(), !!options().dryRun, current => setImplementation(current, id, input));
  send(find(result.implementations, 'objective_id', id));
});

function collection<T>(
  name: 'components' | 'evidence' | 'poams', key: keyof T, record: z.ZodType<T>, rows: (workspace: Workspace) => T[],
) {
  const resource = cli.command(name).description('Workspace ' + name);
  resource.command('list').description('List records').action(() => send(rows(workspace())));
  resource.command('get <id>').description('Read by ' + String(key)).action(id => send(find(rows(workspace()), key, id)));
  resource.command('put').description('Insert or replace a complete record from stdin').action(() => {
    const row = record.parse(stdin());
    update(dir(), !!options().dryRun, current => ({ ...current, [name]: upsert(rows(current), row, key) }));
    send(row);
  });
  return resource;
}
collection('components', 'component_id', schemas.component, w => w.components);
const evidence = collection('evidence', 'evidence_id', schemas.evidence, w => w.evidence);
registerIntegrations(cli, dir, () => !!options().dryRun, send);
registerAssessments(cli, dir, () => !!options().dryRun, stdin, send);
registerAssurance(cli, evidence, dir, () => !!options().dryRun, stdin, send);
collection('poams', 'requirement_id', schemas.poam, w => w.poams);
cli.command('export <format>').description('Write json, yaml, markdown or csv to stdout')
  .action(format => { process.stdout.write(render(workspace(), format)); });

function commands(parent: Command, prefix = ''): { path: string; summary: string; flags: string[] }[] {
  return parent.commands.flatMap(command => {
    const path = prefix + command.name();
    return command.commands.length ? commands(command, path + ' ') :
      [{ path, summary: command.description(), flags: command.options.map(option => option.flags) }];
  });
}
const discover = cli.command('cli').description('Command discovery');
discover.command('list').description('List commands').action(() => send(commands(cli)));
discover.command('search <query>').description('Search command names, flags and descriptions').action(query =>
  send(commands(cli).filter(c => [c.path, c.summary, ...c.flags].join(' ').toLowerCase().includes(query.toLowerCase()))));

try {
  await cli.parseAsync();
} catch (error) {
  status('error: ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
}
