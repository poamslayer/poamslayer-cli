import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { loadDataset, loadProfiles } from '../src/data.js';
import { stakeholder } from '../src/check.js';
import { get, search } from '../src/lookup.js';
import { matchProducts, stack } from '../src/stack.js';

const data = loadDataset();
const profiles = loadProfiles();
const objectives = data.controls.flatMap(control => control.objectives);

function run(...args: string[]) {
  return spawnSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' });
}

function json(...args: string[]) {
  const result = run(...args);
  expect(result).toMatchObject({ status: 0, stderr: '' });
  return JSON.parse(result.stdout);
}

test('search ranks direct matches and searches ODP, PPTDF and practitioner guidance', () => {
  expect(search(data, 'AC.L2-3.1.10[b]', 1).results[0].objective_id).toBe('3.1.10[b]');
  expect(search(data, 'session lock', 3).results).toHaveLength(3);
  expect(search(data, 'session lock', 3).results[0].control_id).toBe('3.1.10');
  const odp = objectives.find(row => row.objective_id === '3.1.10[a]')!;
  expect(search(data, odp.odp_parameter, 320).results).toContainEqual(expect.objectContaining(odp));
  expect(search(data, 'Facility', 320).results.some(row => row.pptdf.includes('Facility'))).toBe(true);
  const guideOnly = structuredClone(data);
  guideOnly.controls[0].guidance.edgeCases = ['guidanceonlytoken'];
  expect(search(guideOnly, 'guidanceonlytoken').total).toBe(guideOnly.controls[0].objectives.length);
  expect(search(data, 'zxqv').results).toEqual([]);
});

test('get preserves authoritative rows, weights and guidance for both kinds of ID', () => {
  const control = data.controls.find(row => row.id === '3.1.10')!;
  const row = control.objectives[0];
  expect(get(data, 'ac.l2-3.1.10', true)).toEqual(control);
  expect(get(data, '3.1.10[a]', true)).toMatchObject({ ...row, sprsPoints: control.sprsPoints,
    poamEligible: control.poamEligible, guidance: control.guidance });
  expect(get(data, '3.1.10', false)).not.toHaveProperty('guidance');
});

test('stack reports exact role coverage, technology gaps and strict ODPs', () => {
  const products = matchProducts(profiles, ['Intune']);
  const result = stack(data, products);
  const rolesFor = (row: typeof objectives[number]) => products[0].categories.map(category => row.roles[category]);
  expect(result.covered.E).toEqual(objectives.filter(row => rolesFor(row).includes('E')).map(row => row.objective_id));
  expect(result.uncovered_technology).toEqual(objectives
    .filter(row => row.pptdf.includes('Technology') && !rolesFor(row).includes('E')).map(row => row.objective_id));
  expect(result.required_odps).toEqual(objectives.filter(row => row.odp_required && rolesFor(row).some(Boolean))
    .map(({ objective_id, odp_parameter }) => ({ objective_id, odp_parameter })));
  const filtered = stack(data, products, 'E');
  expect(filtered.covered).toEqual({ E: result.covered.E });
  expect(filtered.uncovered_technology).toEqual(result.uncovered_technology);
  expect(filtered.required_odps).toEqual(result.required_odps);
});

test('CLI search limit and get aliases produce compact JSON with optional pretty printing', () => {
  const result = run('objectives', 'search', 'session lock', '--limit', '2');
  expect(result).toMatchObject({ status: 0, stderr: '' });
  expect(result.stdout.trim().split('\n')).toHaveLength(1);
  expect(JSON.parse(result.stdout).results).toHaveLength(2);
  expect(json('objectives', 'get', '3.1.10')).toEqual(json('objectives', 'get', 'AC.L2-3.1.10'));
  expect(json('objectives', 'get', '3.1.10[b]', '--guidance')).toEqual(json('objectives', 'get', 'AC.L2-3.1.10[b]', '--guidance'));
  expect(run('objectives', 'get', '3.1.10[b]', '--pretty').stdout).toMatch(/^\{\n  "/);
});

test('CLI stack accepts single products, comma and space separators, presets, and roles', () => {
  expect(json('stack', 'inspect', 'Microsoft Entra ID').products).toEqual([
    { product: 'Microsoft Entra ID', categories: profiles['Microsoft Entra ID'] },
  ]);
  const combined = json('stack', 'inspect', 'Entra ID,Intune,Defender for Endpoint');
  expect(combined.products).toHaveLength(3);
  expect(json('stack', 'inspect', 'Entra', 'ID', 'Intune', 'Defender', 'for', 'Endpoint')).toEqual(combined);
  const preset = json('stack', 'inspect', '--preset', 'm365-gcch');
  expect(preset.products.map(({ product }: { product: string }) => product)).toEqual([
    'Microsoft Entra ID', 'Microsoft Intune', 'Microsoft 365 GCC High',
    'Microsoft Defender for Endpoint', 'Policy & SOP Pack',
  ]);
  const filtered = json('stack', 'inspect', 'Intune,SIEM', '--preset', 'm365-gcch', '--role', 'E');
  expect(filtered.products).toHaveLength(6);
  expect(Object.keys(filtered.covered)).toEqual(['E']);
  expect(filtered.objectives.flatMap((objective: { matches: { role: string }[] }) =>
    objective.matches.map(match => match.role))).toEqual(expect.arrayContaining(['E']));
  expect(filtered.objectives.every((objective: { matches: { role: string }[] }) =>
    objective.matches.every(match => match.role === 'E'))).toBe(true);
});

test('CLI stack resolves Google Workspace aliases to the Assured Controls Plus profile', () => {
  const product = 'Google Workspace Enterprise Plus (Assured Controls Plus)';
  const result = json('stack', 'inspect', 'Google Workspace');
  expect(result.products).toEqual([{ product, categories: ['idp_directory', 'mfa', 'csp', 'app_rbac', 'dlp_info_prot'] }]);
  for (const alias of ['GWS', 'Google Workspace Enterprise Plus', product]) {
    expect(json('stack', 'inspect', alias)).toEqual(result);
  }
  expect(result.covered.E).toContain('3.5.3[c]');
  expect(result.uncovered_technology).toEqual(expect.arrayContaining(['3.1.10[b]', '3.14.2[b]', '3.14.6[a]']));
  expect(json('stack', 'inspect', 'Google Workspace, Intune, SIEM').products).toHaveLength(3);
});

test('CLI stack resolves Okta aliases to identity and MFA coverage', () => {
  const result = json('stack', 'inspect', 'Okta');
  expect(result.products).toEqual([{ product: 'Okta Workforce Identity', categories: ['idp_directory', 'mfa'] }]);
  for (const alias of ['Okta Workforce Identity', 'Okta for Government High']) {
    expect(json('stack', 'inspect', alias)).toEqual(result);
  }
  expect(result.covered.E).toEqual(expect.arrayContaining(['3.5.1[a]', '3.5.3[c]', '3.5.8[b]']));
  expect(result.covered.E).not.toContain('3.1.7[c]');
  expect(result.covered.I).toEqual([]);
});

test('CLI publishes workspace and dataset schemas', () => {
  const names = ['environment', 'control', 'objective-set', 'objective-set-batch', 'dataset'];
  expect(json('schema')).toEqual({ schemas: names });
  for (const name of ['environment', 'control', 'dataset']) {
    expect(json('schema', name)).toMatchObject({ type: 'object', $schema: expect.any(String) });
  }
  expect(json('schema', 'objective-set')).toMatchObject({
    $schema: expect.any(String),
    anyOf: [{ type: 'object', properties: { odp_value: { type: 'string' } } }, { type: 'object', propertyNames: expect.any(Object) }],
  });
  expect(json('schema', 'environment')).toMatchObject({
    properties: { control_planes: expect.any(Object) },
  });
  expect(json('schema', 'environment', '--metadata')).toMatchObject({
    dependency_categories: {
      auth_via: { categories: ['idp_directory', 'mfa', 'pam_admin', 'app_rbac'], examples: { 'Active Directory + GPO': ['idp_directory'] } },
      managed_by: { categories: ['mdm_endpoint_cfg', 'patch_mgmt', 'disk_encryption', 'app_allowlist'], examples: { 'Active Directory + GPO': ['mdm_endpoint_cfg'] } },
      protected_by: { categories: ['edr_av', 'vuln_mgmt', 'dns_web_filter'] },
      logs_to: { categories: ['siem_logging', 'esp_msp'] },
    },
    workspace_categories: expect.arrayContaining(['policy_sop', 'training', 'hr_personnel', 'physical_access', 'ntp_time', 'wireless']),
    scope_categories: {
      cui: { in_scope: true }, spa: { in_scope: true }, crma: { in_scope: true },
      specialized: { in_scope: true }, out_of_scope: { in_scope: false },
    },
  });
  expect(json('schema', 'objective-set-batch')).toMatchObject({
    anyOf: [
      { type: 'array', items: { required: ['objective_id'], properties: { mechanism: { type: 'string' } } } },
      { type: 'object', required: ['updates'] },
    ],
  });
  expect(json('schema', 'control').properties).toHaveProperty('objectives');
  expect(json('schema', 'dataset').properties.controls).toMatchObject({ minItems: 110, maxItems: 110 });
});

test('CLI objectives list filters by --pptdf, --odp, and combined filters and returns PPTDF/ODP metadata', () => {
  type ListedObjective = {
    objective_id: string;
    objective_text: string;
    stakeholder: string;
    level1: string | null;
    pptdf: string[];
    odp_required: boolean;
    odp_parameter?: string;
  };

  const processExpected = objectives.filter(row => row.pptdf.includes('Process'));
  const processOnly: { results: ListedObjective[] } = json('objectives', 'list', '--pptdf', 'Process');
  expect(processOnly.results).toHaveLength(processExpected.length);
  expect(processOnly.results.map(row => row.objective_id)).toEqual(processExpected.map(row => row.objective_id));
  expect(processOnly.results.every(row => row.pptdf.includes('Process'))).toBe(true);
  for (const row of processOnly.results) {
    if (row.odp_required) expect(row.odp_parameter?.trim().length).toBeGreaterThan(0);
    else expect(row).not.toHaveProperty('odp_parameter');
  }

  expect(json('objectives', 'list', '--pptdf', 'process')).toEqual(processOnly);

  const hrExpected = processExpected.filter(row => stakeholder(row) === 'HR');
  const processHr: { results: ListedObjective[] } = json('objectives', 'list', '--pptdf', 'Process', '--stakeholder', 'HR');
  expect(processHr.results).toHaveLength(hrExpected.length);
  expect(processHr.results.length).toBeGreaterThan(0);
  expect(processHr.results.every(row => row.pptdf.includes('Process') && row.stakeholder === 'HR')).toBe(true);

  const odpExpected = objectives.filter(row => row.odp_required);
  const odpOnly: { results: ListedObjective[] } = json('objectives', 'list', '--odp');
  expect(odpOnly.results).toHaveLength(odpExpected.length);
  expect(odpOnly.results.every(row => row.odp_required && typeof row.odp_parameter === 'string' && row.odp_parameter.length > 0)).toBe(true);

  const combinedExpected = objectives.filter(row => row.pptdf.includes('Process') && row.odp_required);
  const processOdp: { results: ListedObjective[] } = json('objectives', 'list', '--pptdf', 'Process', '--odp');
  expect(processOdp.results).toHaveLength(combinedExpected.length);
  expect(processOdp.results.every(row => row.pptdf.includes('Process') && row.odp_required && !!row.odp_parameter)).toBe(true);

  const acProcessOdpExpected = combinedExpected.filter(row => row.family === '3.1');
  const acProcessOdp: { results: ListedObjective[] } = json('objectives', 'list', '--family', 'AC', '--pptdf', 'Process', '--odp');
  expect(acProcessOdp.results.map(row => row.objective_id)).toEqual(acProcessOdpExpected.map(row => row.objective_id));

  const schemaDoc = json('schema', 'objectives', 'list');
  expect(schemaDoc.input.properties.pptdf).toMatchObject({
    enum: ['People', 'Process', 'Technology', 'Data', 'Facility'],
  });
  expect(schemaDoc.input.properties.odp).toMatchObject({ type: 'boolean' });
  expect(schemaDoc.output.properties.results.items.properties).toMatchObject({
    pptdf: expect.any(Object),
    odp_required: { type: 'boolean' },
    odp_parameter: { type: 'string' },
  });
  expect(json('cli', 'search', 'pptdf').results.map((op: { path: string }) => op.path)).toContain('objectives list');
  expect(json('cli', 'search', 'odp').results.map((op: { path: string }) => op.path)).toContain('objectives list');
});

test.each([
  [['objectives', 'list', '--poam-eligible', 'yes'], 'Allowed choices'],
  [['objectives', 'search', 'lock', '--sprs-points', '2'], 'Allowed choices'],
  [['objectives', 'list', '--category', 'constructor'], 'Allowed choices'],
  [['objectives', 'search', 'lock', '--cadence', 'weekly'], 'unknown option'],
  [['objectives', 'list', '--paired-evidence'], 'unknown option'],
  [['scenarios', 'list', '--family', 'ZZ'], 'Allowed choices'],
  [['scenarios', 'list', '--objective', '3.5.3[z]'], 'Unknown control or objective'],
  [['objectives', 'list', '--pptdf', 'InvalidType'], 'Allowed choices'],
  [['objectives', 'search', 'session lock', '--pptdf', 'Unknown'], 'Allowed choices'],
  [['objectives', 'search', 'session lock', '--limit', '2.5'], 'positive integer'],
  [['objectives', 'get', '3.99.99'], 'Unknown control or objective'],
  [['stack', 'inspect', 'Imaginary Endpoint Tool'], 'Unknown product'],
  [['stack', 'inspect', '--preset', 'unknown'], 'Unknown preset'],
  [['stack', 'inspect', '--role', 'X'], 'Allowed choices'],
  [['schema', 'missing'], 'Unknown schema'],
])('CLI rejects %j with a human diagnostic', (args, diagnostic) => {
  expect(run(...args)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining(diagnostic) });
});

test('stack gaps retain exact IDs, source metadata and role-independent ODPs', () => {
  const full = json('stack', 'inspect', 'Intune', '--role', 'S');
  const gaps = json('stack', 'inspect', 'Intune', '--role', 'S', '--gaps');
  const { objectives: covered, covered: roles, products, ...expected } = full;
  expect(gaps).toEqual(expected);
  expect(gaps).not.toHaveProperty('objectives');
  expect(gaps.uncovered_technology_details).toEqual(gaps.uncovered_technology.map((id: string) => {
    const row = objectives.find(o => o.objective_id === id)!;
    const control = data.controls.find(c => c.id === row.control_id)!;
    return { objective_id:id, control_title:row.control_title, objective_text:row.objective_text,
      stakeholder:stakeholder(row), pptdf:row.pptdf, sprs_points:control.sprsPoints, poam_eligible:control.poamEligible };
  }));
  expect(covered.length).toBeGreaterThan(0);
  for (const item of covered) {
    const row = objectives.find(o => o.objective_id === item.objective_id)!;
    expect(item).toMatchObject({ objective_text:row.objective_text, stakeholder:stakeholder(row) });
  }
});

test('list preserves scores and conditional eligibility and filters explicit booleans', () => {
  const all = json('objectives', 'list');
  expect(all).not.toHaveProperty('guidance');
  expect(all.results).toEqual(data.controls.flatMap(c => c.objectives.map(o => expect.objectContaining({
    objective_id:o.objective_id, sprs_points:c.sprsPoints, poam_eligible:c.poamEligible,
  }))));
  for (const eligible of [true, false]) {
    const result = json('objectives', 'list', '--poam-eligible', String(eligible).toUpperCase());
    expect(result.results).toEqual(all.results.filter((r: { poam_eligible: unknown }) => r.poam_eligible === eligible));
  }
  for (const points of [1, 3, 5]) {
    const result = json('objectives', 'list', '--sprs-points', String(points));
    expect(result.results).toEqual(all.results.filter((r: { sprs_points: number }) => r.sprs_points === points));
  }
});

test('combined filters narrow both list and ranked search before limiting', () => {
  const flags = ['--family','ac','--poam-eligible','False','--sprs-points','5','--category','HR_PERSONNEL',
    '--pptdf','process'];
  const list = json('objectives','list',...flags,'--guidance');
  expect(list.results.map((r: {objective_id: string}) => r.objective_id)).toEqual(['3.1.1[a]', '3.1.2[a]']);
  expect(json('objectives','search','authorized',...flags,'--limit','1')).toMatchObject({
    total:2, results:[{ objective_id:'3.1.1[a]' }],
  });
  expect(json('objectives','search','authorized',...flags,'--odp').total).toBe(1);
});

test('guidance is keyed once per matched control and absent evidence defaults are omitted', () => {
  const result = json('objectives','list','--family','AC','--guidance');
  expect(result.guidance).toEqual(Object.fromEntries(data.controls.filter(c => c.family === '3.1')
    .map(c => [c.id, { title:c.title, ...c.guidance }])));
  const row = result.results.find((o: {objective_id:string}) => o.objective_id === '3.1.1[a]');
  for (const key of ['cadence','guidance','evidence_pairing']) expect(row).not.toHaveProperty(key);
  expect(json('objectives','list','--family','MP','--pptdf','Facility','--odp','--guidance')).toEqual({results:[], guidance:{}});
});

test('scenario filters use exact linked objective IDs, family boundaries and intersections', () => {
  const entries = JSON.parse(readFileSync('data/scenarios.json','utf8')).entries as {
    slug:string; objective_ids:string[];
  }[];
  for (const [flag, value, prefix] of [
    ['--family','mp','3.8.'], ['--family','3.1','3.1.'], ['--objective','3.5.3','3.5.3['], ['--objective','3.5.3[A]','3.5.3[a]'],
  ]) {
    const expected = entries.filter(e => e.objective_ids.some(id => id.startsWith(prefix))).map(e => e.slug).sort();
    expect(expected.length).toBeGreaterThan(0);
    expect(json('scenarios','list',flag,value).results.map((r:{slug:string}) => r.slug).sort()).toEqual(expected);
  }
  expect(json('scenarios','list','--family','MP','--objective','3.5.3').results).toEqual([]);
  expect(json('scenarios','list','--family','ia','--objective','3.5.3')).toEqual(json('scenarios','list','--objective','3.5.3'));
});
