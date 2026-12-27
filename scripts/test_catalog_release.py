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


def verify_release(fixture):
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
