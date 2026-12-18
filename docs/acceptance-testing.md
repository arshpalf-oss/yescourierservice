# API acceptance journey

This is a destructive integration test: it books two real shipments and creates scans, bags, manifests, delivery runs, failed attempts, and custody events. Run it only against a disposable or staging MongoDB database. It is not a production smoke test and leaves its fixture records in that database.

## Prepare

1. Configure `.env.local` with the target `MONGODB_URI`, `SESSION_SECRET`, and `APP_URL`.
2. Seed the database with `npm run seed` and set `BOOTSTRAP_DEMO_STAFF_PASSWORD` to a unique temporary value. The seeded network must include the direct Mathura (`MTR01`) → Agra (`AGR01`) route.
3. Start the application at `ACCEPTANCE_BASE_URL`.
4. Set the manager, counter, and Agra rider credentials from the seed. Set `ACCEPTANCE_ALLOW_MUTATIONS=1` only after confirming the target is disposable/staging.
5. Run `npm run acceptance:api`.

## What the script verifies

- Counter booking creates a valid readable AWB using server-side pricing.
- Inward scans progress through origin acceptance, inward receipt, and sorting.
- Repeated scan idempotency key returns a duplicate result rather than repeating custody mutation.
- Bag insertion/sealing, manifest assignment, dispatch, and destination reconciliation succeed.
- Delivery-run assignment and rider handoff succeed; out-for-delivery and proof-of-delivery complete.
- Public tracking reaches Delivered and does not serialize known internal/financial fields.
- A second parcel follows failed attempt → rider return-to-branch → held-at-destination public status.

The script requires a replica-set MongoDB deployment because the operational transactions rely on MongoDB transactions. It was added as an executable suite but cannot be run in this workspace until a staging/disposable MongoDB URI and test accounts are configured. Do not point it at production: it creates operational and financial records and does not clean up immutable audit/custody history.
