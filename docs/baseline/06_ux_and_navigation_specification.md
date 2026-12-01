# UX and navigation specification

06 | v0.1 | 27 November 2026 | Draft for approval

Cross-platform interaction blueprint. Design intent: premium, clean, editorial and professional. This is a screen inventory and low-fidelity specification, not a finished visual design system.

## Information architecture

![navigation](navigation.svg)

Web: public profile URLs, responsive discovery and side navigation. Mobile: bottom navigation, native back behaviour, safe areas, deep links and share sheets. Public profile link falls back to web without app install.

| Screen | Core components / actions |

| --- | --- |

| Welcome / sign-in | Register, social sign-in, verification, recovery, terms acceptance. |

| Onboarding | Name, handle, classification, location, biography; save draft; publish. |

| Home | Profile completion, recent connections, unread messages, discovery shortcuts. |

| Discover | Search field, category/location/availability/price filters, result cards, pagination. |

| Public profile | Cover, avatar, name, headline, location, biography, portfolio, rates, network where allowed. |

| Network | Requests received/sent, accepted connections, remove/block. |

| Messaging | Inbox, message request tab, conversation, mute/report. |

| Profile editor | Sections, preview, privacy per module, organisation switcher. |

| Project editor | Title/type, dates, role, evidence upload status, audience. |

| Rate editor | Service, deliverables, pricing type, unit/currency, visibility. |

| Settings | Account, notifications, privacy, blocked list, export/delete. |

| Admin web | Reports, user search, moderation reason, audit and taxonomy. |

## Low-fidelity profile wireframe

![profile_wireframe](profile_wireframe.svg)

## Interaction states and accessibility

Every screen specifies loading, empty, error, retry, unauthenticated, forbidden and offline states where relevant. Preserve entered form data after recoverable errors; confirm destructive actions; provide field-level validation and focus on errors. Use semantic labels, accessible tap targets, non-colour status indicators, alt text for portfolio images and video caption support. Respect reduced motion.

## Design system decisions

Shared semantic tokens for colour, spacing, typography, radius, elevation and state; web and native implementations may differ. Brand name, logo, palette, typography, icon set and accessibility-tested component library require design approval.
