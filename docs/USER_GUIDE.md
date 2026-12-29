# User & Administrator Guide — eDelivery BTS Pro

## 1. Roles & Permissions Summary

- **MasterAdmin / SuperAdmin:** Manage all stations, register new stations, create/disable users, restore archived batches, inspect audit logs, and run full station operations.
- **Admin:** Manage station operations, upload MPD manifests, scan shipments, run manual archives, export reports, and manage `SubAdmin`/`Scanner`/`DA` accounts inside their assigned station.
- **SubAdmin:** Upload MPD manifests, scan shipments, view/export reports, upload photos, and create `Scanner`/`DA` accounts inside their assigned station.
- **Scanner:** View station dashboard, scan barcodes (with offline queue support), view photo proofs, and read reports.
- **DA (Pickup/Delivery Associate):** View station dashboard/reports and upload delivery/exception photo proofs.

## 2. Daily Station Workflow

1. **Sign In:** Log in using your assigned username and password. If you see the temporary password banner, update your password immediately via **Password**.
2. **Select Station & Date:** Top admins may switch stations or view `ALL Stations`. Click the date button to open the square calendar (green dots indicate dates with data) or click **All Dates**.
3. **Upload MPD Manifest:** Admins click **Upload MPD (.xlsx/.csv/.json)**. Duplicate tracking IDs within the station are skipped automatically. Active row counts exceeding the station threshold trigger automatic archival of oldest completed rows.
4. **Scan Barcodes:** Open the **Scanner** tab. USB/Bluetooth keyboard-wedge scanners automatically submit on Enter. Toggle **Mark as Fallback Resolved** for fallback entries. Scans queue locally with UUID idempotency keys when offline and sync automatically when online.
5. **Review Pending & EOD Clearance:** Open **Overview** for live KPIs and charts, or **Associates & EOD** to copy or share the End-of-Day summary on WhatsApp and check DA gate-pass clearance.
6. **Upload Photo Proofs:** Use **Photo Proofs** to attach JPEG, PNG, or WebP evidence to any tracking ID.
7. **Export Reports:** Click **Export .xlsx** (3-sheet workbook: `All_Shipments`, `Pending_Associates`, `DA_Clearance`) or **Export .csv**. All exports automatically neutralize spreadsheet formula injection characters.

## 3. Administrator Operations

- **User Management (`Admin → Users`):** Create new accounts, assign roles/stations (strictly hierarchy-enforced), or disable compromised/departed staff (immediately revokes active sessions).
- **Station Directory (`Admin → Stations`):** Register stations and configure archival thresholds.
- **Archives & Uploads (`Admin → Archives & Uploads`):** Review MPD upload history, inspect archive batches, and restore archived batches (`MasterAdmin`/`SuperAdmin`).
- **Audit Logs (`Admin → Audit Logs`):** Filter immutable security and operational events by severity (`INFO`, `WARN`, `CRITICAL`).
