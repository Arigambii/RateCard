# RateCard Studio and Content Engine

Status: Proposed architecture
Version: 1.0

## Objective

Enable professional creative expression without forcing
users to present only polished achievements.

## Studio

Studio represents a professional identity's ongoing
creative activity.

The portfolio demonstrates completed work.

Studio demonstrates exploration, personality and progress.

## Content creation

Users should be able to publish natural posts with:

- Text
- Images
- Supported video
- Links
- Related portfolio projects
- Optional professional classifications

Audio support should be evaluated as a future media capability.

## Optional content classifications

- Project showcase
- Work in progress
- Experiment
- Insight
- Milestone
- Collaboration
- Opportunity

Classifications support discovery and presentation.
They should not unnecessarily restrict creative freedom.

## Portfolio integration

Publishing a portfolio project may generate a Studio
activity event when the creator elects to share it.

Timeline visibility must remain linked to the current
visibility and moderation status of the referenced project.

## Engagement

Proposed interactions:

- Appreciation
- Inspiration
- Discussion
- Bookmarking
- Collections
- Sharing
- Collaboration invitations

Exact reaction types and presentation remain flexible.

## Content lifecycle

Proposed lifecycle:

- Draft
- Published
- Archived
- Deleted

Administrative moderation must remain separate from
creator-controlled publication state.

## Home timeline

The timeline should aggregate eligible:

- Studio posts
- Published project announcements
- Professional milestones
- Collaboration announcements
- Opportunities

Initial timeline modes:

- Following
- For you

An opportunities view may be introduced as content volume grows.

## Discovery

Discovery should combine:

- Explicit search
- Professional interests
- Creator classifications
- Content classifications
- Location
- Relevance
- Relationship context

Verification must not automatically dominate relevance ranking.

## Personal interests

Interests describe what users enjoy discovering.

Professional classifications describe what users do.

These must be separate data concepts.

## Media and privacy

Use existing private-storage architecture where appropriate.

Media retrieval must respect current content visibility,
account eligibility and moderation controls.

Signed media URLs must be short-lived.

## Safety

The content engine must provide foundations for:

- Reporting
- Moderation
- Blocking
- Spam prevention
- Abuse prevention
- Intellectual property complaints
- Administrative auditability

## Scalability

Begin with PostgreSQL-backed content and activity retrieval.

Introduce dedicated search, feed or media-processing
infrastructure only when justified by measured demand.

## Outstanding design decisions

- Post audience options
- Content editing history
- Comment hierarchy
- Reaction taxonomy
- Feed recommendation signals
- Video and audio processing
- Content retention
- Reporting and moderation workflows
