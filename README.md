# MatFinder AI

MatFinder AI has two entry points. The [general explorer](#site-structure) helps people learn about materials and compare examples. The engineering workbench screens commercial grades against local SQLite evidence, with optional OpenAI-assisted evidence selection. The explorer works with an empty public grade catalog. Engineering matches and reports require approved, eligible grades.

The local material database is the source of truth. The model can select evidence group IDs. The server looks up each selected group locally and returns the original measurements, test conditions and source references.

## Key Features

- Material search by name, abbreviation, category, tags, properties, and typical uses.
- Multi-condition filtering for category, performance focus, continuous use temperature, tensile strength, and recyclability.
- Local recommendation engine that ranks materials from natural language requirement descriptions.
- Focused primary workflow: requirement input, material recommendation, material explanation, and PDF report export.
- Two interfaces with a shared language preference, separate comparison lists and local rule-based Q&A in the workbench.
- SQLite material database with normalized tables for materials, tags, uses, and sources.
- Source tracking for material records, including source title, URL, source type, and notes.
- AI material analysis panel for selected materials, powered by the OpenAI API when configured.
- AI material comparison panel for two selected materials, while preserving the existing comparison table.
- Material Selection Report export workflow using a clean print-to-PDF report page.
- Bilingual UI with Chinese as the default language and English as an alternate language.
- Offline preparation of catalog snapshots and separate liveness, health and catalog readiness checks.

## Site Structure

Run the Node server at the origin root. It serves two different HTML files.
Direct visits and refreshes use the same routing rules as in-app navigation.
An unknown page returns HTTP 404. Rewriting every URL to `public/index.html`
would bypass the explorer and break these rules.

| Route | Page | Purpose |
| --- | --- | --- |
| `/` | General explorer | Search and compare educational examples from `public/assets/explorer/materials.json`. The entry document is `public/assets/explorer/index.html`. |
| `/index.html` | Workbench home | Enter engineering requirements, review grade evidence and print the selection report when verified matches exist. |
| `/materials` | Grade catalog | Search and filter paged public grades. Family learning cards are displayed separately. |
| `/families` | Learning library | Open a family directly, for example `/families?family=PF-PEEK`. Educational ranges stay outside grade matching. |
| `/pilot` | Data intake plan | View the status of planning slots. Slots have no commercial standing. |
| `/audit` | Administrator audit | Sign in on the same origin to inspect isolated inventory. This route is omitted from the public navigation. |
| `/compare` | Compare | First-class shortlist workflow for selecting up to 3 materials and reviewing a side-by-side property table plus optional AI comparison. |
| `/copilot` | Local Q&A | Ask about a selected material using local evidence. External analysis requires a separate button press and permission. |
| `/about` | About | End-user explanation of the dataset, scoring model, and validation expectations before final selection. |

## Tech Stack

- HTML, CSS, and JavaScript for the frontend.
- Node.js built-in HTTP server for static assets and API routes.
- SQLite for the local material database.
- OpenAI Responses API for optional ranking of approved evidence groups.
- Docker for production packaging and deployment.

## Architecture

```mermaid
flowchart TD
  User["User Browser"] --> Explorer["General explorer at /"]
  Explorer --> Examples["Static learning examples"]
  User --> UI["Grade workbench at /index.html and its routes"]
  UI --> Search["Search, Filters, Local Recommendation Engine"]
  UI --> API["Node.js API Server"]

  API --> Materials["GET /api/materials"]
  API --> Candidates["GET /api/recommendation-candidates"]
  API --> Health["GET /api/health"]
  API --> Analysis["POST /api/material-analysis"]
  API --> Comparison["POST /api/material-comparison"]

  Materials --> Reader["Read-only Node material repository"]
  Candidates --> Reader
  Reader --> DB[("Prepared formal v1 SQLite database")]

  Analysis --> OpenAI["OpenAI API"]
  Comparison --> OpenAI
  OpenAI --> API

  Intake["Empty build or reviewed catalog intake"] --> Prepare["Offline build and catalog statistics"]
  Prepare --> DB
```

## Project Structure

```txt
.
|-- public/
|   |-- index.html
|   |-- styles.css
|   |-- app.js
|   |-- recommendation-engine.js
|   |-- config.js
|   `-- assets/explorer/
|-- server.js
|-- material-repository.js
|-- catalog-policy.js
|-- catalog-stats-artifact.js
|-- matfinder.db
|-- data/
|   `-- materials.js
|-- scripts/
|   |-- additional-materials.js
|   |-- build-frontend-config.js
|   |-- build-catalog-stats.js
|   |-- catalog_release.py
|   |-- migrate-materials-to-sqlite.js
|   |-- read-materials-sqlite.py
|   |-- smoke-openai-analysis.js
|   |-- start-production.js
|   `-- write-materials-sqlite.py
|-- Dockerfile
|-- render.yaml
|-- railway.json
|-- vercel.json
`-- DEPLOYMENT.md
```

## Local Setup

### Prerequisites

- Node.js 22.13 or newer, below 25 (the range in `package.json`).
- Python 3.11+ with the standard-library `sqlite3` module on the `python` command for offline database preparation.
- Playwright and Chromium or a locally installed Chrome for browser tests. The web server uses Node built-ins. No provider key is needed for local setup.

### Install test dependencies

Run this once in a clean checkout for the browser suites. The isolated
demo itself needs only Node and Python.

```bash
npm ci
```

### Isolated demo with valid catalog statistics

Run from the project root in a fresh terminal. Use a new directory outside
the repository for each run. The preparation command creates the database
and its statistics together. Test mode ignores local environment files.
Leave any real credentials out of the test process.

POSIX shell

```bash
demo="$(mktemp -d)" &&
npm run catalog:prepare -- --empty --output "$demo/catalog" &&
NODE_ENV=test OPENAI_API_KEY='' MATFINDER_ADMIN_TOKEN='' MATFINDER_DB_PATH="$demo/catalog/matfinder.db" npm start
```

PowerShell

```powershell
$demo = Join-Path ([IO.Path]::GetTempPath()) ("matfinder-" + [guid]::NewGuid().ToString("N"))
npm.cmd run catalog:prepare -- --empty --output $demo
if ($LASTEXITCODE) { throw "Catalog preparation failed" }
$env:NODE_ENV = "test"
$env:OPENAI_API_KEY = ""
$env:MATFINDER_ADMIN_TOKEN = ""
$env:MATFINDER_DB_PATH = Join-Path $demo "matfinder.db"
npm.cmd start
```

Open and refresh [the explorer](http://localhost:3000/), [the workbench](http://localhost:3000/index.html)
and [the catalog](http://localhost:3000/materials) in separate tabs.
Expect HTTP 200 for all three. The explorer shows general examples. The
workbench accepts requirements and explains that no public grades are available.
The catalog shows zero public grades. Verify the [probe and API checks](DEPLOYMENT.md#smoke-tests)
before interpreting the empty state.

### Inspect a historical database copy

The checked-in `matfinder.db` is an unprepared `legacy_current` v0 source database.
Runtime accepts formal v1 only. Keep the tracked source unchanged and prepare a
separate local copy before starting the application.

Choose an unused absolute path outside the checkout for `<local-db-copy>`.
Its parent directory must exist. Run one block from the project root.
Stop on any failure.

POSIX shell

```bash
local_db="<local-db-copy>"
test ! -e "$local_db" && test ! -L "$local_db" &&
cp ./matfinder.db "$local_db" &&
npm run migrate -- inspect --database "$local_db" &&
npm run migrate -- prepare --database "$local_db" &&
NODE_ENV=test OPENAI_API_KEY='' MATFINDER_ADMIN_TOKEN='' MATFINDER_DB_PATH="$local_db" npm start
```

PowerShell

```powershell
$db = "<local-db-copy>"
if (Test-Path -LiteralPath $db) { throw "Choose a new database path" }
Copy-Item -LiteralPath ./matfinder.db -Destination $db -ErrorAction Stop
npm.cmd run migrate -- inspect --database "$db"
if ($LASTEXITCODE) { throw "Database inspection failed" }
npm.cmd run migrate -- prepare --database "$db"
if ($LASTEXITCODE) { throw "Database preparation failed" }
$env:NODE_ENV = "test"
$env:OPENAI_API_KEY = ""
$env:MATFINDER_ADMIN_TOKEN = ""
$env:MATFINDER_DB_PATH = $db
npm.cmd start
```

On Windows, use `npm.cmd` in these commands if execution policy blocks `npm.ps1`.
Without a `MATFINDER_DB_PATH` override, `npm start` selects the tracked v0 database
and intentionally exits 1 with `SCHEMA_OFFLINE_PREPARATION` before listening.
The web process never upgrades the database on startup. The technical
health endpoint at [`/api/health`](http://localhost:3000/api/health)
should return `{"status":"ok"}`. A copy without matching statistics
returns 503 with `catalog_stats_unavailable` from `/api/ready`.
Use the isolated demo above to check a valid empty catalog.

### Environment Variables

Create `.env.local` for local development. The server reads it before `.env`
when `NODE_ENV` is unset or set to `development`. Process variables take
precedence, including intentionally empty values. Test and production processes
use only their environment. Do not commit real secrets.

```bash
cp .env.example .env.local
```

Common variables:

| Variable | Purpose |
| --- | --- |
| `PORT` | Local or platform HTTP port. Defaults to `3000`. |
| `NODE_ENV` | Use `production` for production deployments. |
| `MATFINDER_DB_PATH` | Prepared formal-v1 SQLite database path. Defaults to the tracked `matfinder.db`, which currently requires offline preparation of a separate copy. |
| `OPENAI_API_KEY` | Enables the optional provider connection for separately authorized grades. |
| `OPENAI_MODEL` | Leave unset or set to `gpt-6-luna`. See [deployment notes](DEPLOYMENT.md#production-configuration) for legacy settings. |
| `MATFINDER_ADMIN_TOKEN` | Backend-only secret for the administrator inventory. Keep it unset for anonymous demos. |
| `MATFINDER_CSP_MODE` | The default enforces the response CSP. Use `report-only` only to investigate a compatibility problem in an isolated run. |
| `MATFINDER_ALLOWED_ORIGINS` | Optional comma-separated API origin allowlist. Leave empty for the single-service setup. |
| `MATFINDER_API_BASE_URL` | Build-time setting for the unverified split-frontend experiment. The supported same-origin configuration leaves this empty. |

With a compatible database, the local database, search, filters, local recommendation engine, material details, and comparison table work without `OPENAI_API_KEY`.

Opening a detail or adding items to the comparison table makes no model request.
Only the explicit AI analysis and comparison buttons can send approved
measurement groups to OpenAI and incur charges. Reference-only items remain available in the local
table. The UI also blocks items rejected for the current recommendation.

Run `npm run test:phase-a` for the offline explorer, API, frontend and browser
regressions. Install Playwright Chromium or set `PLAYWRIGHT_CHANNEL=chrome`
to use installed Chrome. The tests use local fixtures and require no API key.

### Engineering rule checks

Run `npm run test:engineering` for the fast offline rule checks and
`npm run test:phase-b` for the rules, explorer, workbench and print regressions.
Run `npm test` for the full acceptance suite, including database isolation and
the shared-source, two-grade certification test. Run `npm run test:sec-01`
for the source guard and browser safety checks.

The 23 original audit cases and the 32 additional cases in
`scripts/engineering-audit-round3.json` run in both `test:engineering`
and `test:workspace-recovery` (Chrome cards, export controls and reports).
All 55 cases are mandatory in both suites. Each of the 32 additional cases
must match its expected group and the exact list of constraints and statuses.
The browser also checks mixed candidates, alternatives and print previews in
both languages. `npm run test:engineering:strict` runs the same mandatory
engine and service audit in isolation.

Run these browser and explorer checks individually for focused diagnostics.
The checks are mandatory with or without `--strict`. The workspace test covers
conflicting 55/45 MPa evidence in both input orders. The Q&A test checks the
HDT standard, method and pressure together (F17). The explorer tests check
English and Chinese exclusions in search and recommendations (F22). They
distinguish a single blend such as PC/ABS from a list such as PC and ABS,
check unknown exclusions and verify that a new search clears prior filters.
The explorer only screens catalog names and codes. Check actual formulations
separately. The engineering tests repeat the bilingual ABS exclusions with
a passing tensile measurement and check both pure and blended candidates.
In the workbench, list excluded families explicitly. A slash between two
families excludes both, while an exact explorer code identifies one blend.
Alloy alternatives (F40) are checked in search, recommendations,
details and comparison, including the first three results on small screens.

```sh
node scripts/test-workspace-recovery.js --strict
node scripts/test-copilot-evidence.js --strict
node scripts/test-explorer-matching.js --strict
node scripts/test-phase-f-explorer.js
```

The schema integration suite exercises the full production source inventory
with LF, CRLF, lone CR and mixed LF/CRLF. It also changes a SQL predicate in
an isolated fixture to verify that substantive changes still fail review.

Run `npm run test:phase-c` for the report, local rule-based Q&A, responsive
evidence cards and catalog count checks, followed by the Phase B suite.
The four browser fixtures intercept all traffic. Set `MATFINDER_REPORT_DIR`
or `MATFINDER_LAYOUT_DIR` to a temporary directory outside the repository
to retain the synthetic report or layout screenshots.

Reports use the saved recommendation, including its query, timestamp, dataset
and policy digests when available, and per-claim IDs and versions. The evidence
version identifies an internal record. Document revision and page are shown
only when supplied, including explicit PDF page fragments. Pending grades
are listed separately. Changing catalog generations clears old selections and
detail caches. If printing is blocked, retry from the retained preview.

The workbench shows the detected requirements before selection. Check the
property, operator, units and test conditions. Service temperature, HDT at a
given load, glass transition and melting temperature are separate properties.
Typical values only support screening. Guaranteed limits require appropriately
typed evidence. Missing conditions, unsupported restrictions and conflicting
results stay unverified. A preference is optional. Explicitly excluded grades
cannot be selected as alternatives or printed as matches.

For the workbench, `PC HDT A ≥ 110 °C` asks for polycarbonate and a documented
ISO 75 measurement at 1.80 MPa. The [ISO 75-2 methods](https://www.iso.org/standard/55653.html)
A, B and C use 1.80, 0.45 and 8.00 MPa respectively. A method name and a
contradictory load require clarification. ASTM D648 results cannot substitute
for a named ISO method. The local detail assistant uses the same method labels.

To order comparable verified ties, try `PC HDT B ≥ 122 °C, sort by HDT B descending`
or `PC 的 HDT A 至少 110 °C，按超出下限的幅度升序`. These are example thresholds.
The evidence score stays primary. The selected order applies before the page
limit and carries through to the printed report. If the measurements have
different test conditions, the workbench keeps the default grade ID order.

For import, use independent evidence rows for `waterproof_sealing`,
`electrical_insulation` and `electrical_conductivity` with text results and
unit `1`. The importer records conversions for °F, °C, ℃, psi and 兆帕 in
`unitConversions` in the batch report, including the input value, source and
evidence fingerprints. Existing K, GPa and kg/m3 measurements keep their
original units. No demo fixture changes catalog eligibility or readiness.

Record yield strength or tensile stress at yield as `yield_strength` with its
own source, test standard and conditions. Preserve `tensile_strength` for
separately reported tensile strength. The [entry guide](data/templates/README.md)
describes supported units and the distinction between these measurements.

## Database Workflow

### Canonical offline lifecycle

The JSON schema contract and canonical lifecycle runner are the schema mutation
authority. Runtime opens the selected database read-only and accepts formal v1.
Use the local-copy workflow above rather than preparing the tracked source.

```bash
npm run migrate -- inspect --database "<database-path>"
npm run migrate -- prepare --database "<local-db-copy>"
npm run migrate -- bootstrap --database "<new-empty-db>"
```

- `inspect` classifies and validates an existing database without changing it. It exits 0 for recognized blank, legacy-current v0, or formal-v1 inputs, and 1 for unsupported, drifted, future-version, or unreadable inputs.
- `prepare` works offline on an existing local copy. It applies a supported transition to formal v1 or returns `already_current` for a compatible v1 database. Success exits 0. Unsupported old, drifted or future databases fail with exit 1.
- `bootstrap` requires a new, absent path and creates an empty formal-v1 database. Material population is a separate step.

### Reviewed catalog snapshots

Only commercial grades explicitly marked `public` can appear in catalog search,
recommendations and reports. Intake records start in `review`. A public snapshot
is read-only to the ordinary importer and rollback tool. A working server with
a valid empty catalog returns 200 for `/api/health` and 503 for `/api/ready`.
The checked-in test data does not supply a verified commercial grade.

Use Python 3.11+ and Node from the prerequisites. Keep input, proofs, reviews
and outputs in a private folder outside the checkout. Each output must be new.
The first command alone prepares an empty runtime for local demonstrations.

```bash
npm run catalog:prepare -- --empty --output "<empty-directory-to-create>"
npm run catalog:prepare -- --file "<intake.json>" --draft "<pending-review.json>"
npm run catalog:prepare -- --file "<intake.json>" --review "<reviewed.json>" --output "<new-catalog-directory>"
```

For a populated snapshot, follow the [manual review procedure](data/pilot/README.md#release-review).
A successful build places only `matfinder.db` and its matching
`matfinder.db.catalog-stats.json` together. Point `MATFINDER_DB_PATH` at that
database for local use. The command never changes an existing catalog or
updates a hosting service. External AI needs a separate per-grade grant in
addition to the normal quality and request checks. The runtime checks the
committed batch, approval list, input digest and review digest format before
using any grant. An incomplete receipt, a duplicate ID or an ID outside the
approved batch invalidates all grants in that receipt. Eligible grades remain
available for local use. External processing without a grant returns 403.
Only the offline reviewer can verify the actual documents and rights.

Run `npm run test:phase-d` with Playwright and a local Chromium browser for
the isolated two-grade scenario, negative authorization checks, synthetic
fixtures, and the earlier phase regressions. All grade approvals in these
tests exist only in temporary fixtures.

### Generate an isolated test database

To populate a new disposable database from the checked-in material source files,
provide one explicit positional target. The generator takes no output flag.

```bash
npm run migrate:materials -- "<new-generated-db>"
npm run migrate -- inspect --database "<new-generated-db>"
```

Choose a new path outside the checkout with an existing parent directory. The
generator exits 1 when the target is omitted or already exists, including the
tracked `matfinder.db`. It first delegates formal-v1 structure creation to the
canonical bootstrap, then populates materials. It also refreshes
`data/database-summary.json` and `data/database-summary.md` in the checkout.
The 7,437 synthetic records are identified by neutral bilingual labels and
quarantined evidence. Legacy IDs remain stable for test reproducibility.
Never use these rows as a source for commercial intake. To create a separate
offline JSON snapshot, run `npm run bilingual:materials -- "<input-db>" "<new-snapshot.json>"`.
The original JSON and DB remain controlled archives. Run fixture generation
from a disposable checkout to preserve its tracked summary files.

The database includes:

- `materials`
- `material_tags`
- `material_uses`
- `material_sources`

## Catalog API

`GET /api/materials?limit=48&offset=0` returns a JSON **object**. Read
`items` for compact grade rows, `total` for the number matching all current
filters and `limit`, `offset` and `hasMore` for paging. The `X-Total-Count`
header repeats `total`. Advance the offset by the returned page size while
`hasMore` is true. The default limit is 48 and the allowed range is 1–200.
The `facets` object supplies category, performance and domain counts.
`generation` carries `formatVersion`, `datasetDigest` and `policyDigest`
when the statistics are verified. A null generation means the statistics
are unavailable.

Supported filters are `q`, `category`, `performance`, `domain`, `minTempC`,
`minTensileMpa` and `recyclable`. Use `sort=match`, `temperature`, `strength`,
`density` or `name`. Repeating a supported parameter or passing an invalid
limit returns HTTP 400. Request `GET /api/materials/{id}` for a single
public grade with full evidence, using a URL-encoded ID.

`GET /api/recommendation-candidates` has no query parameters. The response
includes the complete candidate set, `total`, `eligibleTotal`, `referenceTotal`,
`complete`, `bounded` and `generation`. The workbench evaluates the full set
before showing results in groups of five. The workbench can share one
in-flight candidate request for the same origin and verified generation.
It holds a validated response in memory for up to 30 seconds. Reuse requires
a conditional GET and a 304 with the matching validator. A changed or
expired generation requires a fresh candidate response.
Catalog filters and the visible page do not restrict engineering recall.

## AI Behavior

External analysis requires `OPENAI_API_KEY`, a valid per-grade grant and
an explicit user action. Local filtering, recommendations, comparison,
rule-based Q&A and PDF reports work independently.

| Endpoint | Request | Verified response |
| --- | --- | --- |
| `POST /api/material-analysis` | One `materialId` and `language` | `analysis.groups` with one evidence entry per group |
| `POST /api/material-comparison` | Two distinct ordered `materialIds` and `language` | `comparison.groups` with two entries in the requested order |

Both routes recheck public scope, active identity, quality and permission
before any provider call or cache lookup. A missing grant returns 403.
Low-quality or reference-only grades return 422. Blocked requests identify
the affected IDs. A pair without comparable evidence also returns 422.

The server selects verified, unambiguous manufacturer or official datasheet
measurements for density, tensile strength, HDT and continuous use temperature.
A comparison requires identical property, units, value type, standard and
condition. Format differences can therefore leave measurements available only
in the local evidence view.

The outbound request contains the operation, target language, opaque group IDs,
property keys and measurement fields (value, unit, value type, standard and
condition). Grade IDs, names, source URLs, notes, summaries, user queries and
certifications stay local. The existing Responses transport uses `store: false`,
strict JSON schema, no reasoning effort and low verbosity. Output limits are
700 tokens for analysis and 900 for comparison.

The model may return one to six distinct IDs from the current request.
The server reconstructs results from local evidence. Version 1 includes
`schemaVersion`, `kind`, `language` and `groups`. Each group includes a property
key and ordered entries with material ID, evidence ID and version, measurement
and source. Unsupported answers return 502 and never populate the success
cache. Cache keys bind the model, operation, language, order and complete
eligible evidence. The browser checks each entry against local detail data.
It offers the original evidence and a manual retry if verification fails.

Run `npm run test:ai-evidence` for offline adapter, HTTP and Chrome checks.
For screenshots, set `MATFINDER_AI_EVIDENCE_DIR` to a new private directory
outside the checkout. `npm run test:phase-e` also covers phases A through D.

## Deployment

See [DEPLOYMENT.md](DEPLOYMENT.md) for the full deployment guide.

### Docker

The multi-stage build validates its source and creates a fresh empty v1
runtime for the pinned legacy archive. A populated build requires a separately
reviewed snapshot. Keep intermediate build data private. See
[the release boundary](DEPLOYMENT.md#docker).

### Render

The [Render configuration](DEPLOYMENT.md#render) uses one Docker web
service for both entry points and the API. Its health check is `/api/health`.
Each build prepares SQLite offline and regenerates the statistics from the
final database bytes. A successful technical health check can coexist with
zero reviewed public grades. A rollout needs separate approval.

### Alternative hosting

Railway and the split Vercel frontend are **unverified and unsupported**.
Their configuration files are retained for reference. See
[routing requirements](DEPLOYMENT.md#alternative-hosting) before evaluating them.

## Quality Checks

Recommended checks before deployment:

Complete Local Setup and supply its prepared database for application checks.

```bash
node --check server.js
node --check public/app.js
node --check public/recommendation-engine.js
```

- `npm run test:api-protection` checks the AI routes offline using a simulated OpenAI service.
- `npm run test:ux` checks ranking, both UIs, routing, keyboard access, caching, security headers and browser layout. `npm run test:phase-f` includes these checks plus phases A–E. Set `MATFINDER_UX_DIR` to a private output directory outside the checkout for the local browser measurements.
- `npm run smoke:openai` sends one billable request using `OPENAI_API_KEY` and a fixed connectivity ID. Run it only with separate approval. It reads no material records and cannot verify production evidence selection.

## Roadmap

- Add an admin workflow for reviewing and editing material records.
- Expand coverage with individually reviewed commercial grades and documented conditions.
- Add export options for recommendations and comparisons.
- Add vector or embedding-based requirement matching while keeping local SQLite as the source of truth.
- Extend validation to additional property families and source formats.
- Add user-selectable OpenAI model settings for deployed environments.
- Add persistent storage support for future write-enabled deployments.

## License

No license has been specified yet. Add a license before distributing or deploying publicly.
