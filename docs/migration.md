# Moving to a single workspace file

This is a breaking change. The old layout used `environment.yaml` plus a
`controls/` directory. New workspaces use a single `workspace.yaml` and any
attached evidence files. Both formats can contain `schema_version: 1`. The
filename and record structure distinguish them.

## Keep the original intact

1. Back up the entire old workspace, including untracked evidence files and
   external records. Keep the version of the CLI that can read it.
2. Create a separate, empty sibling directory. The new CLI rejects directories
   containing `environment.yaml`. Renaming that file won't convert its contents.
3. Copy the evidence files you intend to reference into the new directory.
   Preserve the original files and review their paths.
4. Prepare a candidate file using the new schema. Preview it, compare the
   records with the original and run the integrity check after saving.

From the parent directory of the old workspace, use a fresh destination.

```bash
poamslayer init 'Example Engineering' --dir ./engineering-new
cd engineering-new
poamslayer workspace get --pretty > candidate.json
poamslayer schema workspace --pretty
```

Edit `candidate.json` before continuing. The replacement includes the entire
workspace, so review every collection.

```bash
poamslayer workspace put --dry-run < candidate.json
poamslayer workspace put < candidate.json
poamslayer check
poamslayer workspace get --pretty
```

## Map the records

| Old data | New location |
| --- | --- |
| Customer name, assessment boundary and type | `customer_name`, `boundary` and `assessment_type` |
| Assets and services | `components[]` with unique IDs, type, categories and optional name and scope category |
| Per-control objective state | `implementations[]` keyed by `objective_id` |
| Narrative | `conformity_statement` on the applicable implementation |
| Evidence embedded under objectives | One `evidence[]` item per file or note, with a separate review link for each use |
| Remediation plans | `poams[]` keyed by `requirement_id`. Convert closure file references to evidence IDs. |

Review previously inferred assignments individually. Record only confirmed
component IDs. Separate the old `shared` and `inherited` statuses into
`responsibility` and an independently recorded implementation status. A previous
`na` requires an explicit applicability decision and rationale. Leave unresolved
decisions `undetermined`. Preserve an evidence method only when the original
record establishes how the item was evaluated.

Keep legacy material that has no direct destination in its original system
of record. This includes contract, provider, data flow and remote access
registers, dependency details, exceptions and assessment administration data.
The CLI has no automatic migration for these records.

## Update scripts and agents

| Previous operation | Current interface |
| --- | --- |
| Search objectives or glossary terms | `search <query>` or `definitions list --query <query>` |
| Edit a customer objective | `set <objective-id>` with a YAML or JSON patch on stdin |
| Read a recorded implementation | `get <objective-id>` |
| Inspect catalog classifications | `objectives get <objective-id>` or `objectives list --category <category>` |
| Inspect integrity and export records | `check` and `export <format>` |

Remove calls to scenario lookup, automatic sync, assessment workflow commands,
role-based gap analysis and document rendering. The new CLI doesn't generate
scores, readiness decisions or assessment agendas. In particular, the old MFA
coverage and encryption inputs affected score calculations. The catalog's
point values and eligibility metadata alone cannot reproduce those results.

Retain the old workspace until you have independently reconciled the new
records, reviewed each omitted field and confirmed the referenced files open.
To roll back, use the preserved old CLI and original workspace together.
