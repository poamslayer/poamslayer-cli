import { randomUUID } from 'node:crypto';
import {
  closeSync, lstatSync, mkdirSync, openSync, renameSync, rmdirSync, unlinkSync, writeFileSync, type Stats,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { stringify } from 'yaml';
import type { Dataset } from './data.js';
import { createResolver } from './resolver.js';
import type { MatchedProducts } from './stack.js';
import { controlSchema, environmentSchema, type Environment } from './workspace-schema.js';

type Plane = Environment['control_planes'][string];

function starterEnvironment(client: string, products: MatchedProducts, sample: boolean, preset?: string) {
  const controlPlanes: Record<string, Plane> = Object.create(null);
  const slots = {
    idp: 'idp_directory',
    mdm: 'mdm_endpoint_cfg',
    edr: 'edr_av',
    siem: 'siem_logging',
    firewall: 'firewall_ngfw',
    csp: 'csp',
    policy: 'policy_sop',
  };

  // A multi-purpose product can govern more than one dependency. Keep every
  // selected product available, including alternatives to the default planes.
  for (const profile of products) {
    const primarySlots = Object.entries(slots)
      .filter(([slot, category]) => !Object.hasOwn(controlPlanes, slot) && profile.categories.includes(category));
    const plane: Plane = { ...profile, scope_category: profile.product === 'Microsoft 365 GCC High' ? 'cui' : 'spa' };
    if (profile.product === 'Microsoft 365 GCC High') plane.fedramp_level = 'FedRAMP High / DoD IL4+';
    if (primarySlots.length) {
      for (const [slot] of primarySlots) controlPlanes[slot] = plane;
    } else {
      const key = slug(profile.product) || 'product';
      let uniqueKey = key;
      for (let suffix = 2; Object.hasOwn(controlPlanes, uniqueKey) || Object.hasOwn(slots, uniqueKey); suffix++) {
        uniqueKey = `${key}-${suffix}`;
      }
      controlPlanes[uniqueKey] = plane;
    }
  }

  const auth = controlPlanes.idp ? 'idp' : 'standalone';
  const management = controlPlanes.mdm ? 'mdm' : 'manual';
  const protection = controlPlanes.edr ? 'edr' : 'none';
  const logging = controlPlanes.siem ? 'siem' : 'none';

  return environmentSchema.parse({
    schema_version: 1,
    customer: {
      name: client,
      boundary: controlPlanes.csp
        ? `CUI Enclave (${controlPlanes.csp.product}, in-scope endpoints and applications)`
        : 'CUI Enclave (in-scope endpoints, applications and servers)',
      ...(preset && { preset }),
    },
    control_planes: controlPlanes,
    assets: sample ? [
      {
        id: 'cui-workstations',
        scope_category: 'cui',
        type: 'workstations',
        count: 25,
        description: 'Example Windows 11 CUI laptops',
        auth_via: auth,
        managed_by: management,
        protected_by: protection,
        logs_to: logging,
      },
      {
        id: 'erp-app',
        scope_category: 'cui',
        type: 'cui_application',
        name: 'Example CUI ERP application',
        auth_via: auth,
        app_rbac: 'local',
        logs_to: logging,
      },
      {
        id: 'cad-server',
        scope_category: 'cui',
        type: 'server',
        name: 'Example on-premises CAD server',
        auth_via: 'standalone',
        managed_by: 'manual',
        protected_by: protection,
        logs_to: logging,
      },
      {
        id: 'cnc-machines', type: 'cnc', scope_category: 'specialized', specialized_type: 'ot',
        description: 'Example shop-floor CNC machines',
        risk_policy: 'OT Network Segmentation & Shop Floor Security Procedure',
      },
      {
        id: 'guest-wifi', type: 'wireless_network', scope_category: 'out_of_scope',
        separation: 'Dedicated guest VLAN with no routing to the CUI network',
      },
    ] : [],
  });
}

function slug(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
}

export function familyPaths(control: Dataset['controls'][number]) {
  const number = control.family.split('.')[1].padStart(2, '0');
  const code = control.cmmcId.split('.')[0];
  const family = `${number}-${code}`;
  return {
    controls: join('controls', family),
    evidence: join('evidence', `${family}-${control.familyName.replace(/ \([A-Z]+\)$/, '').replaceAll(' ', '-')}`),
  };
}

function requireDirectory(path: string) {
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry && !entry.isDirectory()) throw new Error(`Expected a directory at "${path}".`);
  return entry;
}

function preflight(workspace: string, files: Map<string, string>) {
  requireDirectory(workspace);
  let placeholder: Stats | undefined;
  for (const file of files.keys()) {
    const path = join(workspace, file);
    for (let directory = dirname(path); directory !== workspace; directory = dirname(directory)) {
      requireDirectory(directory);
    }
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (!entry) continue;
    if (file === 'environment.yaml' && entry.isFile() && entry.size === 0) {
      placeholder = entry;
      continue;
    }
    throw new Error(`Workspace file already exists: "${path}".`);
  }
  return placeholder;
}

function writeWorkspace(workspace: string, files: Map<string, string>, placeholder?: Stats) {
  const createdDirectories: string[] = [];
  const createdFiles: string[] = [];

  function ensureDirectory(path: string) {
    if (requireDirectory(path)) return;
    ensureDirectory(dirname(path));
    try {
      mkdirSync(path);
      createdDirectories.push(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || !requireDirectory(path)) throw error;
    }
  }

  function writeNew(path: string, contents: string) {
    ensureDirectory(dirname(path));
    const descriptor = openSync(path, 'wx');
    createdFiles.push(path);
    try {
      writeFileSync(descriptor, contents, 'utf8');
    } finally {
      closeSync(descriptor);
    }
  }

  try {
    // The first control file is created exclusively. Publish the graph last,
    // so a failed scaffold can leave a pre-existing empty placeholder intact.
    for (const [file, contents] of files) {
      if (file !== 'environment.yaml') writeNew(join(workspace, file), contents);
    }
    const environment = join(workspace, 'environment.yaml');
    const contents = files.get('environment.yaml')!;
    if (!placeholder) {
      writeNew(environment, contents);
    } else {
      const staged = join(workspace, `.poamslayer-init-${randomUUID()}`);
      writeNew(staged, contents);
      const current = lstatSync(environment, { throwIfNoEntry: false });
      if (!current?.isFile() || current.size !== 0 ||
          current.ino !== placeholder.ino || current.dev !== placeholder.dev) {
        throw new Error(`Workspace file changed during initialization: "${environment}".`);
      }
      renameSync(staged, environment);
    }
  } catch (error) {
    const cleanupFailures: unknown[] = [];
    for (const file of createdFiles.reverse()) {
      try { unlinkSync(file); } catch (failure) { cleanupFailures.push(failure); }
    }
    for (const directory of createdDirectories.reverse()) {
      try { rmdirSync(directory); } catch (failure) { cleanupFailures.push(failure); }
    }
    if (cleanupFailures.length) throw new Error(`${String(error)}. Cleanup failed: ${cleanupFailures.map(String).join(', ')}.`);
    throw error;
  }
}

type InitOptions = {
  client: string;
  dir?: string;
  preset?: string;
  dryRun: boolean;
  sample: boolean;
};

export function init(data: Dataset, products: MatchedProducts, options: InitOptions) {
  const client = options.client.trim();
  if (!client) throw new Error('Enter a client name.');
  const directory = options.dir ?? slug(client);
  if (!directory.trim()) throw new Error('Provide --dir for this client name.');
  const workspace = resolve(directory);
  const environment = starterEnvironment(client, products, options.sample, options.preset);
  const resolveObjective = createResolver(environment);
  const yaml = (value: unknown) => stringify(value, { lineWidth: 0, aliasDuplicateObjects: false });
  const files = new Map([['environment.yaml', yaml(environment)]]);
  const evidenceDirectories = new Set<string>();
  const controlDirectories = new Set<string>();
  let objectiveCount = 0;
  let exceptionCount = 0;

  for (const control of data.controls) {
    const paths = familyPaths(control);
    controlDirectories.add(paths.controls);
    evidenceDirectories.add(paths.evidence);
    const objectives = Object.fromEntries(control.objectives.map(objective => {
      const resolved = resolveObjective(objective);
      objectiveCount++;
      exceptionCount += resolved.exceptions.length;
      return [objective.objective_id, {
        pptdf: objective.pptdf,
        responsibility: resolved.responsibility,
        auto_derived: { mechanism: resolved.mechanism, responsibility: resolved.responsibility },
        status: 'planned',
        odp_required: objective.odp_required,
        odp_value: '',
        mechanism: resolved.mechanism,
        owner: '',
        operator: '',
        target_assets: resolved.target_assets,
        narrative: '',
        evidence: [],
        exceptions: resolved.exceptions,
      }];
    }));
    const record = controlSchema.parse({
      control_id: control.id,
      cmmc_id: control.cmmcId,
      title: control.title,
      objectives,
    });
    files.set(join(paths.controls, `${control.id}.yaml`), yaml(record));
  }

  for (const directory of evidenceDirectories) files.set(join(directory, '.gitkeep'), '');
  const placeholder = preflight(workspace, files);
  if (!options.dryRun) writeWorkspace(workspace, files, placeholder);

  return {
    workspace,
    dry_run: options.dryRun,
    environment_file: 'environment.yaml',
    control_files: data.controls.length,
    objectives: objectiveCount,
    evidence_folders: evidenceDirectories.size,
    exceptions: exceptionCount,
    control_directories: [...controlDirectories],
    evidence_directories: [...evidenceDirectories],
  };
}
