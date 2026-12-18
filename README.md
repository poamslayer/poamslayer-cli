# poamslayer

An agent-friendly CMMC Level 2 CLI for Node.js 22.12+. The lookup commands run offline against the bundled assessment data.

Run `npm ci`, then `npm test` to compile and test. Try `node dist/cli.js --help` or `npx --offline --package=. poamslayer --version`. Once published, use `npx poamslayer --help`.

Command results use compact JSON on stdout. Use `--pretty` for indentation and `--dry-run` to preview writes. Diagnostics go to stderr. Failures return a nonzero exit code.

## Lookups

- `poamslayer search "session lock" --limit 3` ranks matching objectives.
- `poamslayer get "AC.L2-3.1.10[b]" --guidance` returns the objective and practitioner guidance. Use a control ID to retrieve every objective under that control.
- `poamslayer stack "Entra ID,Intune"` reports coverage by role, Technology gaps, and strict ODPs. Use `--preset m365-gcch` for the full preset and `--role E` to show only enforcer matches.
- `poamslayer schema` lists available schemas. Pass a name such as `environment` to emit its JSON Schema.

## Data

The checked-in bundle works without access to the source repositories. Maintainers can regenerate it with `npm run build:data -- /path/to/cmmc-cam /path/to/src/content/requirements`. Without arguments the script uses the original local source paths.

Each control in `data/cmmc-l2.json` carries metadata, Markdown guidance blocks and its objectives. Empty guidance arrays indicate absent sections. Null Level 1 mappings and SPRS scores and conditional POA&M eligibility text are preserved. ODP flags mark objectives that define a parameter or rule. Product categories are in `data/stack-profiles.json`.

MIT license.
