# Siddhesh's portfolio: public website + private owner dashboard

This is a runnable local starter project built from the finalized portfolio revision. The original door loading sequence, interactive portrait, GT3 RS drift path, scrolling palette (black → Porcelain), horizontally pinned projects, curved achievement gallery and elastic memories wall are retained. Public editing controls and IndexedDB writes were removed. The dashboard uses server-side authentication.

## Local setup and owner sign-in

The hero self-hosts Gambarino Regular. For a new checkout, place the unmodified `Gambarino-Regular.woff2` from your [Fontshare download](https://www.fontshare.com/fonts/gambarino) in `assets/`. The font is kept out of Git so the source repository can be shared.

1. Use Node.js 24 or newer. From this project directory, run `npm ci`.
2. Create an owner-only copy of the sample configuration. Keep your existing `.env` if you already have one.

   ```sh
   umask 077
   cp -n .env.example .env
   chmod 600 .env
   ```

3. Edit `.env` locally. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from your Google Cloud **Web application** client. Set `OWNER_GOOGLE_EMAIL` to the exact Gmail or Google Workspace address you will sign in with. Generate a unique encryption key with `openssl rand -hex 32` and put the result in `TOTP_ENCRYPTION_KEY`. Keep the client secret, encryption key, setup QR and setup key private.
4. Keep the local origin at `http://127.0.0.1:3000` and callback at `http://127.0.0.1:3000/auth/google/callback`. In Google Auth Platform, check the Web client's authorized origins and redirect URIs for these exact values. If your consent screen is External and in Testing, add your owner email under **Audience → Test users** if Google restricts access. [Google consent-screen setup](https://developers.google.com/workspace/guides/configure-oauth-consent)
5. Stop any existing portfolio process listening on port 3000, then run `npm start`. If the preview was started in the background, find its PID with `lsof -nP -iTCP:3000 -sTCP:LISTEN` and stop that portfolio process with `kill PID`. Use `127.0.0.1` in the browser so the URL matches the registered origin.
6. Open [Siddhesh login](http://127.0.0.1:3000/login), choose **Continue with Google**, and select the owner account. The server checks the verified email and stores the Google account's stable ID after you confirm enrollment.
7. In Google Authenticator, tap **+**, then **Scan a QR code**. Scan the QR from the local portfolio page. If using **Enter a setup key**, choose **Time based** and use the key shown in the site's enrollment form. Enter the current six-digit code on the portfolio page and select **Verify code**.
8. Verify that the developer dashboard opens at `/admin`. Log out and sign in again to confirm that Google sign-in leads to a code prompt. Wait for the app to show a fresh code if the previous code is still displayed.

The public portfolio runs with the authentication fields unset. Owner access requires Google sign-in and a valid authenticator code. Earlier password sessions do not grant access.

### Recover your authenticator locally

If you lose access to your authenticator, stop the server and run `npm run reset:totp -- --confirm` from the project directory. This revokes dashboard sessions and removes the authenticator enrollment while retaining the bound Google account. Restart and sign in with that account to enroll again. Drafts, media and publication history are retained. The same reset is required if you rotate or lose the encryption key.

The dashboard supports editable main portfolio copy, three project cards, achievement and memory photos/captions/reordering, a private photo library, draft saves, explicit publication, and restoration of ten prior publications. Changes are shared through a single SQLite database across browsers once published. Photo uploads accept JPEG, PNG, WebP, AVIF and HEIC. HEVC-based HEIC decoding uses macOS when the site runs on a Mac. Video is deliberately not accepted in this first secure version. The original custom hero portrait uses calibrated animation geometry; editing the specialized hero artwork and page structure still requires source changes. Project slots and skill slots are fixed at three for the current design.

### Work with drafts
- Use **Achievements** or **Memories** to upload multiple images into the gallery draft. Use **Remove from gallery** and publish to take an entry off the public page. The photo library retains the file so you can reuse it or restore an earlier publication.
- Upload a photo in the private library or directly from the section's picker. Choose it and fill out the title/caption. It stays private until a published section references it.
- **Save draft** keeps content private; **Publish changes** makes the saved draft public. If another tab changed the draft, reload instead of overwriting its edits.
- **Publication history** restores a previous version to a draft; this does not automatically publish it. To delete a photo, first remove its uses and save the draft. If it is published, publish the removal. Deleting a photo from retained history requires a separate confirmation. Publication makes an image public: no software can revoke copies already downloaded by visitors.

## Security controls implemented

- Single owner with Google OpenID Connect authorization code flow, PKCE, one-time state and a verified nonce. After enrollment, the app requires the same Google subject ID as well as the configured verified email. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
- Every admin API and private media read checks a server-side session. Random 256-bit session tokens are stored as hashes. A fresh login revokes older sessions, and logout revokes the current session. 30-minute idle timeout / 8-hour absolute timeout; HttpOnly, SameSite=Strict cookies; Secure and __Host- cookie in HTTPS mode.
- Mandatory TOTP with short-lived enrollment and verification challenges, five attempts per challenge, an additional owner limit and one-time acceptance of each time step. The seed is encrypted with the local key and shown only during enrollment. TOTP verification and authenticated writes require the configured Origin and a CSRF token.
- Server-side allowlists, parameterized SQL, strict content schema, escaping for HTML and JS data, security headers (nonce-based CSP, frame denial, nosniff, referrer and permissions policies). The existing animated CSS needs inline style permission; scripts do not require unsafe-inline or unsafe-eval.
- Uploaded files must decode as a supported still image; extension and filename are not trusted. Each image is decoded, re-oriented, resized, re-encoded as WebP, and stripped of the original metadata. Limits: 25 MB input, 50 megapixels, 3 MB output, 400 images/768 MiB library, 120 per gallery; one image processing operation at a time. Generated IDs, not arbitrary filenames. No SVG, HTML, GIF, video or executable upload support. Media stored as SQLite BLOBs outside any public directory. Draft-only media not exposed to public requests.
- Private database directory and restricted file mode where supported; no broad static-directory serving, no database/download route, no CORS permissiveness. Audit logs omit credentials, cookies and CSRF tokens. Recent signed-in activity and publication actions shown in dashboard. Ten consecutive publication snapshots retained.

## Tests

Run `npm test`. The HTTP integration suite uses a temporary database, simulated Google token exchange and synthetic authenticator seed. It checks the OAuth redirect and PKCE parameters, callback state and identity checks, enrollment, repeated sign-ins, used-code rejection, throttling and the dashboard access boundary. It also exercises draft moves, publication, media privacy, restore and logout. Use the local setup steps to verify the real Google account and phone enrollment.

## Backup

`npm run backup` creates a consistent SQLite snapshot in `backups/` using the SQLite backup API. It includes content, media, the encrypted authenticator seed and session state, so protect it like a secret. Store encrypted copies outside your web server and keep the encryption key separately in private storage. After restoring a database, run the local authenticator reset before serving it so old sessions are revoked, then enroll again. Keep `data/` and `backups/` out of source control. Do not copy a live SQLite file alone because WAL data may be missing.

## Deployment: do not expose the local development port

This is a **local-first implementation**, not an independently certified production deployment. A static host (GitHub Pages, Netlify static-only or a plain HTML file) cannot run the private dashboard. Use a persistent Node-capable server, with a persistent encrypted volume for the database, a managed HTTPS reverse proxy and a restricted runtime account. Run only one server process against this database. The server binds to 127.0.0.1 and validates the configured external Host and exact Origin. Use a dedicated subdomain and HTTPS. For example, after obtaining a domain and setting up your TLS proxy:

```sh
PUBLIC_ORIGIN=https://portfolio.example.com PORT=3000 DATA_DIR=/private/portfolio-data npm start
```

`portfolio.example.com` is an example, not your domain. A reverse proxy must forward the actual host and route HTTPS requests to loopback port 3000; HTTP should redirect to HTTPS at the proxy. Secure cookies and HSTS activate in HTTPS mode. HTTP mode accepts only loopback origins and is for local testing. Configure proxy body/time limits, real client IP/rate limits, DDoS protections and a managed WAF. The built-in per-peer limit deliberately does not trust user-supplied forwarded IP headers; behind a shared reverse proxy it can temporarily lock out the owner along with attackers, so add infrastructure-level controls. Keep OS/Node/Sharp updated; review npm audit/security advisories and install from the committed dependency lockfile on your deployment platform.

Before public launch, register the deployed origin and callback in Google Cloud, verify TLS, test backup and recovery, configure alerting and edge throttles, verify hosting permissions and obtain independent security testing. Do not deploy with real sensitive material until these are configured. Every publicly published photo is downloadable, so only publish photos you have permission to share, and avoid sensitive certificate identifiers or private information.

## Files
- `server.cjs`: server, explicit routes, authentication, cookies, upload processing and security controls.
- `model.cjs`: SQLite schema, content validation and default content.
- `private/public.template.html`: final public animated portfolio with safe rendering markers.
- `private/admin.html`, `private/login.html` and `assets/`: dashboard/login pages and UI, using the approved palette.
- `owner-auth.cjs`: Google sign-in, authenticator enrollment and session issuance.
- `scripts/reset-totp.cjs` and `scripts/backup.cjs`: local owner utilities.
- `tests/security.test.cjs`: automated integration regression tests.

OWASP guidance used: Authorization, Authentication, File Upload, Session Management and CSRF Prevention Cheat Sheets (https://cheatsheetseries.owasp.org/).
