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
npx poamslayer search "session lock" --limit 3
npx poamslayer init "Acme Precision Machining" --stack m365-gcch --dry-run
npx poamslayer init "Acme Precision Machining" --stack m365-gcch
cd acme-precision-machining
```

Review the sample assets in `environment.yaml` and enter the customer's actual
boundary and dependencies. Retrieve an objective and record the confirmed
parameter. This example uses a 15-minute timeout from the client's own policy.

```bash
npx poamslayer get '3.1.10[a]' --guidance
npx poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2' --dry-run
npx poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2'
npx poamslayer check --group-by stakeholder
```

Use the agenda for follow-up discovery. When you've recorded the answers and
linked the evidence, run `npx poamslayer check --strict-evidence` and review the
returned gaps, warnings, and score. Preview and generate the SSP with
`npx poamslayer render ssp --format docx --dry-run`, then rerun without
`--dry-run`. Exports go in `exports/` by default.

To try the source checkout, run `npm ci` and `npm test`, then replace
`npx poamslayer` with `node /path/to/poamslayer/dist/cli.js` in the examples.

## Commands

| Command | Use it to |
| --- | --- |
| `search "<query>" [--limit N]` | Rank relevant objectives and guidance. |
| `get <id> [--guidance]` | Retrieve a control or an objective, including its exact assessment text. |
| `stack [products...] [--preset m365-gcch] [--role E\|S\|T\|I]` | Explore product coverage by role, technology gaps, and required ODPs. |
| `schema [type]` | List schemas or print one, such as `environment` or `objective-set`. |
| `init <client> [--stack <preset-or-products>] [--dir <path>]` | Scaffold a graph, 110 control YAML files, and 14 evidence folders. |
| `set <objective-id> [--stdin]` | Patch an objective from flags or a JSON object on stdin. |
| `check [--group-by stakeholder] [--strict-evidence]` | Review gaps, evidence paths, common pitfalls, the workspace SPRS estimate, and POA&M eligibility. |
| `render <target> [--format <format>] [--out <path>]` | Export the SSP, evidence matrix, applicability matrix, or build plan. |

Use `--help` on a command to see its options. Results are compact JSON on
stdout, with `--pretty` for indentation. Diagnostics go to stderr and failures
exit nonzero. An audit can exit zero with open gaps. `init`, `set`, and
`render` support `--dry-run`.

Render targets and formats are `ssp` (MD, HTML, DOCX, PDF),
`evidence-matrix` (HTML, DOCX, PDF), `matrix` (HTML), and `build-plan` (MD, HTML).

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
    categories: [idp_directory, mfa, pam_admin]
assets:
  - id: erp-app
    type: cui_application
    name: JobBOSS2 Cloud ERP
    auth_via: idp
    app_rbac: local
  - id: cad-server
    type: server
    name: On-premises SolidWorks PDM CAD server
    auth_via: standalone
    managed_by: manual
```

See the [Acme discovery example](examples/acme-precision/) for the full graph
and two synthetic meetings. A stack match helps identify possible mechanisms.
Use the actual configuration and evidence to substantiate implementation.

## Use with an agent

Copy [`skills/poamslayer-cli/SKILL.md`](skills/poamslayer-cli/SKILL.md) into your
agent's skills directory, or point the agent at that file. Provide the discovery
transcript and the customer workspace path through your approved workflow.
The skill walks the agent through retrieving objective text, previewing
updates, building a stakeholder agenda, and rendering deliverables after
follow-up.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data and resolver design and
[CONTRIBUTING.md](CONTRIBUTING.md) for adding vendor profiles. The checked-in
data bundle is sufficient to build and test the CLI.

[MIT License](LICENSE)
