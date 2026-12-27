import { stakeholder } from './domain.js';
import { roleSchema, type Dataset, type Objective, type Profiles, type Role } from './data.js';

const presets = new Map([
  ['m365-gcch', [
    'Microsoft Entra ID',
    'Microsoft Intune',
    'Microsoft 365 GCC High',
    'Microsoft Defender for Endpoint',
    'Policy & SOP Pack',
  ]],
]);

const aliases: Record<string, string[]> = {
  'Microsoft Entra ID': ['Azure AD', 'Azure Active Directory', 'Entra'],
  'Microsoft 365 GCC High': ['M365 GCC High', 'GCC High', 'Office 365 GCC High'],
  'Google Workspace Enterprise Plus (Assured Controls Plus)': ['Google Workspace', 'Google Workspace Enterprise Plus', 'GWS'],
  'Okta Workforce Identity': ['Okta', 'Okta for Government High'],
  'Microsoft Defender for Endpoint': ['Defender', 'MDE'],
  'Active Directory (On-Prem + GPO)': ['Active Directory', 'AD', 'GPO'],
  'Firewall / NGFW': ['Firewall', 'NGFW'],
  'SIEM / SOC': ['SIEM', 'SOC'],
  'Policy & SOP Pack': ['Policy', 'Policy Pack', 'SOP Pack', 'Policies'],
};

function normalizeProduct(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function isStackPreset(name: string) {
  return presets.has(name);
}

export function matchProducts(profiles: Profiles, inputs: string[], preset?: string) {
  const names = new Map<string, string>();
  for (const name of Object.keys(profiles)) {
    for (const alias of [name.replace(/^Microsoft /, ''), ...aliases[name] ?? [], name]) {
      names.set(normalizeProduct(alias), name);
    }
  }

  const presetProducts = preset === undefined ? [] : presets.get(preset);
  if (!presetProducts) throw new Error(`Unknown preset "${preset}". Available presets: ${[...presets.keys()].join(', ')}.`);
  const matched = new Set(presetProducts);
  const groups = inputs.join(' ').split(',').map(group => group.trim()).filter(Boolean);
  for (const group of groups) {
    let words = group.split(/\s+/);
    while (words.length) {
      let end = words.length;
      let match: string | undefined;
      for (; end > 0; end--) {
        match = names.get(normalizeProduct(words.slice(0, end).join(' ')));
        if (match) break;
      }
      if (!match) throw new Error(`Unknown product "${words.join(' ')}". Available products: ${Object.keys(profiles).join(', ')}.`);
      matched.add(match);
      words = words.slice(end);
    }
  }

  if (!matched.size) throw new Error('Provide at least one product or --preset m365-gcch.');
  return [...matched].map(product => {
    if (!Object.hasOwn(profiles, product)) throw new Error(`Product "${product}" is missing from the bundled stack profiles.`);
    return { product, categories: profiles[product] };
  });
}

export type MatchedProducts = ReturnType<typeof matchProducts>;

export function stack(data: Dataset, products: MatchedProducts, filter?: Role) {
  const covered = { E: [], S: [], T: [], I: [] } as Record<Role, string[]>;
  const gaps: {
    objective_id: string; control_title: string; objective_text: string; stakeholder: ReturnType<typeof stakeholder>;
    pptdf: Objective['pptdf']; sprs_points: number | null; poam_eligible: boolean | string;
  }[] = [];
  const requiredOdps: { objective_id: string; odp_parameter: string }[] = [];
  const objectives = data.controls.flatMap(control => control.objectives.flatMap(objective => {
    const { objective_id, control_title, pptdf, roles, odp_required, odp_parameter } = objective;
    const matches = products.flatMap(({ product, categories }) => categories.flatMap(category => {
      const role = roles[category];
      return role ? [{ product, category, role }] : [];
    }));
    const row = { objective_id, control_title, objective_text: objective.objective_text, stakeholder: stakeholder(objective), pptdf };
    if (pptdf.includes('Technology') && !matches.some(match => match.role === 'E')) {
      gaps.push({ ...row, sprs_points: control.sprsPoints, poam_eligible: control.poamEligible });
    }
    if (matches.length && odp_required) requiredOdps.push({ objective_id, odp_parameter });

    const visible = filter ? matches.filter(match => match.role === filter) : matches;
    if (!visible.length) return [];
    for (const role of new Set(visible.map(match => match.role))) covered[role].push(objective_id);
    return [{ ...row, matches: visible }];
  }));

  return {
    products,
    covered: filter ? { [filter]: covered[filter] } : covered,
    objectives,
    uncovered_technology: gaps.map(row => row.objective_id),
    uncovered_technology_details: gaps,
    required_odps: requiredOdps,
    summary: {
      products: products.length,
      covered_objectives: objectives.length,
      by_role: Object.fromEntries(roleSchema.options.filter(role => !filter || role === filter)
        .map(role => [role, covered[role].length])),
      uncovered_technology: gaps.length,
      required_odps: requiredOdps.length,
    },
  };
}
