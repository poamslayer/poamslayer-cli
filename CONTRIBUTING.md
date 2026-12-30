# Contributing

Use Node.js 22.12 or later and synthetic workspaces. Keep customer data and
private evidence out of commits. Install dependencies and run the baseline
checks from a clean checkout.

```bash
npm ci
npm run build:data
npm test
npm pack --dry-run
```

## Updating the catalog

`npm run build:data` validates the checked-in JSON offline. To rebuild the
requirement and objective catalog from source, pass the directory containing
`cam-320.json` and the directory of requirement Markdown files.

```bash
npm run build:data -- /path/to/cmmc-cam /path/to/src/content/requirements
```

The import preserves reviewed guidance from the checked-in catalog by requirement ID.
Maintain it there using the [DoD Level 2 Assessment Guide](https://dodcio.defense.gov/Portals/0/Documents/CMMC/AssessmentGuideL2v2.pdf)
version 2.13, including its reproduction of the NIST Rev. 2 discussion. Keep each
example separate and cite the edition and section for every passage.

Inspect the diff for changed wording, parent IDs, classifications and category
links. The importer takes the category keys from the upstream role mapping.
The generated catalog contains 110 requirements and 320 objectives. If a
mapping changes, document the rationale and update regression tests.

For glossary updates, edit `data/definitions.json`. Keep a stable slug, cite
the exact edition and section, and record the review date. Choose the source
kind that describes the quoted passage. Keep interpretation outside source text.

For a product profile, add a specific offering to `data/stack-profiles.json`
with existing category names. Include vendor references and edition or
configuration limitations in the pull request. Inspect the resulting matches.

```bash
npm run build
node dist/cli.js stack inspect 'Microsoft Entra ID'
node dist/cli.js definitions get remote-access
node dist/cli.js objectives get '3.1.1[f]'
```

## Changing the CLI

Keep the runtime schemas, emitted JSON Schema, command help, tests and
[agent skill](skills/poamslayer-cli/SKILL.md) aligned. Test a valid example,
invalid input and write safety. Document any breaking change in the
[migration guide](docs/migration.md). Run the baseline checks again before
opening the pull request.
