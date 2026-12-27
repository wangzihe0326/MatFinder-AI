# Local release preflight for the empty demo

This is the local part of the release check. The current build uses the
quarantined historical input to create an independent, empty runtime.
A passing result verifies that the demo is healthy and **engineering
selection remains unavailable**. It grants no material rights or approval
to deploy. A populated release needs its own reviewed data and acceptance.

## Run on a development machine

Use the [project prerequisites](../README.md), a local Docker engine,
the current checkout, and a local Chromium browser. The checks below use
the existing project test fixtures. They do not need provider credentials.
On Windows with locally installed Chrome, set
`$env:PLAYWRIGHT_CHANNEL = "chrome"` in PowerShell.

1. Run `npm test`, `npm run test:phase-g` and `npm run test:sec-01`.
   Resolve failures before interpreting the image check. Preserve the
   browser measurements by setting `MATFINDER_UX_DIR` to a dedicated
   output directory outside the repository.
2. Use a local Docker context. Build the reviewed checkout with the
   [documented Dockerfile](../DEPLOYMENT.md#docker). Keep the default-deny
   build context. The builder may need to fetch its frontend and base images.
   Runtime preparation and the preflight use no external service.
3. Supply the full local image ID. The script accepts a local Unix socket or
   Windows Docker named pipe. It refuses remote engine URLs and never pulls
   a replacement for a missing image.

```powershell
$context = "desktop-linux"
$idFile = Join-Path $env:TEMP ("matfinder-" + [guid]::NewGuid().ToString("N") + ".id")
docker --context $context build --no-cache --network=none --target runtime --progress=plain --iidfile $idFile .
if ($LASTEXITCODE -ne 0) { throw "Image build failed" }
$image = (Get-Content -Raw -LiteralPath $idFile).Trim()
npm.cmd run test:phase-h -- $image $context
if ($LASTEXITCODE -ne 0) { throw "Local image gate failed" }
```

On Linux, use `--context default` with the local socket and pass
`npm run test:phase-h -- "$image" default`. Use a trusted image built
from this checkout. The preflight starts one disposable read-only
container with the image's normal command, no network beyond loopback,
no mounted checkout, no published ports and no API secrets. It stops
only that container. It never changes a running application.

## Read the result

- The image application files must match the working tree including its
  public assets. Only line endings are normalized. The runtime database
  and statistics are checked as a pair through the catalog generation.
  Their individual checksums must remain unchanged during the exercise.
- The preflight opens the image database read-only and checks its schema.
  Every table must be empty, including internal SQLite tables. A private
  source, a rollback receipt or free pages disqualify this demo even if all
  public counts are zero. The report records the table count in `emptyTables`.
  Use a freshly bootstrapped empty database. Never clear a working ledger.
- The `learning` section records seven families excluded from selection,
  42 unverified properties without ranges and 1,197 distinct explorer IDs.
  Both HTTP responses must match the bundled learning data. A reviewed
  change to these datasets also requires updating the demo checks.
- The health endpoint returns 200. Product readiness must return 503 with
  `no_verified_public_grades`. Missing statistics, a populated catalog,
  a different failure reason, or a ready response all fail this demo gate.
- Both entries, deep links, conditional requests, the public candidate
  validator, headers, missing pages and gzip are checked over loopback.
  Anonymous admin access must fail. The public limit must return 429 and
  leave the technical health check operational.
- Retain the Git commit, image ID, runtime and sidecar digests together.
  Keep the previous compatible image in private local storage. Check it
  against its matching source before any rollback. Never mix the previous
  database with new statistics. The standalone image check rejects an old
  image against a newer checkout when the application files differ.

The local result cannot verify hosted TLS, proxy forwarding, CDN behavior,
production data, remote provider responses or actual rollback on a live service.
Those checks remain separate from this command.
