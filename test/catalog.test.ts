import { parse } from 'yaml';
import { schema } from '../src/lookup.js';
import { controlSchema, environmentSchema } from '../src/workspace-schema.js';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, test } from 'vitest';
import { catalog, globals, operationSchema } from '../src/catalog.js';

const cli = resolve('dist/cli.js');
const ajv = new Ajv2020({ strict: true, allowUnionTypes: true });
ajv.addFormat('date', value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString().startsWith(value));
ajv.addFormat('uri', value => URL.canParse(value));

test('operation paths and flags are unique and schemas compile', () => {
  const paths = catalog.map(op => op.path);
  expect(paths.some(path => path.startsWith('findings '))).toBe(false);
  expect(new Set(paths).size).toBe(paths.length);
  for (const op of catalog) {
    const flags = [...globals, ...op.flags].map(flag => flag.syntax.split(' ')[0]);
    expect(new Set(flags).size).toBe(flags.length);
    for (const flag of flags) expect(flag).toMatch(/^--[a-z]+(-[a-z]+)*$/);
    const { input, output, stdin } = operationSchema(op);
    for (const schema of [input, output, ...Object.values(stdin ?? {})]) {
      expect(ajv.validateSchema(schema)).toBe(true);
      ajv.compile(schema);
    }
  }
});

test('offline discovery returns compact JSON and rejects unknown operations', () => {
  function run(...args: string[]) {
    return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  }
  for (const args of [['cli', 'search', 'guidance'], ['schema', 'objectives', 'get'], ['objectives', 'get', '3.1.12[b]']]) {
    const result = run(...args);
    expect(result).toMatchObject({ status: 0, stderr: '' });
    const data = JSON.parse(result.stdout);
    expect(result.stdout).toBe(JSON.stringify(data) + '\n');
    if (args[0] === 'cli') expect(data.results.map((op: { path: string }) => op.path)).toContain('objectives get');
    if (args[0] === 'schema') expect(data.input.required).toEqual(['id']);
    if (args[0] === 'objectives') expect(data.objective_id).toBe('3.1.12[b]');
  }
  expect(run('schema', 'objectives', 'missing')).toMatchObject({
    status: 1, stdout: '', stderr: expect.stringContaining('Unknown operation'),
  });
});

function snapshot(root: string) {
  return readdirSync(root, { recursive: true, encoding: 'utf8' }).sort().map(path => {
    const stat = statSync(join(root, path), { bigint: true });
    return [path, stat.ino, stat.size, stat.mtimeNs];
  });
}

// Execute the documented argv directly. Never pass Markdown to a shell.
test('canonical skill walks through discovery and previews every write without touching disk', () => {
  const skill = readFileSync('skills/poamslayer-cli/SKILL.md', 'utf8');
  const lines = [...skill.matchAll(/^```bash\n([\s\S]*?)^```/gm)].flatMap(match => match[1].trim().split('\n'));
  // Keep every invocation in the walkthrough, including future examples.
  expect(lines.filter(line => line.startsWith('poamslayer '))).toHaveLength(
    [...skill.matchAll(/(?:^|`)poamslayer /gm)].length,
  );
  const knownFlags = new Set([...globals, ...catalog.flatMap(op => op.flags)].map(flag => flag.syntax.split(' ')[0]));
  for (const [, flag] of skill.matchAll(/`(--[a-z-]+)`/g)) expect(knownFlags.has(flag), flag).toBe(true);
  const root = mkdtempSync(join(tmpdir(), 'poamslayer-skill-'));
  let cwd = root;
  const previews = new Set<string>();
  const seen = new Set<string>();
  try {
    for (const line of lines) {
      if (line === 'cd acme-precision') {
        cwd = join(root, 'acme-precision');
        expect(statSync(join(cwd, '.git')).isDirectory()).toBe(true);
        continue;
      }
      const [bin, ...args] = Array.from(line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g), m => m[1] ?? m[2] ?? m[3]);
      expect(bin).toBe('poamslayer');
      const op = catalog.find(entry => entry.path.split(' ').every((word, index) => args[index] === word));
      if (line !== 'poamslayer --version') {
        expect(op, line).toBeDefined();
        const flags = [...globals, ...op!.flags].map(flag => flag.syntax.split(' ')[0]);
        for (const flag of args.filter(arg => arg.startsWith('--'))) expect([...flags, '--help'], line).toContain(flag);
      }
      // These examples must use the disposable workspace and its default exports.
      expect(args.some(arg => /^--(dir|out)(=|$)/.test(arg))).toBe(false);
      if (op?.path === 'init') expect(args[1]).toBe('Acme Precision');
      const dry = args.includes('--dry-run');
      const before = dry && snapshot(root);
      const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 10000 });
      expect(result, line).toMatchObject({ status: 0, stderr: '' });
      if (!op || args.includes('--help')) continue;
      const data = JSON.parse(result.stdout);
      const validate = ajv.compile(operationSchema(op).output);
      expect(validate(data), line + JSON.stringify(validate.errors)).toBe(true);
      seen.add(op.path);
      if (dry) {
        expect(data.dry_run).toBe(true);
        expect(snapshot(root)).toEqual(before);
        previews.add(args.filter(arg => arg !== '--dry-run').join(' '));
      } else if (op.writes) {
        expect(previews.delete(args.join(' ')), line).toBe(true);
        expect(data.dry_run).toBe(false);
      }
      if (op.path === 'check') expect(data.gaps.length).toBeGreaterThan(0);
    }
    expect(previews.size).toBe(0);
    for (const path of ['init', 'sync', 'objectives get', 'objectives edit', 'check', 'render']) expect(seen.has(path)).toBe(true);
    expect(readdirSync(join(cwd, 'exports')).sort()).toEqual(['build-plan.md', 'evidence-matrix.html', 'ssp.docx']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);

test('discovery flags are searchable and both stack shapes and all objectives validate', () => {
  const search = catalog.find(op => op.path === 'cli search')!;
  for (const [flag, paths] of Object.entries({
    gaps:['stack inspect'], guidance:['objectives list'], objective:['scenarios list'],
    ...Object.fromEntries(['poam-eligible','sprs-points','category','pptdf']
      .map(flag => [flag, ['objectives list','objectives search']])),
  })) {
    const result = search.run([flag], {}, false) as { results:{path:string}[] };
    expect(result.results.map(op => op.path)).toEqual(expect.arrayContaining(paths));
  }
  for (const path of ['stack inspect','objectives list']) {
    const op = catalog.find(op => op.path === path)!;
    const validate = ajv.compile(operationSchema(op).output);
    for (const enabled of [false,true]) {
      const result = path === 'stack inspect' ? op.run(['Intune'], { gaps:enabled }, false)
        : op.run([], { guidance:enabled }, false);
      expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
    }
  }
});

test('strict data schemas and Zod agree on local constraints', () => {
  for (const key of ['environment','control','objective-set','objective-set-batch','dataset']) ajv.compile(schema(key));
  const env = { schema_version: 1, customer: { name: 'Test', boundary: 'Site' }, control_planes: {}, assets: [] };
  const validate = ajv.compile(schema('environment'));
  for (const [input, expected] of [
    [env, true],
    ...['examples/acme-precision/environment.yaml','test/fixtures/red-mesa.yaml'].map(path =>
      [parse(readFileSync(path, 'utf8')), true] as const),
    [{ ...env, customer: { ...env.customer, name: '   ' } }, false],
    ...[{ separation: 'VLAN' }, { scope_category: 'out_of_scope', logs_to: 'none' },
      { marketplace_id: 'FR' }, { cmvp_status: 'historical', fips_mode_verified: true },
      { risk_policy: 'test' }, { specialized_type: 'ot' }, { fedramp_status: 'authorized', boe_parts: {} }]
      .map(fields => [{ ...env, assets: [{ id: 'pc', type: 'pc', ...fields }] }, false] as const),
  ] as const) {
    expect(environmentSchema.safeParse(input).success).toBe(expected);
    expect(validate(input), JSON.stringify(validate.errors)).toBe(expected);
  }
  const state = { control_id:'3.1.1', cmmc_id:'AC.L2-3.1.1', title:'Access' };
  const row = { pptdf:['Process'], status:'planned', responsibility:'osc', odp_required:false, odp_value:'',
    mechanism:'', owner:'', operator:'', target_assets:[], narrative:'', evidence:[], exceptions:[] };
  const control = ajv.compile(schema('control'));
  for (const patch of [{}, { responsibility:'na' }, { status:'inherited' }, { odp_value:'unexpected' }]) {
    const input = { ...state, objectives:{ '3.1.1[a]':{ ...row, ...patch } } };
    expect(control(input)).toBe(controlSchema.safeParse(input).success);
    expect(control(input)).toBe(!Object.keys(patch).length);
  }
});
