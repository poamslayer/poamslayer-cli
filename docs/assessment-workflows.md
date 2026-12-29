# Assessment workflows

Use the built CLI with the same workspace for discovery, implementation and review.
All registers below live in `environment.yaml` unless stated otherwise. The CLI
works offline. It checks recorded claims and file presence. Review the underlying
evidence before making an assessment, classification or legal decision.

## Intake and scope

```bash
poamslayer schema contracts add
poamslayer contracts add job-42 --stdin --dry-run <<'JSON'
{
  "prime_or_agency": "Example prime",
  "clauses": ["252.204-7012", "252.204-7019", "252.204-7020", "252.204-7021", "FAR 52.204-21"],
  "flow_downs": ["Purchase order 42, attachment A"],
  "markings": ["Awaiting confirmation"],
  "deliverables": ["CDRL A001"],
  "origin": "contractor",
  "outcome": "potentially_cui_notice_sent",
  "export_control": "pending",
  "classification_authority": "OEM design authority and trade compliance",
  "owner": "Alex",
  "escalation": "Contracting officer and export counsel"
}
JSON
```

Review the preview, apply the same input without the preview flag, then use
`contracts list`, `contracts validate` and `contracts edit job-42 --stdin --dry-run`.
Edits accept partial JSON objects. A CUI determination requires `cui_category`.
Record only applicable clauses. Proprietary, FCI and public determinations are
independent of the export overlay. Pending decisions remain on the Management
agenda.

Run `schema environment` for the full input schema and a worked graph example.
Each directed flow is a CUI path. Use asset or control-plane IDs and mark external
routes with `external: true`. Only that flag triggers the flow encryption check.
Inspect both the SSP narrative and `render flows` Mermaid source.

```yaml
flows:
  - from: cad-server
    to: erp-app
    data_type: Engineering drawing
    medium: Internet
    external: true
    encrypted: true
    custody: Engineering
    storage: Job vault
    disposal: Controlled purge after retention
```

### Permitted remote access

List permitted paths from external networks under `remote_access_methods`.
Inventory individual SaaS workloads and admin portals alongside VPN or ZTNA,
RMM or EDR, vendor support, and VDI or mobile access as applicable. Give each
entry a unique ID, name, category, and audience. Record its managed access point
for 3.1.14, encryption for 3.1.13, and whether it supports nonlocal maintenance
under 3.7.5. Run `schema environment` for accepted values and a SharePoint Online
example.

The Level 2 check flags a missing inventory when the environment has cloud or
external service provider control planes or external flows. It also flags N/A
designations for 3.1.12[a], 3.1.15[a], and 3.7.5[a] when the recorded paths or
environment indicate the objective applies. The SSP includes a table when
the register has entries.

## Scenario review

Run `scenarios search "printer"`, `scenarios get printing-cui-from-virtual-enclave`
or `objectives get '3.1.1[a]' --guidance`. Guidance includes linked titles and
slugs. The full scenario includes the original question, applicability, proof,
common mistake and URL. The build reads the source site's frontmatter, question
and proof sections, preferring explicitly named objectives within each related
control. Where the article references a whole control, it links all its objectives.
Rebuild with `npm run build:data -- /path/to/cmmc-cam /path/to/requirements /path/to/scenarios`.
All three inputs are local. Consumers need only the packaged snapshots.

## Evidence and inheritance

Use `schema objectives edit` for stdin fields. Preserve existing array entries
when patching. Example of one entry in an objective's evidence array:

```yaml
- path: evidence/users.csv
  description: Active accounts
  evidence_type: directory_export
  status: verified
  scope: Engineering
  collected_at: '2026-01-05'
  reviewer: Alex
  test_outcome: Matched roster to approval tickets
  cadence: quarterly
```

Evidence status is separate from implementation.
`check --strict-evidence` promotes broken links, contradictory or missing evidence
and future collection dates to errors. Other review gaps can coexist with exit zero.

To check freshness, set `cadence` on the individual record. The CLI compares
`collected_at` with the current UTC date using weekly (7 days), monthly (30),
quarterly (90) or annual (365) intervals. It flags a missing collection date
only when the record has a cadence. Checks leave the recorded status intact.

For inherited or shared work, put `crm_path`, `crm_version` and `crm_reviewed_at`
on the provider control plane. Set `provider_ref` to its ID on the objective.
For shared work record both `provider_responsibility` and `customer_responsibility`.
Management prompts group affected IDs by provider and missing information.

## Service validation

Declare a CSP using category `csp` or `provider_type: csp`. Record `holds_cui`,
the exact SKU boundary and DFARS flowdown. For an authorized service supply
`marketplace_id`. For equivalency supply the reviewing 3PAO, date and six
artifact references in `boe_parts` covering SSP, SAP, SAR, POA&M, monitoring
strategy and monthly summary. Check the [DoD equivalency memo](https://dodcio.defense.gov/Portals/0/Documents/Library/FEDRAMP-EquivalencyCloudServiceProviders.pdf)
and review actual controls, attachments and closure evidence. Identifiers are
self-reported. The CLI cannot confirm Marketplace or CMVP status.

Record `encrypts_cui`, the certificate number, status and verified mode for
each relevant module. Support provider details such as remote shell access
and key custody remain available for manual review.

## Scoring, closeout and readiness

```yaml
assessment_type: l2_c3pao
cage_codes: [AAAA1, BBBB2]
affirming_official: Alex
certification_date: '2026-01-05'
cui_encryption: non_fips
poams:
  - control_id: 3.13.11
    root_cause: Installed module lacks validation
    milestones: [Select replacement, Deploy approved mode, Verify configuration]
    owner: Engineering lead
    resources: 24 hours and approved purchase budget
    conditional_status_date: '2026-01-05'
    target_date: '2026-05-01'
    closure_evidence: []
```

Reserve `non_fips` for actual encryption protecting CUI without FIPS validation.
This reduces the deduction to three. Explicit `none` costs five. Leave the field
unknown during discovery. An open encryption control then retains the full
deduction. `validated` still requires documenting implementation on the objective.
The conditional gate checks 88 points, higher-weight misses and prohibited
controls under [32 CFR 170.21](https://www.law.cornell.edu/cfr/text/32/170.21)
and [170.24](https://www.law.cornell.edu/cfr/text/32/170.24). It estimates
eligibility from recorded implementation statuses. An assessor must verify
the result and the actual plan.

Supply the conditional status date for formal entries. Omit it for internal
planning. A reminder follows day 120. The formal target and closeout must stay
within 180 days of conditional status. See [32 CFR 170.17](https://www.law.cornell.edu/cfr/text/32/170.17).
Set `closed_at` only with workspace-relative verification files in `closure_evidence`.

Use `workspace diff HEAD~1 HEAD` on committed workspace revisions. Inspect
the suggested objectives, evidence, SSP text and retests. Review a routine
change with its ticket. Escalate changes to the boundary, facilities, tenants,
identity or protection services for security impact analysis. Review findings
against real architecture before deciding on reassessment.

Preview `render poam`, `render scorecard` and `render readiness` with `--dry-run`.
Each supports MD, HTML, DOCX and PDF. Quarterly review is a planning cadence.
The scorecard does not perform the official [affirmation](https://www.law.cornell.edu/cfr/text/32/170.22).

## Assessment inputs and migration

Use an explicit status and a compatible responsibility in each objective.

| Status | Allowed responsibility |
| --- | --- |
| implemented | osc, shared, empty |
| planned | osc, shared, inherited, empty |
| inherited | inherited |
| shared | shared |
| na | na, empty |

Clear unused ODP values. Give assets IDs distinct from plane keys. Check each
dependency against `schema environment --metadata`. A Marketplace ID requires
authorized status and BOE fields require equivalency status. Keep incomplete
records sparse until facts are confirmed.

For dual roles, use `provider_type: [csp, msp]`. Contracts accept lists such
as `export_control: [itar, ear]` and `cui_category: [CTI, EXPT]`. Single
values remain valid. A CUI outcome requires a category.

For [Level 2 scoring](https://www.law.cornell.edu/cfr/text/32/170.24),
`mfa_coverage: remote_and_privileged_only` deducts three points for 3.5.3.
Use `none` for no MFA, `full` for complete coverage or `unknown` during
discovery. Full coverage alone never closes an objective. Record
`cui_encryption: non_fips` only for existing encryption without validation.
The [conditional POA&M rules](https://www.law.cornell.edu/cfr/text/32/170.21)
apply to plans with a conditional status date. Level 1 prohibits POA&Ms.
