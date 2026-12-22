# Portfolio security audit

## Scope and results

Reviewed the local Node application, Google OAuth and TOTP integration, SQLite schema, dashboard and public templates, media pipeline, recovery scripts, environment handling and npm lockfile on December 22, 2026. Used source inspection, existing local integration tests with simulated Google responses, read-only database inspection and ordinary loopback HTTP checks. No traffic or load testing was sent to a public deployment.

The integration suite passed. It covers the owner boundary, Google callback state and identity checks, TOTP enrollment and replay rejection, CSRF, private media access, upload validation and the dashboard workflow. `npm audit --omit=dev` returned zero known advisories for the locked npm dependencies. That check does not cover all bundled native libraries, the OS, browser, deployed reverse proxy or Google Cloud settings.

The local process listens on `127.0.0.1:3000`. The database and data directory are mode `0600` and `0700`, respectively. Before the review, the database had no enrolled Google owner, no active MFA sessions and no rows in the legacy password tables. The new `.env` is ignored by Git and is mode `0600`.

## Findings

| ID | Severity | Evidence | Impact and remediation |
| --- | --- | --- | --- |
| 1 | High priority credential exposure | OAuth client secret was shared in the chat | Treat this copy as exposed. Rotate the client secret in Google Cloud, update the local environment with the replacement, then disable the old secret. A client secret alone does not satisfy the Google owner and TOTP checks. |
| 2 | Medium | `owner-auth.cjs:144–160` and `owner-auth.cjs:211–225` | First enrollment and enrollment after a reset trust access to the configured Google account. If that Google account is already compromised during this window, an unauthorized user can bind an authenticator. Require a short-lived, one-use enrollment approval generated on the host and keep owner enrollment local. |
| 3 | Medium when publicly exposed | `owner-auth.cjs:96–103` | Google sign-in starts are limited by socket peer address. Clients behind a shared reverse proxy or NAT may share one quota, so unrelated traffic can delay owner access. Enforce per-client limits at a trusted edge and restrict owner sign-in routes at that edge. |
| 4 | Medium when publicly exposed | `server.cjs:22–24`, `server.cjs:39`, `server.cjs:43` | The unauthenticated homepage renders and sends roughly 4.4 MB per response. Public images are also read from SQLite and sent with `no-store`. Sustained traffic can consume bandwidth and block the main process on rendering or database work. Move immutable artwork out of HTML and cache public assets or a versioned published page. Keep drafts and auth responses private and uncached. |
| 5 | Medium in recovery | `scripts/backup.cjs:3`, `owner-auth.cjs:77–88` | Database backups include owner session rows and the last accepted TOTP time step. Restoring a recent backup with the same key can restore a still-valid session that had been logged out or move replay tracking backwards. Exclude transient auth tables from backup exports or clear them as an enforced restore step before serving traffic. |
| 6 | Medium hardening | `owner-auth.cjs:77–88`, `owner-auth.cjs:227–238`, `server.cjs:44–50` | A valid local session authorizes publishing and other changes until logout or expiry. Google security events do not end the local session and publish requires no fresh authentication. Add a local revoke-all command that preserves enrollment and require recent authentication for high-impact actions. Consider Google security-event handling where supported. |
| 7 | Low hardening | `owner-auth.cjs:195–207`, `server.cjs:61`, `model.cjs` audit helper | Invalid TOTP attempts and throttling are not recorded as security events. The database audit is local and bounded. Record aggregate failure and lockout events without codes, cookies or query strings. Set an alert for repeated failures and enrollment or reset events. |
| 8 | Low deployment risk | `owner-auth.cjs:119–140` | Google sends the authorization code and state in the callback query. The application does not log them. A proxy or telemetry stack that records full URLs could retain them. Redact the callback query and auth headers at every logging layer. |
| 9 | Low hardening | `server.cjs:51–55`, `server.cjs:59` | Upload admission and media-reference checks rely on a single Node process. With several workers sharing SQLite, the count-check/write and reference-check/delete pairs can race. Keep the documented single-process deployment or make these operations atomic across workers. |

TOTP protects the dashboard after enrollment and rejects code reuse. A typed authenticator code can still be relayed in real time. An origin-bound passkey or security key at the owner access layer provides stronger protection for a publicly reachable dashboard. [NIST guidance on phishing resistance](https://pages.nist.gov/800-63-4/sp800-63b.html#phishing-resistance)

## Controls verified

- The Google login uses an exact redirect URI, PKCE, one-time state, ID token validation, a nonce, a verified owner email and a Google subject ID binding after enrollment.
- The Google callback alone cannot issue a dashboard session. The app issues a new opaque session only after a valid TOTP and stores the accepted time step in the same transaction.
- Dashboard writes require a session, an exact Origin check and a CSRF token. Private download routes require a session. Public downloads check for references in published content.
- SQL values are parameterized. The application escapes editable public text and JSON and uses text nodes for dashboard rendering. Uploads are restricted to supported raster formats and re-encoded as WebP with input size, pixel and output limits.
- The server sends a restrictive script policy, frame denial, no-referrer and MIME-sniffing protection. A deployment configured with an HTTPS origin also sets Secure cookies and HSTS. That deployment path requires separate review against the actual proxy and TLS settings.

## References and limits

Rotate the disclosed OAuth credential before relying on it. [Google OAuth credential handling](https://developers.google.com/identity/protocols/oauth2/resources/best-practices)

Treat MFA enrollment and reset as sensitive operations. [OWASP MFA guidance](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html)

Apply rate limits and caching at the edge before publishing. [OWASP denial-of-service guidance](https://cheatsheetseries.owasp.org/cheatsheets/Denial_of_Service_Cheat_Sheet.html)

Keep callback queries and authentication material out of access logs. [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

A source review and local integration tests cannot establish that a site has no vulnerabilities. Production access controls, Google Cloud consent settings, reverse-proxy logging and throttling, TLS, alerting, backups and live sign-in require separate verification.
