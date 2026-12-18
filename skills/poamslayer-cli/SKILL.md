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
poamslayer stack --preset m365-gcch
poamslayer schema environment
poamslayer schema objective-set
poamslayer set --help
```

Results are compact JSON on stdout. Use `--pretty` to read them by hand.
Diagnostics go to stderr and failures exit nonzero. Read the returned JSON even
when `check` exits zero. Its `gaps` and `warnings` can still require follow-up.

## Work through one to three meetings

1. Read Meeting 1. Preview the scaffold, then rerun without `--dry-run`.
   `poamslayer init "Acme Precision Machining" --stack m365-gcch --dry-run`
2. In the workspace, review every sample asset in `environment.yaml` and edit the
   graph to match the confirmed boundary, products, and dependencies. Record
   standalone auth, manual management, and local app RBAC explicitly.
3. For each answered objective, retrieve its text and guidance. Preview each
   write, review the returned change, then rerun without `--dry-run`.
   Run the workspace commands from the customer directory or pass `--dir`.

   ```bash
   poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2' --dry-run
   poamslayer set '3.1.10[a]' --odp '15 minutes' --mechanism 'Access Control Policy §4.2'
   poamslayer check --group-by stakeholder
   ```

4. Turn the IT, HR, Physical, and Management agenda into plain-English
   questions. After Meeting 2 and, if needed, Meeting 3, repeat the
   `get` → `set` → `check` loop. Keep pending work planned and leave unknown
   parameters open. Use `set --stdin` for evidence and exception arrays, including
   any existing entries you intend to keep. Use workspace-relative evidence paths.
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
