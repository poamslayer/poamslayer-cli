# Acme Precision Machining | Meeting 1, March 4

Synthetic discovery transcript. The company and its deployment details in this
example are fictional.

**Consultant:** Where does the drawing package go after a prime sends it?

**Dana, IT manager:** It lands in Exchange Online in our Microsoft 365 GCC High
tenant. Engineering uses the SharePoint Online Engineering Library and the Teams
Program Workspace. JobBOSS2 Cloud ERP holds job travelers with controlled drawing
references. The Controlled File Transfer Portal is how we return packages to the
prime. All five use Entra ID SSO. JobBOSS2 still has its own Planner and Operator
roles. I can show you the grants next week. We still need to confirm which
contract and service documents cover the ERP and transfer portal.

**Consultant:** What endpoints are in scope?

**Dana:** Twenty-five Windows 11 laptops in engineering and production. Intune
manages them, Defender for Endpoint protects them, and we send Entra, M365,
endpoint, firewall and application logs to Microsoft Sentinel in Azure Government.
The Palo Alto PA-440 separates office, CAD and machine networks. Shop equipment
receives work instructions at controlled stations. We need to check whether any
machines can cache those files before we finalize the boundary.

**Luis, engineering lead:** The SolidWorks PDM server is in the locked rack in the
shop office. It uses local accounts. Intune has never managed it. Dana applies
the Windows settings at the console. It does have Defender and sends Windows
events to Sentinel.

**Consultant:** What is the laptop session lock policy?

**Dana:** Fifteen minutes of inactivity in Access Control Policy section 4.2.
The Intune laptop profile is set to fifteen. I haven't checked whether the CAD
server hides the last drawing when it locks.

**Consultant:** How do you tell who is authorized to use the enclave?

**Dana:** I can give you an Entra user export today. Let me check with the service
desk for the original approvals. We have the HR and facilities leads booked for
next week. They can confirm offboarding and alternate-site rules.
