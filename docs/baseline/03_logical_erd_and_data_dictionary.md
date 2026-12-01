# Logical ERD and data dictionary

03 | v0.1 | 27 November 2026 | Draft for approval

MVP relational model for PostgreSQL. UUID identifiers; timestamps UTC; nullable fields explicitly marked where material. Diagrams show cardinality at the logical level, not executable DDL.

## Identity, portfolio and commercial capability

![erd_identity](erd_identity.svg)

Each identity is exactly one subtype. N means zero or more unless the rule requires at least one (active organisation owner). Project client identity is an optional secondary relationship, omitted for readability.

## Networking, messaging, privacy and operations

![erd_network](erd_network.svg)

Outbox events are transactional infrastructure, not a user-facing relationship. Report targets and notification actor relationships are detailed in the dictionary.

## Data dictionary | 1

| Entity | Representative columns and keys | Constraints / semantics |

| --- | --- | --- |

| users | id UUID PK; auth_subject UUID UQ; status enum; created_at timestamptz | Authentication provider subject maps one-to-one to application user. |

| identities | id UUID PK; kind enum; handle citext UQ; display_name text; bio text; status enum; audience enum; version int; created_at timestamptz | Common actor for person or organisation; exactly one matching subtype; draft/public/archived status. |

| individual_profiles | identity_id UUID PK FK identities; user_id UUID FK users UQ; headline text; city text; country_code char(2); availability enum | One individual profile per user at MVP. |

| organisations | identity_id UUID PK FK identities; legal_name text; website text; country_code char(2); description text | Organisation is an identity, not a login account. |

| organisation_members | organisation_id UUID FK organisations; user_id UUID FK users; role enum; status enum; PK (organisation_id,user_id) | Exactly one active owner at MVP; additional roles P1; transfer transactional. |

| categories | id UUID PK; kind enum; name text; active bool; UQ(kind,name) | Taxonomy covers profession, industry, skill, service. |

| identity_categories | identity_id UUID FK identities; category_id UUID FK categories; composite PK | Many-to-many classifications; no role implication. |

| projects | id UUID PK; owner_id UUID FK identities; title text; type enum; description text; role text; client_name text; client_id UUID FK identities NULL; start_date date; end_date date; audience enum; status enum; featured bool | Client link optional; end >= start; client association not verified by default. |

| media_assets | id UUID PK; owner_id UUID FK identities; object_key text UQ; mime text; bytes bigint; status enum; checksum text | Private object; validated size/type; lifecycle controls delivery. |

| project_media | project_id UUID FK projects; asset_id UUID FK media_assets; position int; composite PK | Owner permission required; deterministic order. |

## Data dictionary | 2

| Entity | Representative columns and keys | Constraints / semantics |

| --- | --- | --- |

| project_metrics | id UUID PK; project_id UUID FK projects; metric_key text; value numeric; observed_at timestamptz; source text; verification enum | Nonnegative counts; units and metric semantics controlled. |

| services | id UUID PK; owner_id UUID FK identities; title text; description text; pricing_type enum; amount_minor bigint NULL; currency char(3); unit enum; audience enum; active bool | Quote-only null; nonnegative amount; currency and unit required for numeric price. |

| rate_cards | id UUID PK; owner_id UUID FK identities; title text; audience enum; status enum | One default card per identity at MVP; card and service visibility both enforced. |

| rate_card_items | rate_card_id UUID FK rate_cards; service_id UUID FK services; position int; composite PK | Same owner for card and service. |

| connections | id UUID PK; low_id UUID FK identities; high_id UUID FK identities; requested_by UUID FK identities; status enum; updated_at timestamptz; UQ(low_id,high_id) | Canonical pair low < high; requested_by must be one member; pending/accepted/declined/withdrawn/removed. |

| blocks | blocker_id UUID FK identities; blocked_id UUID FK identities; created_at timestamptz; composite PK | Directional block; enforcement symmetric for contact. No self-block. |

| conversations | id UUID PK; low_id UUID FK identities; high_id UUID FK identities; request_state enum; initiated_by UUID FK identities; UQ(low_id,high_id) | MVP direct chat only; canonical pair; request pending/accepted/declined. |

| conversation_participants | conversation_id UUID FK conversations; identity_id UUID FK identities; last_read_at timestamptz; last_read_message_id UUID NULL; muted bool; composite PK | Exactly two participants in MVP; cursor belongs to conversation. |

| messages | id UUID PK; conversation_id UUID FK conversations; sender_id UUID FK identities; client_id UUID; body text; sent_at timestamptz; UQ(sender_id,client_id) | Sender must be participant; append-only except moderated/deletion redaction; ordering by time and ID. |

| social_accounts | id UUID PK; owner_id UUID FK identities; platform enum; url text; verified_at timestamptz NULL | Manual links MVP; provider tokens separate secret storage later. |

## Data dictionary | 3

| Entity | Representative columns and keys | Constraints / semantics |

| --- | --- | --- |

| social_metrics | id UUID PK; social_account_id UUID FK social_accounts; metric_key text; value numeric; observed_at timestamptz; source enum; verification enum | Provenance and timestamp required. |

| privacy_settings | identity_id UUID PK FK identities; contact_audience enum; message_policy enum; connect_policy enum; indexable bool; network_audience enum | Default contact private; public profile opt-in on publish; deny overrides allow. |

| consents | id UUID PK; user_id UUID FK users; document_type enum; version text; accepted_at timestamptz; withdrawn_at timestamptz NULL | Terms/privacy acknowledgement separate from optional marketing consent. |

| notifications | id UUID PK; recipient_id UUID FK users; actor_id UUID FK identities NULL; event_key text; payload jsonb; read_at timestamptz NULL; UQ(recipient_id,event_key) | Persist before delivery; minimal payload. |

| device_tokens | id UUID PK; user_id UUID FK users; token text UQ; platform enum; last_seen_at timestamptz; revoked_at timestamptz NULL | Protect tokens; revoke on logout or invalid provider response. |

| reports | id UUID PK; reporter_id UUID FK users; target_identity_id UUID FK identities NULL; target_project_id UUID FK projects NULL; target_message_id UUID FK messages NULL; reason text; status enum | Exactly one target; preserve restricted evidence separately; no arbitrary target ID. |

| audit_logs | id UUID PK; actor_user_id UUID FK users NULL; action text; target_type text; target_id UUID; reason text; created_at timestamptz | Append-only restricted audit; no passwords or tokens. |

| data_requests | id UUID PK; user_id UUID FK users; type enum; state enum; requested_at timestamptz; completed_at timestamptz NULL | Export/delete request lifecycle; retention reason stored securely. |

| outbox_events | id UUID PK; event_type text; payload jsonb; created_at timestamptz; published_at timestamptz NULL; attempts int | Transactional outbox; retry and dead-letter handling. |

| admin_roles | user_id UUID FK users; role enum; composite PK | Separate privileged assignments; no professional classification grants admin. |

## Physical design guardrails

Index all foreign keys used for joins; unique lower-case handle; composite indexes on connection ends/status, message conversation/time/id, notification recipient/read time, projects owner/status, services currency/unit/amount. Use PostgreSQL full-text search plus trigram matching initially; enforce visibility before returning results. Add cursor pagination. Use migration-managed enums or lookup tables; validate constraints in transactions. Soft-delete only where required; privacy erasure is a separate workflow. Do not cascade-delete evidence subject to a justified retention exception.

## Future entities (not MVP DDL)

Project collaborators, posts/comments/reactions, opportunities/applications, testimonials/verifications, subscriptions/entitlements, payments/ledger, service packages and quotes. Add through explicit migrations and revised relationship diagrams.
