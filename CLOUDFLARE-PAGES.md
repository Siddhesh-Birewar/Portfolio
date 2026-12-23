# Publish the portfolio on Cloudflare Pages

The requested project name is `siddheshbirewar`. Cloudflare assigns `https://siddheshbirewar.pages.dev` if that project name is available. Name availability and publication require access to your Cloudflare account.

## Prepare a public snapshot

1. Run the local portfolio with `npm start`.
2. Sign in locally with Google and your authenticator, update the galleries, and select **Publish changes**.
3. From the project directory, run `npm run export:public`. This verifies the generated files before replacing the export.
4. Run `npm run verify:public` immediately before uploading an existing export.

The generated `dist/` directory includes the published portfolio and its public assets. Certificates and memories use watermarked copies. The exporter reads a consistent SQLite snapshot.

Manage content through the local dashboard. After changing content, publish locally, export again, and create a new Cloudflare deployment. A private library deletion reaches Pages after the replacement export is deployed. Remove old Cloudflare deployments if their retained public snapshots should no longer be accessible.

The owner dashboard, credentials, database, private photos, and login routes stay on your local machine. The font is included when its locally supplied WOFF2 file is available. A fresh checkout needs the font setup described in README.md.

## Upload from the Cloudflare dashboard

Cloudflare supports a prebuilt folder or ZIP through Pages Direct Upload.

1. Sign in to Cloudflare and open **Workers & Pages**.
2. Create a Pages application using **Direct Upload**.
3. Choose the project name **siddheshbirewar**.
4. Upload `dist/` or the locally prepared `portfolio-pages.zip`.
5. Deploy, then verify the URL Cloudflare assigns.

Use the generated directory as the upload root so `index.html`, `_headers`, `404.html`, `assets/`, and `media/` are at the top level. The repository root contains private application code and configuration and is intended for development.

Cloudflare states that a Direct Upload project cannot later switch to Git integration. A new project would be required for that workflow. [Cloudflare Direct Upload documentation](https://developers.cloudflare.com/pages/get-started/direct-upload/)

## Upload with Wrangler

Cloudflare also supports its CLI after account authentication.

```sh
npm run export:public
npx wrangler login
npx wrangler pages deploy dist --project-name=siddheshbirewar --branch=main
```

The directory is produced locally because the SQLite database and owner configuration are private local files. The Cloudflare deployment contains the generated public snapshot.

## Verify after deployment

- Open the assigned HTTPS URL from another browser and check the intro, Work, certificates, Memories, and contact cards.
- Confirm images are watermarked and that removed or draft-only photos are absent.
- Check that `/admin`, `/.env`, and `/data/portfolio.sqlite` return the explicit 404 page.
- Check the deployed Content Security Policy, MIME-sniffing protection, referrer policy, and image MIME headers.
- Test on a phone and with reduced motion. Fresh browsers can require the **Play intro with sound** control because of autoplay policy.
- Keep the replacement Google OAuth secret in the local environment. The secret previously pasted in chat needs rotation.

The Pages export is ready locally. A Cloudflare account deployment and the requested URL have not been verified by the local tests.
