# Daily operations runbook (target workflow)

These procedures describe the intended flow and the subset currently supported by the prototype. Several workflows are incomplete; do not treat this app as reconciled source of truth or use it for live shipments until the gaps in the architecture document are closed.

- Counter: authenticate with individual account, verify sender/receiver and parcel, select authorized payment type, book, print AWB label/receipt, hand parcel to inward scan queue. Never share internal notes.
- Branch/hub: scan inward and confirm physical parcel; inspect duplicate/unexpected branch alerts; sort, bag and seal; create manifest from scanned items; compare physical contents to expected list before dispatch.
- Dispatcher: record route and optional vehicle/driver, reconcile all items, obtain exception approval for discrepancies, dispatch; destination staff scan all arrivals, record shortage/excess/damage/unreadable items, and resolve before closing.
- Delivery: dispatcher assigns only destination parcels to rider; rider confirms handoff, views only assigned delivery data, scans and marks out-for-delivery. Capture recipient name and configured proof. Failed attempt requires reason and note when Other; follow configured reattempt/hold/return outcome. Return undelivered items to branch and reconcile.
- Manager: review ageing, exception and discrepancy queues daily; authorize overrides with reason; inspect audit trail. Finance reconciles collections/remittances separately; never edit immutable shipment price snapshots.
- Incident: suspected loss/damage → preserve scan evidence, open exception case, restrict casual status changes, notify manager through approved channel. No public exposure of recipient or financial data.
