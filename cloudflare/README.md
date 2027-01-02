# Maglev Cloudflare preview

GitHub Pages publishes the website, generated docs, signed source lists and F-Droid repository. Vercel serves the public site at https://harshdayal.dev/maglev. This workflow can also copy the website, docs and signed lists to a **preview** Worker after Pages succeeds. It cannot promote a deployment, attach a route or change the public domain.

An [external rewrite](https://vercel.com/docs/routing/rewrites) would still send requests through Vercel. A Cloudflare cache hit behind that rewrite does not remove a [Vercel CDN Request](https://vercel.com/docs/manage-cdn-usage#cdn-requests). Compare request counts separately from latency and transferred bytes.

## Configure optional updates from main

Use a dedicated [deployment token](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) scoped to Workers Scripts Edit on the deployment account. Set the Actions secret `CLOUDFLARE_API_TOKEN` and variable `CLOUDFLARE_ACCOUNT_ID`. Set `MAGLEV_CLOUDFLARE_PREVIEW` to the preview origin (`https://maglev-static-preview.<subdomain>.workers.dev`) last. Leave it unset to skip the preview. No DNS or mail access is required.

Only the main branch can publish this preview from Pages. Failed docs, unresolved help links or a missing or invalid signed list prevent the preview update. A preview failure leaves the completed Pages deployment in place. Before retrying an older build, check the signed list serial against the newest published serial.

## Verify one artifact

Use Node 24 and the complete public directory from a single successful GitHub Pages build. Keep the manifest and optional newline-delimited JSON report outside the asset directory. Use a clean checkout and a new report path each time.

```sh
node --test cloudflare/*.test.mjs
node cloudflare/stage.mjs /path/to/_site preview > /tmp/preview.json
npx wrangler@4.177.0 deploy --config cloudflare/wrangler.jsonc --dry-run
```

After that same artifact is published to the preview, replace the example hostname.

```sh
node cloudflare/verify.mjs https://maglev-static-preview.example.workers.dev /tmp/preview.json /tmp/checks.ndjson
```

The verifier checks each file's decoded response bytes, including error documents. It checks query strings, relative redirects and the absence of F-Droid files. Missing pages must return HTTP 404 with the [nearest error document](https://developers.cloudflare.com/workers/static-assets/), including localized documentation. The [asset mount](https://developers.cloudflare.com/workers/static-assets/routing/advanced/serving-a-subdirectory/) uses slashless paths under `/maglev`. All preview files must carry `X-Robots-Tag: noindex`. HTML and signed data revalidate. Stable asset names and icons can be reused for one hour. Only public files under `/maglev/assets/` allow credential-free cross-origin reads so a portfolio preview can load fonts and scripts directly. The production pages retain their existing URLs. Check individual failures in the report before retrying.

## Test the portfolio rewrite separately

Use a private Vercel preview deployment to compare the existing GitHub Pages rewrite with the Cloudflare preview. Keep production on its existing origin during the comparison.

1. Match only `/maglev` and its descendants. Keep `/maglev/fdroid` and descendants on GitHub Pages before matching the general rule. Leave sibling routes such as `/maglevx` alone. APK links remain on GitHub Releases.
2. Preserve the complete slashless path and query. Do not add the directory slash used for GitHub Pages. Check that no redirect exposes an origin hostname.
3. Compare status, body hashes, canonical and language links, crawler directives, structured data, sitemaps and signed list verification against the same build. Check F-Droid byte ranges and unrelated portfolio routes. Preserve intentional noindex on untranslated content.
4. Compare repeated requests from the same client and region. Report response time, cache hit, bytes and Vercel requests separately. Direct Worker measurements do not describe a Vercel rewrite.

**Never point production at the preview.** Its noindex header can reach the public pages. A future cutover needs a separate approved origin, protection against indexing a duplicate site, and verification that public indexable pages remain crawlable. Keep the GitHub Pages artifact and portfolio rewrite available. Roll back by restoring the original rewrite, without changing DNS or email.
