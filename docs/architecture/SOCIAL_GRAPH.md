# RateCard Social Graph

Status: Proposed architecture
Version: 1.0

## Objective

Create meaningful professional relationships without
requiring mutual connections for every interaction.

## Following

Following is a directional relationship.

A user may follow a public professional identity to receive
eligible updates in their following timeline.

Following does not imply a mutual professional relationship.

## Connections

Connections are mutual professional relationships.

A connection requires an invitation and acceptance.

Connections may support future collaboration and
communication capabilities.

## Relationship controls

Support:

- Follow
- Unfollow
- Connection request
- Connection acceptance
- Connection rejection
- Connection removal
- Blocking
- Muting

## Identity model

Relationships should reference professional identities
where appropriate.

Actions must remain attributable to authenticated
application users.

Organisation interactions require valid organisational authority.

## Privacy

A relationship must not automatically bypass profile,
content or rate card visibility controls.

Blocking must be enforced across applicable:

- Discovery
- Timeline
- Relationship operations
- Messaging
- Collaboration interactions

Private-profile following and connection behavior require
a detailed product decision before implementation.

## Timeline integration

Following relationships will form the basis of
the chronological Home timeline.

Personalised recommendations are separate from following.

Users should be able to distinguish deliberately followed
content from recommended content.

## Security

Relationship operations must validate:

- Active application accounts
- Actor authority
- Target identity eligibility
- Duplicate relationship prevention
- Self-relationship prevention
- Blocking restrictions
- Connection request state transitions

## Scalability

Use indexed PostgreSQL relationship queries initially.

Introduce more complex feed infrastructure only when
measured workload requires it.

## Outstanding design decisions

- Private identity following behavior
- Public visibility of follower lists
- Connection limits
- Notification preferences
- Organisation relationship delegation
- Abuse prevention and rate limits
