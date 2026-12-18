# Yes Courier Service (YCS)

A mobile-first courier operations prototype built with Next.js 16 App Router, React 19, TypeScript, MongoDB/Mongoose 9, Tailwind CSS, and Zod. It requires no SMS, WhatsApp, email, map, GPS, payment-provider, or partner-courier credentials. **This is a development prototype, not a complete or production-approved courier system**; known gaps are listed below and in `docs/architecture.md`.

## Run locally

Requirements: Node.js 20.19+ and MongoDB Atlas or another MongoDB replica set (multi-document transactions are used).

1. `cp .env.example .env.local`
2. Set `MONGODB_URI`, a random `SESSION_SECRET` of at least 32 characters, and `APP_URL`.
3. Optionally set `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` (use a unique temporary password).
4. `npm install`
5. `npm run seed` (explicitly seeds example Mathura, Delhi, Agra branches/routes, a sample default rate setting and walk-in customer; provisions the first super admin only when both bootstrap variables are set).
6. `npm run dev` and open the shown URL. Sign in at `/sign-in`.

There are no default accounts/passwords. Rotate or remove bootstrap credentials after setup. Do not run the seed script against a production database without reviewing its upsert behavior first.

## Current operational areas

- Public corporate home, services, branch directory, tracking, contact/pickup/enquiry forms, privacy/terms, metadata, sitemap, robots, Open Graph artwork.
- Staff sign-in/logout using bcrypt password hashes, opaque HMAC-indexed server sessions and HTTP-only cookies; API role and branch checks; same-origin mutation checks.
- Counter booking with database-backed server pricing, unique readable AWB, QR label, receipt print view and shipment events.
- Branch scan desk with camera QR reader, duplicate/idempotency protection, status validation and local offline **drafts** that are not final until server-confirmed.
- Manifest creation, item scan-in, transaction-protected dispatch, destination receipt scans and discrepancy cases.
- Delivery run assignment, rider-only run detail, physical handoff scan, proof-of-delivery recipient name, failed-attempt record, COD cash collection and return-to-branch/RTO endpoints.
- Public-safe tracking response; in-app pickup/enquiry events; scoped operational counts; shipment CSV export; remittance submission/reconciliation APIs.
- Branch-city-scoped pickup request queue for customer service, with audited contact/close actions and direct phone/email contact links.
- Credit account outstanding balances, immutable booking debits, and transactional payment settlement ledger with a scoped finance screen.
- Manifest receipts distinguish transit-hub arrivals from final destination arrivals, allowing parcel legs to be manifested onward through configured branch-to-branch routes.
- Super Admin staff provisioning/deactivation with bcrypt password hashing, fixed least-privilege roles, explicit branch/region assignments, and audit events; route-leg configuration UI; COD/freight remittance batching and reconciliation screen.
- PWA manifest, basic offline page/shell caching (API responses are never cached), provider contracts and explicit no-provider adapters.

## Checks

- `npm run build`
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm audit --audit-level=high`

Unit tests cover booking-field policy, delivery proof policy, shipment transitions, route-leg receipt status, and acceptance-path transition sequences. `docs/acceptance-testing.md` documents `npm run acceptance:api`, an authenticated API journey covering booking, scans, bagging, manifest dispatch/receipt, delivery/POD, failed delivery/return, duplicate scans, scope isolation, and public tracking. The API acceptance script is implemented but was **not executed** here because no staging `MONGODB_URI` or test accounts were configured.

## Not ready for live operations

This repo does **not** meet the brief's complete-product acceptance gates. Still incomplete: branch booking-field policy applies to shipment fields but does not make origin/destination route selection optional; pickup-to-booking conversion is not transactionally atomic across the booking and pickup records; route records and branch capabilities have basic create flows but lack full edit/archive, vehicle/resource, and region administration; manifest discrepancy queue records resolutions but full manifest reconciliation/exception handling needs further end-to-end review; some return mutations remain non-transactional; proof media is stored as bounded private MongoDB data rather than a configured secure object-storage provider; attempt/hold rules are not fully automated; credit/COD accounting is partial and invoices/GST are absent; reporting is limited to shipment, delivery, discrepancy, collections, and audit exports; notification inbox, CMS, full offline sync, broad authorization matrix coverage, database acceptance execution, load/security review, and production observability/backups remain outstanding. Do not use for live parcel custody or financial reconciliation until these gaps are closed and verified with a replica-set database.

## Documentation

- `docs/architecture.md` — entities, lifecycle, permission matrix, APIs, boundaries.
- `docs/deployment.md` — Atlas/Vercel setup and environment checklist.
- `docs/runbook.md` — branch/hub/rider operating procedures, with current limitations called out.
- `docs/acceptance-testing.md` — staging-only API acceptance suite setup and journey coverage.
