# Architecture & delivery plan

## Scope decisions
The repository was initially empty. This delivery establishes a runnable Next.js foundation and core booking/status/tracking slice, not the entire ambitious Phase 1 acceptance suite. Real Mongo persistence is required; no mocked database or fabricated workflow success. Routes and domain services are separated. Transactions require Atlas replica set. No paid APIs.

## Architecture / folders
```
src/app/(public)/{page,services,track,branches,contact,privacy,terms}/
src/app/(ops)/{dashboard,bookings,shipments}/
src/app/api/v1/{health,public/track/[awb],shipments}/route.ts
src/components/{layout,ui}/
src/lib/{auth,db,errors,rbac,validation,config}/
src/models/                  Mongoose entities, indexes
src/domain/{booking,lifecycle,tracking}/
src/integrations/{notification,storage,maps,partner-courier,billing}/
src/types/                   shared enums
scripts/seed.ts
 tests/{unit,integration}/
docs/{architecture,runbook,deployment}.md
```

## Entity relationship map
User → Role; User/Branch → scoped membership. Region → Branch; Route → origin/destination Branch. Customer → RateCard/CreditAccount. Shipment embeds immutable sender/receiver, parcel, and price snapshots; references Customer, branches, current custody, bag, manifest, run; ShipmentEvent is append-only and references actor/branch/correlation. Bag → Shipment membership; Manifest → ManifestItems (expected/received/discrepancies), Route and vehicle. DeliveryRun → DeliveryRunItems → Shipment; DeliveryProof and FailedDeliveryAttempt attach to item/shipment. Financial records (CashCollection, Remittance, Invoice, InvoiceItem, adjustments) are separate audited ledger records. NotificationEvent, AdminAuditLog, ExceptionCase, SystemSetting are independent.

## State transitions (intended domain rules)
Shipment progression: draft→booked|cancelled; booked→pickup_requested|received_at_origin_branch|cancelled; pickup_requested→pickup_assigned|cancelled; pickup_assigned→picked_up; picked_up→received_at_origin_branch; received_at_origin_branch→inward_received; inward_received→sorted; sorted→bagged|manifested; bagged→sorted|manifested; manifested→dispatched (valid reconciled manifest only); dispatched→received_at_transit_hub|received_at_destination_branch; transit_hub→inward_received|manifested; destination→assigned_for_delivery|held_at_branch; assigned→out_for_delivery; out_for_delivery→delivered|delivery_attempt_failed; failed→assigned_for_delivery|held_at_branch|return_initiated; held→assigned_for_delivery|return_initiated; return_initiated→return_in_transit→returned_to_sender. Any nonterminal may enter lost_or_damaged_investigation via authorized exception. Cancel only before operational custody. Terminal delivered/returned/cancelled are immutable except audited override.

Manifest: draft→open→dispatched→in_transit→received_pending_reconciliation→reconciled→closed. Dispatch requires expected/scan reconciliation or manager exception. Receipt records expected/actual, shortage/excess/damage/unscannable separately. Delivery run: draft→assigned→handed_over→in_progress→closed; item pending→out_for_delivery→delivered|failed→returned_to_branch. Financial record: pending→collected→remitted→reconciled; adjustments/write-offs append new records, never overwrite ledger.

## Permission matrix (scope always enforced server-side)
| Role | Book | Scan/Sort | Dispatch/receive | Delivery | Financial | Config/roles | Audit/read |
|---|---|---|---|---|---|---|---|
| Super Admin | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | all |
| National Ops Manager | ✓ | ✓ | ✓ | ✓ | scoped view | operational settings* | all operational |
| Regional Manager | ✓ | ✓ | ✓ | ✓ | scoped view | regional* | region |
| Branch/Hub Manager | ✓ | ✓ | ✓ | ✓ | branch tasks | branch* | branch |
| Counter Staff | ✓ | inward | — | — | collect only | — | own/branch |
| Sorting/Hub Staff | — | ✓ | receipt scan | — | — | — | branch |
| Dispatcher | — | scan | ✓ | assign | — | — | branch |
| Rider | — | assigned scans | handoff | own run only | collect amount due | — | own run |
| Customer Support | — | — | — | — | — | — | safe shipment view |
| Finance/Billing | — | — | — | — | ✓ | billing config* | financial |
| Read-only Auditor | — | — | — | — | read | — | scoped read |

*Permission and assigned branch/region scope are additive; only explicit policy grants. UI hiding is not authorization.

## API inventory
Implemented routes include auth login/logout; scoped branches/customers/staff; booking/list/detail/status; pickup request assignment, rider collection, and shipment conversion; idempotent scan; bag create/add/seal; manifest create/add/dispatch/receipt/close; delivery-run create/list/detail/handoff/outcome/return-to-branch; return-to-origin start/movement; COD collections, credit settlement ledger and remittance submit/reconcile; public tracking/branches/pickup/enquiry; scoped audit/dashboard/CSV exports; shipment and operational reports; pricing/branding/failure/proof/booking-field settings; route legs; exception triage; health. Remaining planned APIs include route/vehicle/resource updates, region/role administration, shipment correction/void, invoice/GST workflow, full customer management, complete financial adjustments, notification inbox and remaining report families. Pickup booking conversion still performs booking and pickup-record writes across separate service boundaries and requires a transactional/idempotency redesign before production use. Consult the route tree and acceptance test documentation for current behavior; not every mutation yet has consistently verified transaction/idempotency guarantees.

## Configuration, integrations and security
Booking field visibility/requiredness, lifecycle policy, proof policy, failure reasons/outcomes, attempts/hold interval, route/service/rate card, tax, numbering, branding belong in SystemSetting/versioned configuration—not route constants. Provider contracts exist as seams for notifications/storage/maps/partner courier/billing; current no-op/in-app behavior only. Passwords bcrypt; opaque random session token stored hashed in DB, HTTP-only secure cookie, CSRF same-site + origin checks for mutations, rate limits required before public deployment. Public tracking maps to allowlisted statuses/cities only. Never return internal notes, staff/rider, money, routes or audit data.

## Indexes and consistency
Unique AWB; status+updatedAt; branch+status; customer+createdAt; expectedDeliveryAt; event shipment+occurredAt and unique correlation/idempotency; bag/manifest/run membership uniqueness. Conditional atomic transitions prevent stale writes. Multi-document membership/dispatch/finance writes use Mongo transactions. Immutability enforced by append-only service APIs and DB permissions in production.

## Delivery milestones / verification
1. Foundation/auth/schema/config; verify lint/typecheck/build, auth scope tests.
2. Branch/customer/route/rates; verify tenant isolation and server pricing.
3. Booking/events/public tracking; verify AWB uniqueness, public redaction.
4. Bags/manifests/reconciliation; verify missing/extra/duplicate scan and dispatch gates.
5. Rider run/POD/failure/return; verify assignment and terminal rules, safe offline drafts.
6. Credit/COD/reports/in-app alerts; verify ledger audit and CSV scope.
7. Accessibility/print/PWA, deployment and manual full journeys.

## Current implementation status (honest boundary)
Implemented code includes Mongo-backed sessions, RBAC checks, origin verification and persistent rate-limit buckets; public website/tracking/pickup/enquiry/branch lookup; counter booking with server-side settings pricing, QR label, receipt print view and event/audit records; scan desk with camera and non-final local offline drafts; transaction-protected booking, manifest item membership/dispatch, delivery-run assignment, rider handoff/outcome, and remittance creation/reconciliation; direct-destination manifest receipt/reconciliation with discrepancy records; delivery proof recipient name, failed attempts, branch return and manager RTO lifecycle; scoped dashboard/audit/CSV; provider contracts and Mongo connection reuse. Seed script supports demo branches/routes/rates/customer fixtures, a sample sorted shipment, initial admin and optional non-production demo staff password.

Still incomplete and not a finished product: the API acceptance script has not been run against a staging replica-set MongoDB; multi-hop route legs can be configured, but complex hub reconciliation semantics need end-to-end verification; some return/transition and pickup conversion mutations are not transactional; branch/staff/route administration is basic create/deactivate rather than full CRUD/archive; booking field modes are configurable but origin/destination routing remains mandatory; proof policy exists, with bounded proof data stored in MongoDB rather than an external private storage adapter; credit/COD adjustments, invoices/GST, advanced pricing/rate-card administration, detailed rider/ageing/revenue report families, notification inbox and complete exception resolution remain incomplete. The PWA caches only app shell/static assets, not a full offline workflow. Do not use for live shipments or financial operations until DB-backed journeys and security/operational review pass.
