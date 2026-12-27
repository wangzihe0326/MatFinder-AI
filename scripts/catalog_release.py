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
from real_material_importer import (OFFICIAL_SOURCE_TYPES, deterministic_material_id,
                                    execute_import, load_input)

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
        for kind in ("identitySources", "measurements", "certifications"):
            for claim in record[kind]:
                claims.append({"kind": kind, "claim": claim, "approved": False,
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
                    and same_review_value(entry["claim"], bound["claim"]),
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
            if entry["kind"] == "measurements":
                check_text(claim, "testStandard", "testCondition", "unit")
                require(claim["valueType"] in ("typical", "minimum", "maximum"), "Unsupported value type")
            if entry["kind"] == "certifications":
                check_text(claim, "scope", "certificationStatus")
    return {"format": 1, "inputSha256": expected["inputSha256"], "reviewSha256": sha(raw),
            "approvedIds": list(expected["items"]), "externalAiIds": ai}


def activate_snapshot(database, batch, receipt):
    """Called only on a new disposable staging copy, after whole-batch review."""
    require(batch["status"] == "committed" and batch["inputFileHash"] == receipt["inputSha256"]
            and not batch["warnings"], "Intake incomplete or has unresolved warnings")
    with closing(sqlite3.connect(database)) as db, db:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE")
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
            receipt = verify_ledger(review_template(raw, records), review)
            count = len(records)
            points = sum(len(r["measurements"]) for r in records)
            pinned = Path(tmp) / "input.json"
            pinned.write_bytes(raw)
        bootstrap_database(db)
        if source is not None:
            batch = execute_import(db, pinned, import_source=RECEIPT)
            activate_snapshot(db, batch, receipt)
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
