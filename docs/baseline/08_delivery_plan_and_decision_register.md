# Delivery plan and decision register

08 | v0.1 | 27 November 2026 | Draft for approval

Stage-gated implementation plan, dependencies, risks and approval checklist. No calendar commitments are made without team capacity and budget.

## Milestones and exit gates

| Stage | Deliverables / workstream | Exit evidence |

| --- | --- | --- |

| G0 / Definition | Approve PRD, FRS, MVP scope, audience, policies and budget. | Signed baseline and decision owners. |

| G1 / Design | ERD, migrations plan, API contracts, UX wireframes, threat model, vendor evaluation. | Design review and prototype auth/media/deep link. |

| G2 / Foundation | Monorepo, CI/CD, environments, secrets, auth, common identity, RLS, observability. | Staging deploy and security smoke tests. |

| G3 / Profile vertical slice | Publish profile, projects, media, rates, organisation switch and public URL. | E2E-01–05 pass on web; mobile API smoke. |

| G4 / Network vertical slice | Discovery, connections, direct messages, blocks, reports, notifications. | E2E-06–10 pass; load and abuse tests. |

| G5 / Mobile and operations | Native UX, uploads, push, deep links, admin, data requests. | Physical iOS/Android tests, E2E-11–13, restore. |

| G6 / Private beta | Invite initial creators and brands, gather feedback, fix defects. | Release checklist, privacy/store approval and beta feedback. |

| G7 / Public launch | Production deployment, monitoring, support and incident ownership. | Go/no-go approval and rollback plan. |

## Development workflow

Backlog items reference requirement IDs; each includes user story, acceptance tests, permission rules, schema/API impact and design reference. Definition of ready: reviewed scope and dependencies. Definition of done: reviewed code, automated tests, documentation, telemetry, no secret exposure, migration/rollback plan and staging acceptance.

## Risk register

| Risk | Impact / likelihood | Mitigation / owner |

| --- | --- | --- |

| Two-sided adoption | High / high | Start with shareable creator profiles and small brand cohort; product owner. |

| Overly broad MVP | High / high | Gate P1/P2, vertical slices, review launch scope; product owner. |

| Media storage/egress cost | High / medium | Quotas, compression, video pilot, budget alerts; technical lead. |

| Privacy/harassment abuse | High / high | Block/report, scoped access, moderation staffing, legal review; security/product. |

| Vendor lock-in / region | Medium / medium | Postgres migrations, adapter interfaces, export/restore tests; technical lead. |

| Store rejection | High / medium | Validate account deletion, UGC moderation, privacy and sign-in requirements; mobile lead. |

| Social API approval | Medium / high | Manual metrics MVP; never depend on third-party approvals; product. |

| Single developer capacity | High / medium | Prioritise vertical slices; staged rollout, peer reviews; project owner. |

| Data loss / outage | High / medium | Backups, restore and incident playbooks; technical lead. |

## Commercial and operating readiness

Estimate recurring costs by active users, database, storage GB, egress GB, video minutes, push/email, monitoring, domains, developer accounts and moderation hours. Model base and 10× usage; set alerts and quotas. No vendor price or account entitlement has been verified in this draft.

## Open decisions and approvals

| Decision | Proposed baseline / required action | Owner |

| --- | --- | --- |

| D-01 Product name | TBD; trademark/domain screening before branding. | Product |

| D-02 Market and audience | South Africa first; influencers/creatives as entry segment. Approve. | Product |

| D-03 Age eligibility | Proposed adults only at MVP; legal validation and enforcement design. | Product / legal |

| D-04 Visibility | Draft private; public opt-in; price visibility public/private/connections at MVP. | Product |

| D-05 Networking | Mutual connections; one message request before acceptance; approve limits. | Product |

| D-06 Org roles | Single owner MVP; multi-member delegation P1. Confirm ownership transfer. | Product / tech |

| D-07 Stack and hosting | Next.js, Expo, TypeScript, managed PostgreSQL/auth/storage; validate region and cost. | Technical |

| D-08 Media quotas | Proposed 10 MB image, 100 MB video, 60 s clip; benchmark and approve. | Technical / product |

| D-09 Retention and deletion | Approve retention schedule, backup reconciliation, consent and lawful basis. | Legal / privacy |

| D-10 Moderation | Policy, reporting categories, appeal route, staffing and SLA. | Product / legal |

| D-11 Commercial model | Free core network, monetisation later; validate with beta. | Product |

| D-12 Performance and budget | Approve NFR capacity targets, support hours, spending cap. | Product / tech |

| D-13 Release scope | All three platforms in MVP baseline; optional staggered beta, no web-only architecture. | Product |

| D-14 UI identity | Brand, design tokens, accessible prototype and user testing. | Design |

| D-15 Contracts | Complete field schemas, OpenAPI, DDL, RLS policies and test cases at G1. | Technical |

## Approval record

Product owner: __________________  Date: __________
Technical lead: __________________  Date: __________
Privacy/security reviewer: __________  Date: __________
Decision: approve / approve with conditions / revise.
