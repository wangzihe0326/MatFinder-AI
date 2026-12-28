"""Called by test-real-material-importer.py with its TEST ONLY fixture factory."""
from contextlib import closing
from copy import deepcopy
from datetime import date
import json
from pathlib import Path
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
from unittest.mock import patch

import catalog_release as release
from real_material_importer import ImportValidationError, execute_import, rollback_import


def rejected(operation):
    try:
        operation()
    except (ValueError, ImportValidationError):
        return
    raise AssertionError("Expected release operation to fail closed")


def verify_claim_locations(fixture):
    with TemporaryDirectory() as directory:
        root = Path(directory)
        source, ledger, output = root / "intake.json", root / "review.json", root / "out"
        record = fixture("TEST-ONLY-PAGES")["materials"][0]
        pdf = "https://example.invalid/one.pdf"
        record["officialTdsLinks"] = [pdf + "#page=1"]
        properties = record["properties"]
        tensile = properties[1]["measurements"][0]
        properties.append({"propertyKey": "yield_strength", "measurements": [
            dict(tensile, value=6000, unit="psi", testStandard="ISO 527-1,-2")
        ]})
        certificate = record["certifications"][0]
        certificate["scope"] = record["commercialGrade"]
        # The certificate relies entirely on the review for its locator.
        certificate["sourceUrl"] = pdf + "#zoom=120"
        certificate["sourceTitle"] = tensile["sourceTitle"]
        certificate["sourceType"] = tensile["sourceType"]
        for page, line in enumerate([record["identitySources"][0], *(g["measurements"][0] for g in properties)], 1):
            line.update(sourceUrl=pdf + "#page=" + str(page), sourceVersion="TEST REV 7")
        for collection in (record["identitySources"], properties[1]["measurements"],
                           properties[-1]["measurements"], record["certifications"]):
            collection.append(deepcopy(collection[0]))
        properties[-1]["measurements"][1]["testStandard"] = "ISO 527-1/-2"
        properties[1]["measurements"].extend([dict(tensile, value=65.0), dict(tensile, value="65", unit="兆帕")])
        properties[-1]["measurements"].append(dict(properties[-1]["measurements"][1], value="6000"))
        source.write_text(json.dumps({"materials": [record]}), encoding="utf-8")
        staging = root / "private.db"
        release.bootstrap_database(staging)
        before = staging.read_bytes()
        for locator in ({"sourcePage": "3"}, {"sourceUrl": pdf + "#page=6&page=3"},
                        {"sourceUrl": "https://user@example.invalid/file.pdf#page=6"}):
            broken = deepcopy(record)
            broken["properties"][-1]["measurements"][0].update(locator)
            bad = root / "invalid.json"
            bad.write_text(json.dumps({"materials": [broken]}), encoding="utf-8")
            assert execute_import(staging, bad, dry_run=True, allow_test_fixtures=True)["status"] == "rejected"
            rejected(lambda: release.review_template(*release.load_input(bad)))
        plan = execute_import(staging, source, dry_run=True, allow_test_fixtures=True)
        assert staging.read_bytes() == before and plan["status"] == "ready"
        assert [w["code"] for w in plan["warnings"]] == ["duplicate_evidence_in_file"] * 7
        assert len({w["path"] for w in plan["warnings"]}) == 7
        assert all(c["evidenceFingerprint"] in plan["claimProvenance"] for c in plan["unitConversions"])
        assert plan["entityCounts"] == {"identityEvidence": 1, "propertyEvidence": 5, "certifications": 1}
        actual = execute_import(staging, source, allow_test_fixtures=True)
        assert actual["warnings"] == plan["warnings"] and actual["entityCounts"] == plan["entityCounts"]
        expected = release.review_template(*release.load_input(source))
        confirmed = deepcopy(expected)
        today = date.today().isoformat()
        confirmed.update(owner="TEST ONLY", approved=True, decisionDate=today)
        mid, item = next(iter(confirmed["items"].items()))
        item.update(region="test", colorScope="test", reviewer="TEST ONLY", reviewDate=today)
        item["rights"].update({k: "granted" for k in release.REQUIRED}, scope="TEST ONLY")
        proof = root / "private-proof.txt"
        proof.write_bytes(b"TEST ONLY - no real rights")
        claims = item["claims"]
        assert len(claims) == 7 and sum(len(c.get("duplicates", [])) for c in claims) == 7
        for page, entry in enumerate([item["rights"], *claims]):
            entry.update(document=proof.name, sha256=release.sha(proof.read_bytes()))
            if page:
                entry.update(approved=True, page=str(page), version="TEST REV 7")

        for update in ({"page": "1"}, {"page": "0"}, {"page": True}, {"version": "REV 9"}, {"duplicates": []}):
            invalid = deepcopy(confirmed)
            invalid["items"][mid]["claims"][5].update(update)
            ledger.write_text(json.dumps(invalid), encoding="utf-8")
            rejected(lambda: release.verify_ledger(expected, ledger))
        ledger.write_text(json.dumps(confirmed), encoding="utf-8")
        def test_intake(db, pinned, **kwargs):
            return execute_import(db, pinned, allow_test_fixtures=True, **kwargs)

        # Equal totals cannot prove that the source, measurement or scope survived.
        for sql in ("UPDATE material_property_evidence SET value_numeric=66 WHERE property_key='tensile_strength'",
                    "UPDATE material_certifications SET scope='OTHER'",
                    "UPDATE evidence_sources SET source_url='https://example.invalid/other.pdf'",
                    "UPDATE material_evidence SET verification_status='unverified'"):
            def changed(db, pinned, **kwargs):
                batch = test_intake(db, pinned, **kwargs)
                with closing(sqlite3.connect(db)) as conn, conn:
                    conn.execute(sql)
                return batch
            with patch("catalog_release.execute_import", changed):
                rejected(lambda: release.build(output, source, ledger))
            assert not output.exists()
        with patch("catalog_release.execute_import", test_intake):
            assert release.build(output, source, ledger)["verifiedPropertyDataPoints"] == 5
        database = output / "matfinder.db"
        with closing(sqlite3.connect(database)) as db:
            assert db.execute("SELECT source_url FROM evidence_sources").fetchall() == [(pdf,)]
            receipt = json.loads(db.execute("SELECT report_json FROM import_batches").fetchone()[0])
            assert receipt["evidenceSha256"] == release.evidence_digest(db, receipt)
            assert len(receipt["claimProvenance"]) == 7 and proof.name not in json.dumps(receipt)
        raw = subprocess.check_output(["node", "-e", """
            const {MaterialRepository} = require("./catalog-policy").loadCanonicalPolicy().repository;
            const repo = new MaterialRepository(process.argv[1]);
            try { console.log(JSON.stringify(repo.getMaterialById(process.argv[2]))); }
            finally { repo.close(); }
        """, str(database), mid], cwd=release.ROOT, encoding="utf-8")
        assert all(field not in raw for field in ("claimProvenance", "evidenceSha256", proof.name, "reviewSha256"))
        public = json.loads(raw)
        data = public["evidence"]
        refs = [data["identity"]["sources"][0]]
        for group in properties:
            key = group["propertyKey"]
            claim, = data["properties"][key]
            refs.append(claim["source"])
            assert claim["originalValue"] == group["measurements"][0]["value"]
            assert claim["originalUnit"] == group["measurements"][0]["unit"]
        refs.append(data["certifications"][0]["source"])
        for page, ref in enumerate(refs, 1):
            assert ref["sourcePage"] == str(page) and ref["sourceVersion"] == "TEST REV 7"
            assert ref["sourceUrl"] == pdf + "#page=" + str(page) + ("&zoom=120" if page == 7 else "")
        assert claim["originalTestStandard"] == "ISO 527-1,-2" and claim["testStandard"] == "ISO 527-1/-2"
        assert claim["unit"] == "MPa" and abs(claim["value"] - 41.368543759008) < 1e-10
        print("F10/N01 PASS: one PDF, seven signed locators, seven duplicates, 5/5/5/5 points, drift blocked.")


def verify_release(fixture):
    verify_claim_locations(fixture)
    with TemporaryDirectory() as directory:
        root = Path(directory)
        source, ledger, output = root / "source.json", root / "review.json", root / "out"
        proof = root / "evidence.txt"
        proof.write_bytes(b"TEST ONLY - no real rights")
        # Deliberately share document URLs. Neither grade may inherit the other's
        # identity context, certificate or optional external AI grant.
        records = [fixture(name)["materials"][0] for name in ("TEST-ONLY-A", "TEST-ONLY-B")]
        for record in records:
            record["certifications"][0]["scope"] = record["commercialGrade"]
        # An approved numeric 1 must not compare equal to JSON true.
        records[0]["properties"][0]["measurements"][0]["value"] = 1
        records[0]["properties"][3]["measurements"][0].update(value=1, unit="°C")
        source.write_text(json.dumps({"materials": records}), encoding="utf-8")
        pending = release.review_template(*release.load_input(source))
        confirmed = deepcopy(pending)
        today = date.today().isoformat()
        confirmed.update(approved=True, owner="TEST ONLY OWNER", decisionDate=today)
        ids = list(confirmed["items"])
        for i, item in enumerate(confirmed["items"].values()):
            item.update(region="test", colorScope="test", reviewer="TEST ONLY REVIEWER", reviewDate=today)
            item["rights"].update({k: "granted" for k in release.REQUIRED}, scope="TEST ONLY")
            if i == 0:
                item["rights"]["externalAi"] = "granted"
            for entry in [item["rights"], *item["claims"]]:
                entry.update(document=proof.name, sha256=release.sha(proof.read_bytes()))
            for entry in item["claims"]:
                entry.update(approved=True, page="1", version="test revision")

        def write(value):
            ledger.write_text(json.dumps(value), encoding="utf-8")

        def attempt():
            return release.build(output, source, ledger)

        def denied(value):
            write(value)
            # Approval must fail before the ordinary importer's placeholder check.
            with patch("catalog_release.execute_import", side_effect=AssertionError("Reached intake")):
                rejected(attempt)
            assert not output.exists()

        denied(pending)
        for mutation in (
            lambda d: d.update(format=True),
            lambda d: d.update(format=1.0),
            lambda d: d["items"][ids[0]]["claims"][1]["claim"].update(value=True),
            lambda d: d["items"][ids[0]]["claims"][4]["claim"]["_original"].update(originalValue=True),
            lambda d: d["items"].pop(ids[1]),
            lambda d: d.update(inputSha256="0" * 64),
            lambda d: d["items"][ids[0]]["claims"][0].update(approved=False),
            lambda d: d["items"][ids[0]]["claims"][1]["claim"].update(testCondition="wet"),
            lambda d: d["items"][ids[1]]["claims"][-1].update(approved=False),
            lambda d: d["items"][ids[1]]["claims"].pop(),
            lambda d: d["items"][ids[1]]["rights"].update(externalAi=True),
            lambda d: d["items"][ids[0]]["claims"][0].update(sha256="0" * 64),
            lambda d: d["items"][ids[1]].update(reviewer=""),
        ):
            value = deepcopy(confirmed)
            mutation(value)
            denied(value)
        for key in release.REQUIRED:
            value = deepcopy(confirmed)
            value["items"][ids[1]]["rights"][key] = "denied"
            denied(value)
        write(confirmed)
        rejected(attempt)  # Production does not accept test records even with a ledger.
        assert not output.exists()

        def test_intake(db, pinned, **kwargs):
            return execute_import(db, pinned, allow_test_fixtures=True, **kwargs)

        with patch("catalog_release.execute_import", test_intake):
            totals = attempt()
            assert totals["verifiedCommercialGrades"] == 2 and totals["verifiedPropertyDataPoints"] == 8
            rejected(attempt)  # Existing output must never be overwritten.
        database = output / "matfinder.db"
        with closing(sqlite3.connect(database)) as db:
            batch, raw = db.execute("SELECT import_batch_id, report_json FROM import_batches").fetchone()
            receipt = json.loads(raw)
            assert receipt["approvedIds"] == ids and receipt["externalAiIds"] == [ids[0]]
            assert receipt["reviewSha256"] == release.sha(ledger.read_bytes())
            assert db.execute("SELECT COUNT(*) FROM materials WHERE catalog_visibility='public'").fetchone()[0] == 2
        # Read the real writer's receipt, independently of mocked browser grants.
        grants = subprocess.check_output(["node", "-e", """
            const { MaterialRepository } = require("./catalog-policy").loadCanonicalPolicy().repository;
            const repo = new MaterialRepository(process.argv[1]);
            try {
              const grants = repo.listMaterials().items.map(m => [m.id, m.externalAiAllowed]);
              console.log(JSON.stringify(Object.fromEntries(grants)));
            } finally { repo.close(); }
        """, str(database)], cwd=release.ROOT, text=True)
        assert json.loads(grants) == {ids[0]: True, ids[1]: False}
        data = database.read_bytes()
        assert str(root).encode() not in data and b"TEST ONLY OWNER" not in data
        rejected(lambda: execute_import(database, source, allow_test_fixtures=True))
        rejected(lambda: rollback_import(database, batch))
        assert database.read_bytes() == data
        empty = release.build(root / "empty")
        assert empty["verifiedCommercialGrades"] == empty["verifiedPropertyDataPoints"] == 0
        print("Offline release PASS: pending, proof/rights mismatch, shared source 2/8, per-grade AI, immutable/empty.")
