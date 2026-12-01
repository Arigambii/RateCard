# Entrepreneur Platform | Sprint 0

Status: bootstrap source, not a built or deployed application. Working title only.

## Windows prerequisites
Install Node.js 24 LTS (https://nodejs.org/), Git (https://git-scm.com/), and VS Code. Run `npm install --global pnpm@10`. Use a personal computer/repository and personal cloud accounts, not employer infrastructure. Use a short local path outside OneDrive, e.g. C:\Dev\entrepreneur-platform-sprint0.

## Bootstrap (run once)
Open PowerShell in this directory. Run:

```powershell
node --version
pnpm --version
node scripts/bootstrap.mjs
```

The bootstrap downloads official Next.js and Expo templates, patches their package manifests, copies the starter screens, installs dependencies, records the pnpm version, and runs API tests. The first install needs internet. Review the generated manifests and commit the resulting pnpm lockfile. The generators use current versions on first run; subsequent installs must use the lockfile. If bootstrap fails after creating web/mobile directories, do not rerun over them: use a fresh extracted copy or inspect and repair the partially generated project first. The script refuses to overwrite an existing app. Template source remains in `templates/`; after bootstrap edit actual app files in `apps/`. Never commit secrets.

## Run locally (three separate terminals from repo root)

```powershell
pnpm dev:api
```

```powershell
pnpm dev:web
```

```powershell
pnpm dev:mobile
```

Open http://localhost:3000 and click Test API connection. API endpoint: http://127.0.0.1:4000/api/v1/health. On Android Studio emulator, the default address is http://10.0.2.2:4000. For physical phones, use a trusted private Wi-Fi network only. Stop the API and restart with `$env:API_HOST='0.0.0.0'; pnpm dev:api` after confirming Windows Firewall permits inbound TCP 4000 only on your trusted private network. In `apps/mobile/.env.local` set `EXPO_PUBLIC_API_URL=http://<your-PC-LAN-IP>:4000`, restart Expo and scan its QR code with a compatible Expo Go app. For SDK mismatches, use a compatible Expo Go version where available or a development build. Some native clients or network policies block cleartext HTTP; use a trusted HTTPS development endpoint if necessary. Do not expose the development API to the public internet. iOS simulator requires macOS; Windows can use a physical iPhone or cloud builds. The API is deliberately local-only by default and contains no user data. The API's CORS allowlist is for the local web dev server; CORS is not authentication.

## Verify

```powershell
pnpm check
pnpm build:web
```

For mobile dependency compatibility, run `pnpm --filter @platform/mobile exec expo install --check`, and from `apps/mobile` run `npx expo-doctor@latest`. Review any React or React Native version conflicts between the two generated applications before proceeding.

After the three platform smoke tests, initialize Git with `git init -b main`, `git add .`, `git commit -m "chore: establish cross-platform foundation"`. Create a private GitHub repository and push when ready. CI workflow assumes the generated packageManager and lockfile are committed. CI does not yet perform native builds or device testing.

## Database foundation (next local setup task)
Install Docker Desktop, start it, then from the repository root run `pnpm add -Dw supabase --allow-build=supabase`, `pnpm exec supabase init`, `pnpm exec supabase start`. Use local-only access. Studio: http://localhost:54323. Do not link a production project yet. No schema migrations or authentication have been implemented in this starter. Physical schema, RLS policies and account lifecycles belong to the identity vertical slice. 

## Architecture decisions and limitations
- Next.js web, Expo React Native iOS and Android, separate Node HTTP development API, shared runtime contracts with TypeScript declarations. The final API framework is not yet selected.
- The health endpoint checks API reachability only, not database readiness. It does not authenticate users.
- pnpm workspaces are sufficient for Sprint 0; Turborepo can be added once task graph/caching needs are established.
- The first screens and temporary colour palette are development placeholders, not approved branding.
- No production infrastructure, app store identifiers, user account data, paid services or remote Git repository are provisioned.
- Baseline docs in `docs/baseline/` are the previously drafted editable source; approval and physical schema are outstanding. 

## Definition of done
See `docs/sprint-0.md` for verification gates and Sprint 1 scope.
