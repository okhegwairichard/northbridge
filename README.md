# Northbridge Artist Management

A responsive artist-management and fan-experience prototype. This README is the running project status: update the completed and remaining work sections whenever the implementation changes.

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` if the local environment file is missing.
3. Configure the email and admin values in `.env`: `MANAGEMENT_EMAIL`, `SMTP_USER`, `SMTP_APP_PASSWORD`, and a strong `ADMIN_PASSWORD`.
4. Configure MongoDB with `MONGODB_URI` and `MONGODB_DATABASE` in `.env` (defaults connect to local MongoDB), and add the Cloudinary credentials for talent portrait uploads.
5. Start the server with `npm.cmd run dev` in Windows PowerShell, or `npm run dev` in a shell that supports npm scripts.
6. Open `http://localhost:3000/`. The management workspace is at `http://localhost:3000/admin/`.

When deployed behind a trusted reverse proxy, set `TRUST_PROXY` to the exact number of proxy hops between the client and this app (commonly `1`). Leave it at `0` when the app is directly exposed; trusting unverified forwarded headers can let clients bypass IP-based limits.

## Production hosting and monitoring

The app is prepared for Vercel's Express deployment: the root `index.js` exports the Express app, and all static pages and assets (including management pages) are under `public/`. Connect this repository to Vercel and deploy the project root; Vercel will build and deploy it from the connected branch. Set the following as Vercel Production environment variables before serving real requests:

- `MONGODB_URI` and `MONGODB_DATABASE`
- `ADMIN_PASSWORD` (use a unique, strong password)
- `TRUST_PROXY` (configure for Vercel's trusted proxy chain and verify client IPs before relying on IP-based rate limits)
- `MANAGEMENT_EMAIL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, and `SMTP_APP_PASSWORD`
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`

Set secrets only in Vercel's environment settings, not in GitHub or committed files. Confirm MongoDB network access allows the deployment, use production credentials, and test a request and management sign-in after deploy. If the database requires IP allowlisting, use a supported private or stable-egress option; do not broadly expose the database just to accommodate dynamic serverless addresses. Production startup does not require a writable local filesystem.

`GET /healthz` is a readiness check: it returns `200` only when MongoDB responds to a ping and `503` otherwise. Vercel captures application logs and deployment/runtime errors. Configure an external uptime monitor to request `/healthz` every five minutes and alert on non-`200` responses; review logs without recording fan contact or transaction details. No external monitoring account is configured by this repository.

GitHub Actions runs the automated test suite and JavaScript syntax checks on pushes and pull requests. The policy pages linked in the site footer are drafts; confirm the legal business identity, jurisdiction, and final terms before launch.

For Gmail, enable 2-Step Verification and create an **App Password** for `managenorthbridge@gmail.com`; put that value in `SMTP_APP_PASSWORD`. Do not use the account's normal Gmail password. The app password is required before notifications can be delivered. Admin sign-in also remains disabled until `ADMIN_PASSWORD` is set.

The local `.env` file is ignored by Git. Never put real email credentials, payment credentials, private keys, or secrets in `.env.example` or committed files. Only add verified public receiving addresses in the admin workspace; never enter private keys or recovery phrases.

The app uses MongoDB for shared fan requests, talent profiles, and crypto wallets. For a local MongoDB Community Server, start the MongoDB service; for MongoDB Atlas, set `MONGODB_URI` to the connection string and URL-encode any special characters in credentials. Cloudinary uploads are implemented server-side; set its three credentials in `.env` before using portrait uploads. Keep `CLOUDINARY_API_SECRET` and any MongoDB URI credentials server-side and never expose them in browser code.

Existing JSON-persisted requests are imported once into MongoDB, and the legacy JSON file is removed after a successful import. The first signed-in management browser also imports its cached profiles and wallets; old base64 portraits are uploaded to Cloudinary during that migration. Run the service checks with `npm test` and syntax checks with `npm run check`.

## Request data protection

Fan request records expire 12 calendar months after submission. MongoDB's TTL index removes expired records asynchronously, and application reads stop returning them as soon as the expiry time passes. Existing records are assigned an expiry based on `createdAt`; records with no usable creation date receive 12 months from migration.

The signed-in management workspace can export one request as JSON, redact its personal and transaction details while retaining the operational request record, or erase the entire request. Erasure also removes the matching legacy JSON entry if one remains. New fan requests are not stored in browser `localStorage`; both pages clear the old request cache on load, and the admin page clears its in-memory request list on sign-out. Provider-managed backups are separate: an erased record may remain in a backup until the configured provider retention period expires.

### Local encrypted MongoDB backups

Backups are generated on the Windows computer where this repository is installed, not on Vercel. This is a local-only copy: it does not protect against loss, theft, or failure of that computer or its backup drive. Use a separate encrypted external drive if available, keep the backup key in a separate secure place, and understand that old snapshots can contain requests later erased from the live database.

1. Install the official MongoDB Database Tools for Windows and ensure `mongodump` and `mongorestore` are on `PATH`. Keep the local MongoDB Windows service running; monthly restore checks use it and only restore into a temporary local database.
2. Ensure `.env` has a working `MONGODB_URI` with read access to the production database, plus `MONGODB_DATABASE`. Do not use this script on a shared or untrusted computer.
3. Run `npm.cmd run backup:schedule`. It creates a random AES-256-GCM key in the ignored local `.env` if one is not already configured, then registers a weekly backup (Sunday 02:15) and monthly isolated restore verification (first day of month, 03:15) for the current Windows user. Tasks run only while that user is signed in. Choose a separate drive for `MONGODB_BACKUP_DIR` in `.env` if possible.
4. Run `npm.cmd run backup` once and then `npm.cmd run backup:verify` to verify setup immediately. Encrypted `.nbak` files older than 28 days are removed after a successful backup. Review `backup.log` in the backup directory and Windows Task Scheduler history regularly.

The database URI password is supplied to MongoDB Database Tools through a temporary config file rather than the process command line; the config and plaintext dump are deleted after each run. Each restore test checks that collections can be restored and counted, then drops its uniquely named temporary database. Protect the backup key: losing it makes the encrypted files unrecoverable. Do not copy plaintext dumps or `.env` into cloud-sync folders or commit backups. Before using a restored production database, separately confirm 12-month expiry and remove requests that have expired; a snapshot can reintroduce data erased after it was taken.

The public [privacy notice](./public/privacy.html) and [payment policy](./public/payment-policy.html) describe current request handling and manual payment flows. They are draft language, not legal advice; update them for the actual operating entity, jurisdiction, and applicable consumer/privacy requirements before launch.

## Project layout

- `public/` — public fan experience (`index.html`, styles, and scripts); the server maps it to `/`.
- `public/admin/` — separate management page, styles, and roster/request controls.
- `public/data.js` — shared sample talent, services, and browser-storage keys.
- `server.js` — Express server entry point.
- `server/app.js` — Express app and middleware setup.
- `server/routes/` — public/static and management route modules.
- `server/controllers/` — runtime configuration response.
- `server/controllers/healthController.js` — MongoDB-backed readiness endpoint.
- `server/services/emailService.js` — branded fan email templates and Gmail SMTP delivery.
- `server/services/requestStore.js` — MongoDB-backed fan request persistence and one-time JSON migration.
- `server/services/requestPrivacy.js` — request expiry and personal-data redaction policy.
- `server/services/mongoDatabase.js` — MongoDB connection, indexes, and initial roster seeding.
- `server/middleware/rateLimit.js` — MongoDB-backed distributed rate limits for management and email actions.
- `server/services/catalogStore.js` — shared MongoDB talent and wallet persistence.
- `server/services/cloudinaryService.js` — secure Cloudinary portrait upload and cleanup.
- `server/middleware/adminAuth.js` — password sign-in and MongoDB-backed, expiring admin sessions.
- `server/config/` — local environment loading.

## Completed

- [x] Responsive public talent directory, search, categories, and artist profiles.
- [x] Show booking, meet-and-greet, fan-card, and foundation donation request forms.
- [x] USD pricing and sample US/UK artist locations.
- [x] Artist-specific USD prices configured by management and shown in checkout rather than on artist profiles.
- [x] Bank/card selections save a pending request and offer a prefilled email handoff to management.
- [x] Management can add/remove public crypto wallets; fans can copy the selected address, verify its network, and submit a transaction reference for manual review.
- [x] Branded email notifications for Pending, Confirmed, and Rejected requests, sent server-side through Gmail SMTP.
- [x] Admin sign-in protects status email actions; SMTP credentials stay on the server.
- [x] Admin sessions persist in MongoDB for eight hours and are removed after logout or expiry.
- [x] MongoDB-backed rate limits protect management APIs, sign-in, public request emails, and admin email sends across app instances.
- [x] Request records expire 12 months after submission; management can export, redact, or erase an individual request.
- [x] Fan requests, talent profiles, and crypto wallets are shared through MongoDB.
- [x] Existing JSON requests and the first management browser's cached roster/wallets are migrated into MongoDB.
- [x] Management can confirm/reject MongoDB-stored requests; email delivery status and retry actions are also stored server-side.
- [x] Separate `/admin/` workspace to add/remove talent and confirm/reject pending requests.
- [x] Device portrait upload with browser-side preview, server-side JPEG optimization, Cloudinary storage, and Cloudinary cleanup when a profile is removed.
- [x] Public and management pages use the same MongoDB catalog across browsers; browser storage is only a catalog cache and migration source.
- [x] `.env` configuration, `.env.example`, and Git ignore rules.
- [x] Express server split into app, routes, controller, and environment modules.

## Remaining before production

- [ ] Install MongoDB Database Tools, configure local encrypted backups and Windows scheduled tasks, and verify a restore.