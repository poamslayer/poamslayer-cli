# poamslayer

An agent-friendly CMMC Level 2 CLI for Node.js 22.12+. This scaffold provides help, version information and validated data. The eight listed commands currently exit with an unimplemented error.

Run `npm ci`, then `npm test` to compile and test. Try `node dist/cli.js --help` or `npx --offline --package=. poamslayer --version`. Once published, use `npx poamslayer --help`.

Command results use compact JSON on stdout. Use `--pretty` for indentation and `--dry-run` to preview writes. Diagnostics go to stderr. Failures return a nonzero exit code.

## Data

The checked-in bundle works without access to the source repositories. Maintainers can regenerate it with `npm run build:data -- /path/to/cmmc-cam /path/to/src/content/requirements`. Without arguments the script uses the original local source paths.

Each control in `data/cmmc-l2.json` carries metadata, Markdown guidance blocks and its objectives. Empty guidance arrays indicate absent sections. Null Level 1 mappings and SPRS scores and conditional POA&M eligibility text are preserved. ODP flags mark objectives that define a parameter or rule. Product categories are in `data/stack-profiles.json`.

MIT license.
