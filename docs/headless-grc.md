# POAMSlayer | Headless GRC architecture

**Decision draft 0.1 · 31 December 2026 · Proposed behavior**

An agent should be able to answer three questions for an assessment objective. What could support it? What did this customer implement? What evidence supports a decision for this scope and time?

[Baseline source](https://github.com/poamslayer/poamslayer-cli/tree/dc4dbdfe35f5efd08b2ee181e0a2ad96a9b872e9) · [Paramify stack model](https://support.paramify.com/hc/en-us/articles/57533022112787-Understanding-and-Structuring-Stacks-in-Paramify) · [Paramify capabilities](https://support.paramify.com/hc/en-us/articles/46488460115475-Solution-Capabilities-Overview)

## 1. Decision

Keep one definition of each capability. Record how each stack delivers it. Generate the control allocation matrix (CAM) from those facts and explicit customer allocations. Never edit a second copy of a matrix.

| Design | What an agent writes | Consequence |
|---|---|---|
| A. Expand each objective record | Components, configuration, review and evidence per objective | Simple exports. Changing one shared policy means locating every copy across programs. |
| B. Share implementation revisions | One revision per implementation and scoped references from objectives | More joins. A change has a traceable list of affected objectives. |

Choose B. Keep objective-centric reads for assessors. Start with the existing local TypeScript CLI, Zod and YAML. Keep the catalog offline. Defer new storage and network interfaces until the domain operations work locally.

## 2. Owners and records

Every customer record belongs to one workspace. Use opaque IDs with distinct types for each entity. Validate IDs at input, check that references exist in the same workspace and enforce unique keys. Catalog references include the catalog ID, version and native identifier. Revisions are immutable. A correction creates a new revision with a predecessor and reason.

| Owner | Records and relationships |
|---|---|
| Catalog | A framework version contains requirements and objectives. Preserve native text, source, PPTDF and category tags. A capability definition has an ID, version, family, name and outcome. A suggested mapping links one capability version to one objective version with a rationale and direct or supporting role. |
| Workspace | One organization owns stacks, programs, actors and grants. An element has one primary owner and a kind such as party, role, component, procedure, location or data. Other stacks may reference it. PPTDF describes participation in context. |
| Stack | An implementation revision identifies one capability version, scope, operating dates, narrative, state and participating elements. Responsibility links identify the provider, integrator, operator or user and their duties. A risk profile suggests risks and solutions. A preset suggests elements. Applying either produces proposals. |
| Program | Select framework and methodology versions, participating stacks and a versioned boundary. Each boundary records inclusions, exclusions with reasons, populations and time window. Selecting a stack never imports all its assets into scope. |
| Allocation | Link a program objective to an implementation revision, covered population, contribution and rationale. Many links can support either end. Allow explicit assignments outside the category suggestions. Preserve an objective with no allocation. |
| Inheritance | A consuming stack cites an originating implementation revision, the duties it relies on, covered population, local duties and evidence access. Require explicit acceptance by both owners. Reject cycles and uncovered claims. A shared product name establishes no inheritance. |
| Assessment | A cycle pins the program boundary, catalog, methodology, allocations and inherited revisions. Each observation cites its subject, method, author, time and source. Each objective decision cites observations, reviewer, reason and cycle. Preserve superseded cycles. |

**Example.** MFA remains the same capability when a customer replaces Entra with Okta. Create a new implementation revision. List affected allocations and flag them for review. Preserve the prior decision in its original cycle. An old policy export cannot verify the replacement.

**CAM query.** Start with every in-scope objective. Phase 1 includes the full catalog. Union category candidates, suggested mappings and actual allocations. Retain separate fields for why a component matched, why it was assigned, implementation status and determination. Group by objective, scope and implementation revision. Include unassigned rows and flag mismatches. Reversing this query gives change impact.

## 3. Evidence and decisions

A requirement for evidence defines the question, expected population, acceptable sources, cadence and freshness rule. A request adds an assignee and due date. A collection produces an immutable artifact with capture time, effective interval, source, collector, digest and protected location. A review belongs to the use of an artifact for a particular claim. The same file can fully support identification and only partially support enforcement.

Each validation run pins the rule version, input digests, implementation revisions, boundary, population and evaluation time. A changed file invalidates its current use. Preserve the original bytes or record their unavailability. Recompute freshness at use. Missing permission means unavailable evidence. A failed collector means error. Neither proves a control failure.

| Record | Allowed progression and guards |
|---|---|
| Evidence request | Open → collected or unavailable. A retry creates another attempt. A collection alone conveys no approval. |
| Validation | Queued → running → pass, fail, inconclusive or error. Retries append runs. Require coverage of the same subjects across all necessary steps. Unknown coverage prevents a pass. |
| Proposal | Draft → pending → approved and applied, rejected, changes requested or stale. A revised proposal needs fresh approval. |
| Assessment | Draft → in review → finalized. Unresolved applicable objectives block finalization. A new cycle or correction references the original. |
| Finding | Open → assigned → remediation reported → verification pending → closed or reopened. Require a reviewer decision and closure evidence. Formal closeout follows its own methodology. |

**Worked case · 3.9.1[a].** HR provides screening completion records. The enclave owns authorization events. Reconcile the full roster with all in-scope authorization events, including earlier grants still active. Preserve every event. A missing grant record blocks a pass. Join on stable person identity and access event. Compare the applicable screening completion time with the authorization time. A missing match or same-day dates without ordering are inconclusive. A confirmed later screening fails the timing check. Retain failures even if other records are missing. Return subject-level reasons with restricted identifiers. An agent should request missing timestamps separately from proposing a finding for late screening.

## 4. Methodology and remediation

A methodology version defines assessment methods, permissible decisions, aggregation, scoring, plan eligibility, deadlines and required decision authority. Record rule IDs and sources for every calculation. Unsupported cases require review. Keep readiness estimates visibly separate from formal results.

For CMMC Level 2, record Examine, Interview and Test at observation level. Preserve MET, NOT MET and N/A decisions with rationale. Pending is workflow state. One unsatisfied applicable objective yields NOT MET. An N/A decision needs a reason. A missing review cannot silently become N/A. Only report MET after all applicable objectives are satisfied with acceptable evidence. Evaluate scoring exceptions separately from determinations.

A finding links observations to a deficiency. A risk describes possible consequences and its owner. A remediation plan has milestones with owners, due dates, resources and verification criteria. An authorized exception records scope, justification and expiry. Risk acceptance cannot override an assessment decision.

A formal POA&M entry references a plan and a particular assessment. Check the entire assessment and each requirement against the pinned rules. A 3.5.3 MFA deficiency can have internal remediation even when excluded from a conditional Level 2 POA&M. Handle the specific encryption exception separately. An uploaded attachment does not establish closeout.

Sources: [CAP v2.0 §2.6](https://cyberab.org/Portals/0/CMMC%20Assessment%20Process%20v2.0.pdf#page=18), [32 CFR §170.24](https://www.law.cornell.edu/cfr/text/32/170.24), [§170.21](https://www.law.cornell.edu/cfr/text/32/170.21) and [§170.17](https://www.law.cornell.edu/cfr/text/32/170.17). These examples do not implement a complete scoring ruleset.

## 5. Agent contract

Derive TypeScript types and JSON Schema from the same runtime schemas. Use tagged alternatives for incomplete and decided records. Require a reason for N/A, evidence references for a reviewed finding and a rule reference for a deduction. Cross-record checks live in the domain service.

| Module | Contract |
|---|---|
| Catalog | resolve(versionedRef) returns a definition or an explicit unknown reference |
| Projection | cam(programRevision, objectiveRef) returns candidate and assigned rows |
| Assurance | evaluate(ruleRevision, inputs, population, asOf) returns subject results and coverage |
| Assessment | proposeDecision(cycle, objectiveRef, observations) returns a reviewable proposal |
| Policy and storage | apply(actor, proposalRevision, expectedRevision, requestId) returns a receipt or typed refusal |

Proposed CLI transcript. The current CLI does not yet provide these commands.

```sh
poamslayer cam get '3.9.1[a]' --program enclave
poamslayer validations run screening-order --cycle c1 --request-id run17
poamslayer proposals create --cycle c1 --if-revision 42 --request-id p17 < finding.json
poamslayer proposals inspect p1
poamslayer proposals approve p1 --if-revision 43 --request-id a17
```

Example response to a completed validation on synthetic records.

```json
{"schema_version":1,"cycle":"c1","run":"run17","result":"fail","coverage":"partial","subjects":{"A":"pass","B":"late","C":"missing","D":"order_unknown"},"decision":"pending"}
```

Use JSON on stdout, diagnostics on stderr, and schema discovery for every command. Exit 0 means the operation completed, even if a validator found a failure. Use 2 for invalid input, 3 for denied access, 4 for stale writes and 5 for execution failures. Return a stable error code, message and retry guidance. A dry run performs no external collection or mutation.

Authenticate the caller independently of submitted fields. Check action, workspace, program, stack and evidence scope on every operation. Default agents may read, collect and propose within grants. Reserve formal approval for authorized human reviewers. Prevent self-approval. Protect raw personnel records separately from summary results.

Bind approval to the exact proposal revision and dependencies. Under a single writer lock, recheck permissions and revision, then publish the decision, receipt and audit entry together. Record actor, delegated authority, timestamp, before and after references, reason and request ID. Recheck current access before replay. Deny revoked callers without disclosing a receipt. For authorized callers, replay an identical request before checking the old revision. Scope keys by workspace, caller and operation. Reusing the key for a different payload fails. Keep credentials and raw evidence out of logs.

Local YAML assumes trusted file owners. A CLI cannot enforce approval against someone who can rewrite its files. Before granting autonomous write access, isolate the writer under a separate identity. Agents submit commands to that writer. Restrict direct file access and route imports through the same checks.

## 6. Migration and release gates

1. **Read-only CAM.** Use existing objective categories and implementation component IDs. In the Acme fixture, preserve Intune on 3.1.1[c] despite no category match. Show Entra as a candidate on 3.1.1[d]. Retain planned status on 3.1.1[f].
2. **Import into a separate workspace.** Keep v1 untouched. Retain original IDs, applicability reasons, narratives, component links, evidence reviews and plan history. Keep unmatched records as explicit legacy references. Preserve missing evidence as requests. Flag unknown scope, provenance, approval and dates. Never fabricate historical digests. Require review before formal use.
3. **Pilot two capabilities.** Exercise MFA replacement and shared HR screening. Reconcile every source ID and evidence link. Running the same import twice must produce no duplicates. Compare both CAMs and explain every difference.
4. **Enable protected writes.** Require tests for stale approvals, retries, direct import bypass, conflicting updates and failed publication. Preserve v1 read access. Roll back by returning to the original workspace before cutover. After new writes, export and reconcile changes before switching back.
5. **Enable methodology outputs.** Test incomplete evidence, mixed results, N/A rationale, scoring exceptions and closeout. Keep formal exports disabled until methodology coverage and reviewer authority are established.

The first deliverable is a read-only CAM that explains each row. It requires no new customer records and gives an agent a useful answer immediately.
