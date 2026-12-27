# MatFinder AI Deployment Guide

The supported topology is a single Node.js service at the origin root. It serves
two user interfaces and the API. The server reads the packaged SQLite database.
OpenAI may select IDs from approved evidence groups after an explicit request.

## Routing contract

| Public request | Document or handler |
| --- | --- |
| `/` | `public/assets/explorer/index.html` and its own static example library |
| `/index.html` | `public/index.html` with the engineering workbench home visible |
| `/materials`, `/families`, `/pilot`, `/audit`, `/compare`, `/copilot`, `/about` | The workbench shell with the requested route selected on first paint |
| `/api/*` | Backend API endpoints, including JSON errors for unknown GET routes |
| `/favicon.ico` | The workbench SVG icon |

Pass the path and query through to Node, including `/families?family=PF-PEEK`
and the version strings on scripts and styles. A proxy must preserve both
`/` and `/index.html` without redirecting one to the other. Keep missing
pages at HTTP 404. For an HTML navigation to `/not-a-page` the response
offers links back to both libraries.

## AD-09 Deployment Status

Runtime now requires a formal-v1 database. Schema preparation is explicit and
offline through the canonical lifecycle. The web process does not migrate the
tracked source database. The checked-in `matfinder.db` remains an unprepared
legacy-current v0 source. In a source checkout without a prepared database override, startup exits 1
with `SCHEMA_OFFLINE_PREPARATION`.
The Docker build prepares a separate runtime database. The default image
already points to that output at `/app/matfinder.db`.

Follow [README Local Setup](README.md#local-setup) for offline inspection.
For a distributable catalog, see [reviewed snapshots](README.md#reviewed-catalog-snapshots)
and [Docker](#docker). Material approval, external processing and deployment
are separate decisions.

## Production Configuration

Use `.env.example` and `config/production.env.example` as variable references.
Set the actual values in the process environment. Production ignores local env files.

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | Recommended | `development` | Set to `production` in deployed environments. |
| `PORT` | Platform-provided | `3000` | HTTP port used by both Node and the container health check. |
| `MATFINDER_DB_PATH` | Prepared DB required | `/app/matfinder.db` in Docker | Path to the prepared formal-v1 database with matching statistics. Source checkouts default to the tracked v0 input. |
| `OPENAI_API_KEY` | Optional | none | Enables optional AI selection for independently authorized grades. Local database features still work without it. |
| `OPENAI_MODEL` | Optional | `gpt-6-luna` | Model used for AI analysis and comparison. |
| `MATFINDER_ADMIN_TOKEN` | Audit access | none | Backend-only bearer credential for the `/audit` page and audit APIs. If absent, audit APIs remain closed. |
| `MATFINDER_TRUST_PROXY` | Render only | empty | Set to exactly `render` on Render to derive client identity from a validated `X-Forwarded-For` chain. |
| `MATFINDER_CSP_MODE` | Optional | enforce | Exactly `report-only` changes the HTTP CSP header to diagnostic mode. |
| `MATFINDER_ALLOWED_ORIGINS` | Experimental | empty | Comma-separated browser origins for the API. Keep empty for same-origin use. |
| `MATFINDER_API_BASE_URL` | Experimental | empty | Used by `npm run build:frontend-config` to generate `public/config.js` at build time. |

OpenAI [retires GPT-4.1 mini on January 14, 2027](https://developers.openai.com/api/docs/deprecations).
Upgrade the backend before changing `OPENAI_MODEL` because the old backend rejects `gpt-6-luna`.
Then remove the override or set `OPENAI_MODEL=gpt-6-luna`.
The updated backend maps both `gpt-4.1-mini` and `gpt-4.1-mini-2025-04-14` to `gpt-6-luna`.
Any other model identifier causes the AI routes to return HTTP 503.

Do not commit `.env`, `.env.local`, actual admin tokens, or real API keys. Keep the admin token out of `public/config.js` and Vercel build variables.

Anonymous visitors do not see the Audit navigation item. Direct navigation to `/audit` on the same-origin backend prompts for the admin token. The browser keeps it in current JavaScript memory. A refresh requires re-entry. The public catalog works when the token is absent.

## Health Check

The server exposes three separate operational signals.

```txt
GET /api/live    -> process can serve HTTP without querying SQLite or OpenAI
GET /api/health  -> read-only SQLite technical health (Render/Docker health path)
GET /api/ready   -> verified catalog-stats generation AND an eligible public engineering commercial grade exists
```

The three successful responses follow the same order.

```txt
{"status":"alive"}
{"status":"ok"}
{"status":"ready"}
```

`/api/health` returns 503 with `{"status":"unhealthy","reason":"database_unavailable"}`
if the SQLite read fails. `/api/ready` returns 503 with
`{"status":"not_ready","reason":"no_verified_public_grades"}` when no eligible
public commercial grade exists, even while `/api/health` remains 200. A database
failure makes `/api/ready` return 503 with reason `database_unavailable`.
Missing catalog data cannot be repaired by restarting a technically healthy
instance, so Render and Docker continue using `/api/health` as their health path.
These public responses do not include database counts, memory, configuration,
or repository diagnostics. OpenAI and audit-admin credentials do not affect them.
The product-grade existence result is cached for at most five seconds per
process. The technical SQLite read still runs on every health/readiness probe.

## Browser security and caching

- Node sends `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and
  `Referrer-Policy: no-referrer`. Its default CSP restricts scripts and
  connections to the same origin, permits local and data images, allows
  inline styles for rendering and printing, and denies embedding.
- For a compatibility investigation on an isolated instance, set
  `MATFINDER_CSP_MODE=report-only` and restart. The server switches to
  `Content-Security-Policy-Report-Only`. Inspect the browser console and
  policy violation events. The explorer's HTML meta policy still applies.
  Unset the override, restart, and exercise both entry points, the comparison
  table, local Q&A and print preview again with enforcement enabled.
- Node adds a content version to linked JavaScript, CSS and SVG assets.
  Only an exact `?v=<current-version>` match gets `public, max-age=31536000, immutable`.
  HTML, unversioned resources and stale version strings get `public, no-cache`
  with a weak ETag. A matching `If-None-Match` can yield a bodyless 304.
  Preserve query strings, validators and `Vary: Accept-Encoding` through any
  proxy. Gzip is available for supported static and JSON bodies over 1 KiB.
- API responses use `Cache-Control: no-store`, including administrator and AI
  responses. The public candidates endpoint can return a validator for a
  verified generation when no cookie or authorization header is supplied.
  A conditional 304 allows the workbench to reuse the matching anonymous
  candidate set in memory. Keep response bodies out of shared caches.
  Update the candidate DTO revision in `server.js` for response changes
  outside the catalog policy digest.

## SQLite Deployment Notes

Finish all offline schema preparation and data maintenance before finalizing
AD-08 stats. Follow this order to keep the sidecar tied to the final bytes.

```text
schema/data mutation complete -> final DB bytes -> AD-08 stats generation -> publish matching artifacts
```

Changing `user_version` changes database bytes, so an older stats artifact cannot
be reused after preparation. The image build regenerates statistics from the
final prepared bytes.

The existing manual AD-08 finalization tool is described below. After all
maintenance writers have finished, seal the database in DELETE journal
mode and run `npm run build:catalog-stats -- <absolute-database-path>`. The default
path is the repository's `matfinder.db`. Use an explicit finalized formal-v1 path
and leave the tracked v0 source unchanged. This offline command reserves the SQLite
writer, reads public materials in keyset batches of 30, evaluates complete evidence,
streams the database bytes with a 64 KiB buffer, and atomically publishes
`<database-path>.catalog-stats.json`. It does not change material data. WAL, SHM
and journal side files are rejected. Checkpoint and seal during maintenance before
finalization. Maintenance success alone does not establish stats readiness.

Publish the finalized DB, its sidecar and the exact application sources together.
The fixed semantic policy manifest is `material-quality.js`, `evidence-model.js`,
and `material-repository.js`. Together these define evaluator rules, evidence interpretation, public
membership and aggregate count semantics. Artifact parsing, hashing, publication
and bootstrap mechanics are governed by the artifact format rather than included
in P. `catalog-policy.js` synchronously captures bounded source bytes before
loading these modules, verifies them after load, and retains the loaded identity
for the process. Each source file is capped at 256 KiB. A preloaded module without
this binding is rejected. An in-process builder must use this bootstrap and rejects
source changes since load. Runtime compares the artifact against its loaded P,
never labels cached P1 with later disk P2, and does not hash source on requests.
Identity includes line endings. A Git commit ID is not a substitute. Source-checkout
sidecars are ignored. The final image verifies its own database and policy
digests against the regenerated statistics.

Finalization first opens the existing database with `r+` without writing bytes, so
container-filesystem writable copy-up completes before the SQLite open is anchored.
It captures dev/ino and a bounded 64 KiB-buffer digest, then closes that initialization
descriptor before acquiring SQLite locks. There is no asynchronous gap across this
initialization, SQLite open, `BEGIN IMMEDIATE`, and binding. After reservation and
sealed-state verification, it freezes the full dev/ino/size/mtimeNs/ctimeNs baseline
and opens the read descriptor. Descriptor/path state must agree. Device, inode and bytes
must still match the initialized target. A metadata-only transition during writable
initialization/reservation is allowed. Changed contents or persistent replacement
after the initialization anchor fail. Closing the initialization descriptor before
SQLite locking avoids releasing POSIX locks by closing another same-file descriptor.

Finalization holds the bound database read descriptor plus the SQLite writer reservation.
Both the asynchronous dataset hash and final synchronous hashes read that descriptor.
Metadata is a replacement/change tripwire after binding, rather than a requirement
that legitimate pre-baseline container initialization never change ctime/inode.
Node does not expose SQLite's internal OS descriptor. Guard binding relies on the
initialized target's dev/ino/content continuity, synchronous open/reservation/binding,
and supported stable maintenance. It is not proof against arbitrary hostile native
open substitution, inode reuse or mutate-and-restore races.
After asynchronous checks and temporary-file validation, the builder synchronously
rehashes held-file bytes and compares descriptor/path state (device, file ID where
available, size and modification/change times), policy bytes and sealing. It repeats
validation after atomic replacement and guard release before reporting success.
A post-replace failure restores the previous sidecar. Without a predecessor it
removes the new sidecar. If restoration fails, it removes the new sidecar and reports
failure. No builder correctness claim depends on later runtime rejection.
Supported maintenance keeps source and DB stable while finalizing. Persistent
replacement/content changes observed through the final check fail closed. This is
not cryptographic atomicity against hostile filesystem mutate-and-restore races or
a promise that a different process cannot write after the builder's final check.

Admin audit SQL quality summaries are DEFERRED / OUT OF AD-08 PUBLIC PARITY SCOPE.
They are authenticated, separate from public material quality, canonical detail,
recommendation eligibility, readiness and catalog aggregates. AD-08 does not rewrite
that diagnostic approximation. Public canonical ownership applies to those public
and runtime surfaces, not audit inventory summaries.

After the formal-v1 compatibility gate passes, startup verifies the small artifact
and streams the actual database once before
listening. Missing, malformed, mismatched or unsupported generations permit a
degraded server. Catalog browsing remains available, stats return 503 without fake
zeroes, and ready returns `catalog_stats_unavailable`. Health remains technical.
The two catalog endpoints share same-connection data-version and file-state checks.
Detected live writes or replacement invalidate the process for its remaining lifetime.
Pages drop the old generation and statistics and readiness fail closed. Stop the process,
finish maintenance, regenerate/publish the matching artifact, then restart. An old
matching DB/artifact/code pair can be restored only through restart/revalidation.
No online rebuilding or general cache-freshness mechanism is provided.

- Runtime reads a prepared formal-v1 database directly with Node.js in read-only mode. Python handles offline preparation.
- Keep the tracked v0 source unchanged. Prepare a separate copy using the README workflow and select it through `MATFINDER_DB_PATH`.
- Local generation uses `npm run migrate:materials -- "<new-generated-db>"` with a new, absent target. Canonical bootstrap creates formal v1 before material population. Generation also refreshes the checkout's `data/database-summary.*` reports.
- Use only a newly prepared empty or reviewed snapshot for distribution.

## Docker

Use a BuildKit Dockerfile frontend that supports heredocs and `COPY --exclude`.
The four stages separate the source database, build tools and runtime files.

| Stage | Input and result |
| --- | --- |
| `db-prepare` | Python 3.12 inspects a source database and runs `scripts/migrate.py prepare` on a separate copy. It checks the schema and source identity. For the pinned historical archive it creates a fresh empty formal-v1 database. For populated catalogs it verifies a single reviewed batch, exact IDs, linked identities, evidence and grants. It records the grade and property counts for the next stage. Mixed or pending records fail the build. |
| `node-base` | Node 22 under `/app` with production settings. Runtime imports use Node built-ins and local modules. No dependency install is needed in the image. |
| `node-finalize` | Generates `/app/matfinder.db.catalog-stats.json` from the final database bytes. Public and verified grade counts must match the prepared count, with zero grades awaiting verification. Verified property points must match the stored measurement count. Verifies the database and policy digests and artifact version, then removes the statistics builder. |
| `runtime` | Copies the finalized `/app` directory into a clean Node stage. Rechecks both digests and the artifact version after the copy. Starts `node server.js` with `/api/health` as the technical probe. |

The `.dockerignore` allowlist sends the database, schema contract, required
application modules and public assets, the pilot plan, schema runner and
statistics builder. The source database and Python runner stay out of the
Node layers. Playwright, tests, package manifests, local env files, review
logs and the historical bilingual JSON stay outside the build context.
Keep build caches private. Only the final runtime stage is distributable.
The [source workflow](README.md#local-setup) uses Python and the optional
developer dependencies in the checkout for preparation and testing.

The historical database is pinned by SHA-256
`7b880358c6d36eb07365ba6323770cef27f8b9a5c1cc2f6292cc92c36c56cb46`.
Compare it with the checked-in file before rebuilding the empty demo.
For a populated build, stage a [reviewed snapshot](README.md#reviewed-catalog-snapshots)
under the name `matfinder.db` in an isolated build directory. Preserve the
tracked archive. Docker generates its own statistics even if the staging
directory already contains a sidecar.

For an isolated image check from a clean build directory, use a local test
tag and bind the published port to loopback. Building requires the base
images and a compatible builder.

```bash
docker build --no-cache --progress=plain --target runtime -t matfinder:local-check .
docker image inspect matfinder:local-check --format '{{.Id}} {{.Size}}'
docker run --rm -p 127.0.0.1:3000:3000 matfinder:local-check
```

Look for `prepared-v1-verified`, `finalized-artifact-verified` and
`runtime-artifact-verified` in the build logs. Compare the last two
generation records and run the [smoke tests](#smoke-tests) in a second
terminal. Record the image ID, size and file inventory with the results.
Source-level tests alone cannot certify that a container was built.

For the quarantined empty demo, use the [local release preflight](docs/LOCAL_RELEASE_CHECK.md)
to verify a specific local image against the checkout. This runs separately
from deployment and requires no production credentials.

## Render

The repository's [Blueprint](render.yaml) describes a single Docker web
service. These steps describe a separately authorized rollout. Check the
target branch and deployment settings in Render before release. A GitHub
commit alone does not identify the version serving traffic.

1. Use the repository Dockerfile and the reviewed build input. With the
   checked-in archive, the build intentionally produces zero public grades.
   Keep the [database and statistics build order](#docker) unchanged.
2. Use `NODE_ENV=production` and `MATFINDER_DB_PATH=/app/matfinder.db`.
   Keep the matching statistics file adjacent to the database. Mounting a
   volume over `/app` or replacing only the database can hide the output or
   invalidate the artifact. The Node startup command only verifies the pair.
3. Keep `public/config.js` on the same origin with an empty API base. Set
   `MATFINDER_TRUST_PROXY=render` only behind the intended proxy. Leave the
   administrator token and provider key unset unless those capabilities
   have separate approval.
4. Use `/api/health` as the service health check. After an authorized rollout,
   verify the [entry points](#routing-contract), API generation, readiness,
   browser headers and caching against the intended release.
5. Retain the previous compatible image or a matching set of application
   code, database and statistics. For rollback, restore the entire set,
   restart and repeat the same checks.

See Render's [deployment](https://render.com/docs/deploys/),
[health check](https://render.com/docs/health-checks) and
[environment variable](https://render.com/docs/environment-variables) references.

Verify how the approved proxy constructs `X-Forwarded-For` in an isolated test.
The limiter uses the rightmost validated forwarded address in `render` trust
mode and falls back to the socket address for malformed or oversized chains.
Keep this mode disabled when untrusted clients can reach the Node port directly.
In-process limits reset on restart and apply per instance. Review the design
before scaling beyond one instance.

The AI API permits three quick actions per client, then refills one action every two minutes. A separate process-wide budget and a maximum of two active provider calls still apply when client IPs vary. Requests over 8 KiB, invalid fields, and non-public material IDs are rejected before provider use. Provider calls time out after 20 seconds. Rate-limited requests return HTTP 429 with `Retry-After`.

## Alternative hosting

**Railway and the separate Vercel frontend are unverified and unsupported.**
The following configuration files document earlier experiments. They have
no independent release sign-off.

- [railway.json](railway.json) points to the Dockerfile and `/api/health`.
  Support would require verifying build compatibility, proxy identity,
  the prepared database and statistics, deep links and both public interfaces.
  Keep Render-specific proxy trust disabled on other platforms.
- [vercel.json](vercel.json) runs `npm run build:frontend-config` and serves
  `public`. It has no mapping for the [two entry points and clean routes](#routing-contract).
  Static hosting also omits Node's initial route markup, asset versioning,
  headers and API handling. A separate frontend would need equivalent
  routing, an approved API origin, matching CSP and CORS, and tests for
  refreshed URLs and errors. The audit token must stay on the backend
  origin. Setting `MATFINDER_API_BASE_URL` alone cannot enable this topology.

## External AI release checks

Leave `OPENAI_API_KEY` unset to keep external processing off. A key alone
cannot authorize a grade. Verify the separate per-grade permissions before
enabling a provider. The frontend and backend must share the version 1
[evidence group contract](README.md#ai-behavior). An older narrative response
is rejected. Release both components together and use a matching catalog and
statistics snapshot. The local table and rule-based reports remain available
when the provider is off or unavailable.

Use `npm run test:ai-evidence` with Playwright Chromium or a local Chrome
selected by `PLAYWRIGHT_CHANNEL=chrome`. This suite simulates Responses,
including incorrect IDs and unsupported text. No paid request is required.
A live provider check requires separate authorization and approved data.

## Smoke Tests

Start the [isolated empty demo](README.md#isolated-demo-with-valid-catalog-statistics)
or the local image built from the pinned source. From a second terminal,
run these commands against the local port. Use `curl.exe` on Windows if
PowerShell has a different command named `curl`.

```bash
curl -i http://localhost:3000/api/live
curl -i http://localhost:3000/api/health
curl -i http://localhost:3000/api/ready
curl -i http://localhost:3000/api/catalog-stats
curl -i "http://localhost:3000/api/materials?limit=48&offset=0"
curl -i http://localhost:3000/api/recommendation-candidates
curl -I http://localhost:3000/
curl -I http://localhost:3000/index.html
curl -I http://localhost:3000/materials
```

| Empty demo check | Expected result |
| --- | --- |
| Liveness and health | Both 200, with `alive` and `ok` respectively |
| Readiness | 503 with `no_verified_public_grades`. A `catalog_stats_unavailable` response indicates a missing or invalid statistics pair and fails this check. |
| Catalog statistics and materials | Both 200. Match the generation digests. The [page object](README.md#catalog-api) contains `items: []`, `total: 0`, `limit: 48`, `offset: 0`, `hasMore: false` and `facets`. |
| Candidates | 200, empty `items`, zero counts, `complete: true` and `bounded: false` |
| Both entry points and catalog | GET and HEAD return 200 with HTML content type. HEAD has no body. |

Open and reload each page in a browser. Verify that `/` loads general examples,
`/index.html` shows the requirement form and `/materials` displays the empty
grade catalog with family learning cards. Open `/families?family=PF-PEEK`,
refresh and confirm the PEEK heading is visible. Check that the language
choice follows users between interfaces, back and forward navigation restores
context and the two comparison lists remain separate.
No paid call is needed.

Run `npm run test:ux` for the local UI and HTTP checks and `npm run test:api-protection`
for offline API simulations. The optional `npm run smoke:openai` sends a billable
connectivity check with a fixed ID and no catalog data. Run it only with
separate authorization and a valid provider key.
