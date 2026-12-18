---
name: poamslayer-cli
description: Use poamslayer to turn one to three CMMC Level 2 discovery transcripts into a customer workspace, follow-up questions, and assessment documents.
---

# poamslayer CLI

Use Node.js 22.12+. Run `npx poamslayer --help` with the published package or
`node /path/to/poamslayer/dist/cli.js --help` after building a local checkout.
Examples use `poamslayer` as the command.

## Retrieve requirements before recording facts

```bash
poamslayer search "session lock" --limit 3
poamslayer get '3.1.10[b]' --guidance
poamslayer scope
poamslayer stack --preset m365-gcch
poamslayer schema environment
poamslayer schema objective-set
poamslayer schema objective-set-batch
poamslayer set --help
```

Results are compact JSON on stdout. Use `--pretty` to read them by hand.
Diagnostics go to stderr and failures exit nonzero. Read the returned JSON even
when `check` exits zero. Its `gaps` and `warnings` can still require follow-up.

## Work through one to three meetings

1. Read Meeting 1. Preview the scaffold, then rerun without `--dry-run`.
   `poamslayer init "Acme Precision Machining" --stack m365-gcch --dry-run`
   Have Git on `PATH` when creating a new workspace directory. Use `--dir` to
   choose the location and `--git` to initialize Git when scaffolding into an
   existing directory.
2. `init` starts with `assets: []`. Use `init --sample` for a synthetic machine
   shop. Use `scope` during Meeting 1 to classify the customer's assets before
   mapping controls, then enter explicit `scope_category` values and dependencies
   in `environment.yaml`. Record the `risk_policy` for contractor risk managed
   and specialized assets and `separation` for out-of-scope assets. Record
   standalone auth, manual management, and local app RBAC where applicable.
   Use `schema environment` for the exact dependency category keys and examples.
   Preview with `poamslayer sync --dry-run`, then run `poamslayer sync`.
   Repeat sync after changing the graph to reconcile targets and exceptions.
3. For each answered objective, retrieve its text and guidance. Preview each
   write, review the returned change, then rerun without `--dry-run`.
   Run the workspace commands from anywhere inside the customer workspace or
   pass `--dir` to select it explicitly.

   ```bash
   poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2' --dry-run
   poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2'
   poamslayer check --group-by stakeholder
   ```

4. Turn the IT, HR, Physical, and Management agenda into plain-English
   questions. After Meeting 2 and, if needed, Meeting 3, repeat the
   `get` → `set` → `check` loop. Keep pending work planned and leave unknown
   parameters open. For multiple objectives, send a JSON array of records with
   `objective_id` and the patch fields to `poamslayer set --batch --stdin --dry-run`.
   Review the before and after values and rerun with the same input without
   `--dry-run`. Include existing evidence and exception array entries you intend
   to keep when patching those fields. Use workspace-relative evidence paths.
5. Run `poamslayer check --strict-evidence` and review errors, warnings, gaps,
   and score. Preview each deliverable with `--dry-run`, then render it.

   ```bash
   poamslayer render ssp --format docx --dry-run
   poamslayer render ssp --format docx
   poamslayer render evidence-matrix --format html
   poamslayer render matrix --format html
   poamslayer render build-plan --format md
   ```

## Check before handing off

- For `3.1.1[a]`, reconcile the directory export to independent approvals such
  as signed access requests or approval tickets.
- Record the idle timeout under `3.1.10[a]`. For `[b–c]`, cite the enforcing
  endpoint configuration, including local GPO on manually managed hosts.
- Trace application permissions for local ERP roles even when Entra ID handles
  sign-in. Document each standalone or manual mechanism on affected objectives.
- Use concrete values for strict ODPs. Explain any `na` claim in the narrative.
  Keep policy, current configuration, and planned changes distinct in the SSP.
