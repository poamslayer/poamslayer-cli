# POAMSlayer CLI

POAMSlayer is a headless GRC system for CMMC assessments.

Use the CLI to map requirements to systems, track evidence, and find gaps.
Generate your system security plan (SSP) and plan of action and milestones
(POA&M) from the same local files. The CLI works offline for both people and AI agents.

If you use an AI agent, install the full [POAMSlayer skills](https://github.com/poamslayer/skills)
collection alongside the CLI. Then ask your agent to run `setup-poamslayer`.

## Try it

With Node.js 22.12 or later, npm, and Git installed, run the sample assessment.

```bash
git clone https://github.com/poamslayer/poamslayer-cli.git
cd poamslayer-cli
npm ci
npm run build
npm link
cd ..
poamslayer init "Acme Precision" --sample
cd acme-precision
poamslayer check --group-by stakeholder --pretty
```

[CLI guide](docs/cli-guide.md) · [Assessment workflows](docs/assessment-workflows.md) · [Agent guide](skills/poamslayer-cli/SKILL.md)
