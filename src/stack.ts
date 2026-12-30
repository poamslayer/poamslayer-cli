import { objectives, profiles } from './data.js';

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

function matchProducts(inputs: string[], preset?: string) {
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

export function stack(inputs: string[], preset?: string) {
  const products = matchProducts(inputs, preset);
  const rows = objectives.flatMap(objective => {
    const matches = products.flatMap(({ product, categories }) =>
      categories.filter(category => objective.component_categories.includes(category))
        .map(category => ({ product, category })));
    return matches.length ? [{ ...objective, matches }] : [];
  });
  return { products, objectives: rows };
}
