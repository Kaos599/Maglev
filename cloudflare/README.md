# Maglev static delivery

The Pages workflow publishes GitHub Pages first. Cloudflare receives a copy of the same public site, including the generated docs and signed lists. F-Droid stays on the existing origin. APK links still point to GitHub releases.

## Enable the preview

Use a dedicated [deployment token](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) scoped to Workers Scripts Edit on the deployment account. DNS editing is unnecessary. Set the Actions secret `CLOUDFLARE_API_TOKEN` and variable `CLOUDFLARE_ACCOUNT_ID`. Set `MAGLEV_CLOUDFLARE_PREVIEW` to the preview origin (https://maglev-static-preview.<subdomain>.workers.dev) last. Leave `MAGLEV_CLOUDFLARE_PRODUCTION` unset. Run Pages from main.

The preview is public. Only the preview adds noindex. The verifier checks file hashes, browser caching, missing routes and the signed files against the staged build. It tolerates cold cache misses. Cloudflare [serves matching files first](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/). Its [default headers](https://developers.cloudflare.com/workers/static-assets/headers/) revalidate HTML and signed data. Stable asset names and icons may be reused for one hour.

## Local checks

Use Node 24. Supply the complete public directory from one successful Pages build. Stage into a clean checkout. The scripts refuse to overwrite existing output.

```sh
node --test cloudflare/stage.test.mjs
node cloudflare/stage.mjs /path/to/_site preview > preview.json
node cloudflare/verify.mjs https://maglev-static-preview.example.workers.dev preview.json
node cloudflare/stage.mjs /path/to/_site production > production.json
npx wrangler@4.177.0 deploy --config cloudflare/production.jsonc --dry-run
```

Use the actual preview host after publishing. Keep manifests outside the asset directories.

## Production

The production Worker has no public workers.dev address. DNS and routes are managed separately. After approval set `MAGLEV_CLOUDFLARE_PRODUCTION` to `true` and run Pages. Only a verified preview can promote the same build. Verify DNS, email forwarding, TLS and the portfolio before attaching the [route](https://developers.cloudflare.com/workers/configuration/routing/routes/) `harshdayal.dev/maglev*` to maglev-static. The wildcard includes query strings. The fallback sends sibling paths and F-Droid requests to the existing origin. Check the home page with a query, localized docs, a missing page, a sibling path, APK downloads, F-Droid range responses and the signed pair on installed clients.

For rollback remove the route to restore Vercel delivery and unset the production variable to stop updates. Keep GitHub Pages and the Vercel rewrite available. A signed list correction must respect serial ordering.
