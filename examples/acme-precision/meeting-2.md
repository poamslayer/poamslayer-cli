# Acme Precision Machining | Meeting 2, March 11

Synthetic discovery transcript. Objective references were added to the notes
for the worked example. Statements about planned settings describe target state.

**Consultant:** Can we compare active accounts with who was approved?

**Dana, IT manager:** Yes. The service desk found signed access requests. The
system owner approved the named accounts before provisioning, and we reconciled
the signed records to the March 4 Entra export. We verified the failed-logon
settings on Entra, the VPN and the CAD console this morning. Those settings are
in service. On the CAD server, the new screen-lock and pattern-hiding baseline
is still waiting for the next maintenance window.

**Luis, engineering lead:** I exported the JobBOSS2 role grants. Planner creates
and releases jobs. Operator reads assigned travelers and records completion.
Quality can record inspection results. Dana reviews grants with me every month.
For PDM, named local accounts are provisioned from approved tickets. The local
access register connects each account to a person and vault role. PDM admins use
separate admin accounts. Dana maintains a signed local Windows Group Policy
baseline and separate account policy export. Local USB and credentials follow
that baseline. A dedicated logon policy handles console and RDP restrictions.
Defender still manages malware protection independently.

**Dana:** Here are the policy decisions and settings we agreed to record.

## 01-AC | Access Control Policy §4 and approved role matrix

- `3.1.2[a]` Planner releases jobs. Operator reads assigned travelers and records completion. Quality records inspection results.
- `3.1.3[a]` CUI flows from GCC High mail to managed laptops, PDM, and approved enclave apps. External transfer goes through the approved portal to named recipients.
- `3.1.3[b]` Entra Conditional Access, GCC High DLP labels, and PA-440 zone rules enforce the approved CUI paths.
- `3.1.3[d]` Program manager approves recipient and contract purpose in the transfer ticket before release.
- `3.1.4[a]` System owners approve access. IT provisions it. Quality checks the resulting monthly grants.
- `3.1.7[a]` Creating accounts, assigning roles, changing security policy, and administering logs require a privileged account.
- `3.1.7[b]` Users outside the named admin roster receive the standard user role.
- `3.1.8[a]` Lock after 10 consecutive failed attempts, with automatic release no sooner than 15 minutes.
- `3.1.10[a]` 15 minutes
- `3.1.11[a]` End remote sessions on sign-out, account disablement, or 30 minutes of inactivity.
- `3.1.21[b]` Prohibit portable storage containing CUI on external systems. Permit approved encrypted drives only on enclave hosts.

## 02-AT | Training and role roster

**Mia, HR lead:** We track training in each employee's role record.

- `3.2.2[a]` IT handles account and endpoint administration. HR tracks training and terminations. The security lead owns incident triage. Engineering approves vault access.

## 03-AU | Sentinel logging standard and rule inventory

- `3.3.1[a]` Log sign-ins, access denials, role and policy changes, privileged activity, CUI transfers, and security alerts.
- `3.3.1[b]` Record UTC time, event type, account, source host or IP, target resource, action, and result.
- `3.3.1[e]` Retain 90 days searchable and 365 days total.
- `3.3.2[a]` Store immutable account ID and UPN or local account SID, plus host ID, session ID, and time.
- `3.3.3[a]` Review logged event types quarterly and after incidents, boundary changes, or onboarding a new log source.
- `3.3.4[b]` Alert on 15 minutes without a required source heartbeat, rejected events, or storage quota exhaustion.
- `3.3.5[a]` IT triages the Sentinel alert, correlates identity and device activity, opens an incident ticket, and reports confirmed findings to the security lead.
- `3.3.7[b]` Use the firewall's internal NTP relay, synchronized to the approved NIST time service.
- `3.3.9[a]` Named Sentinel administrator and backup security lead may manage logging. Analysts receive read access.

## 04-CM | Approved baseline and change log

- `3.4.2[a]` Intune requires BitLocker, Defender and 15-minute lock. PDM uses the local account and Windows baseline. PA-440 denies unapproved inter-zone traffic.
- `3.4.5[a]` The IT manager and escorted service technicians may access the locked rack for an approved change.
- `3.4.5[e]` Approved named change admins use separate admin accounts with time-bounded elevation where supported.
- `3.4.6[a]` Enable endpoint security, identity, approved enclave apps, PDM vault access, logging, and managed updates.
- `3.4.7[a]` Windows 11, Defender, Edge, Microsoft 365 Apps, SolidWorks PDM, and approved management agents.
- `3.4.7[b]` Block unapproved executables with App Control. Security lead approves time-limited exceptions by ticket.
- `3.4.7[d]` Identity, drawing editing, approved CUI exchange, traveler processing, security monitoring, and software updates.
- `3.4.7[e]` Disable peer file sharing, consumer cloud sync, guest sign-in, and unapproved remote administration.
- `3.4.7[g]` Allow only documented host pairs for TCP 443, TCP 3030 for PDM, and UDP 53 and 123 to approved DNS and time relays.
- `3.4.7[h]` Deny ports outside the approved PA-440 and host firewall rules unless a change ticket authorizes a temporary rule.
- `3.4.7[j]` HTTPS, PDM vault traffic on the CAD segment, DNS to approved resolvers, and NTP to the internal relay.
- `3.4.7[k]` Deny Telnet, FTP, SMBv1, and any protocol outside the approved flow list.
- `3.4.7[m]` Entra sign-in, vault, endpoint protection, update delivery, DNS, time sync, and Sentinel event forwarding.
- `3.4.7[n]` Disable unused print, discovery, and legacy remote access services on enclave hosts.
- `3.4.8[a]` Allowlist by approved publisher or signed file hash. Deny execution by default.
- `3.4.8[b]` Permit the CM baseline's signed Microsoft, reseller-approved SolidWorks, and management packages.
- `3.4.9[a]` Remove local install rights from standard users. IT approves software in a ticket and distributes it through Intune or the CAD maintenance process.

## 05-IA | Identity standard and access review

- `3.5.5[a]` Never reassign a personal identifier.
- `3.5.6[a]` Disable inactive personal accounts after 45 days unless the system owner approved a documented leave exception.
- `3.5.7[a]` Minimum 14 characters. Require at least three of uppercase, lowercase, numeral, and symbol in the local password baseline.
- `3.5.7[b]` Require at least four characters to change for accounts subject to local password rotation.
- `3.5.8[a]` Prevent reuse of the previous 24 passwords on accounts governed by the local policy.

## 06-IR | Incident Response

**Nora, security lead:** The March tabletop record includes a simulated
misdirected drawing. The response team traced the transfer ticket, preserved
Sentinel events and documented the escalation decision.

## 07-MA | Maintenance

**Dana:** The last PDM maintenance ticket names the technician, the approved
window, the patch list, the vault backup and the operator who closed the work.

## 08-MP | Media Protection

**Luis:** The encrypted CAD backup media inventory has serial numbers and a
checkout record. The cabinet key is on the facilities restricted-access list.

## 09-PS | Personnel Security

- `3.9.2[a]` HR opens a ticket before separation or transfer. IT disables access and revokes sessions at the effective time, removes old role grants, and records completion. Immediate terminations are handled at notification.

## 10-PE | Physical Protection

**Ren, facilities lead:** The alternate-site rules cover managed remote laptops.
Facilities logs access to the locked rack and escorts visitors.

- `3.10.6[a]` At alternate sites, use a managed encrypted laptop with MFA and approved VPN, prevent screen viewing, and prohibit printing or storing CUI on personal devices.

## 11-RA | Risk Assessment

- `3.11.1[a]` Assess risk annually and within 30 days of a material boundary change.
- `3.11.2[a]` Scan internet-facing services weekly, internal hosts monthly, and affected systems after new critical advisories.

## 12-CA | Security Assessment

- `3.12.1[a]` Test security controls annually and after substantial changes to their implementation.
- `3.12.4[g]` Review the SSP every quarter and update it within 30 days of an approved boundary change.

## 13-SC | System and Communications Protection

- `3.13.1[a]` External boundary includes PA-440 outside interfaces, approved VPN entry, GCC High tenant ingress, and named CUI SaaS gateways.
- `3.13.1[b]` Use separate PA-440 zones for managed workstations, the CAD vault, the machine network, and internet-facing services.
- `3.13.9[a]` Terminate inactive VPN and administrative network sessions after 30 minutes.

## 14-SI | System and Information Integrity

- `3.14.1[a]` Review vendor alerts and identify affected systems within one business day of notice.
- `3.14.1[c]` Report confirmed flaws to the system owner in one business day and escalate actively exploited flaws immediately.
- `3.14.1[e]` Correct critical flaws within 7 calendar days, high within 30, and moderate within 60. Track approved exceptions with a due date.
- `3.14.5[a]` Run Defender quick scans daily and full scans weekly. Scan files on access.
- `3.14.7[a]` Authorize contract manufacturing, drawing review, controlled supplier exchange, job scheduling, and security administration.

## Asset exception decisions

**Dana:** The lockout we tested is already in service. The rest of these entries
describe the target configuration or the evidence we still need to verify.

CAD server decisions:

- `3.1.1[d] 3.5.2[a] 3.5.5[b] 3.5.6[b]` Use named local PDM accounts, reconcile them to the approved access register monthly, disable after 45 inactive days, and retain retired identifiers on the register.
- `3.1.1[e]` Run the vault and backup jobs under separate approved local service accounts with interactive logon disabled.
- `3.1.1[f] 3.5.2[c]` Limit vault connections to inventory-approved laptops on the CAD subnet and authenticate endpoints with machine certificates on the segment gateway.
- `3.1.2[b] 3.8.2[a]` Use PDM vault groups to grant read, check-in, and release permissions by role and restrict encrypted backup access to named backup operators.
- `3.1.4[c] 3.1.5[b] 3.1.5[d] 3.1.6[b] 3.1.7[c] 3.13.3[c]` Separate vault reviewers from release operators. Use a dedicated local admin group and separate admin accounts for privileged functions. Deny those functions to vault users.
- `3.1.8[b]` Local Windows account policy: 10 failed attempts, 15-minute lockout
- `3.1.9[b]` Set the approved Windows interactive logon banner through Local Group Policy and verify it at the console and the maintenance session entry.
- `3.1.10[b] 3.1.10[c]` Local Windows Group Policy: 15 minutes idle lock and blank lock display
- `3.1.11[b]` End idle RDP sessions after 30 minutes in Local Group Policy. During offboarding, disable the local account and end any active session.
- `3.1.12[c] 3.1.15[c] 3.1.15[d] 3.7.5[a]` Restrict maintenance connections to the MFA-protected VPN and approved jump host. Use named admin accounts and record the commands and security information authorized in the change ticket.
- `3.1.18[b] 3.1.18[c] 3.8.7[a] 3.8.8[a]` Deny mobile and removable devices in local device policy. Allow inventory-tagged encrypted backup drives by serial number and forward device events to Sentinel.
- `3.1.19[b] 3.8.6[a]` Require BitLocker To Go on approved portable backup media and record the drive and custodian at each handoff.
- `3.1.20[f]` Reject access from outside the approved CAD subnet and management jump host. Use the approved portal to transfer CUI out of the enclave.
- `3.3.3[c]` After quarterly log review, update and export the server's local Advanced Audit Policy and record the change in the Sentinel source inventory.
- `3.3.8[a] 3.3.8[b] 3.3.8[c] 3.3.8[d] 3.3.8[e] 3.3.8[f] 3.3.9[b]` Restrict access to Windows event channels and logging tools to the named audit administrators. Forward events to Sentinel storage with separate controls on modification and deletion.
- `3.4.2[b] 3.4.6[b] 3.4.7[f] 3.4.7[o]` Apply the signed local baseline at the console. Enable the vault and approved management services and disable print, discovery, and legacy remote access.
- `3.4.7[c] 3.4.8[b] 3.4.8[c] 3.4.9[b] 3.4.9[c]` Apply a local App Control allowlist for signed Windows, PDM, and management packages. Restrict installs to named admins and forward install and block events to Sentinel.
- `3.4.7[i] 3.4.7[l] 3.13.6[a] 3.13.6[b]` Deny traffic by default in Windows Firewall. Allow only the approved vault, jump host, time, DNS, and logging flows by host, port, and protocol.
- `3.5.3[b]` Pilot a supported local Windows logon provider with a hardware-backed second factor for named CAD administrators, including a test of offline console logon.
- `3.5.3[c] 3.5.3[d] 3.5.4[a]` Require hardware-backed challenge-response MFA at the segment access gateway for admin and user network access. Block direct network paths to the CAD server.
- `3.5.7[c] 3.5.7[d] 3.5.8[b]` Enforce the password baseline in local account policy and pilot a password filter for the four-character change rule. Retain 24 previous passwords.
- `3.5.9[a]` Provision initial passwords with the local user-must-change-password flag and log the approved handoff.
- `3.5.10[a] 3.5.10[b]` Restrict access to the Windows credential store and require encrypted logon channels. Disable cleartext credential protocols.
- `3.7.2[a] 3.7.2[c]` Match named maintenance operators and signed tools to the approved maintenance ticket. Restrict tools to the maintenance directory and approved admin roles.
- `3.9.2[b] 3.9.2[c]` Add a PDM and local-account checklist to HR's change ticket. End affected sessions, revoke prior vault grants and credentials, and record the verification.
- `3.13.4[a]` Set explicit PDM directory ACLs for scratch and export locations. Clear approved temporary export areas at session close and verify permissions between roles.
- `3.13.10[a] 3.13.10[b]` Generate keys during BitLocker enrollment and escrow recovery material in the restricted key vault. Track owners and rotate after compromise or recovery.
- `3.13.11[a] 3.13.16[a]` Encrypt CAD volumes and backups and restrict vault file access to named roles. Verify the deployed cryptographic module and configuration against the applicable FIPS validation before crediting implementation.
- `3.13.12[b] 3.13.12[c] 3.13.14[a]` Fit no camera or microphone to the CAD server, disable device redirection and conferencing services, and block VoIP in the CAD segment.
- `3.13.13[a]` Block unapproved scripts, unsigned macros, and browser-based active content in the PDM console baseline.
- `3.14.3[c]` Assign Sentinel CAD alerts to the on-call IT manager and record containment, patching, or the approved exception in the incident ticket.

ERP decisions:

- `3.1.2[b] 3.1.5[b]` JobBOSS2 Cloud ERP local Planner, Operator and Quality grants with monthly role review. Limit configuration administration to the separate, approved ERP admin account.
