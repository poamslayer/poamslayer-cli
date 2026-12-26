import type { Environment } from './workspace-schema.js';
import { evidenceFile, type WorkspaceControl } from './workspace-read.js';
import { crmIssues, evidenceIssues, flowIssues, poamIssues, providers, validationIssues } from './assessment.js';
import { calculateSprs } from './check.js';
import type { Block, DocumentContent } from './render-content.js';

function section(text: string, headers: string[], rows: string[][]): Block[] {
  return [
    { kind: 'heading', level: 2, text },
    rows.length ? { kind: 'table', headers, rows } : { kind: 'paragraph', text: 'No records supplied.' },
  ];
}
function display(value: unknown) {
  return String(value ?? 'Unknown');
}

export function supplements(env: Environment, controls: WorkspaceControl[]): Block[] {
  const issues = validationIssues(env);
  const validation = providers(env).map((p) => [
    p.id + ' · ' + p.product,
    [
      p.fedramp_status,
      p.marketplace_id,
      p.authorized_sku_boundary,
      p.boe_reviewed_at,
      p.boe_3pao,
      ...Object.values(p.boe_parts ?? {}),
    ]
      .filter(Boolean)
      .join(' · ') || 'Unrecorded',
    display(p.dfars_7012_cg_flowdown),
    [p.cmvp_cert_number, p.cmvp_status, p.fips_mode_verified].map(display).join(' / '),
    [p.us_person_confirmed, p.remote_shell_capability, p.holds_encryption_keys, p.cui_leakage_controls]
      .map(display)
      .join(' / '),
    issues
      .filter((i) => i.asset_id === p.id)
      .map((i) => i.code)
      .join(', ') || '—',
  ]);
  const crm = controls
    .flatMap(({ state }) =>
      Object.entries(state.objectives).flatMap(([id, r]) => {
        if (![r.status, r.responsibility].some((x) => ['shared', 'inherited'].includes(x))) return [];
        const provider = env.control_planes[r.provider_ref ?? ''];
        return [
          [
            r.provider_ref ?? 'Unassigned',
            [provider?.crm_path, provider?.crm_version, provider?.crm_reviewed_at].filter(Boolean).join(' · ') ||
              'Missing',
            id,
            r.provider_responsibility ?? 'Unrecorded',
            r.customer_responsibility ?? 'Unrecorded',
          ],
        ];
      }),
    )
    .sort((a, b) => a[0].localeCompare(b[0]));
  const flows: Block[] = [{ kind: 'heading', level: 2, text: 'CUI Lifecycle and Data Flows' }];
  for (const f of env.flows ?? [])
    flows.push({
      kind: 'paragraph',
      text: `${f.data_type} moves from ${f.from} to ${f.to} via ${f.medium}. Custody rests with ${f.custody}. Storage: ${f.storage}. Disposal: ${f.disposal}. Encryption: ${f.encrypted}.`,
    });
  if (!env.flows?.length) flows.push({ kind: 'paragraph', text: 'No flows documented.' });
  return [
    ...section(
      'Master FedRAMP, FIPS & ESP Validation Table',
      [
        'Asset / service',
        'FedRAMP and boundary',
        'DFARS flowdown',
        'CMVP / status / mode',
        'US person / shell / keys / leakage controls',
        'Review',
      ],
      validation,
    ),
    ...section(
      'Inheritance & CRM Summary',
      ['Provider', 'CRM / revision / review', 'Objective', 'Provider duty', 'Customer duty'],
      crm,
    ),
    ...flows,
  ];
}

export function diagram(env: Environment) {
  const nodes = new Map<string, string>();
  const label = (s: string) => s.replace(/[^a-zA-Z0-9 ._-]/gu, (c) => '#' + c.codePointAt(0) + ';');
  const node = (name: string) => {
    if (!nodes.has(name)) nodes.set(name, 'n' + nodes.size);
    return nodes.get(name);
  };
  const edges = (env.flows ?? []).map(
    (f) => `  ${node(f.from)} -->|"${label(f.data_type + ' via ' + f.medium)}"| ${node(f.to)}`,
  );
  return ['flowchart LR', ...Array.from(nodes, ([name, id]) => `  ${id}["${label(name)}"]`), ...edges, ''].join(
    '\n',
  );
}

export function registerRows(env: Environment) {
  const issues = poamIssues(env);
  return (env.poams ?? []).map(p => ({
    ...p,
    issues: issues.filter(i => i.message.startsWith(p.control_id + ' ')).map(i => i.message),
  }));
}

export function register(env: Environment): DocumentContent {
  const rows = registerRows(env).map((p) => [
    p.control_id,
    p.root_cause,
    p.milestones.join('\n'),
    p.owner + '\n' + p.resources,
    (p.conditional_status_date ?? 'Internal plan') + ' → ' + p.target_date,
    [
      p.closed_at ?? 'Open',
      ...p.closure_evidence,
      ...p.issues,
    ].join('\n'),
  ]);
  return {
    title: 'Plan of Action and Milestones',
    customer: env.customer.name,
    blocks: section(
      'CA.L2-3.12.2',
      ['Control', 'Root cause', 'Milestones', 'Owner and resources', 'Start and target', 'Verification and alerts'],
      rows,
    ),
  };
}

export function readiness(
  env: Environment,
  controls: WorkspaceControl[],
  workspace: string,
  scorecard: boolean,
): DocumentContent {
  const sprs = calculateSprs(controls, env.cui_encryption);
  const rows = controls.flatMap(({ state }) => Object.entries(state.objectives));
  const evidence = rows.flatMap(([id, r]) => evidenceIssues(id, r, workspace));
  const broken = rows.flatMap(([, r]) => r.evidence).filter((e) => !evidenceFile(workspace, e.path));
  const missing = rows.filter(([, r]) => r.status !== 'na' && !r.evidence.length).length;
  const incomplete = rows.filter(([, r]) => r.status !== 'na' && (!r.narrative || !r.mechanism)).length;
  const open = [...sprs.poam_eligible, ...sprs.poam_ineligible];
  const checks = [
    [
      'Assessment metadata',
      [env.cage_codes, env.assessment_type, env.affirming_official, env.certification_date].filter((v) => !v)
        .length,
    ],
    ['SSP', incomplete + rows.filter(([, r]) => r.status === 'na' && !r.narrative).length],
    [
      'Asset Table',
      env.assets.length
        ? env.assets.filter(
            (a) =>
              (a.scope_category === 'out_of_scope' && !a.separation) ||
              (['crma', 'specialized'].includes(a.scope_category) && !a.risk_policy),
          ).length
        : 1,
    ],
    ['Master Validation Table', validationIssues(env).length || Number(!Object.keys(env.control_planes).length)],
    ['CRMs', rows.flatMap(([, r]) => crmIssues(env, r, workspace)).length],
    ['Flows', env.flows?.length ? flowIssues(env).length : 1],
    ['Evidence Index', missing + broken.length + evidence.length],
    [
      'POA&M',
      poamIssues(env).length +
        open.filter((c) => !env.poams?.some((p) => p.control_id === c.control_id && !p.closed_at)).length +
        (env.poams ?? []).flatMap((p) => p.closure_evidence).filter((path) => !evidenceFile(workspace, path))
          .length,
    ],
  ] as const;
  const l1 = env.assessment_type === 'l1_self';
  const blocks: Block[] = [
    {
      kind: 'paragraph',
      text: 'For review only. This report does not certify compliance or submit an affirmation.',
    },
    ...section(
      'Assessment scope',
      ['CAGE codes', 'Assessment', 'Affirming official', 'Certification date'],
      [
        [
          env.cage_codes?.join(', ') || 'Missing',
          display(env.assessment_type),
          display(env.affirming_official),
          display(env.certification_date),
        ],
      ],
    ),
    ...section(
      'Readiness review',
      ['Area', 'Review items'],
      checks.map(([area, n]) => [area, String(n)]),
    ),
  ];
  if (scorecard && !l1)
    blocks.push(
      ...section(
        'Quarterly review',
        ['SPRS estimate', 'Conditional score gate', 'Blocking controls', 'Stale evidence'],
        [
          [
            String(sprs.score),
            sprs.conditional_eligible ? 'Pass' : 'Blocked',
            sprs.blocking_controls.join(', ') || '—',
            String(evidence.filter((i) => i.code === 'stale').length),
          ],
        ],
      ),
    );
  return {
    title: scorecard ? 'Quarterly Affirming Official Scorecard' : 'C3PAO Phase 1 Readiness Checklist',
    customer: env.customer.name,
    blocks,
  };
}
