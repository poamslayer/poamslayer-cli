import { closeSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from 'yaml';
import { canonicalJson, normalizeAssetKind } from './domain.js';
import { environmentSchema, type Environment } from './workspace-schema.js';
import { evidenceFile, readYaml } from './workspace-read.js';
import { contract, review } from './registers.js';

type Asset = Environment['assets'][number];
type Plane = Environment['control_planes'][string];

function assetFacts(asset: Asset) {
  const { name: _name, description: _description, ...security } = asset;
  return security;
}

function planeFacts(plane: Plane) {
  return { ...plane, categories: [...plane.categories].sort() };
}

export function advisories(env: Environment, workspace: string) {
  const planes = Object.entries(env.control_planes);
  const vpn = planes.filter(([, p]) => p.categories.includes('vpn_remote')).map(([id]) => id).sort();
  function ask(
    rule: string,
    asset: string,
    facts: unknown,
    question: string,
    proof: string,
    slug: string,
    stakeholder: 'IT' | 'Physical' = 'IT',
  ) {
    const id = rule + ':' + asset;
    const prior = env.reviews?.[id];
    const fingerprint = canonicalJson(facts);
    const current =
      prior?.facts === fingerprint && prior.evidence.every((path) => evidenceFile(workspace, path))
        ? prior
        : undefined;
    if (current?.status === 'answered' || current?.status === 'excluded') return [];
    return [
      {
        id,
        asset,
        triggering_facts: facts,
        unresolved_assumptions: [current?.rationale ?? question],
        stakeholder,
        question,
        acceptable_proof: proof,
        resolution_status: current?.status ?? 'unknown',
        source: slug.startsWith('3.')
          ? 'NIST SP 800-171 Rev. 2 ' + slug
          : 'https://poamslayer.com/scenarios/' + slug + '/',
      },
    ];
  }
  const results = planes.flatMap(([id, p]) =>
    p.categories.includes('esp_msp')
      ? ask(
          'technician',
          id,
          planeFacts(p),
          'How are shared or service account actions tied to individual technicians and revoked?',
          'Session or job ID, technician roster and revocation test',
          'attribute-actions-logged-as-service-account',
        )
      : [],
  );
  for (const a of env.assets) {
    const scoped = a.scope_category === 'cui' || a.scope_category === 'spa';
    const kind = normalizeAssetKind(a.type);
    const facts = assetFacts(a);
    if (kind === 'cnc' || a.specialized_type === 'ot')
      results.push(
        ...ask(
          'cnc',
          a.id,
          facts,
          'How do NC programs reach the machine, who has custody and where do copies remain?',
          'Transfer log, media custody record and deletion check',
          '3.8.1, 3.8.3 and 3.8.7',
          'Physical',
        ),
      );
    if (scoped && kind === 'printer')
      results.push(
        ...ask(
          'print',
          a.id,
          facts,
          'Which enclave queues, release controls, storage and destruction steps protect print jobs?',
          'Queue configuration, release test and destruction log',
          'printing-cui-from-virtual-enclave',
          'Physical',
        ),
      );
    if (scoped && a.app_rbac === 'local' && kind === 'cui_application')
      results.push(
        ...ask(
          'erp',
          a.id,
          facts,
          'Where do ERP indexes, exports and backups go, and how are local accounts revoked?',
          'Data map, role export and termination test',
          'erp-generated-cui-boundary',
        ),
      );
    if (a.scope_category === 'out_of_scope' || kind === 'vlan')
      results.push(
        ...ask(
          'separation',
          a.id,
          facts,
          'Which paths are allowed or denied and who owns firewall exceptions?',
          'Rules, exception owners, test results and firewall logs',
          'prove-cui-printer-management-guest-vlan-boundaries',
        ),
      );
    if (scoped && kind === 'server' && vpn.length)
      results.push(
        ...ask(
          'vpn',
          a.id,
          { server: facts, vpn },
          'How is console MFA tested separately from network MFA, including interactive emergency accounts?',
          'Console and VPN login results for regular and emergency administrators',
          'vpn-rdp-mfa-server-console',
        ),
      );
  }
  return results;
}

export function pendingContracts(env: Environment) {
  return (env.contracts ?? [])
    .filter((c) => c.outcome === 'potentially_cui_notice_sent' || c.export_control === 'pending')
    .map((c) => ({
      code: 'pending_determination',
      message: `${c.id} — ${c.outcome}, export review ${c.export_control}. Follow up with ${c.owner} via ${c.escalation}.`,
    }));
}

export function readEnvironment(dir: string) {
  return readYaml(join(dir, 'environment.yaml'), environmentSchema);
}

// Edit just the requested register, preserving unrelated YAML comments and user formatting.
export function updateRegister(
  dir: string,
  kind: 'contracts' | 'reviews',
  id: string,
  input: unknown,
  dry: boolean,
  add = false,
) {
  const file = join(dir, 'environment.yaml');
  const stat = lstatSync(file);
  if (!stat.isFile()) throw new Error('Expected a regular environment.yaml file.');
  const staging = file + '.poamslayer-tmp';
  const fd = dry ? undefined : openSync(staging, 'wx', stat.mode & 0o777);
  let published = false;
  try {
    const doc = parseDocument(readFileSync(file, 'utf8'));
    if (doc.errors.length) throw doc.errors[0];
    const env = environmentSchema.parse(doc.toJS());
    const patch = input && typeof input === 'object' && !Array.isArray(input) ? input : undefined;
    if (!patch) throw new Error('Expected a JSON object.');
    let before, after;
    if (kind === 'contracts') {
      const rows = env.contracts ?? [];
      const index = rows.findIndex((c) => c.id === id);
      if (add === index >= 0) throw new Error(add ? 'Duplicate contract ID.' : 'Unknown contract ID.');
      before = rows[index];
      after = contract.parse({ ...before, ...patch, id });
      doc.setIn([kind, index < 0 ? rows.length : index], after);
    } else {
      const finding = advisories({ ...env, reviews: undefined }, dir).find((f) => f.id === id);
      if (!finding) throw new Error('Unknown or inactive finding.');
      before = env.reviews?.[id];
      after = review.parse({ ...patch, facts: canonicalJson(finding.triggering_facts) });
      if (after.evidence.some((path) => !evidenceFile(dir, path)))
        throw new Error('Missing workspace review evidence.');
      doc.setIn([kind, id], after);
    }
    environmentSchema.parse(doc.toJS());
    if (fd !== undefined) {
      writeFileSync(fd, doc.toString({ lineWidth: 0 }));
      renameSync(staging, file);
      published = true;
    }
    return { dry_run: dry, before, after };
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
      if (!published) unlinkSync(staging);
    }
  }
}
