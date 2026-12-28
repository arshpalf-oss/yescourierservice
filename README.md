# Yes Courier Service (YCS)

YCS is a Next.js courier-operations platform for booking, branch-scoped custody, line-haul manifests, delivery runs, customer-safe tracking, finance registers, and auditable administrative workflows. It uses MongoDB/Mongoose for durable records and server-rendered React for the operations UI.

## Run locally

Requirements: Node.js 20.9+ and a MongoDB replica set (MongoDB Atlas is recommended). Transactions used by booking, finance, manifest receipt, and register workflows require replica-set support.

```bash
cp .env.example .env.local
# Edit .env.local: set MONGODB_URI, SESSION_SECRET, SETUP_SECRET, and APP_URL.
npm install
npm run dev
```

Open `http://localhost:3000`. The one-time staff setup is at `/admin/setup`; use a unique setup secret and rotate/remove it after setup. Do not commit `.env.local` or real credentials. `SESSION_SECRET` and `SETUP_SECRET` must be different, private values of at least 32 characters.

For a production build:

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run start
```

`npm run test:integration` is available for integration tests when its separate MongoDB/test configuration is supplied. Unit tests use mocks and do not prove real Atlas transactions, indexes, concurrency, camera hardware, or deployment behavior.

## Operational map

- **Live dashboards:** `/admin/dashboard`, `/admin/bookings`, `/admin/pending-consignments`, `/admin/dispatch`, and `/admin/delivery`. Counts and queues are calculated on the server within the actor's assigned branch/region scope and active-location filter. Riders are redirected to their assigned-run portal.
- **Booking and search:** AWB, customer, sender/receiver, mobile, branch, service, payment, city/PIN, status, ageing, and booking-date filters. CSV export repeats server-side authorization and filters.
- **Custody:** bags/containers, manifests, dispatch/receipt/reconciliation, delivery runs, rider handover, returns, exceptions, and pickup requests. Terminal shipment states remain `delivered`, `returned_to_sender`, and `cancelled`.
- **Registers:** delivery areas, employees, load intimations, household goods, third-party consents, E-Way Bills, customers, invoices, credit/COD, ledger, accounting, notifications, and audit history. Register screens use the same scoped domain services as their APIs.
- **Customer tracking:** `/track?awb=...` provides a customer-safe shipment dashboard and timeline. It deliberately excludes exact addresses, financial values, staff details, internal notes, and non-public events.

## Workspace appearance and navigation

The admin header defaults to the dark operations theme and can be switched to a light theme under **Customize**. The selected YCS red/blue accent applies to the header and navigation. The left navbar includes a **Workflow order / Sorted A–Z** control and a desktop minimize button that collapses it to an icon rail while adjusting the main content offset. These choices are saved on the current device with the other appearance preferences. Mobile retains the full-width navigation drawer and bottom quick-access bar. Sorting changes presentation only; it never changes role permissions or authorized data.

## Scanning and idempotency

`/admin/scan` opens durable scan sessions. The camera supports continuous decoding, automatic submission through the existing scan-item API, immediate repeat-frame suppression, and per-camera-run code deduplication. Pause, resume, and end are session operations; leaving the active scanning form stops the camera. Typed/pasted codes remain available when camera access is unavailable.

Torch is shown only when the active `MediaStreamTrack` reports torch capability. Camera access requires a secure context (HTTPS, or localhost for development) and browser permission. No camera or torch behavior is emulated by the unit tests.

Scan items retain canonical payload hashes, idempotency keys, processing leases, attempt counts, and retry results. Network retries must reuse the original key. Manifest receipt finalization derives its item set from durable scan records and commits the whole-manifest receipt with session finalization atomically; it does not silently accept partial receipt. Stale claims can be moved to retryable errors without assuming a domain outcome.

Third-party consent activation and revocation use durable idempotency envelopes. Draft consent is never active consent. Revocation retains history and returns the original result on a verified replay.

## Finance and permission boundaries

Operational read permission is not financial permission. Customer balances, credit/COD limits, ledger values, financial shipment snapshots, and financial exports require at least one of:

- `finance.view`
- `reports.financial`
- `ledger.view`

The check is applied in server DTOs/projections as well as in the UI. `booking.quote` permits server-calculated booking quotes and the limited quote total needed by the booking form; it does not unlock customer ledger balances or general financial snapshots. An assigned delivery rider can see collection values only for runs assigned to that rider. Other delivery readers need the finance gate. Financial PDF receipts require the same explicit gate.

The credit account remains authoritative for balance changes. Manual ledger adjustments, collections, invoices, and cancellations retain their transaction, compare-and-set, and audit rules. Do not treat a hidden UI column as an authorization boundary.

## DRS and exports

- Blank DRS: `GET /api/v1/drs/blank?branchId=<id>&date=YYYY-MM-DD&rows=25` (1–100 rows).
- Populated DRS: `GET /api/v1/delivery-runs/<id>/drs`.
- Browser screen: `/admin/drs`.

DRS PDFs use bordered tables with repeated headers, live run totals, reconciliation/signature sections, and collection-value gating. Large populated runs are capped for PDF layout; the document warns when not every item fits. A PDF is not proof of delivery by itself.

CSV exports are bounded (shipment and register exports cap at 5,000 rows), mark truncation where supported, and escape spreadsheet-formula markers. PDF/CSV links must include `format=pdf` or `format=csv`; the default API format is JSON. Exports still enforce the same branch, role, and finance permissions as the corresponding screen.

## App releases and PWA

`GET /api/v1/app-version` accepts `currentVersion`, optional `buildNumber`, `channel`, and `rolloutId`. Release records currently have no platform dimension; unsupported platform parameters are rejected rather than silently ignored. It returns release **metadata only**, with semantic-version precedence and deterministic staged-rollout selection. Administrators with `release.manage` can manage records at `/admin/app-releases` through `/api/v1/app-releases`.

This does **not** upload binaries, install native applications, submit to app stores, or send push/SMS/WhatsApp messages. Any download link is an administrator-provided external HTTPS link.

In production, `/sw.js` keeps authenticated navigation network-only and caches only eligible static assets. A new worker waits instead of activating silently. The PWA panel checks both release metadata and worker updates; **Update & reload** explicitly requests activation and reloads only after `controllerchange`. Development mode does not register the worker. Set `NEXT_PUBLIC_APP_VERSION` to the deployed web semantic version.

Notifications are durable in-app events only. Document upload fails honestly while storage is disabled; no external notification, maps, partner-courier, or billing provider is implied by the UI.

## Verification recorded for this pass

- `npm run typecheck` — passed.
- `npm run lint` — passed.
- `npm test` — **32 files, 135 tests passed**.
- `npm run build` — passed; **62 pages** generated.
- `git diff --check` — passed.
- Production preview started on `0.0.0.0:3000`; `/manifest.webmanifest`, `/sw.js`, and `/icon.png` returned HTTP 200. Dynamic `/` and `/api/v1/app-version` returned HTTP 500 because this workspace has no `MONGODB_URI`; the preview was stopped. These are environment failures, not passing dynamic smoke tests.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the separate deployment investigation, unresolved live checks, and rollout checklist.
