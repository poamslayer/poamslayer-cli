import { z } from 'zod';
import { dataset, type Dataset } from './data.js';
import { assetKindAliases, categoriesByDependency, componentCategoryList, workspaceCategories } from './domain.js';
import { controlSchema, dependencies, environmentSchema, objectiveSetBatchSchema, objectiveSetSchema } from './workspace-schema.js';
import { scopeCategories } from './scope.js';

const dependencyExamples = {
  auth_via: { 'Active Directory + GPO': ['idp_directory'], 'Microsoft Entra ID': ['idp_directory', 'mfa', 'pam_admin'] },
  managed_by: { 'Active Directory + GPO': ['mdm_endpoint_cfg'], 'Microsoft Intune': ['mdm_endpoint_cfg', 'patch_mgmt', 'disk_encryption', 'app_allowlist'] },
  protected_by: { 'Microsoft Defender for Endpoint': ['edr_av', 'vuln_mgmt', 'dns_web_filter'] },
  logs_to: { 'Microsoft Sentinel': ['siem_logging', 'esp_msp'] },
};

const schemas = new Map<string, z.ZodType>([
  ['environment', environmentSchema],
  ['control', controlSchema],
  ['objective-set', objectiveSetSchema],
  ['objective-set-batch', objectiveSetBatchSchema],
  ['dataset', dataset],
]);

export function schema(type?: string, metadata = false) {
  if (metadata) {
    if (type !== 'environment') throw new Error('--metadata requires schema environment.');
    return {
      dependency_categories: Object.fromEntries(Object.entries(categoriesByDependency).map(([key, categories]) => {
        const dependency = key as keyof typeof dependencies;
        return [key, { categories, examples: dependencyExamples[dependency], exception_value: dependencies[dependency] }];
      })),
      workspace_categories: [...workspaceCategories],
      component_categories: [...componentCategoryList],
      asset_kinds: assetKindAliases,
      scope_categories: scopeCategories,
    };
  }
  if (type === undefined) return { schemas: [...schemas.keys()] };
  const selected = schemas.get(type);
  if (!selected) throw new Error(`Unknown schema "${type}". Available schemas: ${[...schemas.keys()].join(', ')}.`);
  if (type === 'environment') {
    return {
      ...z.toJSONSchema(environmentSchema, { io: 'input' }),
      examples: [{
        schema_version:1, customer:{ name:'Sample', boundary:'Engineering' }, itar:true,
        control_planes:{ cloud:{ product:'Example cloud', categories:['csp'], scope_category:'cui',
          fedramp_status:'authorized', marketplace_id:'EXAMPLE', authorized_sku_boundary:'Engineering tenant',
          dfars_7012_cg_flowdown:'yes', crm_path:'evidence/cloud.pdf', crm_version:'1', crm_reviewed_at:'2026-01-01' },
          support:{ product:'Example MSP', categories:['esp_msp'], us_person_confirmed:true,
            remote_shell_capability:false, holds_encryption_keys:false, cui_leakage_controls:'Restricted exports' } },
        assets:[{ id:'pc', type:'workstation',scope_category:'cui', encrypts_cui:true,
          cmvp_cert_number:'EXAMPLE', cmvp_status:'active', fips_mode_verified:true }],
        flows:[{from:'pc',to:'cloud',data_type:'drawing',medium:'Internet',external:true,encrypted:true,
          custody:'Engineering',storage:'Library',disposal:'Controlled deletion'}],
        remote_access_methods:[{
          id:'sharepoint-online', name:'SharePoint Online (GCC High)', category:'cloud_saas',
          audience:'non_privileged', access_point:'Entra ID Conditional Access', encryption:'TLS 1.2 or later',
          maintenance:false,
        }],
      }],
    };
  }
  return z.toJSONSchema(selected);
}

export function get(data: Dataset, id: string, includeGuidance: boolean) {
  const key = id.trim().toLowerCase();
  for (const { guidance, objectives, ...control } of data.controls) {
    const record = includeGuidance ? { ...control, guidance } : control;
    const cmmcId = control.cmmcId.toLowerCase();
    if (key === control.id || key === cmmcId) return { ...record, objectives };
    const objective = objectives.find(row =>
      key === row.objective_id || key === cmmcId + row.objective_id.slice(control.id.length),
    );
    if (objective) return { ...record, ...objective };
  }
  throw new Error(`Unknown control or objective "${id}".`);
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function search(data: Dataset, query: string, limit = 10) {
  const phrase = normalize(query);
  if (!phrase) throw new Error('Enter a search query containing letters or numbers.');
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('--limit must be a positive integer.');
  const terms = [...new Set(phrase.split(' '))];
  const key = query.trim().toLowerCase();

  const matches = data.controls.flatMap(control => {
    const guidance = normalize(Object.values(control.guidance).flat().join(' '));
    return control.objectives.flatMap(row => {
      const suffix = row.objective_id.slice(control.id.length);
      const ids = [row.objective_id, control.id, control.cmmcId, control.cmmcId + suffix];
      const fields = [
        [normalize(ids.join(' ')), 20],
        [normalize(control.title), 12],
        [normalize(row.objective_text), 10],
        [normalize(row.odp_parameter), 8],
        [normalize(row.pptdf.join(' ')), 5],
        [guidance, 2],
      ] as const;
      let score = ids.some(id => id.toLowerCase() === key) ? 1000 : 0;
      for (const term of terms) {
        const best = Math.max(0, ...fields.map(([field, weight]) =>
          ` ${field} `.includes(` ${term} `) ? weight : 0,
        ));
        if (!best) return [];
        score += best;
      }
      for (const [field, weight] of fields) {
        if (` ${field} `.includes(` ${phrase} `)) score += weight;
      }
      return [{ ...row, score }];
    });
  });

  matches.sort((a, b) => b.score - a.score || a.objective_id.localeCompare(b.objective_id, 'en', { numeric: true }));
  return { query, total: matches.length, results: matches.slice(0, limit) };
}
