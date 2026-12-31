# POAMSlayer architecture

The CLI reads an offline catalog and one customer workspace. The catalog maps
objectives to capabilities. The workspace records decisions and their supporting
evidence. A lookup never changes a customer's implementation.

## Catalog

| Data file | Contents |
| --- | --- |
| [cmmc-l2.json](data/cmmc-l2.json) | Requirements and assessment objectives |
| [definitions.json](data/definitions.json) | Glossary entries with source citations and optional references |
| [stack-profiles.json](data/stack-profiles.json) | Product names and component categories |

A requirement carries the family, title, description, scoring weight and
POA&M eligibility. Optional `guidance` entries contain cited, informative text
for lookup and search only. Each objective references one requirement. The Control
Allocation Matrix is a projection of each objective's identifier, PPTDF
classifications and component categories. Product profiles and workspace
components use that same category vocabulary.

For example, a profile and objective can both contain `idp_directory`.
That produces a lookup match. An implementation must explicitly list the ID
of a workspace component for the association to appear in the customer record.
The CLI doesn't infer applicability, responsibility, status or assessment results.

## Workspace

[workspace.yaml](examples/acme-precision/workspace.yaml) is the root record.
It contains a schema version, customer name, optional boundary and assessment
type, and four collections.

| Collection | Key | References |
| --- | --- | --- |
| `components` | `component_id` | Shared capability vocabulary |
| `implementations` | `objective_id` | Catalog objective, component IDs and nested evidence links |
| `evidence` | `evidence_id` | Optional file within the workspace |
| `poams` | `requirement_id` | Catalog requirement, optional objectives and closure evidence IDs |

Applicability determines which implementation fields are valid. Evidence
reviews belong to the link between an implementation and an evidence item.
One device register can be verified for device identification and only partial
for access enforcement. A missing link describes an outstanding need without
creating a placeholder file. A closed plan must reference evidence with a file.

## Validation and persistence

The runtime schemas define record shapes and allowed values. The `schema`
command makes those shapes available to tools as JSON Schema. Workspace
validation also checks relationships that span records, including ID uniqueness,
reference resolution and objective membership in the selected requirement.
File checks resolve attachment paths relative to the workspace and reject
references outside it.

Each write validates the proposed workspace before publishing it. Dry runs
validate without publishing. Full-record writes replace records by key, while
`set` merges an objective patch and replaces supplied arrays. Changing
applicability starts a fresh branch. The CLI serializes the resulting data as
YAML, so formatting and comments are not durable application data.

See the [command guide](docs/cli-guide.md) for examples and the
[migration guide](docs/migration.md) for the previous file layout.

## Design direction

The [headless GRC proposal](docs/headless-grc.md) describes future work.
The current `cam` commands derive rows directly from the catalog and workspace.
See the [CLI guide](docs/cli-guide.md#workspace-control-allocation-matrix).

## Pilot capability library

`data/capabilities.json` owns the current revision of each capability and its
suggested links to the bundled Level 2 objectives. Keep the ID stable and bump
the integer version when the outcome or mappings change. This catalog does
not retain historical revisions. It cannot yet pin an assessment snapshot.

`src/capabilities.ts` defines element types and validates the library against
the objective catalog at build and load time. Element types describe possible
participants. Existing component category tags continue to drive CAM matches.
The CLI adds suggestions only to the explanation. No capability records or
element types are copied into customer workspaces.

## Operational scope

The optional workspace topology owns stacks and versioned assessment
boundaries. Each boundary contains its own direct inheritance agreements.
The stack records a single operational owner and offers services tied to
capability definitions. The customer name identifies the owning organization.
Validation resolves capability versions, service revisions, workspace components
and owner names. Each boundary has an independent acyclic dependency graph.

The writer checks both current and archived topology revisions. A superseded
record goes into a numbered history entry. An inherited objective allocation
pins its agreement and service revision. Owner statements remain declarations. See the [example](docs/cli-guide.md#stack-ownership-and-assessment-boundaries).

## Local assurance

The optional `assurance` field holds current requirements, append-only artifact
metadata and run history. Each run embeds its question, objective, input roles,
scope, validator version, evaluation time and snapshot IDs. Snapshot bytes
live outside YAML. The CLI verifies their SHA-256 digest when reading them.
The writer lock serializes capture and evaluation with workspace writes.
A direct filesystem writer can still change the files and metadata together.

`screening-order` compares the independent roster with grant events before
reporting full coverage. Multiple grants for one subject remain independent.
Collection, validation, evidence reviews and assessment decisions remain
separate. There is no automatic conversion of old review links into snapshots.

## Readiness estimates

The optional workspace `assessments` array stores mutable drafts. The
`cmmc-l2-v1` module owns objective aggregation, scoring and conditional plan
screening for Level 2. The CLI resolves cited Phase 4 runs against current
inputs before calculation. A disputed observation removes its objective
from the effective decisions used for both aggregation and scoring.
No stored status or evidence review changes when a report runs.

The engine takes the supplied scope, reviewer identity and implementation
facts as assertions. This phase has no formal finalization, authenticated
signatures or frozen assessment cycles. The application uses the installed
catalog and current workspace. See the [rule guide](docs/cli-guide.md#level-2-assessment-readiness).

## Remediation

Each optional remediation draft belongs to one Level 2 assessment. Findings
reference failed observations. Proposed requirement entries reuse the plans
on those findings. The review calls the same evidence-aware report as
assessments report. Coverage and deadlines remain separate from scoring.
History validates the submitted sequence within a mutable draft. Trusted
workspace writers can replace it. Protected approvals remain future work.

## Population review

A validation request can pin a reviewed set of artifact IDs to one boundary
revision and its population. Runs retain this review in their request snapshot.
Evaluation checks current inputs. Assessment reporting compares each run to
the chosen boundary, and checks manual decisions separately. An inheritance
agreement describes duties only. Unscoped historical runs remain readable.
A trusted writer still controls review assertions and raw files.

## Protected writer pilot

One private workspace, one structured boundary and one target assessment form
the authorization scope. The operator fixes the invocation and provisions
credentials outside the request. Each writer command reloads policy and state
under the workspace staging lock. The audit length is the write revision.
A proposal ID selects an immutable decision payload. Its dependency digest
includes the current requirement’s decisions and prior approvals, workspace
configuration, assurance data, remediation and source file contents. Other
requirements’ decisions and archived snapshots are excluded.
Approvals recheck linked runs and grants. A single rename publishes ledger,
receipt and domain changes. Capture can leave an unreferenced content-addressed
snapshot after a failed publication. Owner-controlled storage and source-file
stability are deployment assumptions. The process does not authenticate a
person beyond possession of a credential assigned by the operator.

## Finding identity

Decision identity is scoped to assessment, method version, population scope,
boundary revision and objective. Content revisions are separate. Source identity
includes method, reference and run. The occurrence key includes the ledger
sequence when a new failure begins. Findings retain that original link and a
per-finding plan ID. Only active links count toward coverage. Legacy records
receive deterministic IDs on revision. The snapshot count on creation supplies
the lower bound for repeat closure evidence. File owners remain trusted.
