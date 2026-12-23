# Portfolio security review

Reviewed December 23, 2026.

## Scope and evidence

The review covered the Node server, published and draft content boundaries, owner Google identity verification, TOTP, cookies, CSRF, URL validation, media processing and deletion, public asset delivery, backup recovery, and the Cloudflare Pages export.

Verification used the existing owner integration suite and new isolated regression checks. Each test uses disposable SQLite storage and synthetic accounts and photos. Six tests passed with zero failures. The npm advisory check returned zero known advisories for the installed dependency tree. Native codecs, the operating system, Cloudflare account configuration, Google Cloud configuration, and a live public deployment require separate verification.

## Findings and status

| Priority | Status | Finding and action |
| --- | --- | --- |
| High | OPEN | The owner confirmed that the Google OAuth secret previously pasted in chat still needs replacement. Create a replacement in Google Cloud, update the local environment, and disable the exposed secret. Values are excluded from Git and the Pages export. |
| Medium | FIXED | Public gallery requests previously returned the stored owner copies. They now return resized, watermarked previews. Private media continues to require an owner session. |
| Medium | FIXED | The homepage embedded several megabytes of artwork. The server extracts this artwork into explicit content-addressed routes with immutable caching and caches rendered published content by revision. |
| Medium | FIXED | Generating public previews could create unbounded image work. Processing is limited to two active conversions, 24 queued tasks, and a 32 MiB result cache. Requests for the same image share a conversion. |
| Medium | FIXED | Upload quota checks and media inserts were separate operations. A single SQLite transaction now checks and inserts atomically. Image decoding remains serialized within each server. |
| Medium | FIXED | Backups retained active sessions and pending sign-ins. Backup exports now clear transient authentication tables, restrict file access before copying, and mark restores for automatic session revocation and authenticator re-enrollment. |
| Medium | FIXED | First-time owner authenticator enrollment was available on an HTTPS public origin. Initial enrollment and recovery enrollment now require the local HTTP host. The verified Google subject binding is retained. |
| Low | FIXED | There was no independent local command to revoke sessions while preserving enrollment. Use `npm run revoke:sessions`. |
| Low | FIXED | Invalid authenticator attempts lacked an audit event. Rejected verification is now recorded without the code or secret. |
| Low | FIXED | Private routes had no explicit search-engine exclusion. Owner pages and APIs now send noindex headers. Public gallery previews also discourage image indexing and cross-site embedding. |
| Deployment | PREPARED | A Pages export contains published content, public runtime assets, and protected image previews. Private dashboard files, draft-only photos, the database, sessions, and configuration files are excluded. |
| Deployment | OPEN | The requested Cloudflare Pages project name must be available in the owner's account. Cloudflare authentication, deployment, HTTPS response headers, and the final public URL remain unverified. |

## Follow-up performance and export review

The follow-up review found offscreen certificate animation, repeated resampling of large memory photos, and long text blur entrances contributing to perceived lag. Certificate and portrait loops now stop outside the viewport. Memory cards use bounded 384 × 512 drawing surfaces, fewer deformation bands, and a 24-item cache. The portrait prepares its colour layer once per layout, and text entrances use shorter, smaller groups.

An instrumented Chromium fixture at 1440 × 900 with 60 certificates and 60 memories used approximately 193 ms of callback CPU during the original 1.8-second Memories interaction and 93 ms after the changes. The slowest observed Memories callback decreased from 22.4 ms to 2.5 ms. Hidden certificate and portrait callbacks were absent in the final sample. These are local synthetic measurements and do not establish a frame-rate guarantee for every device.

Public export assets now use an explicit allowlist. Every export is verified before it replaces the upload directory. Verification checks exact public files, authorized published photos, configured secret values from the local environment, common credential signatures, symbolic links, owner-route links, required security headers, and Cloudflare's 2,000-character header-line limit. Negative regression checks demonstrate rejection of private files, unpublished photos, secret values, symlinks, and oversized header lines.

The fresh npm advisory check reported zero known dependency advisories. The earlier exposed OAuth credential remains unresolved until it is replaced. The Cloudflare account, final deployment, and operating-system patch state remain unverified.

## Controls checked

- Google ID tokens are verified with the established library. The callback checks a one-time state, nonce, verified owner email, authoritative Google identity, and the pinned subject after enrollment.
- Successful Google sign-in leads to mandatory TOTP. The accepted time step is updated with session issuance in one transaction. Used codes are rejected.
- Owner routes require server-side sessions. Session cookies are HttpOnly and SameSite Strict, with Secure and the __Host- prefix on HTTPS. Sessions expire after 30 idle minutes or eight total hours.
- Writes require the configured Origin and a CSRF token. Public visitors cannot access private library files or mutate dashboard content.
- Content is validated against exact field schemas. SQL values use bound parameters. HTML and inline JSON are escaped.
- Uploads are restricted by decoded raster type, input bytes, pixel count, output size, and library quota. Stored output is re-encoded WebP with original metadata removed. HEIC conversion on macOS uses a fixed executable and generated temporary paths with a timeout and cleanup.
- File serving uses explicit asset maps and validated generated media identifiers. Local environment and database paths are outside public serving.
- Publishing makes images public only when referenced by published content. A later removal invalidates the application preview cache by publication revision.
- The Pages exporter writes into a generated directory, validates existing output ownership, generates script hashes for its Content Security Policy, includes an explicit 404 page, and reads a consistent database snapshot.
- Browsing, keyboard controls, touch galleries, and reduced-motion behavior remain available. Copy deterrents apply to photo drag and media context menus.

## Copy protection

A public image must reach the visitor's browser to be displayed. Watermarks, previews, drag suppression, and context-menu suppression discourage casual copying. Screenshots, browser inspection, and saved rendered responses remain possible. These controls do not provide download prevention.

Publication history and local backups may retain photos. Explicit permanent deletion from history removes the matching references. A Pages removal takes effect after creating and deploying a new export. Previously downloaded files or prior Cloudflare deployments can retain copies.

## Hosting considerations

The Node application uses persistent SQLite and owner authentication. For the requested pages.dev address, use the public export described in CLOUDFLARE-PAGES.md and keep the owner service local. Future online editing would require a separately hosted persistent backend or an explicit migration.

For a future public Node deployment, verify the registered OAuth origin and callback, HTTPS and Secure cookies, persistent encrypted storage, restrictive host access, per-client edge throttling, and callback log redaction. The app intentionally relies on the socket peer address rather than trusting arbitrary forwarded IP headers. A proxy can place visitors in a shared quota.

## Remaining verification

The review does not establish that every vulnerability has been found. The exposed credential, operating-system patch level, bundled native-library advisories, Google account recovery settings, and Cloudflare deployment permissions remain open checks. The public Pages artifact avoids shipping the owner service and its credentials.

## References

- [Google OAuth credential practices](https://developers.google.com/identity/protocols/oauth2/resources/best-practices)
- [OWASP cheat sheets](https://cheatsheetseries.owasp.org/)
- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)
