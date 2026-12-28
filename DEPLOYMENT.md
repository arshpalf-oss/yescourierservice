# Deployment investigation — 2026-12-18

## Scope and current state

This investigation covers the feature changes on `arena/4f980a3e-yescourierservice`. Historical PR #7 is merged; it must not be merged again. The feature edits in this pass have not been deployed by this investigation.

No root `.env` or `.env.local` is present. No credentials were requested, created, or written to this document.

## Evidence collected

| Check | Result | Meaning |
|---|---|---|
| TypeScript (`npx tsc --noEmit --incremental false`) | Passed | Static types are valid, including strict indexed-access checks. |
| ESLint (`npm run lint`) | Passed | No lint errors or warnings. |
| Unit tests (`npm test`) | 32 files / 133 tests passed | Domain and contract regressions covered by mocks passed. |
| Production build (`npm run build`) | Passed; 62 pages | Next.js compiled and generated the application routes. |
| Whitespace validation (`git diff --check`) | Passed | No whitespace errors in the tracked diff. |
| Production server startup | Ready on `0.0.0.0:3000` | The built server can start without a database connection. |
| Static preview smoke | `/manifest.webmanifest`, `/sw.js`, `/icon.png` → HTTP 200 | PWA metadata, worker source, and icon are served. |
| Dynamic preview smoke | `/` and `/api/v1/app-version?currentVersion=1.0.0` → HTTP 500 | Both require MongoDB; `MONGODB_URI` is absent in this workspace. This is not a successful application smoke test. |

The preview process was stopped after the checks. No live preview URL is claimed as a verified deployment.

## What remains unverified

1. **Real MongoDB behavior.** No Atlas/replica-set connection was available. Transactions, rollback, unique indexes, cache/index creation, snapshot reads, and majority writes have not been exercised against a real database.
2. **Concurrency and recovery.** Mocked transactions do not prove compare-and-set behavior under competing writers, duplicate-key races, lease expiry, crash recovery, or atomic manifest receipt under failure injection.
3. **Authenticated browser flows.** No staff/rider session or seeded live data was available. Login, branch switching, role permissions, forms, PDF downloads, and customer tracking were not exercised end to end in a browser.
4. **Camera and PWA hardware/browser behavior.** Continuous decoding, pause/resume/end, repeat suppression, torch capability detection, permission prompts, service-worker waiting, `controllerchange`, and reload behavior need testing on real HTTPS browsers and devices. Unit tests do not emulate these APIs.
5. **External providers.** Push, SMS, WhatsApp, email, maps, partner courier, native app installation/app-store delivery, and storage-backed uploads are not verified or implied. Notifications are in-app only; storage is disabled unless separately configured.
6. **Deployment platform.** No hosting provider, DNS, TLS certificate, environment-secret manager, monitoring service, or rollback target was supplied or changed.

## Required pre-production checklist

1. Copy `.env.example` to the hosting provider's secret configuration. Set a strong `MONGODB_URI` for a replica set, a unique `MONGODB_DB`, independent random `SESSION_SECRET` and `SETUP_SECRET`, the public HTTPS `APP_URL`, and `NEXT_PUBLIC_APP_VERSION`.
2. Restrict database network access and use least-privilege database credentials. Keep secrets out of Git and browser-exposed `NEXT_PUBLIC_*` variables except the intentional public app version.
3. Configure the exact HTTPS origin in `TRUSTED_ORIGINS` where required. Verify cookies, same-origin mutation checks, preview-host headers, and `Permissions-Policy: camera=(self)` on the actual host.
4. Run the one-time setup only after the database and secrets are ready. Rotate/remove `SETUP_SECRET` afterward. Create a small set of test users for each role and verify assigned branch/region scope, especially rider run assignment and finance permissions.
5. Apply and inspect MongoDB indexes before load. Test unique/idempotency indexes and the append-only/audit collections with a staging dataset; do not use production data for destructive concurrency tests.
6. Run staging smoke tests for booking quote/create/replay, manifest dispatch and atomic receipt, delivery handover/outcome, consent activation/revocation replay, DRS blank/populated PDFs, CSV/PDF exports, and financial denial for an operational-only role.
7. Test two concurrent writers and retry the same idempotency key after a timeout. Verify that no duplicate AWB, ledger movement, manifest receipt, notification, or consent transition is committed.
8. Test camera scanning on HTTPS with permission granted/denied, a device without torch, pause/resume/end, backgrounding, and network loss. Test a real service-worker upgrade and confirm that no update activates until the user chooses **Update & reload**.
9. Configure backups, restore testing, logs, error alerting, uptime checks, and a rollback plan. Increase export/ PDF limits only after measuring memory and response time; current exports are intentionally bounded.
10. Only after those checks pass, promote the same build and record the deployment commit, environment, database migration/index state, and verification evidence.

## Deployment decision

**Not approved for production from this sandbox alone.** The code build and unit/static checks pass, but the missing live database, authenticated browser session, real device tests, and hosting configuration are material release gates. The HTTP 500 dynamic-preview responses are expected consequences of the absent `MONGODB_URI`, not evidence that the deployed application is healthy.
