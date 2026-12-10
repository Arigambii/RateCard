# RateCard Product Roadmap

Version: 1.0
Established: 2026-12-10

## Engineering approach

Deliver incrementally through independently testable milestones.

Every major feature must consider web, iOS and Android.

Release version numbers will be assigned against the actual
repository release history.

## Phase 1: Professional identity

Status: Implemented locally; release validation outstanding.

- Authentication
- Account lifecycle
- Professional profiles
- Professional classifications
- Portfolio management
- Profile and portfolio media
- Public profiles
- Administration portal
- Administrative MFA
- Administrative RBAC
- Audit logging
- Tiered identity verification
- Workspace profile pictures

Verification checkpoint:

ea3f8f2

## Phase 2: External platforms and audience

- External platform catalogue
- Custom external platforms
- Account handles and profile URLs
- Multiple platform accounts
- Follower and subscriber counts
- Metric provenance
- Metric last-updated timestamps
- Platform visibility controls
- Web and mobile management interfaces
- Public profile presentation

## Phase 3: Rate card engine

- Rate card lifecycle
- Custom services
- Platform-specific services
- Platform-independent services
- Fixed pricing
- Starting-from pricing
- Quote-based pricing
- Currency and billing units
- Packages and deliverables
- Commercial terms
- Rate card previews

## Phase 4: Rate card privacy

- Public pricing
- Request-based pricing
- Private rate cards
- Access requests
- Approval and rejection
- Time-limited access
- Access expiration
- Access revocation
- Notification events
- Security and audit controls

Phases 2, 3 and 4 form the initial commercial product milestone.

Restricted pricing must not be released without its
authorization controls.

## Phase 5: Social graph

- Following
- Followers
- Mutual professional connections
- Connection requests
- Blocking
- Muting
- Relationship privacy
- Relationship notifications

## Phase 6: Studio and content engine

- Natural professional expression
- Text and media posts
- Optional content classifications
- Project publication activity
- Work-in-progress updates
- Professional insights
- Appreciation
- Discussion
- Bookmarks
- Collections
- Collaboration invitations
- Content reporting and moderation

## Phase 7: Home timeline

- Following timeline
- Personalised timeline
- Professional activity
- Project updates
- Recommendations
- Opportunity announcements
- User-controlled feed preferences

## Phase 8: Discovery ecosystem

- Creator discovery
- Project discovery
- Studio content discovery
- Professional interest preferences
- Service discovery
- Opportunity discovery
- Structured filtering
- Full-text search
- Fuzzy search
- Relevance ranking
- Privacy-aware pricing filters

## Phase 9: Communication

- Direct messaging
- Conversation management
- Notifications
- Collaboration discussions
- Messaging safety controls

## Phase 10: Campaign workspace

- Organisation workspaces
- Campaign creation
- Creator shortlists
- Rate card access requests
- Service comparisons
- Campaign budget estimates
- Collaboration tracking

## Phase 11: Commercial ecosystem

- Professional bookings
- Commercial proposals
- Paid collaborations
- Payments
- Transaction management
- Disputes
- Monetisation

## Future considerations

- External social platform integrations
- Automatically synchronized audience metrics
- Portfolio and rate card exports
- Professional analytics
- Creative challenges
- Recommendation improvements
- Organisation team management

## Release requirements

Before production deployment:

- Database authorization tests
- Application tests
- Web acceptance testing
- Native mobile acceptance testing
- Migration review
- Staging validation
- Production release planning
- Documented rollback considerations

## Engineering constraints

- Preserve existing production functionality.
- Maintain separation between local, staging and production.
- Do not commit machine-specific configuration.
- Do not expose commercially restricted information.
- Avoid introducing infrastructure without demonstrated need.
- Keep product requirements ahead of implementation convenience.
