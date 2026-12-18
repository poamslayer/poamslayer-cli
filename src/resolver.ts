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

const spaControls = new Set(['3.1.1', '3.1.2', '3.1.5', '3.1.6', '3.1.7', '3.1.8']);
const spaFamilies = new Set(['3.3', '3.4', '3.5', '3.7', '3.13', '3.14']);

const localRbacObjectives = new Set(['3.1.2[b]', '3.1.5[b]']);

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
  return asset.type === 'cui_application' && asset.app_rbac === 'local';
}

function activeRoles(objective: Objective, categories: string[]) {
  return categories.map(category => objective.roles[category])
    .filter(role => role === 'E' || role === 'S' || role === 'I');
}

export function createResolver(environment: Environment) {
  const assets = resolveDependencies(environment);
  // Governance, boundary and cloud platform mechanisms apply at workspace scope.
  const globalCategories = new Set(['policy_sop', 'firewall_ngfw', 'vpn_remote', 'dns_web_filter',
    'csp', 'dlp_info_prot']);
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
        const categories = categoriesByDependency[dependency].filter(category =>
          category !== 'app_rbac' || !hasLocalRbac(asset),
        );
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
    } satisfies Partial<ObjectiveState> & { products: string[] };
  };
}
