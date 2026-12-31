# Debrid-Link provider integration

Status: implementation specification; this file does not claim that the provider is implemented.

## API contract to build against

Base URL: `https://debrid-link.com/api/v2`

Authentication: send the user's API key in the `Authorization: Bearer <key>` header. Never put the key in a URL, logs, errors, snapshots, or persisted Rust state. Kotlin remains the owner of the stored credential and restores it into the Rust in-memory token registry, matching the existing provider architecture.

Endpoints currently evidenced by Debrid-Link clients and API references:

- `GET /account/infos` — validate credentials and read account identity / plan.
- `POST /seedbox/add` — add a magnet, torrent URL, or supported hash; form field `url`.
- `GET /seedbox/list` — enumerate seedbox torrents and their files. Client implementations report file `downloadUrl` values in the listing.
- The old `/seedbox/cached` endpoint is deprecated/removed. Do not use it for cache checks.

The API uses a `success` / `value` envelope (not the `data` envelope used by several existing Maglev providers). Treat `success: false` as an API error even when the HTTP status is 2xx. Parse defensively and avoid assuming undocumented fields or status strings.

## Maglev integration requirements

1. Add a `DebridLink` service wire value `debridlink`, display name `Debrid-Link`, and include it in the service registry.
2. Add a pure Rust API module with request builders, envelope/error mapping, account parsing, seedbox-list parsing, add parsing, status mapping, file mapping, and unit fixtures.
3. Account validation uses `/account/infos`. The API key is pasted by the user in the app; do not introduce an OAuth/device flow.
4. Add sends magnet links. For uploaded .torrent files, preserve the original torrent bytes if the API supports the existing upload path; otherwise reject clearly rather than silently changing private-torrent semantics.
5. Poll `/seedbox/list` for the created torrent and expose each ready file's direct `downloadUrl`. Verify exact response fields and pagination against the current API docs before relying on them.
6. Cached lookup is `Unknown` unless a supported current endpoint is confirmed. Never call the deprecated `/seedbox/cached`.
7. **Do not automatically remove seedbox torrents.** Debrid-Link is expected to seed torrents on the user's account. Maglev's cleanup path must treat Debrid-Link copies as user-retained; it must not call any seedbox removal endpoint as part of normal job completion or cancellation.
8. Add the provider to Kotlin/TypeScript bridge types, account settings UI, account refresh, download-provider selection, and user-facing provider/error labels.
9. Update Android build configuration so the fork produces the separate `Maglev DL` application ID `com.maglev.dl`, rather than the generic PR variant ID.
10. Add mocked Rust tests for valid/invalid credentials, successful and failed add, working/complete/failed status parsing, direct file links, malformed envelopes, and the no-delete guarantee. Run formatting, Rust tests, TypeScript checks, and the Android release build before distributing an APK.

## Safety / behavior invariants

- Keep the API key private; enter it only into the app's account settings.
- Do not log URLs or response bodies that could contain credentials or private download links.
- Do not delete Debrid-Link seedbox entries automatically. Any future explicit user-initiated removal control must be separate from job cleanup and clearly warn that it stops seeding.
- Do not claim cached availability when the API cannot reliably answer it.
