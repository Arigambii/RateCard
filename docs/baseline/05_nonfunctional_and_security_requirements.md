# Nonfunctional and security requirements

05 | v0.1 | 27 November 2026 | Draft for approval

Proposed engineering quality targets, threat model, access controls and privacy operations. Targets are planning assumptions; measure in staging before accepting them as SLAs.

## Quality attributes

| ID | Target | Verification |

| --- | --- | --- |

| NFR-001 | API p95 ≤ 500 ms for ordinary reads/writes; search p95 ≤ 800 ms excluding media upload, external providers. | Load test at 100 concurrent active users, 10 requests/s sustained. |

| NFR-002 | Public profile LCP ≤ 2.5 s at p75 on representative mobile network; progressive media. | Synthetic tests and field telemetry. |

| NFR-003 | 99.5% monthly availability target for core API; planned maintenance counted. | Synthetic probes and incident metrics. |

| NFR-004 | Initial sizing: 10k accounts, 1k daily active, 100 concurrent; test 100k profile records. | Seeded load and query-plan tests. |

| NFR-005 | RPO ≤ 24 h; RTO ≤ 8 h for MVP. | Daily encrypted backups, restore drill including object references. |

| NFR-006 | WCAG 2.2 AA as design target; native screen-reader support. | Keyboard, contrast, dynamic type, VoiceOver/TalkBack tests. |

| NFR-007 | Support current and previous two major browser versions; proposed iOS/Android minimums to be decided. | Real device matrix and CI smoke tests. |

| NFR-008 | No open critical/high exploitable security defects at launch. | Dependency, secret, SAST, DAST and manual access tests. |

| NFR-009 | All production changes via reviewed versioned migrations and CI/CD. | Release records, rollback drill. |

| NFR-010 | Structured logs, request IDs, uptime/error/latency metrics; alert on sustained failure. | Simulated incident and alert routing. |

## Access-control matrix

| Action | Guest | Individual | Org owner | Moderator / admin |

| --- | --- | --- | --- | --- |

| Read public identity | Yes | Yes | Yes | Yes |

| Edit personal profile | No | Own | Own personal | No routine edit |

| Edit organisation | No | No unless owner | Owned only | Restrict only |

| Read private rates/media | No | If permitted | If permitted | No routine access |

| Connect / send message | No | As own identity | As authorised org | As own identity only |

| Read conversation | No | Participant | Org participant via membership | Reported evidence only |

| Report content | No | Yes | Yes | Yes |

| Suspend / moderate | No | No | No | Scoped role + MFA |

| Manage roles / taxonomy | No | No | No | Admin role + MFA |

| Export / erase account | No | Own | Own account; org ownership handled | Process request; audited |

## Threat model and controls

| Threat | Required controls |

| --- | --- |

| Account takeover | Managed auth, verified email, throttling, secure session storage, admin MFA; refresh rotation and revocation. |

| IDOR / privilege escalation | Server actor checks, RLS, deny-by-default, negative tests across all routes and media URLs. |

| Spam / harassment | Request limits, block/report, message requests, cooldowns and abuse monitoring. |

| Malicious uploads | Size/type sniffing, quarantine, malware scan, metadata removal, transcode, scoped signed URLs. |

| Injection / XSS / SSRF | Parameterized queries, schema validation, output escaping, CSP, no arbitrary server URL fetches. |

| Data leakage | Private storage, audience-safe projections, no PII in logs/push, encrypted transport and at-rest storage. |

| Operational compromise | Least privilege, isolated environments, secret rotation, audited admin actions, backup restore tests. |

## Privacy and compliance workstream

South African launch requires a POPIA assessment, appropriate privacy notices, lawful processing basis, security safeguards, processor agreements, access/correction/deletion processes and incident notification procedures. This is a planning checklist, not legal advice or a compliance certification. Confirm cross-border transfers, age eligibility, retention, store policies and commercial terms with qualified reviewers before launch.

| Data class | Proposed handling / retention (approval required) |

| --- | --- |

| Public profile / portfolio | User-controlled visibility; remove from serving immediately on deletion; purge search/cache; confirm copyright rights. |

| Private messages | Participant-only; retention and deletion/anonymisation policy must be approved; report evidence separately restricted. |

| Account and consent | Store minimal data; retain consent record as justified by legal review. |

| Operational logs | Proposed 30 days, redact PII and tokens; access limited. |

| Audit and abuse evidence | Proposed 12 months subject to legal review and documented holds. |

| Backups | Proposed rolling 30 days; prevent restoration from reactivating deleted accounts; reconcile deletion tombstones. |

| Exports | Reauthentication; private expiring download; proposed 24-hour link. |

## Incident and recovery runbook

Detect and classify → assign incident lead → contain (revoke keys, isolate services) → preserve scoped evidence → assess impacted data and notification duties → recover from tested backup → verify authorisation and deletion reconciliation → postmortem and tracked actions. Define escalation contacts before production.
