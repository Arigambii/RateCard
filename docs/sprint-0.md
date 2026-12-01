# Sprint 0 — Foundation

| Gate | Evidence | State |
|---|---|---|
| ENG-001 Shared repository structure | pnpm workspace and three app directories | Source delivered; web/mobile generated locally |
| ENG-002 Versioned health API | GET /api/v1/health | Automated test in delivery environment |
| ENG-003 Shared contract | @platform/contracts used by API and both screens | Source delivered |
| ENG-004 Web smoke test | Browser displays Connected | Pending local setup |
| ENG-005 Android smoke test | Emulator or physical device displays Connected | Pending local setup |
| ENG-006 iOS smoke test | Physical iPhone or cloud development build displays Connected | Pending local setup |
| ENG-007 Reproducible build | pnpm lockfile + pnpm check + pnpm build:web | Pending local install |
| ENG-008 Local database | Supabase Studio and isolated Docker stack | Pending local setup |
| ENG-009 CI | Private GitHub repository with passing checks | Pending repository setup |
| ENG-010 Baseline review | Approved requirements and initial architecture decisions | Pending founder review |

Sprint 1: AUTH-001, AUTH-003, AUTH-004, AUTH-005 (email/password registration, email verification, password recovery, sessions across web/mobile). Plan additional social login, deletion and organisation identity in subsequent slices, before MVP release. Define auth threat model, token storage and RLS before implementing real user data. Test the same account on all platforms. No production secrets in any client or Git history.
