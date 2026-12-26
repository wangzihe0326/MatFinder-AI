# MatFinder AI

MatFinder AI is an AI-assisted polymer material recommendation platform. It combines a local, source-tracked SQLite material database with a browser-based search and filtering interface, a local requirement-matching recommendation engine, and optional OpenAI-assisted selection of verified evidence for analysis and comparison.

The local material database is the source of truth. The model can select evidence group IDs. The server looks up each selected group locally and returns the original measurements, test conditions and source references.

## Key Features

- Material search by name, abbreviation, category, tags, properties, and typical uses.
- Multi-condition filtering for category, performance focus, continuous use temperature, tensile strength, and recyclability.
- Local recommendation engine that ranks materials from natural language requirement descriptions.
- Focused primary workflow: requirement input, material recommendation, material explanation, and PDF report export.
- Multi-page application structure with Home, Materials Database, Compare, contextual AI Copilot, and About pages.
- SQLite material database with normalized tables for materials, tags, uses, and sources.
- Source tracking for material records, including source title, URL, source type, and notes.
- AI material analysis panel for selected materials, powered by the OpenAI API when configured.
- AI material comparison panel for two selected materials, while preserving the existing comparison table.
- Material Selection Report export workflow using a clean print-to-PDF report page.
- Bilingual UI with Chinese as the default language and English as an alternate language.
- Offline preparation of catalog snapshots and separate liveness, health and catalog readiness checks.

## Site Structure

MatFinder AI is served as a lightweight multi-page app with client-side routing and server fallback to `index.html` for clean URLs.

| Route | Page | Purpose |
| --- | --- | --- |
| `/` | Home | Primary material-selection workflow with requirement input, recommendations, material explanation, and report export. |
| `/materials` | Materials Database | Browse all materials, search, filter by category/performance, and view the total material count. |
| `/compare` | Compare | First-class shortlist workflow for selecting up to 3 materials and reviewing a side-by-side property table plus optional AI comparison. |
| `/copilot` | AI Copilot | Contextual assistant for follow-up questions after a material has been opened from recommendations or the database. |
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
  User["User Browser"] --> UI["HTML/CSS/JavaScript UI"]
  UI --> Search["Search, Filters, Local Recommendation Engine"]
  UI --> API["Node.js API Server"]

  API --> Materials["GET /api/materials"]
  API --> Health["GET /api/health"]
  API --> Analysis["POST /api/material-analysis"]
  API --> Comparison["POST /api/material-comparison"]

  Materials --> Reader["SQLite Reader Script"]
  Reader --> DB[("Prepared formal v1 SQLite database")]

  Analysis --> OpenAI["OpenAI API"]
  Comparison --> OpenAI
  OpenAI --> API

  SourceData["data/materials.js + scripts/additional-materials.js"] --> Migration["Generator with explicit new target"]
  Migration --> DB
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
|   `-- assets/
|-- server.js
|-- matfinder.db
|-- data/
|   `-- materials.js
|-- scripts/
|   |-- additional-materials.js
|   |-- build-frontend-config.js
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
- Python 3 with the standard-library `sqlite3` module for offline database preparation and generation.
- Optional: an OpenAI API key for AI analysis and comparison.

### Install and Run

```bash
npm install
```

The checked-in `matfinder.db` is an unprepared `legacy_current` v0 source database.
Runtime accepts formal v1 only. Keep the tracked source unchanged and prepare a
separate local copy before starting the application.

Replace `<local-db-copy>` with an absolute path outside the checkout that does
not already exist; its parent directory must exist. Choose the block for your
shell, run it from the project root, and continue to startup only after `prepare`
exits 0.

POSIX shell:

```bash
local_db="<local-db-copy>"
cp ./matfinder.db "$local_db"
npm run migrate -- inspect --database "$local_db"
npm run migrate -- prepare --database "$local_db"
MATFINDER_DB_PATH="$local_db" npm start
```

PowerShell:

```powershell
$db = "<local-db-copy>"
Copy-Item -LiteralPath ./matfinder.db -Destination $db
npm run migrate -- inspect --database "$db"
npm run migrate -- prepare --database "$db"
$env:MATFINDER_DB_PATH = $db
npm start
```

On Windows, use `npm.cmd` in these commands if execution policy blocks `npm.ps1`.
Without a `MATFINDER_DB_PATH` override, `npm start` selects the tracked v0 database
and intentionally exits 1 with `SCHEMA_OFFLINE_PREPARATION` before listening.
Supply the prepared copy; the web process does not migrate the database or use a
v0 fallback.

Open the app:

```txt
http://localhost:3000
```

Check server health:

```txt
http://localhost:3000/api/health
```

Schema-compatible startup should return `{"status":"ok"}` from `/api/health`.
This does not establish catalog readiness: a local copy without matching AD-08
catalog-stats can still return 503 from `/api/ready`.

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
| `OPENAI_API_KEY` | Enables AI material analysis and comparison. |
| `OPENAI_MODEL` | Leave unset or set to `gpt-6-luna`. See [deployment notes](DEPLOYMENT.md#production-configuration) for legacy settings. |
| `MATFINDER_ALLOWED_ORIGINS` | Comma-separated CORS allowlist for separate frontend deployments. |
| `MATFINDER_API_BASE_URL` | Frontend API origin used when hosting the frontend separately. |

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

For import, use independent evidence rows for `waterproof_sealing`,
`electrical_insulation` and `electrical_conductivity` with text results and
unit `1`. The importer records conversions for °F, °C, ℃, psi and 兆帕 in
`unitConversions` in the batch report, including the input value, source and
evidence fingerprints. Existing K, GPa and kg/m3 measurements keep their
original units. No demo fixture changes catalog eligibility or readiness.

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
- `prepare` works offline on an existing local copy. It applies a supported transition to formal v1, or returns `already_current` for a compatible v1 database; success exits 0. It rejects arbitrary old, drifted, or future databases with exit 1 rather than repairing or simply stamping them.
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
addition to the normal quality and request checks. Missing grants return 403.

Run `npm run test:phase-d` with Playwright and a local Chromium browser for
the isolated two-grade scenario, negative authorization checks, synthetic
fixtures, and the earlier phase regressions. All grade approvals in these
tests exist only in temporary fixtures.

### Generate an isolated test database

To populate a new disposable database from the checked-in material source files,
provide one explicit positional target; no output flag is supported:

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

The frontend-facing API keeps the existing material array format:

```txt
GET /api/materials
```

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

Configuration reference for a separately authorized rollout.

- Deploy as a Docker Web Service.
- Use the included `render.yaml` or configure the service manually.
- Set health check path to `/api/health`.
- Configure `OPENAI_API_KEY` if AI panels should be enabled.

### Railway

Configuration reference for a separately authorized rollout.

- Deploy from the repository.
- Railway uses the included `Dockerfile` and `railway.json`.
- Configure environment variables in the Railway project settings.
- Verify the public service with `/api/health`.

### Vercel Frontend

Vercel is recommended for static frontend hosting only. Deploy the backend to Render or Railway first.

- Set `MATFINDER_API_BASE_URL` to the backend URL.
- Use `npm run build:frontend-config` as the build command.
- Use `public` as the output directory.
- Add the Vercel origin to the backend `MATFINDER_ALLOWED_ORIGINS` value.

## Quality Checks

Recommended checks before deployment:

Complete Local Setup and supply its prepared database for application checks.

```bash
node --check server.js
node --check public/app.js
node --check public/recommendation-engine.js
```

- `npm run test:api-protection` checks the AI routes offline using a simulated OpenAI service.
- `npm run smoke:openai` is optional and sends one billable request using `OPENAI_API_KEY` and a fixed connectivity ID. It reads no material records and cannot verify production evidence selection.

## Roadmap

- Add an admin workflow for reviewing and editing material records.
- Add source visibility in the material detail panel.
- Add grade-level material records with clearer property ranges and uncertainty metadata.
- Add export options for recommendations and comparisons.
- Add vector or embedding-based requirement matching while keeping local SQLite as the source of truth.
- Add automated data validation checks for numeric ranges, missing sources, and duplicate materials.
- Add user-selectable OpenAI model settings for deployed environments.
- Add persistent storage support for future write-enabled deployments.

## License

No license has been specified yet. Add a license before distributing or deploying publicly.
