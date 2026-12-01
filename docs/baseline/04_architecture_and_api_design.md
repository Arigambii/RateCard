# Architecture and API design

04 | v0.1 | 27 November 2026 | Draft for approval

Proposed API-first modular monolith. The stack is a recommendation, not a verified vendor procurement decision. Keep deployment lean and avoid microservices until measured demand.

## System context

![architecture](architecture.svg)

Public web profiles use server rendering with audience-aware caching; authenticated clients use the same API. Managed identity and database (e.g. Supabase) are proposed. No privileged database key in clients. Media upload uses scoped signed URLs; worker validates before serving.

## Module boundaries and implementation

| Layer | Responsibility |

| --- | --- |

| Clients | Next.js web; Expo mobile; shared types, schema validation, API client and design tokens. Native UI stays platform-specific. |

| API | TypeScript service, /v1 routes, JWT validation, actor resolution, permission policy, validation and transactions. |

| Domains | Identity, profile, portfolio/media, commerce catalogue, search, networking, messaging, moderation and notifications. |

| Data | PostgreSQL, migrations, constraints, RLS for defence in depth; service role narrowly scoped to trusted workers. |

| Async | Transactional outbox; idempotent workers for push, email, media and deletion. Realtime authorised channels; poll fallback. |

| Deployment | Separate development, staging and production projects; GitHub PRs and CI/CD; managed secret store. |

## API conventions

HTTPS JSON; bearer token for authenticated routes; X-Actor-Id for selected professional identity, validated against ownership/membership; never trust actor ID alone. Public endpoints permit only explicitly visible fields. Cursor pagination defaults to 20, maximum 100. Use RFC 3339 UTC timestamps, UUIDs, ISO currency and integer minor units. Return 400 invalid payload, 401 unauthenticated, 403 denied, 404 hidden/not found, 409 conflict, 422 semantic validation, 429 throttled. Error body includes code, message, field errors and request_id.

Idempotency-Key on retriable creates; message client_id unique per sender. If-Match/version on profile edits. Database transactions protect relationship transitions and outbox events. Never cache a private response publicly. Version breaking API changes and maintain mobile backward compatibility.

## API inventory | MVP

| Method / route | Purpose and access | Requirements |

| --- | --- | --- |

| POST /v1/me/profile; PATCH /v1/identities/{id} | Create/edit own or authorised identity; version check | PROF-001–012 |

| GET /v1/public/profiles/{handle} | Public projection only; 404 if hidden | PROF-002, PRIV-001 |

| POST /v1/organisations | Create organisation and owner atomically | ORG-001–007 |

| GET /v1/discovery | Search authorised public/restricted records; cursor | DISC-001–008 |

| POST /v1/projects; PATCH /v1/projects/{id}; DELETE /v1/projects/{id} | Owner or authorised org member; visibility enforced | PORT-001–012 |

| POST /v1/media/uploads; POST /v1/media/{id}/complete | Scoped upload; quarantine and process | PORT-003–004 |

| POST /v1/services; PATCH /v1/services/{id}; DELETE /v1/services/{id} | Manage owned services | RATE-001–008 |

| PUT /v1/rate-cards/{id}/items | Replace ordered owned service references | RATE-001–008 |

| POST /v1/connections; PATCH /v1/connections/{id} | Request and legal state transitions only | NET-001–004 |

| GET /v1/identities/{id}/connections | Audience-aware network listing | NET-005–006 |

| POST /v1/blocks; DELETE /v1/blocks/{id} | Block/unblock as authorised actor | NET-007 |

| POST /v1/conversations; PATCH /v1/conversations/{id} | Start direct chat; recipient accepts/declines | MSG-001,006–008 |

| GET /v1/conversations/{id}/messages; POST /v1/conversations/{id}/messages | Participant only; validate request state and block | MSG-002–005 |

| PUT /v1/conversations/{id}/read; PATCH /v1/conversations/{id}/preferences | Read cursor and mute | MSG-005,009 |

| GET /v1/notifications; PUT /v1/notifications/{id}/read | Owner only; sync read state | NOT-004,011 |

| POST /v1/devices; DELETE /v1/devices/{id} | Register/revoke device token | NOT-005 |

| POST /v1/reports; PATCH /v1/admin/reports/{id} | Report and audited moderation | ADM-005, MSG-010 |

| PUT /v1/privacy; POST /v1/data-requests | Audience controls, export/deletion | PRIV-001–011 |

| PATCH /v1/admin/accounts/{id}; GET /v1/admin/audit | Privileged actions with MFA and reason | ADM-004,009 |

## Integration contracts and operational boundaries

Example send message: POST /v1/conversations/{id}/messages with {client_id: UUID, body: string}. Return 201 with {id, conversation_id, sender_id, sent_at, body}; retry returns existing resource, not duplicate. Reject blank or oversized text, blocked actor, nonparticipant or pending request exceeding allowance. On commit, insert outbox event message.created with message ID and authorised recipient reference. Worker sends generic push; realtime delivery uses participant-scoped channel.

Example discovery: GET /v1/discovery?category=photography&country=ZA&currency=ZAR&unit=day&max_amount_minor=600000&cursor=... . Filter visible services only, compare like units, return profile summary and permitted rates. Invalid filters produce 400; no matches return empty list.

## Engineering decisions to validate

| Decision | Baseline / validation |

| --- | --- |

| ADR-001 | Modular monolith + worker; revisit only at measured scaling limits. |

| ADR-002 | PostgreSQL canonical actor model; prototype constraints and RLS policies. |

| ADR-003 | Managed auth/storage; confirm region, data processing terms, pricing and portability. |

| ADR-004 | React Native/Expo plus Next.js; validate upload, auth, deep links and store builds on physical devices. |

| ADR-005 | Video external processing vs managed worker; benchmark cost and turnaround. |
