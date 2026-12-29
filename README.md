# POAMSlayer CLI

**POAMSlayer is a local-first CMMC assessment and implementation engine designed for humans and AI agents.**

<p align="center">
  <img src="docs/evidence-dragon.png" width="560" alt="A knight with a clipboard asks a nervous dragon made of paperwork, “Cool. Can you show me the evidence?”">
</p>

POAMSlayer connects regulatory requirements and assessment objectives to the
technology, people, processes, and evidence in an organization.

Describe the environment, and POAMSlayer helps you answer seven questions.

- **What’s in scope, and why?** Trace where controlled unclassified information (CUI) travels and which systems protect it.
- **What does the technology cover?** See which products can enforce a requirement, which support it, and where gaps remain.
- **What should I ask next?** Get questions by stakeholder and examples of evidence that could substantiate each answer.
- **What work remains?** Identify what needs to be implemented, configured, documented, or remediated.
- **Who’s responsible?** Separate the customer’s work from responsibilities shared with or inherited from a provider.
- **How ready are we for assessment?** Review evidence gaps, estimated SPRS scores, and POA&M eligibility.
- **What needs to be reassessed?** Compare versions of the environment to find affected objectives and plan retests.

AI agents can query the same offline knowledge base practitioners use, including
cited regulatory definitions, assessment objectives, and real-world scenarios.
They can inspect command schemas, preview changes, and show you exactly what
they propose to record.

POAMSlayer captures how a CMMC practitioner works through an environment,
documents decisions, and revisits them as things change. The system security
plan (SSP), evidence matrix, plan of action and milestones (POA&M), and other
deliverables all come from those same records.

[Try the sample](#try-the-sample) · [Assessment workflows](docs/assessment-workflows.md) · [Exports](#exports) · [Command reference](#command-reference) · [Agent guide](skills/poamslayer-cli/SKILL.md)

## “Everyone signs in through Entra. What else do you need?”

At [Acme Precision](examples/acme-precision/meeting-1.md), engineering signs in
to the ERP through Microsoft Entra ID. The ERP itself decides who gets the
Planner and Operator roles. A directory export alone leaves a question open.
**Who can still use those roles after a job change?**

Here’s how that split looks on the ERP asset in `environment.yaml`.

```yaml
auth_via: idp
app_rbac: local
```

POAMSlayer keeps local permissions visible as an exception when it maps
objectives to assets. Run `poamslayer check --objective '3.1.2[b]'` to inspect
gaps in the enforcement record. Compare the approved role matrix with a live
ERP role export and a termination test. Link the evidence using `objectives edit`.
Compare two Git commits with `workspace diff` to see which objectives, evidence,
and SSP sections to revisit.

## CMMC coverage

The offline reference includes **110 NIST SP 800-171 Rev. 2 controls and 320
assessment objectives**, plus 58 practitioner scenarios and 34 cited terms. For a Level 1 review,
use `objectives list --level 1` and `check --level 1` to focus on 17 requirements
and 59 objectives without generating a Level 2 score.

The CLI runs offline after installation. It reads local records and checks
evidence references. You collect the evidence, inspect live configurations,
and decide what the evidence proves. Scores and readiness reports are estimates.

## Try the sample

Build from source with Node.js 22.12 or later, npm, and Git on your PATH.
`npm link` makes the local build available as `poamslayer`.

```bash
git clone https://github.com/poamslayer/poamslayer-cli.git
cd poamslayer-cli
npm ci
npm run build
npm link
poamslayer --version
cd ..
```

Create a fictional machine shop in a new directory. Preview the files first,
then inspect the ERP exception and the objectives tied to that application.

```bash
poamslayer init "Acme Precision" --sample --dry-run
poamslayer init "Acme Precision" --sample
cd acme-precision
poamslayer check --objective '3.1.2[b]' --pretty
poamslayer objectives list --asset erp-app --pretty
poamslayer check --group-by stakeholder --pretty
```

Suppose IT confirms the policy requires a session lock after 15 minutes.
Record that organization-defined parameter (ODP) on the policy objective.
You still need to verify that the endpoints enforce it.

```bash
poamslayer objectives get '3.1.10[a]' --guidance --pretty
poamslayer objectives edit '3.1.10[a]' --odp '15 minutes' --dry-run
poamslayer objectives edit '3.1.10[a]' --odp '15 minutes'
poamslayer render ssp --format docx --dry-run
poamslayer render ssp --format docx
```

Open the draft in `exports/`. For a fuller walkthrough, compare
[the first interview](examples/acme-precision/meeting-1.md),
[the follow-up](examples/acme-precision/meeting-2.md), and
[Acme’s environment](examples/acme-precision/environment.yaml).

## Start a customer assessment

Omit `--sample` for an empty inventory. The default stack is `m365-gcch`.
Inspect the preset first and choose products that match the customer.

```bash
poamslayer scope guide --pretty
poamslayer stack inspect --preset m365-gcch --gaps
poamslayer init "Example Customer" --stack m365-gcch --dry-run
```

Review the preview, then repeat the last command without `--dry-run`.
Follow these steps in the new workspace.

1. **Map the boundary** in `environment.yaml`. Record assets, dependencies,
   CUI flows, and providers. Use `poamslayer schema environment` for valid fields.
2. **Run `poamslayer sync --dry-run` and then `poamslayer sync`** after each
   boundary edit. This updates objective targets and exceptions in `controls/`
   while preserving authored answers. Review both `target_assets` and `exceptions`.
3. **Review the gaps** with `poamslayer check --group-by stakeholder`.
   Record answers and link evidence in the relevant objectives. Run
   `poamslayer check --strict-evidence` before handing off a draft.
4. **Commit reviewed changes** with Git. After two commits, run
   `poamslayer workspace diff HEAD~1 HEAD` to plan the next review.

New workspaces have one YAML file per control and 14 evidence directories.
The generated `.gitignore` excludes raw evidence and exports. Existing ignore
files are preserved. Review staged files before committing, since the YAML
itself can contain sensitive details.

See the [assessment workflow guide](docs/assessment-workflows.md) for contract
records, evidence freshness, provider validation, scoring, and POA&M closeout.

## Verify a single objective

Run `poamslayer check --scope-only --gate` after syncing the inventory.
Then run `poamslayer next` from the workspace. It returns a boundary issue or
the next objective, guidance, an artifact to inspect and a check command.
For example, run `poamslayer check --objective '3.1.2[a]' --gate` to verify
the role matrix before testing live enforcement in 3.1.2[b].

A red gate exits with code 1. Address each blocker and repeat the same check.
A green gate confirms the recorded state and file checks. Review evidence
contents yourself. Use `--control 3.1.2`, `--family AC` or `--asset erp-app`
for a wider review. Scoped checks return a null SPRS estimate.

Run `poamslayer schema environment --metadata` for category and dependency tables.
The default command returns a Draft 2020-12 schema. Run `check` to validate
references across records and resolve paths against the workspace.

## Exports

Use `poamslayer render <target>`. The first format listed is the default.
Use `--format` to choose another or `--out` to set the destination.

| Target | Deliverable | Formats |
| --- | --- | --- |
| `ssp` | System security plan with asset categorization | `md`, HTML, DOCX, PDF |
| `flows` | CUI data flow diagram source | Mermaid (`mmd`) |
| `matrix` | Applicability matrix with one row per objective | HTML, CSV |
| `evidence-matrix` | Evidence paths and review statuses | HTML, DOCX, PDF, CSV |
| `build-plan` | Implementation work to schedule | `md`, HTML, CSV |
| `poam` | Plan of action and milestones | `md`, HTML, DOCX, PDF, CSV |
| `scorecard` | Score and deductions | `md`, HTML, DOCX, PDF |
| `readiness` | Assessment readiness report | `md`, HTML, DOCX, PDF |

## Command reference

Search the local catalog with `poamslayer cli search "guidance"`. Use
`--help` for flags and `poamslayer schema objectives edit` for machine-readable
input, output, and stdin schemas. Workspace commands find the nearest parent
with `environment.yaml` and `controls/`. Use `--dir` to select one explicitly.

Results are JSON on stdout. Add `--pretty` for readability. Diagnostics go to
stderr. **A successful `check` can still report gaps and warnings.**
Read the result before treating a review as complete.

| Command | Use it to |
| --- | --- |
| `cli search "<query>"` | Find operations and examples in the local command catalog. |
| `schema <resource> <action>` | Inspect an operation’s inputs, output and write behavior. |
| `definitions list` | List the bundled terms with their slugs and brief meanings. |
| `definitions search "<query>"` | Search names, aliases, quoted text and guidance offline. |
| `definitions get <slug>` | Read the source, review date, interpretation, common mistake, questions and linked objective IDs. |
| `scenarios list [--family MP] [--objective <id>]`, `scenarios search "<query>"`, `scenarios get <slug>` | Explore 58 offline scenarios, supporting proof and traps. |
| `contracts list`, `contracts validate`, `contracts add <id> --stdin`, `contracts edit <id> --stdin` | Manage intake decisions. |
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
| `render <target> [--format <format>] [--out <path>]` | Generate any of the eight deliverables above. |

### Plan discovery before creating a workspace

```bash
poamslayer stack inspect --preset m365-gcch --gaps
poamslayer objectives list --poam-eligible false --sprs-points 5
poamslayer objectives list --guidance
poamslayer objectives search "access" --category app_rbac
poamslayer scenarios list --family MP
poamslayer scenarios list --objective '3.5.3[a]'
```

- `--gaps` shows technology objectives without an E match in `uncovered_technology_details`, along with IDs, counts, and `required_odps` for objectives matched by any selected product (independently of technology gaps and `--role`).
- Objective list and search filters combine. `--category` matches any role in that category. `--poam-eligible` matches explicit booleans only. The unfiltered list preserves conditional eligibility text and null SPRS weights.
- Scenario filters accept family codes or numbers and control or objective IDs. Combined filters must match the same linked objective.

For example, run `poamslayer objectives get '3.1.12[a]'` to see why office
attendance alone cannot settle remote access applicability. Run
`poamslayer definitions get remote-access` for the cited source. The
`official_definition.kind` field distinguishes glossary definitions, excerpts,
requirements and discussion text. The brief, questions, practical guidance and
common traps are editorial aids. They never set a workspace status.

### Update several objectives at once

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
