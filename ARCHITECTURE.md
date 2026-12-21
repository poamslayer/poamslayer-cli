# POAMSlayer CLI — Architecture

> **Status:** v1 Architecture Blueprint (Tasks 1–2 complete; Tasks 3–8 tracked on Vercel Board under `project=poamslayer-CLI`)  
> **Package:** `poamslayer` (open-source TypeScript / Node 22+ CLI, MIT license, `npx poamslayer`)

## 1. Core Idea & Division of Labor

`poamslayer` is an agent-first, open-source CLI for **NIST SP 800-171 Rev. 2 / CMMC Level 2** assessments and System Security Plan (SSP) authoring.

It splits the work strictly by what deterministic code vs. LLMs are good at:

| Layer | Owner | Responsibility |
|---|---|---|
| **Truth, Schema, Math & State** | **`poamslayer` CLI** | 110 controls, 320 objectives, PPTDF, 57 strict ODPs, 28 component categories (`E/S/T/I`), control-plane dependency resolution, C3PAO pitfall linting, SPRS scoring, file-backed evidence verification, deterministic document rendering |
| **Language, Extraction & Prose** | **Any AI Agent** (Claude, Codex, Gemini, Antigravity) | Reading 1–3 customer discovery transcripts, asking plain-English Meeting 2/3 follow-up questions, calling `poamslayer` commands to record answers, and drafting specific target-state conformity narratives |

### Design Influences
- **From Cloudflare `cf` CLI (`cloudflare/cf`):** Retrieval over pre-trained memory (`objectives search`, `objectives get`, `stack inspect`, `schema`), compact JSON on `stdout` / human diagnostics on `stderr`, non-zero exit codes, `--dry-run` before mutations, and a thin `SKILL.md` so any coding agent can drive it locally with zero credentials.
- **From Defense Unicorns `lula` (v2):** GitOps "controls as code" — one small, human-readable YAML file per control inside Git, explicit file-backed evidence mappings, and zero-install `npx` distribution — without Lula's framework-agnostic bloat or local web UI.

---

## 2. System Overview

```text
Authoritative Local Inputs (build-time)
  ├── cam-320.json (320 AOs, PPTDF, 57 strict ODPs, 28 categories E/S/T/I)
  ├── stack-profiles.json (product -> category trigger map)
  └── 110 CMMC L2 requirement guides (official 800-171A text, SPRS, POA&M, pitfalls)
                         │
                         ▼  npm run build:data (Zod-validated)
              Bundled Package Data
         data/cmmc-l2.json + data/stack-profiles.json
                         │
        ┌────────────────┴────────────────┐
        ▼                                 ▼
Layer 1: Stateless Lookups       Layer 2: Customer Workspace (Git repo)
  poamslayer objectives search     ├── environment.yaml  (Control-Plane Graph)
  poamslayer objectives get        ├── controls/01-AC/3.1.1.yaml .. 14-SI/3.14.7.yaml
  poamslayer stack inspect         └── evidence/01-AC-Access-Control/ .. 14-SI-.../
  poamslayer schema                       │
                                          ├── poamslayer init
                                          ├── poamslayer objectives edit [--dry-run]
                                          ├── poamslayer check (gaps, linter, SPRS)
                                          └── poamslayer render
                                                ├── Target-State SSP (DOCX/PDF/HTML/MD)
                                                ├── Evidence Matrix (HTML/DOCX/PDF)
                                                ├── Customer CAM (HTML)
                                                └── Implementation Punch List (MD/HTML)
```

---

## 3. Bundled Knowledge Model (`src/data.ts`, `data/`)

Validated at build time and runtime with Zod (`src/data.ts`):

- **110 Controls / 14 Families / 320 Objectives** (`data/cmmc-l2.json`):
  - Control metadata: `id` (`3.1.1`), `cmmcId` (`AC.L2-3.1.1`), `title`, `family` (`3.1`), `familyName`, `sprsPoints` (`1 | 3 | 5 | null`), `poamEligible`, `level1`, `description`.
  - Practitioner guidance: `howToMeetIt[]`, `whatFallsShort[]`, `edgeCases[]`, `overEngineering[]`.
  - Per-objective records (`3.1.1[a]` … `3.14.7[b]`):
    - `objective_text`: official NIST SP 800-171A / CMMC Assessment Guide v2.13 text
    - `pptdf`: curated SCF 2026.4 classification (`People | Process | Technology | Data | Facility`)
    - `odp_required` / `odp_parameter`: **strictly** true NIST Organization-Defined Parameters (57 objectives where the organization must define/specify/establish a parameter, threshold, timeframe, or policy rule — *not* operational inventories like `3.1.1[a–c]`)
    - `target_assets`: default in-scope asset classes affected
    - `roles`: sparse map across **28 vendor-neutral component categories** (6 bands: Governance & Org, Identity & Access, Endpoint & Device, Network & Perimeter, Monitoring/Data/Ops, Physical & Media) with explicit role codes:
      - `E` — **Enforcer / Primary Mechanism** (directly satisfies the objective)
      - `S` — **Supporting / Shared** (contributes alongside another component)
      - `T` — **Target Asset** (system itself must be hardened, scoped, or logged)
      - `I` — **Commonly Inherited / CSP-Shared** (FedRAMP Moderate+ CSP or ESP CRM)
- **Stack Profiles (`data/stack-profiles.json`):**
  - Maps concrete products (`Microsoft Entra ID`, `Microsoft Intune`, `Microsoft 365 GCC High`, `Google Workspace Enterprise Plus (Assured Controls Plus)`, `Okta Workforce Identity`, `Microsoft Defender for Endpoint`, `Active Directory (On-Prem + GPO)`, `Firewall / NGFW`, `EDR`, `SIEM / SOC`, `Policy & SOP Pack`) to the 28 vendor-neutral categories.
  - Turnkey v1 preset: **`m365-gcch`** (`Microsoft Entra ID`, `Microsoft Intune`, `Microsoft 365 GCC High`, `Microsoft Defender for Endpoint`, `Policy & SOP Pack`, plus optional `Firewall / NGFW` and `SIEM / SOC`).
  - Extensible: adding Jamf or AWS GovCloud only adds profile entries — never alters the 320 objective rows.

---

## 4. Customer Workspace Layout (`poamslayer init`)

Running `poamslayer init <client> [--stack m365-gcch]` creates a Git-trackable
workspace with `assets: []`. Use `--sample` to include the example machine-shop
inventory.

```text
<client>/
├── environment.yaml                           # Control planes + asset dependency graph
├── controls/
│   ├── 01-AC/
│   │   ├── 3.1.1.yaml
│   │   ├── ...
│   │   └── 3.1.22.yaml
│   ├── 02-AT/
│   ├── ...
│   └── 14-SI/
│       └── 3.14.7.yaml                        # 110 files total (covering all 320 objectives)
└── evidence/                                  # 14 DIBCAC / C3PAO evidence folders (skeleton in v1)
    ├── 01-AC-Access-Control/
    ├── 02-AT-Awareness-and-Training/
    ├── 03-AU-Audit-and-Accountability/
    ├── 04-CM-Configuration-Management/
    ├── 05-IA-Identification-and-Authentication/
    ├── 06-IR-Incident-Response/
    ├── 07-MA-Maintenance/
    ├── 08-MP-Media-Protection/
    ├── 09-PS-Personnel-Security/
    ├── 10-PE-Physical-Protection/
    ├── 11-RA-Risk-Assessment/
    ├── 12-CA-Security-Assessment/
    ├── 13-SC-System-and-Communications-Protection/
    └── 14-SI-System-and-Information-Integrity/
```

### 4.1 `environment.yaml` — Control-Plane Dependency Graph

The graph connects named assets to identity, endpoint management, protection,
and logging control planes. Use `poamslayer scope guide` for the 32 CFR § 170.19(c)(1)
asset categorization guide and `poamslayer schema environment` for the
dependency category keys and examples.

```yaml
schema_version: 1
customer:
  name: Acme Precision Machining
  boundary: CUI Enclave (M365 GCC High + Managed Endpoints)
  preset: m365-gcch

control_planes:
  idp:
    product: Microsoft Entra ID
    scope_category: spa
    instance: Entra ID (GCC High)
    categories: [idp_directory, mfa, pam_admin]
  mdm:
    product: Microsoft Intune
    instance: Intune (GCC High)
    categories: [mdm_endpoint_cfg, patch_mgmt, disk_encryption, app_allowlist]
  edr:
    product: Microsoft Defender for Endpoint
    categories: [edr_av, vuln_mgmt, dns_web_filter]
  siem:
    product: SIEM / SOC
    instance: Microsoft Sentinel (Azure Gov)
    categories: [siem_logging, esp_msp]
  firewall:
    product: Firewall / NGFW
    instance: Palo Alto PA-440
    categories: [firewall_ngfw, vpn_remote, dns_web_filter]
  csp:
    product: Microsoft 365 GCC High
    scope_category: cui
    fedramp_level: FedRAMP High / DoD IL4+
    categories: [csp, app_rbac, dlp_info_prot]

assets:
  - id: cui-workstations
    scope_category: cui
    type: workstations
    count: 25
    description: Windows 11 Pro CUI laptops and desktops
    auth_via: idp          # Inherits Entra ID for auth, MFA, lockout, passwords
    managed_by: mdm        # Inherits Intune for session lock, baselines, patching, BitLocker
    protected_by: edr      # Inherits Defender for Endpoint for AV/EDR, vuln scan, web filter
    logs_to: siem          # Ships logs to Sentinel

  - id: erp-app
    scope_category: cui
    type: cui_application
    name: JobBOSS2 Cloud ERP
    auth_via: idp          # SSO via Entra ID -> no standalone password/MFA controls
    app_rbac: local        # Still requires app-level RBAC documented for 3.1.2[b] & 3.1.5
    logs_to: siem

  - id: cad-server
    scope_category: cui
    type: server
    name: On-Prem SolidWorks PDM Server
    auth_via: standalone   # EXCEPTION: not on Entra SSO -> must document separately!
    managed_by: manual     # EXCEPTION: not in Intune -> must document separately!
    protected_by: edr
    logs_to: siem
```

Each new asset records a `scope_category`. Legacy assets parse as `cui`
when the field is omitted. Control planes accept `cui` or `spa` and default to
`spa`. CUI assets use the full objective set. SPA assets use the requirements
for their capabilities in access control, audit, configuration management,
identification and authentication, maintenance, communications protection, and
system integrity. `crma` and `specialized` assets are added to the SSP boundary
objective and require a `risk_policy`. Specialized assets can record a
`specialized_type` of `ot`, `iot`, `gfe`, `ris`, or `test_equipment`.
`out_of_scope` assets require a `separation` description. Risk-managed,
specialized, and out-of-scope assets are excluded from dependency exception
generation.

#### Dependency Resolution Rules
1. **Inherited via Control Plane:** Any asset declaring `auth_via: <plane>`, `managed_by: <plane>`, `protected_by: <plane>`, or `logs_to: <plane>` automatically resolves those control categories to the named control plane (solving the legacy CAM `"Depends (D)"` ambiguity deterministically).
2. **Automatic Exception Detection:** Any asset declaring `auth_via: standalone`, `managed_by: manual`, `protected_by: none`, or `logs_to: none` is automatically flagged as an **exception** on applicable Technology objectives with a primary-enforcer CAM role (e.g., `cad-server` triggers required exception handling on `3.1.1[d]`, `3.1.8`, `3.1.10[b–c]`, `3.4.2`, `3.5.3`).
3. **App-Level RBAC Reminder:** Any `cui_application` with `app_rbac: local` alongside `auth_via: idp` signals that Entra ID covers authentication/groups while the application itself must still be documented for `3.1.2[b]` (function/transaction limits) and `3.1.5` (least privilege).

### 4.2 Per-Control YAML (`controls/01-AC/3.1.10.yaml`)

One small YAML file per control keeps Git diffs clean and lets agents update controls in parallel without merge conflicts:

```yaml
control_id: "3.1.10"
cmmc_id: "AC.L2-3.1.10"
title: "Session Lock"
objectives:
  "3.1.10[a]":
    pptdf: ["Process"]
    responsibility: osc            # osc | shared | inherited | na
    status: planned                # implemented | planned | inherited | shared | na
    odp_required: true
    odp_value: "15 minutes"
    mechanism: "Access Control Policy §4.2"
    owner: "IT Manager"
    operator: "IT Manager"
    target_assets: ["Enterprise"]
    narrative: "Organization policy defines a 15-minute period of inactivity after which all in-scope systems initiate a session lock."
    evidence:
      - path: "evidence/01-AC-Access-Control/access-control-policy.pdf"
        description: "Signed Access Control Policy §4.2 defining 15-minute session lock"
    exceptions: []

  "3.1.10[b]":
    pptdf: ["Technology"]
    responsibility: osc
    status: implemented
    odp_required: false
    odp_value: ""
    mechanism: "Microsoft Intune — Endpoint Security / Device Lock Profile (15 min)"
    owner: "IT Manager"
    operator: "MSP"
    target_assets: ["cui-workstations"]
    narrative: "Microsoft Intune enforces automatic session lock after 15 minutes of inactivity on all 25 managed Windows 11 CUI workstations."
    evidence:
      - path: "evidence/01-AC-Access-Control/intune-session-lock-policy.json"
        description: "Intune Device Configuration export showing 15-minute inactivity lock"
    exceptions:
      - asset_id: "cad-server"
        reason: "Not enrolled in Intune (managed_by: manual)"
        mechanism: "Local Windows Group Policy (15-minute screen saver lock)"
        status: planned
```

---

## Assessment extensions

The [workflow reference](docs/assessment-workflows.md) covers the optional
registers, commands and synthetic evaluation. The environment owns contract
determinations, reviews, provider validation, directed flows, closeout dates
and assessment metadata. Objective files own evidence metadata and provider
responsibility splits. Register edits validate the entire environment before
an atomic replacement. Read-only checks derive evidence freshness on demand.

Scenario source articles stay outside the package. The data build validates
links against the bundled objective matrix. The CLI loads the compiled
snapshot for discovery. Only guided lookups include scenario references.
Advisories derive from structured graph facts. A review records those facts
alongside rationale and supporting paths so changes can reopen the question.

## 5. CLI Command Contract

All commands follow the `cf` CLI contract: **compact JSON on `stdout`** (`--pretty` for indented JSON), **human messages/errors on `stderr`**, **non-zero exit code on failure**, and **`--dry-run`** on mutating writes.

| Layer | Command | Purpose |
|---|---|---|
| **L1 Lookup** | `poamslayer definitions list` | List terms from the versioned offline bundle in `data/definitions.json` |
| **L1 Lookup** | `poamslayer definitions search "<query>"` | Rank exact names and aliases before word matches in the annotations |
| **L1 Lookup** | `poamslayer definitions get <slug>` | Read the cited source text, review date, practical interpretation, common mistake, questions and objective links |
| **L1 Lookup** | `poamslayer cli search "<query>"` | Find paths, flags and examples from the typed catalog in `src/catalog.ts` |
| **L1 Lookup** | `poamslayer schema <resource> <action>` | Inspect the command contract generated from the same catalog as Commander registration and help |
| **L1 Lookup** | `poamslayer objectives search "<query>" [--limit N]` | Local ranked search across all 320 objectives, ODPs, and practitioner guidance |
| **L1 Lookup** | `poamslayer objectives get <id> [--guidance]` | Pull exact 800-171A text, PPTDF, strict ODP, `E/S/T/I` roles, SPRS/POA&M info, and pitfalls for a control (`3.1.10`) or objective (`3.1.10[a]`) |
| **L1 Lookup** | `poamslayer stack inspect [products...] [--preset m365-gcch] [--role E\|S\|T\|I]` | Works for 1 product or a full stack; returns covered objectives by role, uncovered Technology gaps, and required ODPs |
| **L1 Lookup** | `poamslayer scope guide` | Returns the Level 2 asset categories and Meeting 1 scoping questions |
| **L1 Lookup** | `poamslayer schema [type]` | Emits JSON Schemas (`environment`, `control`, `objective-set`, `objective-set-batch`, `dataset`) so agents self-discover exact input shapes |
| **L2 State** | `poamslayer init <client> [--stack m365-gcch] [--dir <path>] [--sample]` | Scaffolds `environment.yaml`, 110 per-control YAML files, and 14 DIBCAC `evidence/` folders |
| **L2 State** | `poamslayer objectives edit <objective-id> [flags \| --stdin] [--dry-run]` | Schema-validated patch to a single objective inside its control YAML; `--dry-run` prints exact diff/JSON without writing |
| **L2 State** | `poamslayer sync [--dir <path>] [--dry-run]` | Reconciles resolved target assets, exceptions, and generated mechanism and responsibility fields |
| **L2 State** | `poamslayer objectives edit --batch --stdin [--dir <path>] [--dry-run]` | Validates an array of objective patches and writes each affected control file once |
| **L2 Audit** | `poamslayer check [--group-by stakeholder]` | Runs deterministic validation, gap analysis (Meeting 2/3 agenda), exception audit, evidence-link check, and live SPRS/POA&M calculation |
| **L2 Output** | `poamslayer render <ssp\|evidence-matrix\|matrix\|build-plan> [--format ...]` | Compiles finished deliverables from `environment.yaml` + 110 control YAMLs |

---

## 6. Validation & Audit Engine (`poamslayer check`)

`sync` records generated mechanism and responsibility values in `auto_derived`.
It updates blank fields or fields that still match those recorded values. It
retains the mechanism and status of exceptions that continue to apply.
A dry run reports changed files, updated targets, and added and removed exceptions.

`poamslayer check` reports the following in structured JSON.

1. **Completeness:** Verifies all 110 control YAML files and all 320 objectives exist and pass Zod schema validation.
2. **Strict ODP Completeness:** Every objective with `odp_required: true` must have a concrete non-empty `odp_value` (rejects placeholder phrases like `"TBD"`, `"defined period"`, `"per policy"`).
3. **Control-Plane Exception Coverage:** Cross-checks `environment.yaml` assets marked `standalone` / `manual` / `none` / `app_rbac: local` against the corresponding control YAMLs; flags any unaddressed exception.
4. **C3PAO Pitfall & Evidence Link Linter:**
   - Verifies every `evidence[].path` resolves to an existing file on disk (warn/error modes so early discovery can run before evidence is collected, while audit-ready mode enforces strict existence).
   - Flags known C3PAO failure patterns (e.g., `3.1.1[a]` relying solely on a directory export; `3.1.10[b–c]` citing Entra ID instead of endpoint config/MDM/GPO; `status: na` without justification).
5. **SPRS & POA&M Calculator:** Computes live SPRS score (`110` minus deductions for non-`implemented`/`inherited` controls using exact 1/3/5-point weights) and flags which open controls are POA&M-eligible under 32 CFR Part 170.
6. **Stakeholder Discovery Agenda (`--group-by stakeholder`):** Buckets every remaining open ODP and uncovered control by `IT`, `HR`, `Physical`, or `Management` and combines the ODP and mechanism asks for the same objective. The raw `gaps` retain both entries.
7. **Asset scope and references.** Checks risk-policy, SSP boundary, and separation documentation. Unknown exception IDs and targets outside the graph or bundled asset-class labels are hard errors. Run `sync` to reconcile stale references.

---

## 7. Rendering Pipeline (`poamslayer render`)

| Target | Formats | Output |
|---|---|---|
| `ssp` | `docx`, `pdf`, `html`, `md` | Complete target-state System Security Plan generated from `environment.yaml` + all 110 control YAMLs (includes the system boundary, CMMC Level 2 asset categorization table, implementation statements, and exceptions) |
| `evidence-matrix` | `html`, `docx`, `pdf` | Assessor-ready Evidence Traceability Matrix mapping all 320 objectives → status → conformity summary → linked file paths inside `evidence/01-AC-...` through `14-SI-...` |
| `matrix` | `html` | Customer-scoped standalone interactive Control Applicability Matrix HTML |
| `build-plan` | `md`, `html` | Actionable consultant/client implementation punch list listing every objective or exception with `status: planned` |

---

## 8. Agent Workflow (`poamslayer-cli/SKILL.md`)

1. Read the Meeting 1 transcript and use `poamslayer scope guide` to classify assets. Run `poamslayer init <client> --stack m365-gcch`, populate `environment.yaml`, then preview and apply `sync`.
2. Retrieve objective guidance and record confirmed facts with `poamslayer objectives edit` or `poamslayer objectives edit --batch --stdin`. Use `--dry-run` to review the changes before writing.
3. Run `poamslayer check --group-by stakeholder` → hand the consultant a short Meeting 2 question list.
4. Read Meeting 2/3 transcript → fill remaining blanks → run `poamslayer check` until 0 errors.
5. Run `poamslayer render ssp`, `poamslayer render evidence-matrix`, and `poamslayer render build-plan`.

---

## 9. Explicit Non-Goals for v1
- **No local web GUI server** (unlike Lula v2's Svelte/Vite app) — the AI agent + CLI is the interface, and static HTML exports handle visual inspection.
- **No live cloud/MDM API scraping or auto-evidence collection in v1** — `evidence/` folders are scaffolded and path-checked, keeping v1 zero-credential and offline-first.
- **No multi-framework abstraction** — laser-focused on NIST SP 800-171 Rev. 2 / CMMC Level 2.
- **No raw OSCAL authoring** — clean YAML is the working format; OSCAL SSP JSON export can be added cleanly as a `render` target in v2.
