# Process flowcharts

02 | v0.1 | 27 November 2026 | Draft for approval

Primary user journeys, lifecycle transitions and exception routes. Diagrams are implementation-neutral; editable Graphviz DOT and SVG sources are included.

## Onboarding and publication

AUTH-001–009 / PROF-001–012

![flow_1](flow_1.svg)

Unverified accounts cannot publish. Duplicate handles return conflict. User can leave and resume a draft; private profiles do not enter public search.

## Discovery and connection

DISC-001–008 / NET-001–008

![flow_2](flow_2.svg)

No self-connection. Unique canonical identity pair; requests are idempotent. Blocking overrides network and search access.

## Direct messaging

MSG-001–010 / NOT-003

![flow_3](flow_3.svg)

Persist initial request and notify recipient once. Check blocking and permissions on every send. Retry with client message ID to avoid duplicates.

## Portfolio and media

PORT-001–012 / CROSS-010

![flow_4](flow_4.svg)

Asset states: pending, quarantined, processing, ready, rejected, deleted. A failed upload cannot become publicly accessible. Remove orphaned objects asynchronously.

## Report, moderation and deletion

ADM-004–011 / PRIV-008–010

![flow_5](flow_5.svg)

Deletion and moderation are separate workflows. A retention hold requires recorded purpose, access restriction and expiry. User visibility and sessions are removed promptly.

## Opportunity lifecycle (P1)

OPP-001–011

![flow_6](flow_6.svg)

P1 only. Application state is separate from brief state. No implied contract or payment; explicit agreement is future scope.
