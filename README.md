# Northbridge Artist Management

A responsive artist-management and fan-experience prototype. This README is the running project status: update the completed and remaining work sections whenever the implementation changes.

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` if the local environment file is missing.
3. Set `MANAGEMENT_EMAIL` and `CRYPTO_WALLET_ADDRESS` in `.env` before using the payment contact flow.
4. Start the server with `npm.cmd run dev` in Windows PowerShell, or `npm run dev` in a shell that supports npm scripts.
5. Open `http://localhost:3000/`. The management workspace is at `http://localhost:3000/admin/`.

The local `.env` file is ignored by Git. Never put real payment credentials, private keys, or secrets in `.env.example` or committed files. The configured crypto address is public information, not a private key.

## Project layout

- `public/` — public fan experience (`index.html`, styles, and scripts); the server maps it to `/`.
- `admin/` — separate management page, styles, and roster/request controls.
- `public/data.js` — shared sample talent, services, and browser-storage keys.
- `server.js` — Express server entry point.
- `server/app.js` — Express app and middleware setup.
- `server/routes/` — public/static and management route modules.
- `server/controllers/` — runtime configuration response.
- `server/config/` — local environment loading.

## Completed

- [x] Responsive public talent directory, search, categories, and artist profiles.
- [x] Show booking, meet-and-greet, fan-card, and foundation donation request forms.
- [x] USD pricing and sample US/UK artist locations.
- [x] Bank/card requests stay pending and link to the configured management email.
- [x] On-site crypto-reference request flow with a clear demo-mode notice.
- [x] Separate `/admin/` workspace to add/remove talent and confirm/reject pending requests.
- [x] Device image upload with browser-side resizing, preview, and local persistence.
- [x] Shared browser storage between the public and management pages.
- [x] `.env` configuration, `.env.example`, and Git ignore rules.
- [x] Express server split into app, routes, controller, and environment modules.

## Remaining before production

- [ ] Replace the sample management email and wallet placeholder with approved values.
- [ ] Integrate and verify real crypto payments; the current flow only records a reference.
- [ ] Connect real bank/card support or remove those options when unavailable.
- [ ] Add authenticated staff accounts, authorization, and audit history to the admin workspace.
- [ ] Replace browser-only storage with a shared database and server-side validation.
- [ ] Configure Cloudinary and move profile image uploads to hosted storage.
- [ ] Add automated tests, production hosting, monitoring, and privacy/payment policies.
