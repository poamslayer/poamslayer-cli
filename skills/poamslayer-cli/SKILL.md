---
name: poamslayer-cli
description: Turn CMMC Level 2 discovery notes into a customer workspace, follow-up questions, and assessment drafts with poamslayer.
---

# POAMSlayer discovery

Use Node.js 22.12+ and Git. From a trusted checkout run `npm ci`, `npm run build`,
then `npm link`. On upgrade rebuild and refresh this file from the same checkout's
`skills/poamslayer-cli/SKILL.md`. Check the installed version and discover commands
before recording facts. Use linked terms to ask follow-up questions before
deciding applicability. For example, verify cloud routes, home VPNs and vendor
access even if everyone works in the office. Separate quoted source language
from practitioner guidance and confirm unknown facts with the customer.

```bash
poamslayer --version
poamslayer cli search definitions
poamslayer definitions list
poamslayer definitions search "remote access"
poamslayer definitions get remote-access
poamslayer objectives get '3.1.12[a]'
poamslayer objectives edit --help
poamslayer schema objectives edit
poamslayer schema environment
poamslayer scope guide
poamslayer stack inspect --preset m365-gcch
```

Search scenarios when the graph suggests a boundary, vendor or evidence
question. Inspect the proof and common mistake before asking for records.
Use the [mock assessment](mock-assessment.md) and [scope simplification](simplification.md)
playbooks for targeted reviews.

```bash
poamslayer scenarios list
poamslayer scenarios search "printer"
poamslayer scenarios get printing-cui-from-virtual-enclave
```

Use the actual client and stack. Preview every write, inspect the result, then
repeat without `--dry-run` to apply. This walkthrough uses synthetic facts.

```bash
poamslayer init "Acme Precision" --dry-run
poamslayer init "Acme Precision"
cd acme-precision
```

New directories get a local Git repo. Existing directories reuse Git or need
`--git` to initialize it. Run inside the workspace or pass `--dir`. Record confirmed
asset categories and dependencies in `environment.yaml`. Sync after graph changes.
Retrieve guidance for each answer. Ask for missing facts and leave pending work planned.

```bash
poamslayer sync --dry-run
poamslayer sync
poamslayer objectives search "session lock" --limit 3
poamslayer objectives get '3.1.10[a]' --guidance
poamslayer objectives edit '3.1.10[a]' --odp '15 minutes' --dry-run
poamslayer objectives edit '3.1.10[a]' --odp '15 minutes'
poamslayer check --group-by stakeholder
poamslayer check --strict-evidence
```

Read errors, warnings and gaps even on exit zero. Use the agenda to ask follow-up
questions. Link workspace-relative evidence and review drafts before delivery.

```bash
poamslayer render ssp --format docx --dry-run
poamslayer render ssp --format docx
poamslayer render evidence-matrix --format html --dry-run
poamslayer render evidence-matrix --format html
poamslayer render build-plan --format md --dry-run
poamslayer render build-plan --format md
```
