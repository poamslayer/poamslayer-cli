# POAMSlayer CLI

POAMSlayer is a local CLI for people and AI agents working with CMMC assessment
data. Search 110 requirements and 320 assessment objectives offline. Record
implementation decisions, component IDs, evidence reviews and POA&Ms in one
`workspace.yaml`.

**Upgrading from the multi-file format?** Read the [migration guide](docs/migration.md)
before editing an existing workspace. This release changes both the file format
and the command interface.

## Install v0.4.0

Use Node.js 22.12+ and a backup copy of your workspace. The package runs locally and does not include a hosted writer. Install in a project directory.

```bash
npm install --ignore-scripts poamslayer@0.4.0
./node_modules/.bin/poamslayer --version
node node_modules/poamslayer/examples/acme-precision/writer-demo.mjs
```

Read [how recurring findings work](docs/cli-guide.md#recurring-findings)
before importing older drafts. The protected writer requires host isolation.
Readiness estimates do not issue compliance decisions.

Read [how to trace evidence](docs/cli-guide.md#trace-evidence-behind-an-assessment) before reusing earlier observations. See [offline integrations](docs/cli-guide.md#offline-integrations) to import Maester, Prowler AWS or results-v1 reports and trace individual findings across files. Back up before writing. Earlier clients may reject integration history.

### Install from source

```bash
git clone https://github.com/poamslayer/poamslayer-cli.git
cd poamslayer-cli
npm ci
npm run build
npm link
```

[Review changed services, conflicting evidence and retests](docs/cli-guide.md#review-changes-across-revisions) with `cam explain` and `workspace history`.

## Try the protected writer

Run `node examples/acme-precision/writer-demo.mjs` after building. See the
[offline pilot](docs/cli-guide.md#protected-writer-pilot) for permissions,
review and required host isolation.

## Preview Level 2 readiness

```bash
poamslayer --dir examples/acme-precision assessments preview < examples/acme-precision/assessment.yaml
```

The [draft workflow](docs/cli-guide.md#level-2-assessment-readiness) explains
proposed findings and withholds a total while evidence or decisions are pending.

## Track remediation

[Trace a failed sign-in test](docs/cli-guide.md#remediation-and-proposed-poam-entries) to a risk owner, milestones and a proposed POA&M review.

[Scope evidence to a boundary](docs/cli-guide.md#evidence-coverage-across-boundaries) before reusing shared records in another assessment.

## Validate evidence

The [screening example](docs/cli-guide.md#try-a-screening-check) compares
a roster, authorization events and screening records. It preserves evidence
snapshots and shows how missing records and late screenings differ.

## Model shared responsibilities

The [stack and boundary example](docs/cli-guide.md#stack-ownership-and-assessment-boundaries)
shows how engineering relies on HR screening while retaining access approval.
The optional topology uses existing workspace component IDs.

## Explore the pilot capability library

```bash
poamslayer capabilities list --objective '3.1.1[f]'
poamslayer capabilities get personnel-screening
poamslayer element-types list
```

The pilot covers five reusable outcomes. Its mappings are suggestions.
Use [the CLI guide](docs/cli-guide.md#capability-library) to interpret them.

## Try the synthetic workspace

Run these commands from the repository root.

```bash
poamslayer objectives get '3.1.1[f]' --pretty
poamslayer --dir examples/acme-precision get '3.1.1[f]' --pretty
poamslayer --dir examples/acme-precision cam explain '3.1.1[f]' --pretty
poamslayer --dir examples/acme-precision check
```

The first command returns the shared objective and its component categories.
The second returns Acme's plan and evidence links. The [device register](examples/acme-precision/evidence/devices.csv)
shows which devices are approved. A separate sign-in test is still missing.

## Start a workspace

```bash
poamslayer init "Example Engineering" --dir ./example-engineering
cd example-engineering
poamslayer workspace get --pretty
poamslayer cli search evidence
```

The CLI stores explicit decisions. A category match doesn't establish applicability,
verify evidence or determine a score.

[Command guide](docs/cli-guide.md) · [Agent skill](skills/poamslayer-cli/SKILL.md) · [Example workspace](examples/acme-precision/workspace.yaml)
