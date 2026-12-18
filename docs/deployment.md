# Deployment

## Environment
- `MONGODB_URI`: MongoDB Atlas replica-set URI; transactions are required by booking, manifest item/dispatch, delivery-run creation/handoff/outcome and remittance workflows.
- `SESSION_SECRET`: random 32+ character secret; used to HMAC the opaque session token index. Rotate by expiring all existing sessions.
- `APP_URL`: canonical HTTPS origin for metadata and sitemap.
- `CRON_SECRET`: reserved; no cron endpoint is implemented.
- `STORAGE_PROVIDER=disabled`, `NOTIFICATION_PROVIDER=in_app`, `MAPS_PROVIDER=disabled`: current zero-paid-provider mode.
- `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`: optional initial administrator; remove after setup.
- `BOOTSTRAP_DEMO_STAFF_PASSWORD`: optional shared temporary password for seeded demo staff, non-production only; rotate/delete immediately after testing.

Never commit `.env.local`; no provider credentials are required.

## Atlas + Vercel

1. Provision an Atlas replica-set cluster, create a least-privilege database user, and configure network access for your Vercel deployment strategy.
2. Import this repository to Vercel; use Node.js 20.19+ (recommended 22) and set all required environment variables for Preview and Production separately.
3. Deploy and verify health, database connectivity, index creation, secure cookies, trusted origin handling, request limits, PWA over HTTPS, and private tracking redaction.
4. Run seed explicitly against a reviewed non-production database. Test using temporary demo accounts, then remove them and test accounts before live operation.
5. Configure backup/restore, retention, monitoring, alerting, incident response, and privacy/legal review before any real personal data.

## Important deployment gate
Build/type/lint/unit tests are not proof of courier workflows. No MongoDB-backed E2E/manual acceptance run was possible without an operator-provided replica-set URI. The app is not production-ready until every outstanding workflow in `docs/architecture.md` is implemented, integration/E2E/security reviews pass, and a full seeded lifecycle is manually verified in staging.
