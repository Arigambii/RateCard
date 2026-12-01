# Functional requirements specification

01 | v0.1 | 27 November 2026 | Draft for approval

Baseline of the previously discussed 17 modules. Each requirement has a stable identifier and priority: P0 launch, P1 expansion, P2 commercial, P3 strategic. All priorities remain proposed until approved.

## Actors and access

Guest: public read only. Individual: own profile, permitted network and messages. Organisation owner: organisation identity and permitted actions. Platform moderator: reports and scoped moderation. Platform administrator: configuration and access management. Organisation multi-member permissions are P1; owner enforcement is P0.

## Acceptance convention

Every requirement must have a positive and negative test before release. Module acceptance rules below are minimum cross-cutting conditions; field-level constraints are specified in the data dictionary. Where P1/P2 work is not implemented, interfaces must not advertise it as functional.

| Priority | Count |

| --- | --- |

| P0 | 120 |

| P1 | 74 |

| P2 | 39 |

| P3 | 2 |

## FR-01 | Identity and authentication

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| AUTH-001 | Register using email and password | P0 |

| AUTH-002 | Sign in using Google or Apple | P0 |

| AUTH-003 | Verify email addresses | P0 |

| AUTH-004 | Reset forgotten passwords | P0 |

| AUTH-005 | Maintain authenticated sessions across devices | P0 |

| AUTH-006 | Select multiple professional classifications | P0 |

| AUTH-007 | Create and manage organisation profiles | P0 |

| AUTH-008 | Switch between personal and managed organisation profiles | P0 |

| AUTH-009 | Delete or deactivate an account | P0 |

| AUTH-010 | Enable MFA | P1 |

| AUTH-011 | Support biometric authentication on mobile | P1 |

| AUTH-012 | View and revoke active device sessions | P1 |

### Business rules and acceptance conditions

Unverified accounts cannot publish or initiate contact; sign-in must map to one internal user ID. Account linking requires proof of control; deletion revokes sessions.

## FR-02 | Professional profiles

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| PROF-001 | Create and edit a professional profile | P0 |

| PROF-002 | Assign unique username and profile URL | P0 |

| PROF-003 | Upload profile picture and cover image | P0 |

| PROF-004 | Add professional headline | P0 |

| PROF-005 | Add biography | P0 |

| PROF-006 | Specify geographic location | P0 |

| PROF-007 | Add industries, skills and specialisations | P0 |

| PROF-008 | Add external website and social links | P0 |

| PROF-009 | Configure availability | P0 |

| PROF-010 | Configure profile and module visibility | P0 |

| PROF-011 | Share profile externally | P0 |

| PROF-012 | Enable or disable optional sections | P0 |

| PROF-013 | Display profile completeness | P1 |

| PROF-014 | Generate profile QR code | P1 |

| PROF-015 | Customise appearance | P1 |

| PROF-016 | View profile analytics | P1 |

| PROF-017 | Export profile PDF | P1 |

| PROF-018 | Request profile verification | P1 |

### Business rules and acceptance conditions

Draft profiles are private; publication requires handle, display name and classification. Handle uniqueness is case-insensitive. Private modules are excluded from public API and search.

## FR-03 | Organisations

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| ORG-001 | Create organisation profile | P0 |

| ORG-002 | Upload logo and cover | P0 |

| ORG-003 | Add description, industry and location | P0 |

| ORG-004 | Associate founder or owner | P0 |

| ORG-005 | Add website and contact details | P0 |

| ORG-006 | Publish portfolios and projects | P0 |

| ORG-007 | Connect and communicate as organisation | P0 |

| ORG-008 | Invite additional administrators | P1 |

| ORG-009 | Assign organisation-level permissions | P1 |

| ORG-010 | Publish opportunities | P1 |

| ORG-011 | Verify business ownership | P1 |

| ORG-012 | Manage multiple brands | P2 |

### Business rules and acceptance conditions

Creator becomes sole owner at MVP; organisation actions must check membership on every write. An owner may manage several organisations; ownership transfer is a controlled operation.

## FR-04 | Portfolio and campaigns

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| PORT-001 | Create, edit and delete projects | P0 |

| PORT-002 | Add title and description | P0 |

| PORT-003 | Upload photographs | P0 |

| PORT-004 | Upload videos | P0 |

| PORT-005 | Link external content | P0 |

| PORT-006 | Associate clients or brands | P0 |

| PORT-007 | Specify project dates and duration | P0 |

| PORT-008 | Specify role and responsibilities | P0 |

| PORT-009 | Categorise projects | P0 |

| PORT-010 | Configure visibility | P0 |

| PORT-011 | Feature selected projects | P0 |

| PORT-012 | Add campaign performance metrics | P0 |

| PORT-013 | Tag collaborators | P1 |

| PORT-014 | Request client verification | P1 |

| PORT-015 | Attach testimonials | P1 |

| PORT-016 | Display shared project across profiles | P1 |

### Business rules and acceptance conditions

Project types include campaign, venture and other work. Media stays quarantined until validated. Self-reported metrics and client names are not proof of endorsement.

## FR-05 | Services and rate cards

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| RATE-001 | Create and manage services | P0 |

| RATE-002 | Add descriptions and deliverables | P0 |

| RATE-003 | Assign fixed pricing | P0 |

| RATE-004 | Assign hourly, daily or project pricing | P0 |

| RATE-005 | Configure starting prices | P0 |

| RATE-006 | Configure quotation-only services | P0 |

| RATE-007 | Specify currency | P0 |

| RATE-008 | Configure pricing visibility | P0 |

| RATE-009 | Create bundled packages | P1 |

| RATE-010 | Define terms and turnaround times | P1 |

| RATE-011 | Generate PDF rate cards | P1 |

| RATE-012 | Receive service-specific enquiries | P1 |

| RATE-013 | Generate quotations | P2 |

| RATE-014 | Accept bookings | P2 |

| RATE-015 | Maintain price history | P2 |

### Business rules and acceptance conditions

Use integer minor units and ISO currency; quote-only price is null. Search by price only on visible rates of matching currency and unit. Never expose restricted price in search snippets.

## FR-06 | Discovery

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| DISC-001 | Search professionals by name | P0 |

| DISC-002 | Search organisations by name | P0 |

| DISC-003 | Search professional classifications | P0 |

| DISC-004 | Search skills and services | P0 |

| DISC-005 | Filter geographic location | P0 |

| DISC-006 | Filter industry | P0 |

| DISC-007 | Filter availability | P0 |

| DISC-008 | Filter visible service pricing | P0 |

| DISC-009 | Recommend professionals | P1 |

| DISC-010 | Save shortlists | P1 |

| DISC-011 | Save search criteria | P1 |

| DISC-012 | Filter verification | P1 |

| DISC-013 | Search portfolio projects | P1 |

| DISC-014 | Filter audience demographics | P2 |

| DISC-015 | Intelligent matching | P3 |

| DISC-016 | Natural-language search | P3 |

### Business rules and acceptance conditions

Search includes published, discoverable, permitted profiles only. Pagination is stable; blocked identities are excluded for signed-in users. Results distinguish persons and organisations.

## FR-07 | Networking

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| NET-001 | Send connection requests | P0 |

| NET-002 | Accept or decline requests | P0 |

| NET-003 | Withdraw pending requests | P0 |

| NET-004 | Remove existing connections | P0 |

| NET-005 | View professional networks | P0 |

| NET-006 | Display mutual connections | P0 |

| NET-007 | Block and unblock accounts | P0 |

| NET-008 | Configure request permissions | P0 |

| NET-009 | Follow without mutual connection | P1 |

| NET-010 | Recommend connections | P1 |

| NET-011 | Request introductions | P1 |

| NET-012 | Create networking groups | P2 |

| NET-013 | Create industry communities | P2 |

### Business rules and acceptance conditions

One unordered identity pair has one current relationship. No self-connections. Blocking cancels pending requests, prevents new contact and removes the pair from discovery for authenticated actors.

## FR-08 | Messaging

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| MSG-001 | Initiate direct conversations | P0 |

| MSG-002 | Send and receive text | P0 |

| MSG-003 | Deliver messages near real time | P0 |

| MSG-004 | Display history | P0 |

| MSG-005 | Display unread counts | P0 |

| MSG-006 | Send non-connection message requests | P0 |

| MSG-007 | Accept or decline requests | P0 |

| MSG-008 | Configure permissions | P0 |

| MSG-009 | Mute conversations | P0 |

| MSG-010 | Report messages | P0 |

| MSG-011 | Send images and documents | P1 |

| MSG-012 | Display typing indicators | P1 |

| MSG-013 | Display read receipts | P1 |

| MSG-014 | Create group conversations | P1 |

| MSG-015 | Send voice notes | P2 |

| MSG-016 | Send structured commercial enquiries | P1 |

| MSG-017 | Schedule meetings | P2 |

### Business rules and acceptance conditions

Only participants may read. A pending request allows one initial text; further messages require acceptance. Blocking prevents new sends; existing history remains subject to retention and access policy.

## FR-09 | Professional activity

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| FEED-001 | Publish professional updates | P1 |

| FEED-002 | Publish photos and videos | P1 |

| FEED-003 | Share completed projects | P1 |

| FEED-004 | Announce ventures | P1 |

| FEED-005 | Announce availability | P1 |

| FEED-006 | React | P1 |

| FEED-007 | Comment | P1 |

| FEED-008 | Repost | P1 |

| FEED-009 | Tag professionals | P1 |

| FEED-010 | Configure visibility | P1 |

| FEED-011 | View chronological activity | P1 |

| FEED-012 | View personalised activity | P2 |

| FEED-013 | Promote content | P2 |

### Business rules and acceptance conditions

Post access inherits the audience rule; shared restricted projects must not become public. Provide reporting and deletion. Feed deferred, not needed for networking MVP.

## FR-10 | Opportunities

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| OPP-001 | Publish collaboration requests | P1 |

| OPP-002 | Publish brand briefs | P1 |

| OPP-003 | Publish freelance projects | P1 |

| OPP-004 | Specify required skills | P1 |

| OPP-005 | Specify budgets | P1 |

| OPP-006 | Specify deadlines | P1 |

| OPP-007 | Apply | P1 |

| OPP-008 | Shortlist applicants | P1 |

| OPP-009 | Invite professionals | P1 |

| OPP-010 | Accept or decline applications | P1 |

| OPP-011 | Track status | P1 |

| OPP-012 | Match opportunities | P2 |

| OPP-013 | Negotiate terms | P2 |

| OPP-014 | Manage deliverables | P2 |

| OPP-015 | Generate agreements | P2 |

### Business rules and acceptance conditions

Only authorised publisher can change opportunity or application state. Closed or expired opportunities cannot accept new applications. No guaranteed payment in phase 1.

## FR-11 | Social integrations

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| SOC-001 | Link social profiles | P0 |

| SOC-002 | Manually specify audience statistics | P0 |

| SOC-003 | Distinguish self-reported and verified metrics | P0 |

| SOC-004 | Connect Instagram | P1 |

| SOC-005 | Connect TikTok | P1 |

| SOC-006 | Connect YouTube | P1 |

| SOC-007 | Retrieve follower statistics | P1 |

| SOC-008 | Retrieve engagement metrics | P1 |

| SOC-009 | Retrieve audience demographics | P2 |

| SOC-010 | Display historical growth | P2 |

| SOC-011 | Generate reports | P2 |

| SOC-012 | Synchronise statistics | P2 |

### Business rules and acceptance conditions

Metric records include source, observation time and verification status. External tokens are encrypted server-side; failed sync must not silently mark stale data verified.

## FR-12 | Reputation

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| REP-001 | Display email verification where appropriate | P0 |

| REP-002 | Report fraudulent profiles | P0 |

| REP-003 | Request identity verification | P1 |

| REP-004 | Verify businesses | P1 |

| REP-005 | Request recommendations | P1 |

| REP-006 | Endorse skills | P1 |

| REP-007 | Verify campaign participation | P1 |

| REP-008 | Publish testimonials | P1 |

| REP-009 | Respond to reviews | P2 |

| REP-010 | Display verified transactions | P2 |

| REP-011 | Detect manipulation | P2 |

### Business rules and acceptance conditions

Email verification is not identity verification. Only authorised reviewers or proven evidence can change verification state. Appeals and revocation are supported operationally.

## FR-13 | Notifications

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| NOT-001 | Notify of connection requests | P0 |

| NOT-002 | Notify of accepted connections | P0 |

| NOT-003 | Notify of new messages | P0 |

| NOT-004 | Provide notification centre | P0 |

| NOT-005 | Send mobile pushes | P0 |

| NOT-006 | Configure preferences | P0 |

| NOT-007 | Send security emails | P0 |

| NOT-008 | Notify of opportunity applications | P1 |

| NOT-009 | Notify of relevant opportunities | P1 |

| NOT-010 | Send activity summaries | P2 |

| NOT-011 | Synchronise read status | P0 |

### Business rules and acceptance conditions

Persist notification before asynchronous delivery; deduplicate by event and recipient. Push previews omit sensitive information by default. Security notices are not marketing.

## FR-14 | Privacy and account security

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| PRIV-001 | Configure public or restricted profile access | P0 |

| PRIV-002 | Control contact visibility | P0 |

| PRIV-003 | Control rate visibility | P0 |

| PRIV-004 | Control portfolio visibility | P0 |

| PRIV-005 | Control messaging permissions | P0 |

| PRIV-006 | Block accounts | P0 |

| PRIV-007 | Configure indexing preferences | P0 |

| PRIV-008 | Download personal data | P0 |

| PRIV-009 | Request permanent deletion | P0 |

| PRIV-010 | Record terms and privacy acceptance | P0 |

| PRIV-011 | Manage marketing consent | P0 |

| PRIV-012 | Configure network visibility | P1 |

### Business rules and acceptance conditions

Audience rules enforced at API/database, search, caches and media access. Export is owner-only and expires. Delete workflow records legal retention exceptions without exposing deleted profile.

## FR-15 | Platform administration

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| ADM-001 | Provide restricted admin portal | P0 |

| ADM-002 | Search and manage users | P0 |

| ADM-003 | Search and manage organisations | P0 |

| ADM-004 | Suspend and reinstate | P0 |

| ADM-005 | Review reports | P0 |

| ADM-006 | Remove violating content | P0 |

| ADM-007 | Manage professional classifications | P0 |

| ADM-008 | Manage industries and service categories | P0 |

| ADM-009 | Maintain audit logs | P0 |

| ADM-010 | Assign admin permissions | P0 |

| ADM-011 | Review deletion requests | P0 |

| ADM-012 | Manage verifications | P1 |

| ADM-013 | View growth analytics | P1 |

| ADM-014 | Manage feature flags | P1 |

| ADM-015 | Manage plans | P2 |

| ADM-016 | Manage disputes | P2 |

### Business rules and acceptance conditions

Separate administrator role and mandatory MFA; audit actor, action, target, time and reason. No unrestricted access to private messages; only reported evidence and approved investigations.

## FR-16 | Commerce

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| COM-001 | Subscribe to premium plans | P2 |

| COM-002 | Manage subscription billing | P2 |

| COM-003 | Enforce entitlements | P2 |

| COM-004 | Promote profiles | P2 |

| COM-005 | Promote opportunities | P2 |

| COM-006 | Generate quotations | P2 |

| COM-007 | Generate invoices | P2 |

| COM-008 | Facilitate payments | P2 |

| COM-009 | Maintain transaction history | P2 |

| COM-010 | Facilitate payouts | P2 |

| COM-011 | Manage refunds and disputes | P2 |

| COM-012 | Provide analytics | P2 |

| COM-013 | Support multiple currencies | P2 |

### Business rules and acceptance conditions

Future payment provider owns card details. Webhooks must be signed and idempotent. App store billing and local tax treatment must be validated before release.

## FR-17 | Cross-platform

| Requirement ID | The system shall… | Priority |

| --- | --- | --- |

| CROSS-001 | Authenticate with same account everywhere | P0 |

| CROSS-002 | Synchronise profiles | P0 |

| CROSS-003 | Synchronise messages and connections | P0 |

| CROSS-004 | Synchronise portfolio and rates | P0 |

| CROSS-005 | Support responsive web | P0 |

| CROSS-006 | Support native iOS interfaces | P0 |

| CROSS-007 | Support native Android interfaces | P0 |

| CROSS-008 | Share universal profile URLs | P0 |

| CROSS-009 | Open supported links in installed apps | P0 |

| CROSS-010 | Upload from galleries and cameras | P0 |

| CROSS-011 | Support native sharing | P0 |

| CROSS-012 | Save incomplete edits as drafts | P1 |

| CROSS-013 | Support limited offline access | P2 |

### Business rules and acceptance conditions

Server is authoritative; conflict response on stale edits. Web fallback for deep links. Native upload permissions requested in context. All three clients pass the same access control tests.

## Cross-module rules

| ID | Rule |

| --- | --- |

| BR-001 | One internal identity per registered account; verified linking only. |

| BR-002 | Unique public identifier per professional identity. |

| BR-003 | Multiple classifications per individual. |

| BR-004 | Multiple organisations per individual. |

| BR-005 | Classification does not confer permissions. |

| BR-006 | Rate cards optional. |

| BR-007 | Projects need no transaction. |

| BR-008 | Owner controls commercial visibility. |

| BR-009 | Mutual acceptance establishes a connection. |

| BR-010 | Non-connections use message requests. |

| BR-011 | Blocking overrides contact and connection rules. |

| BR-012 | Self-reported metrics never presented as verified. |

| BR-013 | Organisation changes require membership. |

| BR-014 | Suspensions restrict actions and revoke relevant sessions. |

| BR-015 | Privileged actions are auditable. |

| BR-016 | Uploaders attest to media rights. |

| BR-017 | Professionals set own prices. |

| BR-018 | Core networking remains free at MVP. |

| BR-019 | External social connections optional. |

| BR-020 | Authorisation enforced server-side and at data layer. |
