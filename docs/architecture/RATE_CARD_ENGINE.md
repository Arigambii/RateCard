# RateCard Commercial Architecture

Status: Proposed architecture
Version: 1.0

## Objective

Provide a consistent digital mechanism for professionals
to advertise services, demonstrate audience reach and
communicate pricing.

## Conceptual entities

The following are proposed domain entities, not finalized
database table specifications:

- External platform
- External platform account
- Audience metric
- Rate card
- Rate card service
- Service package
- Package item
- Rate card access request
- Rate card access grant
- Rate card audit event

## External platforms

External platform accounts should support:

- Professional identity association
- Platform identifier
- Platform display name
- Account handle
- Profile URL
- Audience metrics
- Metric timestamp
- Metric source
- Visibility

Multiple accounts on the same platform should be supported.

Audience metrics must distinguish:

- Self-reported figures
- Platform-synchronized figures
- Independently confirmed figures

Identity verification must not imply that external audience
metrics have been independently verified.

Combined follower counts must not be presented as unique reach.

## Service definitions

Services must support both platform-specific and
platform-independent offerings.

Example platform-specific services:

- Instagram sponsored post
- TikTok sponsored video
- X promotional post
- Facebook campaign
- YouTube product integration

Example platform-independent services:

- Photography session
- Music production
- Software development
- Graphic design
- Consulting
- Live performance

## Pricing models

Supported initial models:

- Fixed price
- Starting from
- Request a quotation

Pricing units should include:

- Per post
- Per video
- Per story
- Per hour
- Per session
- Per day
- Per week
- Per month
- Per campaign
- Per project
- Custom units

Currency must be explicitly represented.

Monetary amounts should use exact numeric or integer
minor-unit representations, not floating-point arithmetic.

## Packages

A package may contain multiple deliverables and services.

Example:

- One Instagram feed post
- Three Instagram stories
- One TikTok video
- Seven-day promotional campaign

Package pricing should be explicitly defined.

## Rate card privacy

### Public

Pricing is accessible to visitors of eligible public profiles,
including visitors without accounts.

### Request-based

The creator may advertise available services while restricting
access to actual pricing.

An authenticated requester may request access.

### Private

The rate card is available only to its authorized owner
or identity managers.

Existing grants must not bypass private visibility.

## Access workflow

Proposed lifecycle:

- Requested
- Approved
- Declined
- Cancelled
- Expired
- Revoked

Access grants should support:

- Requesting principal
- Target professional identity
- Approving principal
- Grant timestamp
- Optional expiration
- Revocation timestamp
- Audit information

Organisation access must be based on authorized organisation
membership rather than trusting a submitted organisation ID.

A requester must never be able to approve their own request.

## Authorization

Database authorization is authoritative.

Restricted pricing must never be returned to unauthorized
clients, even when hidden in the user interface.

Authorization must apply to:

- Rate card retrieval
- Search results
- Price filtering
- Service comparisons
- Exports
- Campaign calculations
- Caches
- Recommendations

Expired or revoked access must prevent future retrieval.

Previously copied or downloaded information cannot be
retroactively erased.

## Technical direction

Use existing Supabase PostgreSQL infrastructure.

Use row-level security and controlled RPCs.

Preserve the current application-user eligibility model.

Use existing administrative authorization and audit mechanisms
where applicable.

## Initial implementation boundaries

External platform metrics will initially be self-reported.

External platform API integration is a later enhancement.

Payments and binding commercial agreements are outside
the initial rate card engine scope.

Detailed schema design and authorization tests are required
before implementation.
