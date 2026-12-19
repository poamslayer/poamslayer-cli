# r/CMMC

**Title** · A local CLI for CMMC Level 2 discovery and SSP drafting

I built poamslayer for the stretch between a discovery call and a usable first
draft of the SSP. The customer workspace is YAML with one file per control.
You record the system boundary, how each objective is addressed, and where the
evidence lives. The CLI turns open questions into a follow-up list for IT, HR,
facilities, and management.

For example, searching for session lock brings back the objectives you can use
to separate the policy timeout from the endpoint setting. The command below
shows the first match.

```console
$ npx poamslayer objectives search "session lock" --limit 1 | jq -c '{query,total,first:.results[0].objective_id}'
{"query":"session lock","total":5,"first":"3.1.10[a]"}
```

You can record that Intune manages the laptops and that the CAD server still
needs a local policy. The workspace check also calls out a directory export
used on its own for the authorized-user objective. The exports are a
target-state SSP, an evidence matrix, an applicability matrix, and a build plan.

It works locally with NIST SP 800-171 Rev. 2 / CMMC Level 2 data. It checks
evidence paths on disk and calculates a score from recorded statuses. Cloud
configuration and evidence collection are manual in this release, and the
reviewer still needs to verify what the evidence shows.

If you've done a discovery call that missed something important, I'd like to
hear what question would have surfaced it.

# Cooey Discord

I put together a local CLI called **poamslayer** for CMMC Level 2 discovery.
It keeps the boundary, objective answers, exceptions, and evidence paths in
YAML. After the first meeting, `check --group-by stakeholder` gives you a list
of questions for the next call.

The GCC High preset reports open technology gaps and parameters that the
customer needs to define.

```console
$ npx poamslayer stack inspect --preset m365-gcch | jq -c '.summary | {uncovered_technology,required_odps}'
{"uncovered_technology":36,"required_odps":57}
```

The synthetic example has Intune-managed laptops, JobBOSS2 with local app
roles, and a SolidWorks PDM server with local accounts and manual management.
You can export an SSP and evidence matrix once you've written up what you
found. You bring the evidence and review it yourself. The CLI reads local
files and has no live tenant integrations.

I'd be interested in feedback from anyone who's had to document a standalone
server or an app that kept its own roles behind SSO.
