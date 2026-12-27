import type { Objective, Role } from './data.js';
import { sspBoundaryObjective } from './scope.js';
import {
  dependencies, type Dependency, type Environment, type ObjectiveState,
} from './workspace-schema.js';

export const categoriesByDependency: Record<Dependency, string[]> = {
  auth_via: ['idp_directory', 'mfa', 'pam_admin', 'app_rbac'],
  managed_by: ['mdm_endpoint_cfg', 'patch_mgmt', 'disk_encryption', 'app_allowlist'],
  protected_by: ['edr_av', 'vuln_mgmt', 'dns_web_filter'],
  logs_to: ['siem_logging', 'esp_msp'],
};

export const workspaceCategories = [
  'policy_sop', 'firewall_ngfw', 'vpn_remote', 'dns_web_filter', 'csp', 'dlp_info_prot',
  'backup_recovery', 'cameras_alarms', 'hr_personnel', 'itam_cmdb', 'media_sanitization',
  'network_switch', 'ntp_time', 'physical_access', 'training', 'wireless',
] as const;

const spaControls = new Set(['3.1.1', '3.1.2', '3.1.5', '3.1.6', '3.1.7', '3.1.8']);
const spaFamilies = new Set(['3.3', '3.4', '3.5', '3.7', '3.13', '3.14']);

const localRbacObjectives = new Set(['3.1.2[b]', '3.1.5[b]']);

const mobileOnlyControls = new Set(['3.1.18', '3.1.19']);
const loggingInfraControls = new Set(['3.3.8', '3.3.9']);
const applianceManagedControls = new Set(['3.1.8', '3.1.9', '3.1.11', '3.4.2', '3.4.6', '3.4.7', '3.14.1']);
const printerControls = new Set([
  '3.1.1', '3.1.2', '3.3.1', '3.3.2', '3.4.2', '3.4.6', '3.4.7',
  '3.5.1', '3.5.2', '3.5.7', '3.5.10', '3.14.1',
]);
const printerStorageControls = new Set(['3.8.3', '3.13.16']);
const printerSkippedObjectives = new Set(['3.1.1[e]', '3.1.1[f]', '3.5.2[c]', '3.5.10[b]']);
const appExcludedControls = new Set([
  '3.1.10', '3.1.12', '3.1.18', '3.1.19', '3.3.8', '3.3.9',
  '3.4.8', '3.4.9', '3.7.2', '3.7.5', '3.8.7', '3.13.16',
]);
const appExcludedObjectives = new Set(['3.1.1[f]', '3.5.2[c]', '3.5.3[b]']);

function normalizedAssetKind(type: string) {
  const lower = type.toLowerCase();
  if (lower === 'workstations' || lower === 'workstation' || lower === 'laptop' || lower === 'desktop' || lower === 'vdi') return 'workstations';
  if (lower === 'server' || lower === 'servers') return 'server';
  if (lower === 'mobile_device' || lower === 'mobile') return 'mobile_device';
  if (lower === 'cui_application' || lower === 'application' || lower === 'saas_app') return 'cui_application';
  if (lower === 'firewall' || lower === 'network_device' || lower === 'switch' || lower === 'router') return 'network_appliance';
  if (lower === 'printer' || lower === 'mfp') return 'printer';
  return 'other';
}

function categoriesForAsset(asset: Asset, dependency: Dependency, objective: Objective): string[] {
  const base = categoriesByDependency[dependency].filter(category =>
    category !== 'app_rbac' || !hasLocalRbac(asset),
  );
  const kind = normalizedAssetKind(asset.type);
  const cid = objective.control_id;
  const oid = objective.objective_id;

  if (kind === 'workstations' || kind === 'server') {
    if (mobileOnlyControls.has(cid) || loggingInfraControls.has(cid)) return [];
    return base;
  }

  if (kind === 'cui_application') {
    if (dependency === 'managed_by' || dependency === 'protected_by') return [];
    if (appExcludedControls.has(cid) || appExcludedObjectives.has(oid)) return [];
    return base;
  }

  if (kind === 'network_appliance') {
    if (mobileOnlyControls.has(cid) || loggingInfraControls.has(cid)) return [];
    if (dependency === 'managed_by') {
      if (!applianceManagedControls.has(cid)) return [];
      return base.filter(c => c === 'mdm_endpoint_cfg' || c === 'patch_mgmt');
    }
    if (dependency === 'auth_via') {
      if (cid === '3.4.9' || cid === '3.7.2' || cid === '3.7.5' || cid === '3.1.10') return [];
      return base.filter(c => c !== 'app_rbac');
    }
    return base;
  }

  if (kind === 'printer') {
    const allowed = printerControls.has(cid) || (asset.has_internal_storage === true && printerStorageControls.has(cid));
    if (!allowed || printerSkippedObjectives.has(oid)) return [];
    if (dependency === 'managed_by') {
      return base.filter(c =>
        c === 'mdm_endpoint_cfg' || c === 'patch_mgmt'
        || (asset.has_internal_storage === true && c === 'disk_encryption'),
      );
    }
    if (dependency === 'auth_via') {
      return base.filter(c => c === 'idp_directory' || c === 'pam_admin' || (cid === '3.1.2' && c === 'app_rbac'));
    }
    return base;
  }

  return base;
}

type Plane = Environment['control_planes'][string];
type Asset = Environment['assets'][number];
type ResolvedDependency =
  | { kind: 'plane'; plane_id: string; plane: Plane }
  | { kind: 'exception'; reason: string };

export function resolveDependencies(environment: Environment) {
  return environment.assets.map(asset => {
    const links = new Map<Dependency, ResolvedDependency>();
    for (const dependency of Object.keys(dependencies) as Dependency[]) {
      const reference = asset[dependency];
      if (reference === undefined) continue;
      if (reference === dependencies[dependency]) {
        links.set(dependency, { kind: 'exception', reason: `Separate mechanism required (${dependency}: ${reference})` });
      } else if (Object.hasOwn(environment.control_planes, reference)) {
        links.set(dependency, { kind: 'plane', plane_id: reference, plane: environment.control_planes[reference] });
      } else {
        throw new Error(`Asset "${asset.id}" references unknown control plane "${reference}" in ${dependency}.`);
      }
    }
    return { asset, links };
  });
}

function hasLocalRbac(asset: Asset) {
  const kind = normalizedAssetKind(asset.type);
  return (kind === 'cui_application' || kind === 'printer') && asset.app_rbac === 'local';
}

function activeRoles(objective: Objective, categories: string[]) {
  return categories.map(category => objective.roles[category])
    .filter(role => role === 'E' || role === 'S' || role === 'I');
}

export function createResolver(environment: Environment) {
  const assets = resolveDependencies(environment);
  // Governance, boundary, facility, and workspace-scoped mechanisms apply across the workspace.
  const globalCategories = new Set<string>(workspaceCategories);
  const endpointCategories = new Set(categoriesByDependency.protected_by);
  const globalPlanes = Object.values(environment.control_planes).filter(plane =>
    plane.categories.some(category => globalCategories.has(category) && !endpointCategories.has(category)),
  );

  return (objective: Objective) => {
    const mechanisms = new Map<string, Set<Role>>();
    const targetAssets = new Set<string>();
    const exceptions: ObjectiveState['exceptions'] = [];
    const technology = objective.pptdf.includes('Technology');
    const addMechanism = (product: string, roles: Role[]) => {
      if (!roles.length) return;
      const existing = mechanisms.get(product) ?? new Set<Role>();
      roles.forEach(role => existing.add(role));
      mechanisms.set(product, existing);
    };

    for (const plane of globalPlanes) {
      addMechanism(plane.product, activeRoles(objective, plane.categories.filter(category => globalCategories.has(category))));
    }

    const spaApplicable = spaControls.has(objective.control_id) || spaFamilies.has(objective.family);
    for (const { asset, links } of assets) {
      if (asset.scope_category === 'crma' || asset.scope_category === 'specialized') {
        if (objective.objective_id === sspBoundaryObjective) targetAssets.add(asset.id);
        continue;
      }
      if (asset.scope_category !== 'cui' && !(asset.scope_category === 'spa' && spaApplicable)) continue;
      for (const [dependency, link] of links) {
        const categories = categoriesForAsset(asset, dependency, objective);
        if (!categories.length) continue;
        if (link.kind === 'exception') {
          if (technology && categories.some(category => objective.roles[category] === 'E')) {
            exceptions.push({ asset_id: asset.id, reason: link.reason, mechanism: '', status: 'planned' });
          }
          continue;
        }
        const roles = activeRoles(objective, link.plane.categories.filter(category => categories.includes(category)));
        if (roles.length) {
          targetAssets.add(asset.id);
          addMechanism(link.plane.product, roles);
        }
      }

      if (hasLocalRbac(asset) && localRbacObjectives.has(objective.objective_id)) {
        exceptions.push({
          asset_id: asset.id,
          reason: 'Document application-level permissions (app_rbac: local)',
          mechanism: '',
          status: 'planned',
        });
      }
    }

    const roles = [...mechanisms.values()].flatMap(matches => [...matches]);
    const responsibility = roles.includes('I') ? (roles.includes('E') || roles.includes('S') ? 'shared' : 'inherited') : 'osc';
    return {
      responsibility,
      products: [...mechanisms.keys()],
      mechanism: [...mechanisms].map(([product, matches]) => `${product} (${[...matches].sort().join('/')})`).join('; '),
      target_assets: targetAssets.size ? [...targetAssets] : objective.target_assets,
      exceptions,
      supporting_only: roles.length > 0 && !roles.includes('E') && !roles.includes('I'),
    } satisfies Partial<ObjectiveState> & { products: string[]; supporting_only: boolean };
  };
}
