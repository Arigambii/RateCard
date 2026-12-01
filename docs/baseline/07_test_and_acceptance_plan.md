# Test and acceptance plan

07 | v0.1 | 27 November 2026 | Draft for approval

Requirements traceability, test strategy and release gates. Each test records build, platform, environment, evidence, result, defect ID and reviewer. The cases below are baseline suites; no tests have yet been executed.

## Traceability matrix

| Suite | Requirements | Scope | Expected behaviour / negative check |

| --- | --- | --- | --- |

| T-AUTH | AUTH-001–012 | P0 subset | Unverified accounts cannot publish or initiate contact; sign-in must map to one internal user ID. Account linking requires proof of control; deletion revokes sessions. |

| T-PROF | PROF-001–018 | P0 subset | Draft profiles are private; publication requires handle, display name and classification. Handle uniqueness is case-insensitive. Private modules are excluded from public API and search. |

| T-ORG | ORG-001–012 | P0 subset | Creator becomes sole owner at MVP; organisation actions must check membership on every write. An owner may manage several organisations; ownership transfer is a controlled operation. |

| T-PORT | PORT-001–016 | P0 subset | Project types include campaign, venture and other work. Media stays quarantined until validated. Self-reported metrics and client names are not proof of endorsement. |

| T-RATE | RATE-001–015 | P0 subset | Use integer minor units and ISO currency; quote-only price is null. Search by price only on visible rates of matching currency and unit. Never expose restricted price in search snippets. |

| T-DISC | DISC-001–016 | P0 subset | Search includes published, discoverable, permitted profiles only. Pagination is stable; blocked identities are excluded for signed-in users. Results distinguish persons and organisations. |

| T-NET | NET-001–013 | P0 subset | One unordered identity pair has one current relationship. No self-connections. Blocking cancels pending requests, prevents new contact and removes the pair from discovery for authenticated actors. |

| T-MSG | MSG-001–017 | P0 subset | Only participants may read. A pending request allows one initial text; further messages require acceptance. Blocking prevents new sends; existing history remains subject to retention and access policy. |

| T-FEED | FEED-001–013 | Deferred | Post access inherits the audience rule; shared restricted projects must not become public. Provide reporting and deletion. Feed deferred, not needed for networking MVP. |

| T-OPP | OPP-001–015 | Deferred | Only authorised publisher can change opportunity or application state. Closed or expired opportunities cannot accept new applications. No guaranteed payment in phase 1. |

| T-SOC | SOC-001–012 | P0 subset | Metric records include source, observation time and verification status. External tokens are encrypted server-side; failed sync must not silently mark stale data verified. |

| T-REP | REP-001–011 | P0 subset | Email verification is not identity verification. Only authorised reviewers or proven evidence can change verification state. Appeals and revocation are supported operationally. |

| T-NOT | NOT-001–011 | P0 subset | Persist notification before asynchronous delivery; deduplicate by event and recipient. Push previews omit sensitive information by default. Security notices are not marketing. |

| T-PRIV | PRIV-001–012 | P0 subset | Audience rules enforced at API/database, search, caches and media access. Export is owner-only and expires. Delete workflow records legal retention exceptions without exposing deleted profile. |

| T-ADM | ADM-001–016 | P0 subset | Separate administrator role and mandatory MFA; audit actor, action, target, time and reason. No unrestricted access to private messages; only reported evidence and approved investigations. |

| T-COM | COM-001–013 | Deferred | Future payment provider owns card details. Webhooks must be signed and idempotent. App store billing and local tax treatment must be validated before release. |

| T-CROSS | CROSS-001–013 | P0 subset | Server is authoritative; conflict response on stale edits. Web fallback for deep links. Native upload permissions requested in context. All three clients pass the same access control tests. |

## Critical end-to-end cases

| Test ID | Scenario / steps | Expected result |

| --- | --- | --- |

| E2E-01 | Register on web; verify; sign in on iOS and Android. | Same user/profile; invalid credentials rejected. |

| E2E-02 | Create draft; duplicate handle; publish; open public link. | Conflict for duplicate; draft hidden; public profile accessible. |

| E2E-03 | Create organisation; switch actor; attempt unauthorised org write. | Owner succeeds; other account denied; audit identity accurate. |

| E2E-04 | Upload photo/video; send wrong MIME and oversize file. | Valid media ready; invalid rejected; quarantine never public. |

| E2E-05 | Create rate, set restricted; search as guest and unauthorised user. | No leak in response, cache, search or media; permitted actor sees rate. |

| E2E-06 | Search by skill, city, matching price unit; paginate. | Correct scoped results; no duplicate or hidden profiles. |

| E2E-07 | Send duplicate/crossed request; accept; remove; block. | Single pair; legal transitions; block prevents future requests. |

| E2E-08 | Message nonconnection; retry send; attempt second send before accept. | One initial request; no duplicates; second denied until acceptance. |

| E2E-09 | Receive message on other device; mark read; mute. | Unread sync; mute controls push; content only participant-accessible. |

| E2E-10 | Report message; moderator resolves; standard user accesses admin API. | Scoped evidence; audit; ordinary user denied. |

| E2E-11 | Change privacy then request export/deletion; access old URLs. | Visibility removed, export protected, deletion workflow tracked. |

| E2E-12 | Open shared URL on installed and uninstalled devices. | App link resolves correctly; web fallback works. |

| E2E-13 | Suspend user mid-session; attempt authenticated write. | Restricted actions fail and sessions revoked as appropriate. |

## Test layers and entry / exit criteria

| Layer | Coverage / gate |

| --- | --- |

| Unit | Domain transitions, pricing validation, visibility policy and authorisation; target ≥ 80% branch coverage for critical domain logic. |

| Integration | Real PostgreSQL constraints, RLS, transactions, auth, storage, outbox retries and migrations. |

| Contract | Schema validation, API errors, version compatibility, generated clients; consumer tests on all platforms. |

| End-to-end | Critical journeys on desktop web, mobile web, physical iOS and Android; test weak network and offline recovery. |

| Security | Role/actor tampering, unauthorised object IDs, session revocation, upload abuse, public cache leakage, rate limits. |

| Performance | NFR load and synthetic mobile profile tests; slow queries and resource budgets. |

| Accessibility | Keyboard, focus, semantic labels, screen readers, contrast, dynamic font sizing and reduced motion. |

| Operational | Restore drill, failed deployment rollback, alert delivery and moderation/deletion runbook. |

Entry: approved P0 requirements, stable staging build, test users/fixtures, test data isolated from production, device matrix and acceptance cases mapped. Exit: all P0 acceptance cases pass on applicable platforms; no unresolved critical/high security or severity-1/2 defects; accessibility/performance gates met or explicitly waived by owner; backup restore proven; privacy and store review completed. Release owner records sign-off and rollback trigger.

## Defect policy

Severity 1: outage, data loss or severe security exposure; blocks release. Severity 2: core journey broken or material permission failure; blocks release. Severity 3: limited functional defect with workaround; documented owner acceptance. Severity 4: cosmetic; backlog. Re-test fixes and related regression suites.
