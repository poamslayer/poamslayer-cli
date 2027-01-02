# CLI reference

Run `poamslayer cli list` to enumerate commands, `poamslayer cli search evidence`
to find commands by keyword, or `poamslayer <command> --help` for usage. The CLI
works offline after installation.

## Level 2 assessment readiness

Use a draft to estimate how reviewer proposals affect Level 2 scoring.
This offline workflow covers self and C3PAO readiness. It never issues a
certification, submits a score, approves a plan or writes to the CAM.

Run the synthetic example from the repository root in a disposable copy.

```bash
demo=$(mktemp -d)
cp -R examples/acme-precision/. "$demo/"
poamslayer assessments methodology
poamslayer schema assessment
poamslayer --dir "$demo" assessments preview < "$demo/assessment.yaml"
poamslayer --dir "$demo" assessments put --dry-run < "$demo/assessment.yaml"
poamslayer --dir "$demo" assessments put < "$demo/assessment.yaml"
poamslayer --dir "$demo" assessments list
poamslayer --dir "$demo" assessments get engineering-review
poamslayer --dir "$demo" assessments report engineering-review
poamslayer --dir "$demo" assessments explain engineering-review AC.L2-3.1.1
```

The example proposes MET for device identification and NOT_MET for access
enforcement. Expect one five-point deduction at 3.1.1. The overall score is
null because 318 objectives remain pending and the SSP status is unknown.
The example includes a fictional sign-in observation separate from the
original workspace evidence. It does not resolve the missing evidence link.

### Evidence coverage across boundaries

For a structured assessment, run `boundaries explain <id>`. Check the population,
provider duties and remaining local work. Shared systems and agreements do
not transfer a decision. If nobody supplied the SSP, use `unknown` until
someone confirms its status.

1. Capture each input. Use `artifacts list` to retrieve its latest artifact ID.
2. Verify the actual records against the boundary population. Only after that
   review, add a coverage block to the evidence requirement. For example,
   replace these illustrative IDs and reviewer details before submitting.

```yaml
coverage:
  boundary_id: enclave
  revision: 1
  population: Engineering employees assigned laptops
  reviewer: Example HR reviewer
  rationale: Matched the roster and grants to all assigned laptop users.
  artifact_ids: [roster-capture, grant-capture, screening-capture]
```

3. Submit the complete request with `evidence requirements put`, run
   `validators run <request-id>` and reference its new run ID. For another
   boundary, review coverage separately and use a distinct request ID.
   A changed capture needs renewed coverage even if the bytes match.
4. For manual observations or decisions without observations, add
   `population_review` to the decision using only the first three fields
   above. Use the decision reviewer and rationale to document the check.
   Mixed decisions need both checks.

`assessments put` stores proposals. Use `assessments report` or `explain`
to see which proposals count. Legacy unscoped runs in structured assessments
remain pending (`unscoped_run`). Mismatched targets return `boundary_mismatch`
and missing manual coverage returns `review_population`. Recaptured inputs
can cause `recheck_evidence`. A valid workspace can contain pending proposals.
Text-only workspaces retain their existing scope checks. Coverage records are
local assertions. The CLI cannot verify reviewer identity or prove the roster
matches reality. Back up before writing fields older versions may reject.

### Draft inputs

- Use `cmmc-l2-v1` with `l2_self` or `l2_c3pao`. Set `ssp_status` to
  `current`, `missing`, `outdated` or `unknown`. Only current can produce a score.
- Match the workspace assessment type if present. Use the workspace boundary
  description as scope when it exists. For structured boundaries, supply
  `boundary: { boundary_id: enclave, revision: 1 }` and describe the population
  in `scope`. To change a referenced boundary revision, update affected drafts
  and topology together in a complete workspace replacement.
- Each decision names one objective, reviewer, rationale and proposed result.
  Use `MET`, `NOT_MET` or `N_A`. Omit undecided objectives. Each applicable
  decision needs observations. Each observation needs a method, reference,
  note and final-form flag. A MET proposal requires final evidence.
  Reference text, reviewer identity and finality are assertions. A reviewer
  must judge sufficiency, scope, exceptions and mitigations.
- Optionally cite a validation `run_id` on an observation. Its objective and
  scope must match exactly. Reports recheck linked inputs without saving new
  runs. Superseded, changed, inconclusive or errored runs send an objective
  back for review. A failed rule conflicts with a MET proposal. A passing
  rule alone cannot create a decision. Manual references are not revalidated.
- `put` replaces the complete draft by ID. This is mutable working data.
  Preserve prior drafts under separate IDs. Previous strict CLI releases
  reject the optional `assessments` field. Back up the workspace first.

### Review partial evidence and scope changes

A passing `nonempty` check confirms that a file contains bytes. A MET proposal
relying only on these checks remains pending with `partial_support`. When
using that check, record the substantive review separately. Cite a current
`screening-order` pass for its supported objective or add a separate final
manual observation with the actual reviewed `artifact_ids`, method, note
and reference. Confirm the population and document gaps. A file link cannot
prove the quality of a manual review. Manual-only drafts retain their existing
behavior.

A failed check stays relevant when the same boundary changes revision or
population. `review_scope_change` holds MET and N_A proposals pending. Check
the affected scope, review the inputs and refresh coverage. Rerun the original
request with the same validator and input IDs in the current boundary. Only a
current, reproducible pass clears that conflict. Another request's pass cannot
clear it. If the check is retired and cannot be rerun, leave the decision
pending for reconciliation. There is no automatic waiver.

Read `review` for the primary blocker and `review_reasons` for all reported
reasons by objective. Preview, report, explain, impact and remediation review
share these checks. The protected writer rejects blocked proposals. Earlier
drafts may show additional pending objectives without any edits to the files.

### Read the report

A single proposed failure makes a requirement NOT_MET. Deduct once per
requirement. All N_A objectives give an N_A requirement with no deduction.
For mixed MET and N_A, the requirement is MET if nothing is pending.
The `pending` lists include missing decisions and linked evidence under review.
A null score means the estimate is incomplete. Inspect `blockers` and `review`.
The engine also withholds totals if 3.12.4 is unresolved or not MET.

For NOT_MET 3.5.3, supply `mfa: remote_and_privileged_only` for the three-point
case with [b] and [c] MET and [d] NOT_MET. Use `mfa: none` for the five-point
case with [b], [c] and [d] NOT_MET. Other patterns need review. For NOT_MET
3.13.11, use `encryption: non_fips` for three points or `encryption: none`
for five. Omit these inputs for satisfied requirements. The tool does not
infer the actual configuration from a product or a category.

`poam` on a row screens individual requirements for conditional status.
`conditional_poam` checks all proposed failures and the minimum score of 88.
A candidate still requires a plan and review. No existing plan content,
milestones or closeout dates are approved or evaluated by this calculation.
An excluded requirement still needs remediation.

Rule sources: [32 CFR 170.24](https://www.law.cornell.edu/cfr/text/32/170.24)
and [32 CFR 170.21](https://www.law.cornell.edu/cfr/text/32/170.21).

## Offline integrations

Use `integrations list` for available adapters and `integrations get results-json`
for the accepted JSON Schema. These commands work without a workspace.
All adapters read local files without connecting to a tenant.

### Prowler AWS

Use a [Prowler 5.55.0 OCSF export](https://github.com/prowler-cloud/prowler/blob/5.55.0/prowler/lib/outputs/ocsf/ocsf.py)
in JSON array format (OCSF 1.5.0). This adapter supports one AWS account,
partition and scan ID per file, with one resource per finding. Select a
small set of checks at collection time. Keep the original sensitive file
inside the workspace. Verify the 12-digit AWS account ID independently.

```bash
poamslayer integrations get prowler
echo '{"evidence_id":"aws","description":"AWS findings","path":"aws.ocsf.json"}' | poamslayer evidence put
poamslayer integrations import prowler --evidence aws --tenant "$AWS_ACCOUNT_ID" --dry-run
poamslayer integrations import prowler --evidence aws --tenant "$AWS_ACCOUNT_ID"
```

The receipt uses unmapped.scan_id for replay detection. It shows the earliest
finding time. Review compares each finding's own Unix time in seconds.
Copy the exact subject string from the result when linking an observation.
It encodes partition, account, region, resource type and resource UID.
Changing any of these starts a different history. A missing resource never
proves remediation. A suppressed failure remains a failure. Suppressed passes,
MANUAL and MUTED are inconclusive. Inspect native_status, suppressed and
locator in the pinned result. Review coverage separately.

### Maester 3.1.0

Use a single-run [schema 2.1 export](https://github.com/maester365/maester/blob/3.1.0/website/docs/result-schema.md).
Set a unique [Metadata.RunId](https://github.com/maester365/maester/blob/3.1.0/website/docs/configuration/run-configuration.md)
at collection time. Maester echoes this as RunMetadata.RunId. For example,
in an authorized Maester session with an existing pipeline run ID, run

```powershell
Invoke-Maester -Config @{ Metadata = @{ RunId = $env:PIPELINE_RUN_ID } } -OutputJsonFile ./maester.json
```

Keep the sensitive export inside the workspace. Register the file once.
Supply the expected tenant GUID from independent collection records.

```bash
poamslayer integrations get maester
echo '{"evidence_id":"identity","description":"Maester export","path":"maester.json"}' | poamslayer evidence put
poamslayer integrations import maester --evidence identity --tenant "$TENANT_ID" --dry-run
poamslayer integrations import maester --evidence identity --tenant "$TENANT_ID"
```

The importer rejects missing run IDs, dry-run reports, merged partitions,
duplicate test IDs and inconsistent totals. Limit the test selection at
collection to stay within 2 MiB and 5,000 tests. Never edit a completed export.
The receipt retains each native status and a JSON Pointer into the snapshot
for details. NotRun and Skipped normalize to skipped, Investigate to
inconclusive. The tenant is the reported subject. User coverage stays unknown
even on a pass. Review exclusions, selected tests and affected objects in the
source before drawing conclusions. The CLI never executes embedded scripts.

### Generic results-v1

Try a synthetic report in a new directory with the CLI on PATH.

```bash
demo=$(mktemp -d)
poamslayer init Acme --dir "$demo"
cd "$demo"
cat > report.json <<'JSON'
{
  "format": "results-v1",
  "producer": "example",
  "tool_version": "1.0",
  "tenant": "engineering",
  "source_run_id": "run-1",
  "observed_at": "2026-12-01T00:00:00Z",
  "results": [
    {"check_id":"policy", "subject":"tenant", "status":"pass"},
    {"check_id":"access", "subject":"A", "status":"fail"}
  ]
}
JSON
printf 'evidence_id: audit
description: Synthetic scan
path: report.json
' | poamslayer evidence put
poamslayer integrations import results-json --evidence audit --tenant engineering --dry-run
poamslayer integrations import results-json --evidence audit --tenant engineering
poamslayer integrations status
poamslayer check
```

### Rules for both adapters

- Independently confirm the expected tenant and origin. The CLI checks the
  tenant string and snapshot digest. It cannot authenticate the producer.
  Keep identifiers private. The receipt contains subject-level results.
- Maximum 2 MiB, 1 to 5,000 unique check and subject pairs. Preserve skipped,
  inconclusive and error outcomes. Every check starts unmapped. Imported
  results do not create validation runs, decisions, findings or allocations.
- A preview of a new event has null capture time and import ID. A real import
  uses the artifact ID as its receipt ID. Use `integrations status <import-id>`
  to verify and read that pinned snapshot. Run `check` for source changes.
- Within a workspace, adapter, producer, tenant and source run ID identify one
  event. Repeating identical bytes reuses the receipt. Changing even whitespace
  under that identity is a conflict. Retain the original export and use the
  producer's actual next event ID. Do not invent IDs to bypass a conflict.
- An import is a new capture for its evidence ID and may trigger rechecks.
  Only explicit result references track checks across evidence IDs.
  There is no inference of assessment scope. Direct imports require owner access in an
  unprotected workspace. Back up before importing. Older strict clients may
  reject artifacts with an origin field.

### Link one result to an assessment observation

Use the import ID and exact row values from `integrations status <import-id>`.
Add the observation to the corresponding decision in the complete assessment
draft. For example, replace the placeholders below before previewing.

```yaml
method: Examine
reference: Admin MFA policy
note: Reviewed the policy test separately from sign-in exercises.
final: true
artifact_ids: ["<import-id>"]
result_ref:
  check_id: MT.1006
  subject: "<tenant-guid>"
  scope_note: Policy presence only. User exclusions and effective coverage are unknown.
```

Each result reference requires one imported snapshot, a scope note and no
validator run. Use separate observations for other checks. Imported evidence
alone leaves MET pending with `partial_support`. Include substantive evidence
such as a separately captured sign-in exercise. A linked non-pass also blocks MET.
A whole-file observation retains file-level freshness checks. A MET proposal
using an imported report or a byte-identical copy requires a result reference
on the original import. For `result_reference_required`, replace that whole-file
observation with the reviewed row and provide independent evidence.
The CLI cannot recognize rewritten copies or authenticate a human reviewer
in an unprotected workspace.

Run `assessments preview` before `assessments put`. Inspect `assessments impact <id>`
for the pinned row and related result IDs. Within one workspace, matching uses
adapter, producer, tenant, subject and check ID. A newer matching result
requires human review even after a pass. A failure stays visible through
recovery until a reviewer updates the reference. Older observations of the
check cannot supersede a newer review. Times tied to the millisecond and
changed tool versions require review. The CLI trusts reported timestamps
for ordering and cannot authenticate them. A partial scan omitting a check
does not refresh that check. No renamed-test inference or coverage inference.

## Evidence snapshots and validation

A requirement names a question, objective, scope, validator and evidence IDs.
Use `evidence put` to register source files first. Capture copies the bytes into
the workspace. A run checks the latest snapshot for each input and records the
request as it existed at that time. Changed requests never rewrite older runs.

### Discover validators

Run `poamslayer validators list` for active IDs, versions and input names.
Use `poamslayer validators get screening-order` for the statement, method,
role, evidence limits and applicable objective. This works offline without a
workspace. The `*` objective on `nonempty` allows any catalog objective.
A completeness check is supporting evidence only. A process check can offer
substantive evidence within its stated scope. Neither issues a MET decision.

Use `schema evidence-requirement` before registering a request. Run
`validators run <request-id>` with the saved request ID, not the validator
name. Each run records the rule version. Recheck linked results if the active
version changes. The registry contains built-in rules only. Workspaces cannot
load code. File checks emit no subject observations. Correct hand-edited
records that incorrectly attach screening observations to file checks before
importing them.

### Try a screening check

Run this example from the repository root. Use a disposable copy because it
adds evidence, snapshots and history. The records contain synthetic subject IDs.

```bash
demo=$(mktemp -d)
cp -R examples/acme-precision/. "$demo/"
cd "$demo"
poamslayer validators list
for id in roster grants screenings; do
  printf 'evidence_id: %s\ndescription: %s\npath: screening/%s.json\n' "$id" "$id" "$id" | poamslayer evidence put
  poamslayer artifacts capture "$id"
done
poamslayer evidence requirements put < screening/request.yaml
poamslayer evidence requirements list
poamslayer artifacts list
poamslayer validators run screening --dry-run
poamslayer validators run screening
poamslayer validations list --request screening
poamslayer check
```

Expect a failed rule with incomplete coverage. A passed the timing check.
B completed screening late. C lacks screening evidence. D has same-day dates
without times. E appears in the independent roster but has no grant record.

Use `validations get <run-id>` to read a historical result and `artifacts list`
to resolve its input IDs. A completed run exits zero even for a failed test.
Read the JSON `result`. Malformed input files produce an `error` run.
Invalid workspace references, inaccessible attachments or snapshot integrity
errors stop the command with a nonzero exit and no new run.

### Rule inputs

- `nonempty` expects `inputs: { file: device-register }`. Pass means the file
  contains at least one byte. It says nothing about the document's meaning.
- `screening-order` targets 3.9.1[a]. Supply three distinct evidence IDs.
  The roster is a nonempty JSON array of unique subject strings. Grants
  contain objects with `subject` and `authorized_at`. Screenings contain
  `subject` and `screened_at`. Use at most one applicable screening record
  per subject. Provide every grant, including earlier grants still active.
  Use UTC calendar dates or UTC timestamps with seconds and optional
  three-digit milliseconds. Equal precise timestamps fail strict precedence.
  Equal days with unknown time are inconclusive. The validator checks each
  grant. Extra grants outside the roster prevent a pass. A confirmed late
  screening still fails when other records are missing.

An optional positive `max_age_days` sets an inclusive limit in UTC calendar
days from the evidence record's `collected_at`. Missing or future dates under
this rule, expired evidence, changed sources and uncaptured inputs produce
`inconclusive`. Without this option there is no age test. A roster still needs
independent review for completeness. The CLI cannot establish real-world scope.

Use `schema evidence-requirement`, `schema artifact` and `schema validation`
to inspect record shapes. A dry run can read evidence and return preview IDs.
Those IDs are not saved. Each actual capture and run adds a new record.

### Protect the workspace

Use pseudonymous subject IDs. History includes them and appears in JSON and YAML
exports. The files are local and unencrypted. Protect the directory and its backups.
Snapshot files use the hidden name `.poamslayer-<sha256>.artifact`. The CLI writes
new files exclusively and reuses identical bytes. A failed metadata write can
leave an unreferenced snapshot. Avoid storing sensitive workspaces in source control.

Back up the complete directory, including hidden files and original attachments.
A JSON export alone cannot restore the snapshot bytes. `workspace put` rejects
adding, removing or rewriting history. Older strict clients reject the optional
`assurance` field. Keep a backup before first use.

`check` verifies every stored snapshot and compares each latest capture to
the source path, collection date and bytes. It cannot detect changes before
the first capture. Recapture a changed source and rerun the affected rules.
Historical reviews stay as recorded. No validator assigns an assessment result.

## Stack ownership and assessment boundaries

`stack inspect` looks up product profiles. The plural `stacks` commands read
operational owners in the workspace. The optional `topology` record groups
stacks and boundaries so a change can update every affected reference in one
write. Existing workspaces start with empty lists. The original `boundary`
description remains independent. Older strict readers reject workspaces once
you add this field. Back up the workspace before adopting it.

Try the synthetic example from the repository root in a disposable copy.

```bash
demo=$(mktemp -d)
cp -R examples/acme-precision/. "$demo/"
poamslayer schema topology
poamslayer --dir "$demo" topology put --dry-run < "$demo/topology.yaml"
poamslayer --dir "$demo" topology put < "$demo/topology.yaml"
poamslayer --dir "$demo" topology get
poamslayer --dir "$demo" stacks list
poamslayer --dir "$demo" stacks get people
poamslayer --dir "$demo" boundaries list
poamslayer --dir "$demo" boundaries get enclave
poamslayer --dir "$demo" boundaries explain enclave
```

Only `workspace.yaml` persists decisions. The example `topology.yaml` is input
to the command. `topology put` replaces the entire topology, including any
omitted entries in its arrays. Start edits from a fresh `topology get`.
`workspace put` replaces everything and removes topology if omitted.

- A stack names its owner and the components it owns. A component may have
  one owner or remain unallocated. Each offered service identifies a capability
  version, the provider's duties, its scope and a revision.
- A boundary names a program and population. Include components explicitly
  from selected stacks. Exclusions require a reason. Unlisted components stay
  unclassified. Selecting a stack never includes every component automatically.
- Each agreement names a selected consumer and a provider, which may be
  outside the boundary. Pin the provider's service revision. Record covered
  scope, inherited work, remaining local duties, access to evidence and both
  owners' names. Cycles within a boundary are invalid. Dependencies are direct.
- Increase the service revision when changing its duties or scope. Update all
  referencing agreements and increment each changed boundary revision together.
  Checks include archived versions, even after removal and recreation.

Owner names are recorded assertions. The CLI cannot authenticate approvals
or verify that free-text populations overlap. Inspect these before relying on
a service. Changes can flag existing allocations for review.
JSON and YAML exports preserve topology. Markdown and CSV summarize objectives.

## Capability library

These queries work offline without a workspace.

```bash
poamslayer capabilities list
poamslayer capabilities list --objective '3.5.3[b]' --element component
poamslayer capabilities get personnel-screening
poamslayer element-types list
poamslayer element-types get procedure
poamslayer schema capability
poamslayer schema element-type
```

Filters combine by intersection. Unknown IDs and types fail. A valid query
with no library matches returns an empty array. The pilot covers MFA, personnel
screening, device identification, device access enforcement and visitor
management. Empty results say nothing about applicability or compliance.

Each capability describes an outcome independently of a vendor. Element types
describe possible participants. They do not change workspace component types
or dictate which participants a customer must use. An objective mapping names
a contribution and gives a rationale. A direct contribution targets the outcome.
A supporting contribution helps another activity deliver it. Neither establishes
implementation, assignment or sufficiency of evidence.

## Workspace control allocation matrix

Run these read-only queries inside a workspace or pass `--dir` before `cam`.
For example, start in `examples/acme-precision`.

```bash
poamslayer cam list
poamslayer cam get '3.1.1[f]'
poamslayer cam explain '3.1.1[f]'
poamslayer cam impact intune
poamslayer cam gaps
poamslayer schema cam-row
```

`list` returns one row per catalog objective in catalog order. `get` returns
one row. `explain` returns the same `row`, the matching categories for each
candidate in `matches`, the recorded `implementation` or null, and
`suggested_capabilities` from the pilot library. For 3.1.1[f], identification
supports enforcement. A device register alone cannot show that access was denied.

| Field | Meaning |
| --- | --- |
| `candidate_ids` | Workspace components sharing at least one category with the objective. No profile expansion or scope filtering. |
| `assigned_ids` | Component IDs explicitly recorded for this objective. |
| `unmatched_ids` | Assigned IDs without a category match. Acme assigns Intune to 3.1.1[c] this way. |
| `applicability` | Recorded decision or `unrecorded` if there is no implementation. |
| `status` | Implementation status, null unless applicable. |
| `missing_evidence` | Requests explicitly marked missing. File presence and contents are outside this query. |

`impact` returns rows that mention a given component in either ID list.
A known component with no matches returns an empty array. Unknown IDs fail.
`gaps` returns rows with at least one reason in the `gaps` array.
Reasons are `unrecorded`, `undetermined`, `unassigned` for an applicable
objective without components, and `missing_evidence` for an explicit request.
An N/A rationale can also have missing evidence. A partial review alone does
not create a request. These are follow-up items, never assessment findings.
Use `check` separately for attachment paths.

## Catalog

These commands read the bundled reference data. No workspace is required.

```bash
poamslayer requirements list
poamslayer requirements get 3.1.1
poamslayer objectives get '3.1.1[a]'
poamslayer objectives list --requirement 3.1.1
poamslayer objectives list --family 3.1 --pptdf Process
poamslayer objectives list --category idp_directory
poamslayer definitions list --query 'remote access'
poamslayer definitions get remote-access
poamslayer search 'session lock'
poamslayer stack inspect 'Microsoft Entra ID' 'Microsoft Intune'
poamslayer stack inspect --preset m365-gcch
```

`requirements get` includes all matching `objectives` and informative
`guidance` entries with section, text and
citation. These discussions, examples and assessment considerations do not add
requirements. `requirements list` stays compact. Search returns direct matches
first, then matching guidance sections when space remains. Try
`poamslayer search 'container-based'` and `poamslayer requirements get 3.1.19`.

Quote lettered objective IDs in the shell. Brackets can trigger filename expansion.

The Control Allocation Matrix (CAM) is a view of the objective catalog.
`pptdf` classifies each objective using People, Process, Technology, Data or
Facility. `component_categories` lists relevant capabilities. For example,
`3.1.1[a]` has the Process classification and `3.1.1[f]` has Technology.
Product profiles map product names to categories. A stack lookup returns
candidate matches and leaves the workspace unchanged. The `m365-gcch` preset
groups Entra ID, Intune, Microsoft 365 GCC High, Defender for Endpoint and
the Policy & SOP Pack.

## Workspace files

`init <customer>` creates `workspace.yaml` in the current directory, or in the
directory supplied with `--dir`. Other workspace commands search from the current
directory up to the nearest workspace. Pass `--dir <directory>` to select one
explicitly. Use `--pretty` to indent JSON output and `--dry-run` to preview writes.

The following examples use a new directory and a POSIX shell.

```bash
poamslayer init 'Example Engineering' --dir ./engineering-demo
cd engineering-demo
poamslayer workspace get --pretty
poamslayer schema
poamslayer schema workspace
```

### Add a component and an evidence item

Each `put` reads a complete YAML or JSON record from standard input. Reusing
an ID replaces that record, including its optional fields.

```bash
poamslayer components put <<'YAML'
component_id: intune
name: Microsoft Intune
type: service
categories: [mdm_endpoint_cfg]
scope_category: spa
YAML

poamslayer evidence put <<'YAML'
evidence_id: inventory-note
description: IT showed the approval column in the engineering device register.
collected_at: 2026-06-30
YAML

poamslayer components list
poamslayer components get intune
poamslayer evidence list
poamslayer evidence get inventory-note
```

For an attachment, copy the file into the workspace first and supply a relative
`path`, such as `evidence/devices.csv`. The file must exist inside the workspace.
A note can omit the path.

### Record an implementation

`set` reads a partial implementation update from standard input. It merges
fields into the record selected by the objective ID. Supplying an array
replaces the entire array. Read the current record before changing its lists.

```bash
poamslayer set '3.1.1[c]' <<'YAML'
applicability: applicable
status: implemented
responsibility: osc
conformity_statement: IT identifies authorized devices in the engineering device register.
component_ids: [intune]
evidence:
  - evidence_id: inventory-note
    status: collected
    scope: Engineering device register
YAML

poamslayer get '3.1.1[c]' --pretty
echo '{"status":"not_assessed"}' | poamslayer set '3.1.1[c]' --dry-run
poamslayer check
```

| Applicability | Fields |
| --- | --- |
| `undetermined` | Only the objective ID and applicability |
| `applicable` | Include `status`, `component_ids` and `evidence`. Empty arrays are valid. |
| `not_applicable` | Supply `applicability_rationale` and optionally evidence. Omit implementation fields. |

When creating an applicable record with `set`, omitted lists default to empty.
Changing applicability clears fields from the previous branch. Inspect a
preview before switching. Implementation status is one of `not_assessed`,
`planned` or `implemented`. Responsibility is recorded separately.

An evidence link is a review for one objective. For a missing item, provide
`status: missing` and `needed`. Omit `evidence_id` and `assessment_method`.
Other states reference a library item. A verified link requires an assessment
method of `Examine`, `Interview` or `Test`. The optional `scope` describes the
sample covered. The optional `reviewer` identifies the person who reviewed it.

The [Acme workspace](../examples/acme-precision/workspace.yaml) uses one file
for two different review results.

### Record a plan of action and milestones

Store at most one plan per requirement. Linked objectives must belong to that
requirement. Keep `poams` empty for a Level 1 self-assessment.

```bash
poamslayer poams put <<'YAML'
requirement_id: 3.1.10
objective_ids: ['3.1.10[a]']
root_cause: The workstation policy omits the inactivity period.
milestones:
  - Approve the revised policy.
  - Review the published timeout.
owner: IT operations
resources: Endpoint administration team
target_date: 2027-01-31
closure_evidence: []
YAML

poamslayer poams list
poamslayer poams get 3.1.10
```

For closure, include `closed_at` and reference at least one evidence item
with an attached file in `closure_evidence`.

### Replace or export a workspace

`workspace put` replaces the complete workspace. Use a separate file for edits.
Redirecting output directly to `workspace.yaml` can truncate it before the CLI
reads it.

```bash
poamslayer workspace get --pretty > candidate.json
poamslayer workspace put --dry-run < candidate.json
poamslayer export yaml > snapshot.yaml
poamslayer export json > snapshot.json
poamslayer export markdown > report.md
poamslayer export csv > report.csv
```

Run `poamslayer workspace put < candidate.json` to apply a reviewed replacement.
JSON and YAML export the complete workspace. Markdown and CSV summarize
recorded implementations. All formats write to standard output. Copy attached
files separately when moving a workspace. Store reports and exports with the
same care as the source data.

## Schemas

`poamslayer schema <name>` emits JSON Schema. Use the full implementation schema
to inspect a stored record. A `set` patch can supply a subset of its fields.

| Area | Schema names |
| --- | --- |
| Reference | `requirement`, `objective`, `definition`, `citation` |
| Customer data | `workspace`, `component`, `implementation`, `evidence`, `evidence-link`, `poam` |

Run `check` for workspace-level validation, including references and local file
checks. A successful check establishes record integrity. The reviewer still
decides what the evidence supports.

## Remediation and proposed POA&M entries

Start with a disposable copy. Review works before any findings exist.

```bash
demo=$(mktemp -d)
cp -R examples/acme-precision/. "$demo/"
poamslayer --dir "$demo" assessments put < "$demo/assessment.yaml"
poamslayer schema remediation
poamslayer --dir "$demo" remediation review engineering-review
poamslayer --dir "$demo" remediation put --dry-run < "$demo/remediation.yaml"
poamslayer --dir "$demo" remediation put < "$demo/remediation.yaml"
poamslayer --dir "$demo" remediation get engineering-review
poamslayer --dir "$demo" remediation review engineering-review
```

Acme's unapproved laptop reached the application. The first review shows
3.1.1[f] without a plan. The second shows an assigned fix. Requirement
3.1.1 remains excluded from conditional consideration. Leave entries empty
for internal work. Excluded rows report missing internal plans but never
request conditional entries.

- Use the assessment ID, scope and optional boundary revision from the draft.
  Reference a NOT_MET objective and its observation by exact reference.
  Use distinct references for distinct observations. Start history at open.
- Assignment requires a plan. List milestones with owners, due dates, actions
  and verification criteria. Record completed_on for each before reporting.
  Follow assigned → remediation_reported → verification_pending. A reviewer
  can close with rationale and file-backed evidence IDs or reopen with a
  reason. A closed finding can reopen. Resume at assigned.
- For a proposed entry, use one record per requirement in entries, for example
  `{requirement_id: '3.13.11', finding_ids: [crypto-gap]}` when that finding
  exists with a plan. Cover every finding on every failed objective.
  Legacy workspace poams lack assessment IDs and never count automatically.
- Read status alongside assessment, blockers and review. Stale observations
  can remove an objective from scoring. Exceptions expire after the stated UTC
  date and never change scores. A candidate still needs qualified review.
- Supply conditional_status_date only from an actual status record. The
  [180-day window](https://www.law.cornell.edu/cfr/text/32/170.21) starts
  there. Check the [self](https://www.law.cornell.edu/cfr/text/32/170.16)
  or [C3PAO](https://www.law.cornell.edu/cfr/text/32/170.17) closeout and
  reporting rules. Dates use UTC calendar days. This CLI never confirms
  formal closeout or submits results.

Back up before writing. Older readers may reject the optional remediation
field. Each put replaces the entire remediation draft for one assessment,
including its history. Names and decisions are user assertions. File checks
establish presence only. Preserve original assessments under separate IDs
when reassessing. Local drafts provide no tamper protection.

## Protected writer pilot

Use this offline exercise from the package root with Node 22.12 or later.

```sh
node examples/acme-precision/writer-demo.mjs
poamslayer schema policy
poamslayer schema writer
```

The demo creates a temporary workspace and plays both identities with random
credentials. It captures three files, reviews coverage, runs a timing check,
proposes a failure and approves the draft change. Expect revision 7, a failed
validation, 319 pending objectives and a null score. The demo removes its
temporary files. Never automate the human side for real assessments.

### Operator setup

Start from a disposable copy with one structured boundary and a saved
assessment pinned to that revision. Configure evidence files, topology and
requests first. Keep evidence sources stable during each transaction. Restrict
the workspace, program files, policy and runtime to a trusted OS account.
Use a separate copy per security scope. Keep backups outside the agent's reach.

Use the demo's policy construction as an example. Generate a unique random
32-byte credential per actor and encode it as 64 lowercase hexadecimal
characters. Store the SHA-256 digest of that string as token_sha256. Provision
the original through a private credential store. Use stable actor IDs, one
per principal. Never share or reassign credentials or identities. Reserve human
tokens for people. Install .authority.json as a regular file with mode 0600
in the workspace. Bind it to a unique workspace_id, assessment_id and boundary.
Rotate or revoke credentials by replacing policy atomically between requests.
Keep the binding fixed. With no grants the principal cannot act.

The host must expose only a fixed invocation of
`poamslayer --dir /private/project writer` under the trusted account. Supply
one JSON envelope on stdin with fields `token` and `request`. Discover the
inner object with `poamslayer schema writer`. Use private pipes. Do not put
credentials in arguments, command history, logs or decision text. Bound request
sizes and serialize invocations at the host. The CLI supplies no daemon or OS
isolation. Anyone with ordinary filesystem access can bypass this model.
Ordinary read and export commands remain owner tools. Never grant an agent
shell access as the writer.

### Requests

| Grant | Actions | Result |
|---|---|---|
| read | read | Binding, revision, readiness totals and pending proposal IDs |
| collect | capture, validate | Snapshot ID or validation ID and result for allowed inputs |
| propose | propose | Immutable proposed objective decision with no reviewer field |
| approve | cover, inspect, approve, reject | Human coverage review or another principal's proposal review |

Set evidence_ids and validator_ids explicitly per principal. Validator IDs
refer to evidence request IDs. Linked proposals and approvals require access
to that request and all its inputs. Human reviewers can see submitted proposal
text for the bound assessment. Keep personal data out of notes and reasons.
Review underlying records through a separate authorized channel. Use cover
to attest the exact latest artifact IDs and population before validation.

Start with a read request. For each mutation send if_revision from the latest
read or receipt and a fresh request_id. Repeat the identical request after a
lost response. A repeat returns the saved receipt after current access checks.
Reusing an ID with different data for that actor and action fails. A dry run
returns a preview only. Never use preview IDs in later writes.

Human reviewers inspect the exact proposal ID. Approval writes the reviewer
from policy into one draft decision. Rejection leaves the decision unchanged.
Changes to workspace data or evidence can invalidate pending work. Reject
stale proposals and submit replacements. The protected path cannot edit
topology, add arbitrary files, approve remediation or certify compliance.
Ordinary writes and imports refuse protected workspaces, including after policy
removal once the first mutation has recorded authority history.

Writer errors use JSON on stderr. Exit 2 means invalid input, 3 denied access,
4 stale revision, dependency or request conflict, and 5 execution failure.
Check the prior receipt after an interrupted operation. A busy stage file
blocks concurrent writes. Have the operator investigate before retrying.
The workspace authority section contains the proposal history, receipts and
mutation audit. Denied attempts and reads are not persisted. Local history
is editable by the trusted file owner.

## Review changes across revisions

Back up first. Older strict readers may reject history, allocations or origin_revision.
Run `poamslayer workspace history` to read superseded records. Each numbered entry
contains the previous values of replaced or removed implementations, assessment
drafts, remediation books and topology, as applicable. These are changes, not
full workspace backups. Whole-workspace writes can omit history to retain it
or echo it unchanged. Revisions start with this release. Keep original backups
for anything removed earlier. Direct filesystem owners can still edit YAML.

### Allocate inherited work

After loading Acme's topology, attach an explicit allocation. Validate the
provider, consumer, scope and local responsibilities before using a real record.

```sh
poamslayer set '3.9.1[a]' <<'YAML'
applicability: applicable
status: implemented
responsibility: inherited
allocations:
  - boundary_id: enclave
    boundary_revision: 1
    provider_id: people
    consumer_id: engineering
    service_id: screening
    service_revision: 1
    rationale: HR provides screening records. Engineering checks timing before grants.
YAML
poamslayer cam explain '3.9.1[a]'
poamslayer cam service-impact people screening
poamslayer boundaries explain enclave
```

The CAM lists review_inheritance for an inherited claim without a link or a
missing or changed agreement. Inspect inheritance_review for details. The
global CAM checks every allocation. Assessment reports check the selected
boundary and withhold MET until the allocation is reconciled. An explicit
link alone never grants credit.

### Resolve conflicts and retest

A failed scoped validation blocks MET and N_A even when the draft omits the
run ID. Look for conflicting_run when submitting or inspecting a proposal.
For structured boundaries the exact boundary revision and population determine
scope. Text-only workspaces use the scope string. Preserve the original evidence.
Review fresh captures and rerun the same request, validator and input roles
with the same evidence IDs. Only a current passing retest clears that failure.
Unrelated passing checks cannot clear it.

On correction, a retained finding points to its former assessment through
origin_revision, objective ID and unique observation reference. Look up the
revision in workspace history. A later failure needs its own finding and plan.
Use a new finding ID for a recurrence. Historical links never satisfy current
plan coverage.

Writer approvals still require the latest write revision. Refresh after each
approval. An independent requirement's decision can proceed without resubmission.
A competing decision on the same requirement requires new review. Evidence,
configuration or remediation changes can still invalidate multiple proposals.
Reject and recreate proposals from older writer versions if they are stale.

## Recurring findings

Use assessment and remediation `get` after each write. Let the CLI generate
the identity fields. A decision ID identifies one objective in one assessment
scope. Its revision ID reflects the decision content. An observation ID
identifies a source reference, method and run within that decision. Keep
references unique. Changes to rationale or note wording preserve the link to
the plan. A different reference, method or run can retire that link.

A continuous NOT_MET result has an occurrence ID. A failure after MET starts a
new occurrence, even if the same test reference is used. A scope change also
starts a separate decision. Each finding's link identifies the decision,
occurrence, observation and plan. Archived findings resolve against their
original assessment. Use workspace history to inspect earlier revisions.

1. After a recurrence, retain the old finding and add another with a fresh
   finding ID. Omit generated fields on the new record. Start at open or
   assigned. Never copy a closed history or repurpose an old ID.
2. Save the book. Read the new finding's link. Append events in order. Prior
   events are preserved. A historical finding cannot receive additional events.
3. After recording the new finding, collect verification evidence and run
   `artifacts capture <evidence-id>`. For a repeat closure include the
   finding's `link.occurrence_id` as `occurrence_id` and the latest capture's
   `artifact_id` in the closed event alongside reviewer, date, rationale and
   evidence_ids. Use a new evidence ID for the retest and include it in that list. Capture bytes
   already present before the new finding cannot satisfy this check.
4. Check `remediation review <assessment-id>`. A new snapshot identifies the
   file used. The reviewer still needs to establish when the test happened and
   whether the contents prove the fix. This cannot establish formal closeout.

Older drafts gain IDs on revision. Existing archives stay unchanged. Back up
first and use a separate workspace copy for rollout. Keep older clients away
from upgraded records. The protected writer still covers objective decisions
only. Remediation editing remains an owner workflow in unprotected workspaces.

## Trace evidence behind an assessment

Run `poamslayer assessments impact <id>` to list current observations, source evidence and artifact IDs, current finding IDs and objective-level review flags. The list excludes archived findings and decisions with no observations. A review flag applies to the whole objective. It does not identify which file changed.

For a manual review, capture each file with `poamslayer artifacts capture <evidence-id>`. Put the exact reviewed snapshot IDs in the observation's nonempty, unique `artifact_ids` array. Keep the human-readable reference. If a validator also informed the decision, retain its run_id. Both dependencies count.

Older text-only records still load. Filter impact rows for `linked: false` and review them individually. File names in text never establish links. A linked row means at least one snapshot is known, not that every supporting file was captured. Use `assessments get <id>`, edit a separate copy and submit the complete draft via `assessments put` after review. Back up the workspace first. Older clients may reject the new field.

A changed file or newer capture returns `recheck_evidence` until reviewed and updated, unless another review blocker takes precedence. Missing or corrupt files can stop the command. Run `poamslayer check` before relying on a report. Rechecking never closes a finding automatically.
