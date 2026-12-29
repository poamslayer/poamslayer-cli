# POAMSlayer CLI

POAMSlayer is a headless GRC system for AI agents.

Your agent uses the CLI to map CMMC requirements to systems, track evidence,
find gaps, and generate an SSP and POA&M from local files.

## Set up your agent

Install the CLI with Node.js 22.12 or later, npm, and Git.

```bash
git clone https://github.com/poamslayer/poamslayer-cli.git
cd poamslayer-cli
npm ci
npm run build
npm link
cd ..
```

Install the full [POAMSlayer skills](https://github.com/poamslayer/skills)
collection alongside the CLI. From your project directory, run these commands
with a GitHub account that has access to the private repository.

```bash
git clone https://github.com/poamslayer/skills.git "$HOME/poamslayer-skills"
npx skills add "$HOME/poamslayer-skills"
```

Then ask your agent to run `setup-poamslayer` to verify the CLI and set up your workspace.

[Agent guide](skills/poamslayer-cli/SKILL.md) · [CLI guide](docs/cli-guide.md) · [Assessment workflows](docs/assessment-workflows.md)
