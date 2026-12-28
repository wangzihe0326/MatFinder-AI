# syntax=docker/dockerfile:1
FROM python:3.12-slim-bookworm AS db-prepare

WORKDIR /prepare
COPY database-schema-contract.json ./
COPY scripts/migrate.py ./scripts/migrate.py
COPY matfinder.db /source/matfinder.db

# Only the independent output is writable by the canonical lifecycle.
RUN python -B - /source/matfinder.db /out/matfinder.db /out/prepared-db.json <<'PY_COPY'
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys

sys.path.insert(0, str(Path("scripts").resolve()))
from migrate import inspect_database, load_contract

source, output, proof_path = map(Path, sys.argv[1:4])
def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

source_digest = digest(source)
info = inspect_database(source, load_contract())
if info["classification"] not in ("legacy_current", "current"):
    raise RuntimeError("unsupported build source: " + info["classification"])
output.parent.mkdir(parents=True, exist_ok=True)
with source.open("rb") as reader, output.open("xb") as writer:
    shutil.copyfileobj(reader, writer, 1024 * 1024)
if not output.is_file() or output.is_symlink() or os.path.samefile(source, output):
    raise RuntimeError("build output is not an independent regular file")
before, copied = source.stat(), output.stat()
if before.st_ino and copied.st_ino and (before.st_dev, before.st_ino) == (copied.st_dev, copied.st_ino):
    raise RuntimeError("build source/output share a file entity")
if digest(source) != source_digest or digest(output) != source_digest:
    raise RuntimeError("source changed or byte copy is incomplete")
with proof_path.open("x", encoding="utf-8") as stream:
    json.dump({"sourceDigest": source_digest, "sourceVersion": info["userVersion"],
               "sourceClassification": info["classification"]}, stream)
PY_COPY

RUN python -B scripts/migrate.py prepare --database /out/matfinder.db

# inspect/prepare exit 0 alone does not certify integrity or an already-v1 input.
RUN python -B - /source/matfinder.db /out/matfinder.db /out/prepared-db.json <<'PY_VALIDATE'
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sys

sys.path.insert(0, str(Path("scripts").resolve()))
from migrate import (bootstrap_database, classify_connection, load_contract,
                     quote, readonly_connection, validate_target)

source, output, proof_path = map(Path, sys.argv[1:4])
proof = json.loads(proof_path.read_text(encoding="utf-8"))
contract = load_contract()
def verify_v1(conn):
    conn.execute("BEGIN")
    info = classify_connection(conn, contract)
    if info["userVersion"] != 1 or info["classification"] != "current" or info["compatible"] is not True:
        raise RuntimeError("prepared database is not formal v1")
    validate_target(conn, contract)
    return info

def verify_release(conn):
    def require(condition, reason):
        if not condition:
            raise RuntimeError("not a reviewed release: " + reason)

    count = conn.execute("SELECT COUNT(*) FROM materials").fetchone()[0]
    if count == 0:
        for table in contract["structure"]["tables"]:
            require(not conn.execute("SELECT 1 FROM " + quote(table["name"]) + " LIMIT 1").fetchone(),
                    "nonempty table in empty catalog")
        return 0

    # A release is a single export into a fresh database, never a working ledger.
    batches = conn.execute("""
        SELECT import_batch_id, import_source, status, report_json, rolled_back_at,
               input_file_hash, imported_record_count, rejected_record_count
          FROM import_batches LIMIT 2
    """).fetchall()
    require(len(batches) == 1, "expected one batch")
    batch, origin, status, raw, rollback, input_hash, imported, rejected = batches[0]
    require(batch and origin == "reviewed-release-v1" and status == "committed" and rollback is None
            and imported == count and rejected == 0,
            "invalid batch")
    def unique_fields(pairs):
        fields = dict(pairs)
        require(len(fields) == len(pairs), "duplicate report fields")
        return fields
    try:
        report = json.loads(raw, object_pairs_hook=unique_fields)
    except ValueError:
        raise RuntimeError("not a reviewed release: invalid batch report") from None
    require(isinstance(report, dict) and set(report) ==
            {"format", "inputSha256", "reviewSha256", "approvedIds", "externalAiIds",
             "claimProvenance", "evidenceSha256"}
            and type(report["format"]) is int and report["format"] == 2
            and report["inputSha256"] == input_hash,
            "invalid batch report")
    for value in (input_hash, report["reviewSha256"], report["evidenceSha256"]):
        require(isinstance(value, str) and len(value) == 64 and
                all(ch in "0123456789abcdef" for ch in value), "invalid receipt digest")
    approved = report["approvedIds"]
    require(isinstance(approved, list) and len(approved) == count and
            all(isinstance(key, str) and key.strip() for key in approved), "invalid approvedIds")
    ids = {row[0] for row in conn.execute("""
        SELECT m.material_id FROM materials m
          JOIN real_material_identities i ON i.material_id = m.material_id
         WHERE i.active = 1 AND i.created_by_batch_id = ?
           AND m.record_type = 'commercial_grade' AND m.record_origin = 'imported'
           AND m.catalog_visibility = 'public' AND m.scope_status = 'in_scope'
           AND m.material_id NOT LIKE 'gen-%' AND m.material_id NOT LIKE 'comm-%'
    """, (batch,))}
    require(len(ids) == count and ids == set(approved), "unapproved or nonpublic material")
    require(conn.execute("SELECT COUNT(*) FROM real_material_identities").fetchone()[0] == count,
            "detached identity")
    external = report["externalAiIds"]
    require(isinstance(external, list) and all(isinstance(key, str) and key in ids for key in external),
            "unknown external AI ID")
    require(len(set(external)) == len(external), "duplicate external AI ID")

    # Polymorphic links and source ownership have no complete FK coverage in v1.
    expected = {(kind, key) for key in ids for kind in ("material", "material_identity")}
    sources = set()
    provenance = report["claimProvenance"]
    require(isinstance(provenance, dict), "missing evidence map")
    seen = set()
    payload = [report["reviewSha256"], provenance]
    for table, kind in (("material_evidence", "identity_evidence"),
                        ("material_property_evidence", "property_evidence"),
                        ("material_certifications", "certification")):
        payload.append([tuple(row) for row in conn.execute("SELECT * FROM " + table + " ORDER BY 1")])
        for key, source_id, owner, fingerprint in conn.execute(
                "SELECT id, source_id, import_batch_id, evidence_fingerprint FROM " + table):
            require(source_id is not None and owner == batch, "detached evidence")
            claim = provenance.get(fingerprint)
            required = {"sourcePage", "sourceVersion"}
            optional = {"fragment"}
            if kind == "property_evidence":
                required.update(("originalValue", "originalUnit"))
                optional.add("originalTestStandard")
            require(fingerprint not in seen and isinstance(claim, dict)
                    and required <= claim.keys() <= required | optional
                    and all(isinstance(claim[k], str) and claim[k].strip() for k in claim if k != "originalValue")
                    and ("originalValue" not in claim or type(claim["originalValue"]) in (str, int, float)),
                    "incomplete evidence locator")
            seen.add(fingerprint)
            expected.add((kind, str(key)))
            sources.add(source_id)
    payload.append([tuple(row) for row in conn.execute("SELECT * FROM evidence_sources ORDER BY 1")])
    require(seen == provenance.keys() and hashlib.sha256(json.dumps(
        payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()
        == report["evidenceSha256"], "reviewed evidence changed")
    require({(row[0], row[1]) for row in conn.execute("SELECT source_id, created_by_batch_id FROM evidence_sources")}
            == {(key, batch) for key in sources}, "detached source")
    expected.update(("source", str(key)) for key in sources)
    links = set(conn.execute("SELECT entity_type, entity_id FROM import_entity_links"))
    require(links == expected, "detached batch link")
    for table in ("material_sources", "material_tags", "material_uses"):
        require(not conn.execute("SELECT 1 FROM " + table + " LIMIT 1").fetchone(), "legacy detail rows")
    return count

def digest(file):
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()
with closing(readonly_connection(output)) as conn:
    info = verify_v1(conn)
if digest(source) != proof["sourceDigest"] or os.path.samefile(source, output):
    raise RuntimeError("build source changed or output became aliased")
if proof["sourceVersion"] == 0 and digest(output) == proof["sourceDigest"]:
    raise RuntimeError("v0 adoption did not change database bytes")

# Validate the exact quarantined source above, then replace the independent copy
# with new bytes. Deleting rows in place could retain data in SQLite free pages.
quarantined = proof["sourceDigest"] == "7b880358c6d36eb07365ba6323770cef27f8b9a5c1cc2f6292cc92c36c56cb46"
if quarantined:
    blank = output.with_name("blank-runtime.db")
    bootstrap_database(blank, contract)
    blank.replace(output)
with closing(readonly_connection(output)) as conn:
    if quarantined:
        info = verify_v1(conn)
    count = verify_release(conn)
    points = conn.execute("SELECT COUNT(*) FROM material_property_evidence").fetchone()[0]
if quarantined and count:
    raise RuntimeError("quarantined source must produce an empty runtime")
proof.update({"preparedDigest": digest(output), "userVersion": info["userVersion"],
              "materialCount": count, "propertyCount": points, "quarantinedSource": quarantined,
              "classification": info["classification"], "compatible": info["compatible"]})
proof_path.write_text(json.dumps(proof), encoding="utf-8")
print(json.dumps({"status": "prepared-v1-verified", **proof}))
PY_VALIDATE

FROM node:22-bookworm-slim AS node-base
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    MATFINDER_DB_PATH=/app/matfinder.db

FROM node-base AS node-finalize
# Production uses Node built-ins only. Keep build-only database inputs out
# of the Node layers as well as the runtime. The context is default-deny.
COPY --exclude=matfinder.db --exclude=scripts/migrate.py . .
COPY --from=db-prepare /out/matfinder.db /app/matfinder.db
COPY --from=db-prepare /out/prepared-db.json /build/prepared-db.json

# Freeze D* at the runtime path, then generate and hard-verify the matching set.
RUN node - /app/matfinder.db /build/prepared-db.json <<'JS_FINALIZE'
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { loadCanonicalPolicy } = require("./catalog-policy");
const { digestFile, FORMAT_VERSION } = require("./catalog-stats-artifact");
const { buildCatalogStats } = require("./scripts/build-catalog-stats");

async function main() {
  const [databasePath, proofPath] = process.argv.slice(2);
  const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
  const frozenDigest = await digestFile(databasePath);
  assert.equal(frozenDigest, proof.preparedDigest, "Prepared bytes changed during placement");
  const policy = loadCanonicalPolicy();
  const artifact = await buildCatalogStats(databasePath);
  assert.equal(artifact.publicMaterialTotal, proof.materialCount, "Runtime policy excluded release rows");
  // Match catalog_release.build: each reviewed grade and each stored property
  // must independently qualify under the runtime policy before the final COPY.
  assert.equal(artifact.aggregates.verifiedCommercialGrades, proof.materialCount, "Unqualified release grade");
  assert.equal(artifact.aggregates.materialsAwaitingVerification, 0, "Unverified release grade");
  assert.equal(artifact.aggregates.verifiedPropertyDataPoints, proof.propertyCount, "Unqualified release property");
  assert.equal(await digestFile(databasePath), frozenDigest, "Stats builder changed DB bytes");
  const repository = new policy.repository.MaterialRepository(databasePath);
  try {
    const generation = await repository.initializeCatalogStats();
    assert.ok(generation, "Build requires a verified catalog generation");
    assert.equal(generation.datasetDigest, frozenDigest);
    assert.equal(generation.policyDigest, policy.digest);
    assert.equal(generation.formatVersion, FORMAT_VERSION);
    assert.equal(await digestFile(databasePath), frozenDigest, "DB changed during verification");
    console.log(JSON.stringify({ status: "finalized-artifact-verified", ...generation }));
  } finally { repository.close(); }
  // Only the finalized application crosses the next stage boundary.
  fs.unlinkSync("scripts/build-catalog-stats.js");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
JS_FINALIZE

FROM node-base AS runtime
COPY --from=node-finalize /app /app

# Verify the final COPY using the runtime's own Node APIs, with no Python step.
RUN node - /app/matfinder.db <<'JS_VERIFY'
const assert = require("node:assert/strict");
const { loadCanonicalPolicy } = require("./catalog-policy");
const { digestFile, FORMAT_VERSION } = require("./catalog-stats-artifact");

async function main() {
  const databasePath = process.argv[2];
  const policy = loadCanonicalPolicy();
  const frozenDigest = await digestFile(databasePath);
  const repository = new policy.repository.MaterialRepository(databasePath);
  try {
    const generation = await repository.initializeCatalogStats();
    assert.ok(generation, "Final image requires a verified catalog generation");
    assert.equal(generation.datasetDigest, frozenDigest);
    assert.equal(generation.policyDigest, policy.digest);
    assert.equal(generation.formatVersion, FORMAT_VERSION);
    assert.equal(await digestFile(databasePath), frozenDigest, "Final verification changed DB bytes");
    console.log(JSON.stringify({ status: "runtime-artifact-verified", ...generation }));
  } finally { repository.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
JS_VERIFY

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
