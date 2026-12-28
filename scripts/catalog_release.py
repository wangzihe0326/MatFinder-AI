"""Offline catalog preparation. Never edit a source database or publish a site."""
import argparse
from contextlib import closing
from datetime import date
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import tempfile

from migrate import bootstrap_database
from real_material_importer import (CLAIMS, OFFICIAL_SOURCE_TYPES, claim_provenance,
                                    deterministic_material_id, execute_import, grouped_evidence,
                                    load_input, normalized_url, valid_url)

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = ("internalDatabase", "publicValues", "publicLinks", "recommendation", "printedReport")
OPTIONAL = ("externalAi", "redistributeOriginal", "commercialUse")
RECEIPT = "reviewed-release-v1"


def require(valid, message):
    if not valid:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique_keys(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "Duplicate JSON keys")
    return result


def local_json(data):
    return json.loads(data.decode("utf-8-sig"), object_pairs_hook=unique_keys)


def review_template(raw, records):
    """Bind every approval to the exact input and to a human-readable claim."""
    payload = local_json(raw)
    require(records and payload.get("productionApproved", True) is True,
            "Empty or explicitly unapproved dataset")
    items = {}
    for record, original in zip(records, payload["materials"], strict=True):
        mid = deterministic_material_id(record)
        require(mid not in items and record["identitySources"] and record["measurements"],
                "Duplicate identity or missing identity/property evidence")
        require(not record["placeholder"] and original.get("productionApproved", True) is True
                and original.get("record_origin", "imported") == "imported"
                and original.get("record_type", "commercial_grade") == "commercial_grade"
                and original.get("catalog_visibility", "review") == "review"
                and not re.match(r"(?i)^(comm-|gen-|synthetic fixture|合成测试样本)",
                                 str(original.get("material_id") or original.get("id") or ""))
                and not re.match(r"(?i)^(comm-|gen-|synthetic fixture|合成测试样本)",
                                 record["commercialGrade"] or ""), "Non-intake or quarantined record")
        claims = []
        for kind, claim, duplicates in grouped_evidence(record, mid).values():
            require(valid_url(claim.get("source", claim)["sourceUrl"]), "Invalid evidence link")
            claims.append({"kind": kind, "claim": claim, "approved": False,
                           **({"duplicates": duplicates} if duplicates else {}),
                           "document": "", "sha256": "", "page": "", "version": ""})
        items[mid] = {
            "identity": {k: record[k] for k in ("manufacturer", "brand", "commercialGrade", "materialFamily")},
            "region": "", "colorScope": "", "reviewer": "", "reviewDate": "",
            "claims": claims,
            "rights": {"document": "", "sha256": "", "scope": "",
                       **{name: "pending" for name in REQUIRED + OPTIONAL}},
        }
    return {"format": 1, "inputSha256": sha(raw), "owner": "", "decisionDate": "",
            "approved": False, "items": items}


def check_text(block, *keys):
    for key in keys:
        value = block.get(key)
        require(isinstance(value, str) and value.strip().casefold() not in
                ("", "unknown", "pending", "待确认", "待审核", "待定", "tbd", "?"), "Missing " + key)


def check_document(entry, folder, checked):
    check_text(entry, "document", "sha256")
    path = (folder / entry["document"]).resolve(strict=True)
    require(path.is_relative_to(folder) and path.is_file() and path.stat().st_size,
            "Proof must be a nonempty local file inside the review folder")
    if path not in checked:
        with path.open("rb") as stream:
            checked[path] = hashlib.file_digest(stream, "sha256").hexdigest()
    require(entry["sha256"] == checked[path], "Proof digest mismatch")


def same_review_value(actual, expected):
    """Compare JSON values without treating true/false as 1/0, even in source units."""
    if isinstance(expected, dict):
        return (isinstance(actual, dict) and actual.keys() == expected.keys()
                and all(same_review_value(actual[k], v) for k, v in expected.items()))
    if isinstance(expected, list):
        return (isinstance(actual, list) and len(actual) == len(expected)
                and all(same_review_value(a, b) for a, b in zip(actual, expected)))
    return isinstance(actual, bool) == isinstance(expected, bool) and actual == expected


def verify_ledger(expected, ledger_path):
    raw = ledger_path.read_bytes()
    ledger = local_json(raw)
    require(ledger["approved"] is True and type(ledger["format"]) is int
            and ledger["format"] == expected["format"]
            and ledger["inputSha256"] == expected["inputSha256"]
            and ledger["items"].keys() == expected["items"].keys(), "Pending or mismatched review")
    check_text(ledger, "owner", "decisionDate")
    decision = date.fromisoformat(ledger["decisionDate"])
    require(decision <= date.today(), "Owner decision is in the future")
    folder, checked, ai = ledger_path.resolve().parent, {}, []
    provenance = {}
    for mid, canonical in expected["items"].items():
        item = ledger["items"][mid]
        require(same_review_value(item["identity"], canonical["identity"]), "Identity mismatch")
        check_text(item, "region", "colorScope", "reviewer", "reviewDate")
        require(date.fromisoformat(item["reviewDate"]) <= decision, "Owner must approve after review")
        rights = item["rights"]
        check_document(rights, folder, checked)
        check_text(rights, "scope")
        for name in REQUIRED:
            require(rights[name] == "granted", "Permission missing: " + name)
        for name in OPTIONAL:
            require(rights[name] in ("pending", "denied", "granted"), "Unknown permission decision")
        if rights["externalAi"] == "granted":
            ai.append(mid)
        for entry, bound in zip(item["claims"], canonical["claims"], strict=True):
            require(entry["approved"] is True and entry["kind"] == bound["kind"]
                    and same_review_value(entry["claim"], bound["claim"])
                    and same_review_value(entry.get("duplicates", []), bound.get("duplicates", [])),
                    "Pending or mismatched evidence")
            claim = bound["claim"]
            source = claim.get("source", claim)
            require(source["sourceType"] in OFFICIAL_SOURCE_TYPES
                    and claim["verificationStatus"] == "verified"
                    and claim["confidenceLevel"] in ("medium", "high")
                    and all(source[k] == value for k, value in canonical["identity"].items()),
                    "Unverified or incorrectly scoped evidence")
            check_text(source, "sourceDate", "sourceUrl", "sourceTitle")
            check_text(claim, "lastVerifiedAt")
            require(date.fromisoformat(source["sourceDate"]) <= date.fromisoformat(claim["lastVerifiedAt"])
                    <= date.fromisoformat(item["reviewDate"]), "Inconsistent evidence dates")
            check_text(entry, "version", "page")
            check_document(entry, folder, checked)
            fingerprint = CLAIMS[entry["kind"]](mid, claim)
            require(fingerprint not in provenance, "Duplicate approval")
            provenance[fingerprint] = claim_provenance(entry["kind"], claim, entry)
            if entry["kind"] == "measurements":
                check_text(claim, "testStandard", "testCondition", "unit")
                require(claim["valueType"] in ("typical", "minimum", "maximum"), "Unsupported value type")
            if entry["kind"] == "certifications":
                check_text(claim, "scope", "certificationStatus")
    return {"format": 2, "inputSha256": expected["inputSha256"], "reviewSha256": sha(raw),
            "claimProvenance": provenance,
            "approvedIds": list(expected["items"]), "externalAiIds": ai}


EVIDENCE_TABLES = {"identitySources": "material_evidence", "measurements": "material_property_evidence",
                   "certifications": "material_certifications"}


def verify_stored_evidence(db, batch, records, receipt):
    """Compare actual values, ownership and registered documents, not just totals or stored hashes."""
    expected = {}
    for record in records:
        mid = deterministic_material_id(record)
        for key, (kind, claim, _) in grouped_evidence(record, mid).items():
            expected[key] = (mid, kind, claim)
    provenance = receipt["claimProvenance"]
    require(expected.keys() == provenance.keys() == batch["claimProvenance"].keys(), "Evidence set mismatch")
    documents = {s["source_id"]: s for s in db.execute("SELECT * FROM evidence_sources")}
    for kind, table in EVIDENCE_TABLES.items():
        for row in db.execute("SELECT * FROM " + table):
            key = row["evidence_fingerprint"]
            require(key in expected and row["source_id"] in documents, "Unbound evidence")
            mid, approved_kind, claim = expected.pop(key)
            source = claim.get("source", claim)
            document = documents[row["source_id"]]
            signed = provenance[key]
            require(same_review_value(signed, claim_provenance(kind, claim, {
                "page": signed["sourcePage"], "version": signed["sourceVersion"]}))
                and same_review_value(batch["claimProvenance"][key], claim_provenance(kind, claim)),
                "Inconsistent evidence locator")
            scope = {"manufacturer": source["manufacturer"], "brand": source["brand"],
                     "commercial_grade": source["commercialGrade"], "material_family": source["materialFamily"]}
            doc = {**scope, "source_title": source["sourceTitle"], "source_type": source["sourceType"],
                   "source_url": normalized_url(source["sourceUrl"]), "source_date": source["sourceDate"],
                   "created_by_batch_id": batch["importBatchId"]}
            require(all(document[k] == v for k, v in doc.items()), "Source document mismatch")
            fields = {"material_id": mid, "source_type": source["sourceType"], "source_url": None,
                      "source_title": None, "source_date": None, "import_batch_id": batch["importBatchId"],
                      "verification_status": claim["verificationStatus"], "confidence_level": claim["confidenceLevel"],
                      "last_verified_at": claim["lastVerifiedAt"]}
            if kind == "identitySources":
                fields.update(scope, notes=claim["notes"])
            elif kind == "measurements":
                try:
                    number, text = float(claim["value"]), None
                except (TypeError, ValueError):
                    number, text = None, str(claim["value"]).strip()
                fields.update(scope, property_key=claim["propertyKey"], value_numeric=number, value_text=text,
                              unit=claim["unit"], test_standard=claim["testStandard"],
                              test_condition=claim["testCondition"], value_type=claim["valueType"],
                              conflict_status="none")
            else:
                fields.update(certification_name=claim["certificationName"],
                              certification_status=claim["certificationStatus"], scope=claim["scope"])
            require(approved_kind == kind and all(row[k] == v for k, v in fields.items()), "Evidence row mismatch")
    require(not expected, "Missing approved evidence")


def evidence_digest(db, receipt):
    # Independently recomputed in the isolated image preparation stage.
    payload = [receipt["reviewSha256"], receipt["claimProvenance"]]
    for table in (*EVIDENCE_TABLES.values(), "evidence_sources"):
        payload.append([tuple(row) for row in db.execute("SELECT * FROM " + table + " ORDER BY 1")])
    return sha(json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode())


def activate_snapshot(database, batch, receipt, records):
    """Called only on a new disposable staging copy, after whole-batch review."""
    require(batch["status"] == "committed" and batch["inputFileHash"] == receipt["inputSha256"]
            and all(w["code"] == "duplicate_evidence_in_file" for w in batch["warnings"]),
            "Intake incomplete or has unresolved warnings")
    with closing(sqlite3.connect(database)) as db, db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE")
        verify_stored_evidence(db, batch, records, receipt)
        receipt = {**receipt, "evidenceSha256": evidence_digest(db, receipt)}
        for mid in receipt["approvedIds"]:
            changed = db.execute("""
                UPDATE materials SET catalog_visibility='public'
                WHERE material_id=? AND catalog_visibility='review'
                  AND record_type='commercial_grade' AND record_origin='imported'
                  AND scope_status='in_scope' AND material_id IN (
                    SELECT material_id FROM real_material_identities
                    WHERE active=1 AND created_by_batch_id=?
                  )""", (mid, batch["importBatchId"]))
            require(changed.rowcount == 1, "Identity not in the reviewed batch")
        updated = db.execute("""
            UPDATE import_batches SET report_json=?
            WHERE import_batch_id=? AND status='committed' AND import_source=?
              AND input_file_hash=? AND imported_record_count=?""",
            (json.dumps(receipt, sort_keys=True), batch["importBatchId"], RECEIPT,
             receipt["inputSha256"], len(receipt["approvedIds"])))
        require(updated.rowcount == 1, "Inconsistent review receipt")
        saved = db.execute("SELECT report_json FROM import_batches WHERE import_batch_id=?",
                           (batch["importBatchId"],)).fetchone()
        require(saved and same_review_value(json.loads(saved[0], object_pairs_hook=unique_keys), receipt)
                and evidence_digest(db, receipt) == receipt["evidenceSha256"], "Stored release evidence drift")


def build(output, source=None, review=None):
    require((source is None) == (review is None), "Input and review must be supplied together")
    require(not output.exists() and not output.is_symlink(), "Use a new output directory")
    count = points = 0
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        staging = Path(tmp) / "catalog"
        staging.mkdir()
        db = staging / "matfinder.db"
        if source is not None:
            raw, records = load_input(source)
            template = review_template(raw, records)
            receipt = verify_ledger(template, review)
            count = len(records)
            points = sum(entry["kind"] == "measurements" for item in template["items"].values()
                         for entry in item["claims"])
            pinned = Path(tmp) / "input.json"
            pinned.write_bytes(raw)
        bootstrap_database(db)
        if source is not None:
            batch = execute_import(db, pinned, import_source=RECEIPT)
            activate_snapshot(db, batch, receipt, records)
        result = subprocess.run(["node", "scripts/build-catalog-stats.js", str(db.resolve())],
                                cwd=ROOT, capture_output=True, text=True, check=True)
        stats = json.loads(result.stdout)
        require(stats["status"] == "published" and stats["publicMaterialTotal"] == count
                and stats["aggregates"]["verifiedCommercialGrades"] == count
                and stats["aggregates"]["materialsAwaitingVerification"] == 0
                and stats["aggregates"]["verifiedPropertyDataPoints"] == points
                and stats["datasetDigest"] == sha(db.read_bytes()), "Runtime statistics disagree with review")
        require({f.name for f in staging.iterdir()} == {"matfinder.db", "matfinder.db.catalog-stats.json"},
                "Unexpected files in release directory")
        staging.rename(output)
        return stats["aggregates"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path)
    parser.add_argument("--draft", type=Path)
    parser.add_argument("--review", type=Path)
    parser.add_argument("--empty", action="store_true")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.draft and args.file and not (args.output or args.empty or args.review):
        template = review_template(*load_input(args.file))
        with args.draft.open("x", encoding="utf-8") as stream:
            json.dump(template, stream, ensure_ascii=False, indent=2)
        print("Pending manual review. No catalog generated.")
    elif args.output and not args.draft and ((args.empty and not (args.file or args.review))
                                            or (not args.empty and args.file and args.review)):
        print(json.dumps(build(args.output, args.file, args.review)))
    else:
        parser.error("Use --file FILE --draft NEW_JSON, --file FILE --review JSON --output NEW_DIR, "
                     "or --empty --output NEW_DIR")


if __name__ == "__main__":
    main()
