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

Run `npm test`. The HTTP integration suite uses a temporary database, simulated Google token exchange and synthetic authenticator seed. It checks the OAuth redirect and PKCE parameters, callback state and identity checks, enrollment, repeated sign-ins, used-code rejection, throttling and the dashboard access boundary. It also exercises draft moves, publication, media privacy, restore and logout. Public tests cover protected previews, bounded processing, backup recovery, HTTPS enrollment restrictions, and the Pages export. Use the local setup steps to verify the real Google account and phone enrollment.

## Backup and recovery

`npm run backup` creates a private SQLite snapshot in `backups/`. It includes content, media, and encrypted enrollment state. The export removes active sessions and pending sign-ins. When the app opens a restored backup, it automatically revokes login state and requires authenticator enrollment on the local host. The verified Google account binding is retained.

Store encrypted backup copies separately from the encryption key. Keep `data/`, `backups/`, and `.env` private. Use `npm run revoke:sessions` to revoke current sessions while preserving the enrolled authenticator.

## Share with Cloudflare Pages

Run `npm run export:public` after publishing from the local dashboard. The export automatically checks for private files, unpublished photos, credentials, and malformed security headers. You can rerun these checks with `npm run verify:public`. The generated `dist/` directory is a static snapshot for the requested `siddheshbirewar.pages.dev` project, subject to name availability. It includes public certificates and memories as watermarked previews and keeps the owner service and its database local.

Follow [CLOUDFLARE-PAGES.md](CLOUDFLARE-PAGES.md) for Direct Upload and update steps. Each new local publication needs a fresh export and deployment. The public snapshot uses script hashes in its Content Security Policy.

## Public media protection and security review

Certificates and memories use watermarked, resized previews on the public website. The owner library serves the stored copies after authentication. Photo drag and media context menus are suppressed to discourage casual copying. Visitors can still save rendered responses or take screenshots.

The application serves embedded artwork as cacheable, content-addressed assets. Public image conversions and their cache are bounded. Private responses remain uncached.

The previously shared Google OAuth client secret still needs replacement. Keep its replacement in the local environment. See [SECURITY-AUDIT.md](SECURITY-AUDIT.md) for the reviewed scope, fixes, verification, and remaining deployment checks.

For a future persistent Node deployment, configure an exact HTTPS public origin, its Google callback, encrypted persistent storage, per-client edge rate limits, and callback log redaction. Initial and recovery authenticator enrollment require the local host.

## Files
- `server.cjs`: server, explicit routes, authentication, cookies, upload processing and security controls.
- `model.cjs`: SQLite schema, content validation and default content.
- `private/public.template.html`: final public animated portfolio with safe rendering markers.
- `private/admin.html`, `private/login.html` and `assets/`: dashboard/login pages and UI, using the approved palette.
- `owner-auth.cjs`: Google sign-in, authenticator enrollment and session issuance.
- `scripts/reset-totp.cjs` and `scripts/backup.cjs`: local owner utilities.
- `tests/security.test.cjs` and `tests/public-security.test.cjs`: isolated authentication, media, backup, and export regression checks.

OWASP guidance used: Authorization, Authentication, File Upload, Session Management and CSRF Prevention Cheat Sheets (https://cheatsheetseries.owasp.org/).
