# poamslayer

`poamslayer` helps consultants and IT teams turn CMMC Level 2 discovery notes
into a system security plan (SSP), an evidence matrix, and a list of work to
finish. It ships the 110 NIST SP 800-171 Rev. 2 controls and 320 assessment
objectives, keeps each customer's control records in YAML, and checks for
missing organization-defined parameters (ODPs), unaddressed asset exceptions,
and broken evidence links.

The CLI runs locally after installation. It uses the facts, statuses, and
evidence paths you record. Collect and review your own evidence and confirm
applicability and responsibility against the customer's actual boundary.

## Quickstart

Use Node.js 22.12 or later. The npm quickstart applies once the package is published.

```bash
npx poamslayer cli search "guidance"
npx poamslayer schema objectives get
npx poamslayer scope guide --pretty
npx poamslayer schema environment
npx poamslayer objectives search "session lock" --limit 3
npx poamslayer init "Acme Precision Machining" --stack m365-gcch --dry-run
npx poamslayer init "Acme Precision Machining" --stack m365-gcch
cd acme-precision-machining
```

`init` uses Git on your `PATH` to make a local repository when it creates the
workspace directory, and scaffolds `AGENTS.md` and `CLAUDE.md` (`@AGENTS.md`)
wired up for POAMSlayer. Use `init --dir <path> --git` to scaffold into an
existing directory and initialize Git there. If the directory is already a Git
repo, `init` reuses it. The generated `.gitignore` excludes raw evidence and
`exports/`, while keeping `AGENTS.md`, `CLAUDE.md`, `environment.yaml`,
`controls/`, and the evidence directory placeholders available to track.
Existing `.gitignore`, `AGENTS.md`, and `CLAUDE.md` files are preserved. Stage
and commit the workspace with Git when you're ready.

Run `sync`, `objectives edit`, `check`, or `render` from anywhere inside a workspace. The
CLI looks for the nearest parent directory containing both `environment.yaml`
and `controls/`. Pass `--dir <path>` to select a workspace explicitly.

The default `init` creates an empty asset inventory. Use `init --sample` for a
worked machine-shop example. During Meeting 1, record the customer's actual
boundary, asset categories, and dependencies in `environment.yaml`. Then preview
and apply `sync` before updating objectives. This example uses a 15-minute
timeout from the client's own policy.

```bash
npx poamslayer sync --dry-run
npx poamslayer sync
npx poamslayer objectives get '3.1.10[a]' --guidance
npx poamslayer objectives edit '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2' --dry-run
npx poamslayer objectives edit '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2'
npx poamslayer check --group-by stakeholder
```

Use the agenda for follow-up discovery. When you've recorded the answers and
linked the evidence, run `npx poamslayer check --strict-evidence` and review the
returned gaps, warnings, and score. Preview and generate the SSP with
`npx poamslayer render ssp --format docx --dry-run`, then rerun without
`--dry-run`. Exports go in `exports/` by default.

To try the source checkout, run `npm ci` and `npm test`, then replace
`npx poamslayer` with `node /path/to/poamslayer/dist/cli.js` in the examples.

## Assessment workflows

See the [workflow guide](docs/assessment-workflows.md) for contract intake,
graph findings, evidence pairing, provider checks, POA&Ms and example records.
Use `objectives list --level 1` and `check --level 1` to review the 17 requirements
and 59 objectives without generating a Level 2 score. Filter objective lists
and searches by family, stakeholder, workspace asset, PPTDF type, or ODP requirement.

## Commands

This release replaces the flat lookup and edit commands with resource paths.
Use `cli search` offline to find a command by name, flag, or example.
`schema objectives edit` describes positional arguments and flags as a JSON
object with kebab-case keys (omit the leading dashes). It also provides
separate schemas for single and batch stdin payloads and the JSON result.
Use `schema init` for a single-word operation.

| Command | Use it to |
| --- | --- |
| `cli search "<query>"` | Find operations and examples in the local command catalog. |
| `schema <resource> <action>` | Inspect an operation’s inputs, output and write behavior. |
| `definitions list` | List the bundled terms with their slugs and brief meanings. |
| `definitions search "<query>"` | Search names, aliases, quoted text and guidance offline. |
| `definitions get <slug>` | Read the source, review date, interpretation, common mistake, questions and linked objective IDs. |
| `scenarios list [--family MP] [--objective <id>]`, `scenarios search "<query>"`, `scenarios get <slug>` | Explore 58 offline scenarios, supporting proof and traps. |
| `contracts list`, `contracts validate`, `contracts add <id> --stdin`, `contracts edit <id> --stdin` | Manage intake decisions. |
| `findings list`, `findings resolve <id> --stdin` | Review advisory questions with evidence. |
| `workspace diff <from> [to]` | Compare committed workspace revisions. |
| `objectives list [--level 1] [--asset <id>] [--family AC] [--stakeholder IT] [--pptdf Process] [--odp] [--guidance]` | Select a sample. |
| `objectives search "<query>" [--limit N]` | Rank relevant objectives and guidance. |
| `objectives get <id> [--guidance]` | Retrieve a control or an objective, including its exact assessment text. |
| `stack inspect [products...] [--preset m365-gcch] [--gaps] [--role E\|S\|T\|I]` | Explore product coverage by role, technology gaps, and required ODPs. |
| `scope guide` | Review Level 2 asset categories, documentation, and discovery questions. |
| `schema [type]` | List schemas or print one, such as `environment`, `objective-set`, or `objective-set-batch`. |
| `init <client> [--stack <preset-or-products>] [--dir <path>] [--git] [--sample]` | Scaffold a graph, `AGENTS.md`/`CLAUDE.md`, 110 control YAML files, and 14 evidence folders. |
| `sync [--dir <path>] [--dry-run]` | Reconcile targets, exceptions, and generated mechanisms and responsibilities with the current graph. |
| `objectives edit <objective-id> [--stdin]` | Patch an objective from flags or a JSON object on stdin. |
| `objectives edit --batch --stdin [--dir <path>] [--dry-run]` | Validate a batch and apply it with one write per affected control file. |
| `check [--group-by stakeholder] [--strict-evidence]` | Review gaps, evidence paths, common pitfalls, the workspace SPRS estimate, and POA&M eligibility. |
| `render <target> [--format <format>] [--out <path>]` | Export the SSP, evidence matrix, applicability matrix, or build plan. |

### Plan discovery before creating a workspace

```bash
poamslayer stack inspect --preset m365-gcch --gaps
poamslayer objectives list --poam-eligible false --sprs-points 5
poamslayer objectives list --cadence quarterly --paired-evidence --guidance
poamslayer objectives search "access" --category app_rbac
poamslayer scenarios list --family MP
poamslayer scenarios list --objective '3.5.3[a]'
```

- `--gaps` shows technology objectives without an E match in `uncovered_technology_details`, along with IDs, counts, and `required_odps` for objectives matched by any selected product (independently of technology gaps and `--role`).
- Objective list and search filters combine. `--category` matches any role in that category. `--poam-eligible` matches explicit booleans only. The unfiltered list preserves conditional eligibility text and null SPRS weights.
- `--cadence` uses the control default. For paired evidence, collect a distinct record from each group for the same scope. List with `--guidance` to read `overEngineering` and other advice once per control ID.
- Scenario filters accept family codes or numbers and control or objective IDs. Combined filters must match the same linked objective.

For example, run `poamslayer objectives get '3.1.12[a]'` to see why office
attendance alone cannot settle remote access applicability. Run
`poamslayer definitions get remote-access` for the cited source. The
`official_definition.kind` field distinguishes glossary definitions, excerpts,
requirements and discussion text. The brief, questions, practical guidance and
common traps are editorial aids. They never set a workspace status.

Use `--help` on a command to see its options. Results are compact JSON on
stdout, with `--pretty` for indentation. Diagnostics go to stderr and failures
exit nonzero. An audit can exit zero with open gaps. `init`, `objectives edit`, `sync`, and
`render` support `--dry-run`.

| Render target | Formats (first is default) |
| --- | --- |
| `ssp`, `scorecard`, `readiness` | `md`, `html`, `docx`, `pdf` |
| `poam` | `md`, `html`, `docx`, `pdf`, `csv` |
| `evidence-matrix` | `html`, `docx`, `pdf`, `csv` |
| `matrix` | `html`, `csv` |
| `build-plan` | `md`, `html`, `csv` |
| `flows` | `mmd` (Mermaid) |

Use `poamslayer render matrix --format csv` for one row per objective.
CSV exports use UTF-8 with a header row. In the evidence matrix, paths and
statuses appear in matching order on separate lines within their cells.

For several objectives, pipe a JSON array or an object with an `updates` array
to `objectives edit --batch --stdin`. Each update includes `objective_id` and the fields to
patch. The dry run includes each affected objective's before and after values.

```bash
poamslayer objectives edit --batch --stdin --dry-run <<'JSON'
[
  {"objective_id": "3.1.10[a]", "odp_value": "15 minutes", "owner": "IT"},
  {"objective_id": "3.1.10[b]", "mechanism": "Intune Device Lock Profile"}
]
JSON
```

## Control-plane graph

In `environment.yaml`, dependency keys point to named control planes or to
explicit exceptions. This excerpt models centralized sign-in for the ERP with
local ERP roles, and a CAD server with local accounts and manual configuration.

```yaml
schema_version: 1
customer:
  name: Acme Precision Machining
  boundary: Engineering CUI enclave
control_planes:
  idp:
    product: Microsoft Entra ID
    scope_category: spa
    categories: [idp_directory, mfa, pam_admin]
assets:
  - id: erp-app
    scope_category: cui
    type: cui_application
    name: JobBOSS2 Cloud ERP
    auth_via: idp
    app_rbac: local
  - id: cad-server
    scope_category: cui
    type: server
    name: On-premises SolidWorks PDM CAD server
    auth_via: standalone
    managed_by: manual
  - id: cnc-machines
    scope_category: specialized
    type: cnc
    specialized_type: ot
    risk_policy: OT Network Segmentation & Shop Floor Security Procedure
  - id: guest-wifi
    scope_category: out_of_scope
    type: wireless_network
    separation: Dedicated guest VLAN with no routing to the CUI network
```

Use explicit `scope_category` values for new assets. Legacy assets default to
`cui`, control planes default to `spa`, and `init` marks Microsoft 365 GCC High
and Google Workspace as `cui`. The Google Workspace profile assumes Enterprise
Plus with Assured Controls Plus. Endpoint management, EDR, and SIEM are separate
products. Record the applicable contractor risk policy for
`crma` and `specialized` assets, and the boundary separation for `out_of_scope`
assets. Every SSP format includes the asset categorization table. After graph
edits, run `sync` to clear stale references while preserving authored objective
fields and applicable exception documentation.

See the [Acme discovery example](examples/acme-precision/) for the full graph
and two synthetic meetings. A stack match helps identify possible mechanisms.
Use the actual configuration and evidence to substantiate implementation.

## Use with an agent

The canonical guide is [`skills/poamslayer-cli/SKILL.md`](skills/poamslayer-cli/SKILL.md).
After `npm ci` and `npm run build`, run `npm link` from the checkout and verify
`poamslayer --version`. Point your agent at the guide or copy its directory into
the agent's skills directory. On upgrade, rebuild and refresh any copied guide
from the same revision. CI executes the examples against the built CLI.

Provide the discovery transcript and the customer workspace path through your
approved workflow.
The skill walks the agent through retrieving objective text, previewing
updates, building a stakeholder agenda, and rendering deliverables after
follow-up.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data and resolver design and
[CONTRIBUTING.md](CONTRIBUTING.md) for adding vendor profiles. The checked-in
data bundle is sufficient to build and test the CLI.

[MIT License](LICENSE)
