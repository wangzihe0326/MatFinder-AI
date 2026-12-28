import hashlib
import json
import shutil
import sqlite3
import subprocess
import tempfile
from contextlib import closing
from itertools import permutations
from pathlib import Path
from unittest.mock import patch

from real_material_importer import (
    ImportValidationError,
    execute_import,
    normalize_record,
    rollback_import,
    validate_record,
)
from migrate import prepare_database


ROOT = Path(__file__).resolve().parents[1]
PRODUCTION_DATABASE = ROOT / "matfinder.db"
COUNTED_TABLES = (
    "materials",
    "material_evidence",
    "material_property_evidence",
    "material_certifications",
    "evidence_sources",
    "real_material_identities",
    "import_batches",
    "import_entity_links",
)


def fixture(grade="TEST-ONLY-GRADE", include_second_condition=False):
    identity_source = {
        "sourceType": "official_datasheet",
        "sourceTitle": "TEST ONLY - NOT A REAL DATASHEET",
        "sourceUrl": "https://example.invalid/test-only-identity",
        "sourceDate": "2026-07-29",
        "verificationStatus": "verified",
        "confidenceLevel": "high",
        "lastVerifiedAt": "2026-07-29",
    }

    def measurement(
        property_key,
        value,
        unit,
        standard,
        condition,
        source_suffix,
    ):
        return {
            "propertyKey": property_key,
            "measurements": [
                {
                    "value": value,
                    "unit": unit,
                    "testStandard": standard,
                    "testCondition": condition,
                    "valueType": "typical",
                    "sourceType": "official_datasheet",
                    "sourceTitle": "TEST ONLY - NOT A REAL DATASHEET",
                    "sourceUrl": (
                        f"https://example.invalid/test-only-{source_suffix}"
                    ),
                    "sourceDate": "2026-07-29",
                    "verificationStatus": "verified",
                    "confidenceLevel": "high",
                    "lastVerifiedAt": "2026-07-29",
                }
            ],
        }

    properties = [
        measurement(
            "density", 1.2, "g/cm3", "ASTM D792", "23 degC; dry", "density"
        ),
        measurement(
            "tensile_strength",
            65,
            "MPa",
            "ASTM D638",
            "23 degC; dry",
            "tensile",
        ),
        measurement(
            "hdt", 130, "degC", "ASTM D648", "1.8 MPa", "hdt"
        ),
        measurement(
            "continuous_use_temperature",
            110,
            "degC",
            "IEC 60216",
            "20,000 h criterion",
            "continuous",
        ),
    ]
    if include_second_condition:
        properties[0]["measurements"].append(
            {
                **properties[0]["measurements"][0],
                "value": 1.18,
                "testCondition": "23 degC; conditioned",
                "sourceUrl": (
                    "https://example.invalid/test-only-density-conditioned"
                ),
            }
        )
    return {
        "templateVersion": "TEST-ONLY",
        "materials": [
            {
                "manufacturer": "TEST ONLY - NOT A REAL MANUFACTURER",
                "brand": None,
                "commercialGrade": grade,
                "materialFamily": "PC",
                "officialTdsLinks": [identity_source["sourceUrl"]],
                "identitySources": [identity_source],
                "properties": properties,
                "certifications": [
                    {
                        "certificationName": "RoHS",
                        "certificationStatus": "compliant",
                        "scope": f"Grade: {grade}",
                        "sourceType": "manufacturer",
                        "sourceTitle": (
                            "TEST ONLY - NOT A REAL CERTIFICATION RECORD"
                        ),
                        "sourceUrl": (
                            "https://example.invalid/test-only-rohs"
                        ),
                        "sourceDate": "2026-07-29",
                        "verificationStatus": "verified",
                        "confidenceLevel": "high",
                        "lastVerifiedAt": "2026-07-29",
                    }
                ],
            }
        ],
    }


def write_fixture(path, payload):
    path.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def counts(database):
    connection = sqlite3.connect(database)
    try:
        return {
            table: connection.execute(
                f"SELECT COUNT(*) FROM {table}"
            ).fetchone()[0]
            for table in COUNTED_TABLES
        }
    finally:
        connection.close()


def unit_fixture():
    payload = fixture("TEST-ONLY-UNITS")
    properties = payload["materials"][0]["properties"]
    for group, value, unit in zip(
        properties, (1200, 0.065, 403.15, 230), ("kg/m3", "GPa", "K", "°F")
    ):
        group["measurements"][0].update(value=value, unit=unit)
    for index, (key, value, unit) in enumerate([
        ("tensile_strength", 6000, "psi"),
        ("flexural_strength", 80, "兆帕"),
        ("melting_temperature", 250, "℃"),
        ("glass_transition_temperature", 130, "°C"),
        ("waterproof_sealing", "sealed", "1"),
        ("electrical_insulation", "insulating", "1"),
        ("electrical_conductivity", "not conductive", "1"),
    ]):
        properties.append({
            "propertyKey": key,
            "measurements": [{
                **properties[1]["measurements"][0],
                "sourceUrl": f"https://example.invalid/unit-fixture-{index}",
                "value": value, "unit": unit,
            }],
        })
    return payload


for key, value, unit, code in [
    ("yield_strength", 50, "K", "unit_dimension_mismatch"),
    ("yield_strength", 50, "%", "unit_dimension_mismatch"),
    ("yield_strength", 50, None, "unit_invalid"),
    ("yield_strength", 50, "MPa/m", "unit_invalid"),
    ("yield_strength", None, "MPa", "property_value_missing"),
    ("yield_strength", True, "MPa", "property_value_invalid"),
    ("yield_strength", "50 MPa", "MPa", "property_value_invalid"),
    ("yield_strength", "NaN", "MPa", "property_value_invalid"),
    ("yield_strength", "Infinity", "psi", "property_value_invalid"),
    ("yield_strength", 1e308, "GPa", "property_value_invalid"),
    ("yield_strength", 0, "MPa", "property_value_invalid"),
    ("yield_strength", -1, "兆帕", "property_value_invalid"),
    ("yieldStrength", 50, "MPa", "property_key_invalid"),
    ("yield_stress", 50, "MPa", "property_key_invalid"),
    ("tensile_strength", 65, "K", "unit_dimension_mismatch"),
    ("tensile_strength", 65, "°F", "unit_dimension_mismatch"),
    ("hdt", 125, "MPa", "unit_dimension_mismatch"),
    ("density", 1.2, "psi", "unit_dimension_mismatch"),
    ("dielectric_constant", 3, "kV/mm", "unit_dimension_mismatch"),
    ("electrical_insulation", "insulating", "MPa", "unit_dimension_mismatch"),
    ("electrical_conductivity", "conductive", "ohm.cm", "unit_dimension_mismatch"),
    ("waterproof_sealing", "sealed", "%", "unit_dimension_mismatch"),
    ("electrical_insulation", 12, "1", "property_value_invalid"),
    ("electrical_conductivity", "12", "1", "property_value_invalid"),
    ("glass_transition_temperature", -5, "K", "property_value_invalid"),
    ("hdt", "unknown", "℃", "property_value_invalid"),
    ("hdt", "NaN", "°F", "property_value_invalid"),
    ("hdt", True, "degC", "property_value_invalid"),
    ("hdt", 1000, "°F", "family_range_violation"),
    ("tensile_strength", 0.5, "GPa", "family_range_violation"),
    ("density", 4, "kg/m3", "family_range_violation"),
    ("tensile_strength", 65, None, "unit_invalid"),
]:
    raw = fixture()["materials"][0]
    group = raw["properties"][0]
    group["propertyKey"] = key
    group["measurements"][0].update(value=value, unit=unit)
    errors, _ = validate_record(normalize_record(raw, 0), allow_test_fixtures=True)
    assert code in {e["code"] for e in errors}, (key, unit, errors)


def yield_record(grade, value, unit, *, include_tensile=True):
    record = fixture("TEST-ONLY-YIELD-" + grade)["materials"][0]
    groups = record["properties"]
    # Same document, standard and conditions. Only the property identifies
    # which stress was measured, even if the reported values are identical.
    tensile = groups[1]["measurements"][0]
    if not include_tensile:
        groups.pop(1)
    groups.append({
        "propertyKey": "yield_strength",
        "measurements": [{**tensile, "value": value, "unit": unit}],
    })
    return record


for changes, code in [
    ({"testStandard": "ISO 527-1,-3"}, "test_standard_invalid"),
    ({"testCondition": ""}, "property_high_overclaim"),
    ({"testStandard": ""}, "property_high_overclaim"),
    ({"valueType": "estimated"}, "estimated_value_forbidden"),
    ({"sourceType": "generated"}, "source_type_not_importable"),
    ({"sourceUrl": ""}, "source_url_invalid"),
]:
    record = yield_record("INVALID", 40, "MPa")
    record["properties"][-1]["measurements"][0].update(changes)
    errors, _ = validate_record(normalize_record(record, 0), allow_test_fixtures=True)
    assert code in {e["code"] for e in errors}, (changes, errors)


with tempfile.TemporaryDirectory() as directory:
    temp = Path(directory)
    database = temp / "import-test.db"
    shutil.copy2(PRODUCTION_DATABASE, database)
    prepare_database(database)
    input_file = temp / "pilot-test-only.json"
    write_fixture(input_file, fixture())

    legacy_id = "TEST-ONLY-LEGACY-GENERATED-COLLISION"
    connection = sqlite3.connect(database)
    try:
        connection.row_factory = sqlite3.Row
        source_row = connection.execute(
            "SELECT * FROM materials LIMIT 1"
        ).fetchone()
        legacy_row = dict(source_row)
        legacy_row.update(
            {
                "material_id": legacy_id,
                "name": "TEST ONLY LEGACY COLLISION",
                "name_en": "TEST ONLY LEGACY COLLISION",
                "name_zh": "TEST ONLY LEGACY COLLISION",
                "manufacturer": "TEST ONLY - NOT A REAL MANUFACTURER",
                "grade_name": "TEST-ONLY-GRADE",
                "trade_name": "TEST-ONLY-GRADE",
                "material_family": "PC",
                "family": "PC",
                "record_type": "legacy",
                "record_origin": "generated",
                "scope_status": "in_scope",
                "catalog_visibility": "admin_only",
            }
        )
        columns = list(legacy_row)
        connection.execute(
            f"INSERT INTO materials ({', '.join(columns)}) "
            f"VALUES ({', '.join('?' for _ in columns)})",
            [legacy_row[column] for column in columns],
        )
        connection.commit()
    finally:
        connection.close()

    before_hash = hashlib.sha256(database.read_bytes()).hexdigest()
    before_counts = counts(database)
    dry_run = execute_import(
        database,
        input_file,
        dry_run=True,
        operator="automated-test",
        import_source="test fixture",
        allow_test_fixtures=True,
    )
    after_hash = hashlib.sha256(database.read_bytes()).hexdigest()
    assert dry_run["status"] == "ready"
    assert dry_run["counts"] == {
        "add": 1,
        "update": 0,
        "skip": 0,
        "reject": 0,
    }
    assert before_hash == after_hash, "Dry-run must not modify the database."
    assert before_counts == counts(database)

    first = execute_import(
        database,
        input_file,
        operator="automated-test",
        import_source="test fixture",
        allow_test_fixtures=True,
    )
    assert first["status"] == "committed"
    after_first = counts(database)
    assert after_first["materials"] == before_counts["materials"] + 1
    connection = sqlite3.connect(database)
    try:
        exact_rows = connection.execute(
            """
            SELECT material_id, record_type, record_origin
              FROM materials
             WHERE manufacturer = ?
               AND grade_name = ?
               AND material_family = ?
             ORDER BY material_id
            """,
            (
                "TEST ONLY - NOT A REAL MANUFACTURER",
                "TEST-ONLY-GRADE",
                "PC",
            ),
        ).fetchall()
    finally:
        connection.close()
    assert len(exact_rows) == 2
    assert {row[0] for row in exact_rows} != {legacy_id}
    assert any(
        row[1:] == ("commercial_grade", "imported")
        for row in exact_rows
    ), "A real import must create a distinct commercial-grade identity."
    assert (
        after_first["material_property_evidence"]
        == before_counts["material_property_evidence"] + 4
    )
    assert (
        after_first["material_certifications"]
        == before_counts["material_certifications"] + 1
    )
    reader_check = temp / "read-imported-evidence.js"
    reader_check.write_text(
        """
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { readMaterials } = require(process.argv[2]);
const { annotateMaterialQuality } = require(process.argv[4]);
const materials = readMaterials(process.argv[3]);
const item = materials.find((material) =>
  material.evidence?.identity?.commercialGrade === "TEST-ONLY-GRADE"
);
assert.ok(item, "Imported exact identity must be readable by the application.");
assert.equal(item.evidence.identity.sources[0].sourceUrl,
  "https://example.invalid/test-only-identity");
assert.equal(item.evidence.properties.density[0].testStandard, "ASTM D792");
assert.equal(item.evidence.properties.tensile_strength[0].testCondition,
  "23 degC; dry");
assert.equal(item.evidence.certifications[0].certificationName, "RoHS");
assert.equal(item.evidence.certifications[0].source.sourceUrl,
  "https://example.invalid/test-only-rohs");
const reviewed = annotateMaterialQuality(item);
assert.equal(reviewed.data_quality.level, "high");
const browserContext = { window: {} };
vm.createContext(browserContext);
vm.runInContext(fs.readFileSync(process.argv[5], "utf8"), browserContext);
(async () => {
  const { createRecommendationService } = browserContext.window.MatFinderAI;
  assert.equal(reviewed.catalog_visibility, "review");
  const held = await createRecommendationService({ materials: [reviewed] }).recommend("RoHS");
  assert.equal(held.groups.verifiedMatches.length, 0);
  const noBinding = structuredClone(reviewed);
  noBinding.catalog_visibility = "public";
  noBinding.evidence.certifications[0].scope = "TEST ONLY - NOT A REAL CERTIFICATION SCOPE";
  const pending = await createRecommendationService({ materials: [noBinding] }).recommend("RoHS");
  assert.equal(pending.groups.potentialMatches.length, 1);
  assert.equal(pending.groups.verifiedMatches.length, 0);
  const service = createRecommendationService({
    materials: [{ ...reviewed, catalog_visibility: "public" }]
  });
  const result = await service.recommend(
    "tensile strength at least 50 MPa; test condition: 23 degC; " +
    "ASTM D638; RoHS required"
  );
  assert.equal(result.groups.verifiedMatches.length, 1);
  assert.ok(result.groups.verifiedMatches[0].requirementResults.every(
    (requirement) => requirement.status === "satisfied"
  ));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
""".strip()
        + "\n",
        encoding="utf-8",
    )
    reader_result = subprocess.run(
        [
            "node",
            str(reader_check),
            str(ROOT / "scripts" / "read-materials-sqlite.js"),
            str(database),
            str(ROOT / "material-quality.js"),
            str(ROOT / "public" / "recommendation-engine.js"),
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert reader_result.returncode == 0, (
        "Application evidence reader failed after import:\n"
        f"{reader_result.stdout}\n{reader_result.stderr}"
    )

    repeated = execute_import(
        database,
        input_file,
        operator="automated-test",
        import_source="test fixture",
        allow_test_fixtures=True,
    )
    assert repeated["status"] == "already_imported"
    assert repeated["importBatchId"] == first["importBatchId"]
    assert counts(database) == after_first

    second_file = temp / "pilot-test-only-v2.json"
    write_fixture(
        second_file, fixture(include_second_condition=True)
    )
    second = execute_import(
        database,
        second_file,
        operator="automated-test",
        import_source="test fixture update",
        allow_test_fixtures=True,
    )
    assert second["status"] == "committed"
    assert second["counts"]["update"] == 1
    after_second = counts(database)
    assert (
        after_second["material_property_evidence"]
        == after_first["material_property_evidence"] + 1
    )

    conflict_payload = fixture(include_second_condition=True)
    original_tensile = conflict_payload["materials"][0]["properties"][1][
        "measurements"
    ][0]
    conflict_payload["materials"][0]["properties"][1]["measurements"].append(
        {
            **original_tensile,
            "value": 110,
            "sourceUrl": (
                "https://example.invalid/test-only-tensile-conflict"
            ),
        }
    )
    conflict_file = temp / "pilot-test-only-conflict.json"
    write_fixture(conflict_file, conflict_payload)
    conflict_batch = execute_import(
        database,
        conflict_file,
        operator="automated-test",
        import_source="test fixture conflict",
        allow_test_fixtures=True,
    )
    assert conflict_batch["status"] == "committed"
    connection = sqlite3.connect(database)
    try:
        conflicting_claims = connection.execute(
            """
            SELECT COUNT(*)
              FROM material_property_evidence
             WHERE property_key = 'tensile_strength'
               AND conflict_status = 'conflicting'
               AND import_batch_id IN (?, ?)
            """,
            (first["importBatchId"], conflict_batch["importBatchId"]),
        ).fetchone()[0]
    finally:
        connection.close()
    assert (
        conflicting_claims == 2
    ), "Clearly different values under the same context must both be flagged."
    after_conflict = counts(database)

    first_rollback = rollback_import(
        database, first["importBatchId"], "automated-test"
    )
    assert first_rollback["status"] == "rolled_back"
    after_first_rollback = counts(database)
    assert after_first_rollback["materials"] == after_conflict["materials"]
    assert (
        after_first_rollback["material_property_evidence"]
        == after_conflict["material_property_evidence"]
    ), "Evidence referenced by the second batch must survive first-batch rollback."

    second_rollback = rollback_import(
        database, second["importBatchId"], "automated-test"
    )
    assert second_rollback["status"] == "rolled_back"
    after_second_rollback = counts(database)
    assert (
        after_second_rollback["material_property_evidence"]
        == after_conflict["material_property_evidence"]
    ), "Evidence referenced by the conflict batch must survive second-batch rollback."

    conflict_rollback = rollback_import(
        database, conflict_batch["importBatchId"], "automated-test"
    )
    assert conflict_rollback["status"] == "rolled_back"
    after_second_rollback = counts(database)
    assert after_second_rollback["materials"] == before_counts["materials"]
    assert (
        after_second_rollback["material_property_evidence"]
        == before_counts["material_property_evidence"]
    )
    assert (
        after_second_rollback["material_certifications"]
        == before_counts["material_certifications"]
    )

    rollback_file = temp / "pilot-rollback-test-only.json"
    write_fixture(rollback_file, fixture("TEST-ONLY-ROLLBACK-GRADE"))
    before_failure = counts(database)
    try:
        execute_import(
            database,
            rollback_file,
            operator="automated-test",
            import_source="rollback test fixture",
            fail_after_entities=2,
            allow_test_fixtures=True,
        )
        raise AssertionError("Injected failure should abort the import.")
    except RuntimeError as error:
        assert "Injected importer rollback test failure" in str(error)
    assert (
        counts(database) == before_failure
    ), "A severe in-transaction failure must roll back every database change."

    # Preserve native units and archive conversions with their evidence and
    # source identifiers. Neither dry runs nor bad dimensions may alter SQLite.
    units_file = temp / "unit-fixtures.json"
    payload = unit_fixture()
    payload["materials"][0]["properties"][2]["measurements"][0]["unit"] = "MPa"
    write_fixture(units_file, payload)
    before_units = hashlib.sha256(database.read_bytes()).hexdigest()
    try:
        execute_import(database, units_file, allow_test_fixtures=True)
        raise AssertionError("A wrong dimension must stop the batch.")
    except ImportValidationError as error:
        assert any(e["code"] == "unit_dimension_mismatch" for e in error.report["errors"])
    write_fixture(units_file, unit_fixture())
    plan = execute_import(database, units_file, dry_run=True, allow_test_fixtures=True)
    assert plan["status"] == "ready", plan["errors"]
    assert hashlib.sha256(database.read_bytes()).hexdigest() == before_units
    result = execute_import(database, units_file, allow_test_fixtures=True)
    assert execute_import(database, units_file, allow_test_fixtures=True)["status"] == "already_imported"
    batch = result["importBatchId"]
    connection = sqlite3.connect(database)
    try:
        stored = json.loads(connection.execute(
            "SELECT report_json FROM import_batches WHERE import_batch_id = ?", (batch,)
        ).fetchone()[0])
        rows = connection.execute(
            """SELECT p.property_key, p.value_numeric, p.value_text, p.unit,
                      p.evidence_fingerprint, s.source_fingerprint
                 FROM material_property_evidence p JOIN evidence_sources s ON p.source_id = s.source_id
                WHERE p.import_batch_id = ?""", (batch,)
        ).fetchall()
    finally:
        connection.close()
    conversions = stored["unitConversions"]
    assert conversions == plan["unitConversions"] == result["unitConversions"]
    assert {(c["originalValue"], c["originalUnit"]) for c in conversions} == {
        (230, "°F"), (6000, "psi"), (80, "兆帕"), (250, "℃"), (130, "°C")
    }
    assert len(rows) == 11
    for c in conversions:
        assert (c["propertyKey"], c["value"], None, c["unit"],
                c["evidenceFingerprint"], c["sourceFingerprint"]) in rows
    actual = {(key, unit): num if num is not None else text for key, num, text, unit, *_ in rows}
    assert actual[("density", "kg/m3")] == 1200
    assert actual[("tensile_strength", "GPa")] == 0.065
    assert actual[("hdt", "K")] == 403.15
    assert abs(actual[("tensile_strength", "MPa")] - 41.36854376) < 1e-7
    assert actual[("continuous_use_temperature", "degC")] == 110
    assert actual[("flexural_strength", "MPa")] == 80
    assert actual[("melting_temperature", "degC")] == 250
    assert actual[("glass_transition_temperature", "degC")] == 130
    assert actual[("waterproof_sealing", "1")] == "sealed"
    assert actual[("electrical_insulation", "1")] == "insulating"
    assert actual[("electrical_conductivity", "1")] == "not conductive"
    assert rollback_import(database, batch)["unitConversions"] == conversions
    assert counts(database)["material_property_evidence"] == before_failure["material_property_evidence"]

print(
    "Real-material import-to-reader-to-recommendation, dry-run, idempotency, "
    "conflict, shared rollback, transaction, dimension and source-unit audit tests passed."
)

with tempfile.TemporaryDirectory() as directory:
    database = Path(directory) / "yield-test-only.db"
    database.touch()
    prepare_database(database)
    source = Path(directory) / "yield-test-only.json"
    records = [
        yield_record("BOTH", 40, "MPa"),
        yield_record("ONLY", 0.04, "GPa", include_tensile=False),
        yield_record("PSI", 6000, "psi"),
        yield_record("EQUAL", 65, "兆帕"),
    ]
    duplicate = records[0]["properties"][-1]["measurements"]
    duplicate[0]["testStandard"] = "ISO 527-1,-2"
    duplicate.append({**duplicate[0], "testStandard": "ISO 527-1/-2"})
    before = database.read_bytes()
    write_fixture(source, {"materials": records + [yield_record("BAD", 50, "K")]})
    try:
        execute_import(database, source, allow_test_fixtures=True)
        raise AssertionError("One invalid yield unit must reject the entire batch.")
    except ImportValidationError as error:
        assert [e["code"] for e in error.report["errors"]] == ["unit_dimension_mismatch"]
    write_fixture(source, {"materials": records})
    assert execute_import(database, source, dry_run=True)["status"] == "rejected"
    plan = execute_import(database, source, dry_run=True, allow_test_fixtures=True)
    assert plan["status"] == "ready", plan["errors"]
    assert database.read_bytes() == before
    result = execute_import(database, source, allow_test_fixtures=True)
    assert result["status"] == "committed"
    assert execute_import(database, source, allow_test_fixtures=True)["status"] == "already_imported"
    expected_properties = sum(len(record["properties"]) for record in records)
    assert plan["entityCounts"]["propertyEvidence"] == expected_properties
    assert counts(database)["material_property_evidence"] == expected_properties
    standards = result["standardNormalizations"]
    assert standards == plan["standardNormalizations"] and len(standards) == 1
    assert standards[0]["originalStandard"] == "ISO 527-1,-2"
    assert standards[0]["testStandard"] == "ISO 527-1/-2"
    conversions = result["unitConversions"]
    assert conversions == plan["unitConversions"]
    assert [(c["propertyKey"], c["originalUnit"], c["unit"]) for c in conversions] == [
        ("yield_strength", "psi", "MPa"), ("yield_strength", "兆帕", "MPa"),
    ]
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("SELECT DISTINCT catalog_visibility, tensile_strength FROM materials").fetchall() == [
            ("review", None)
        ]
        rows = db.execute("""
            SELECT p.value_numeric, p.unit, p.evidence_fingerprint, s.source_fingerprint
              FROM material_property_evidence p JOIN evidence_sources s ON p.source_id = s.source_id
             WHERE p.property_key = 'yield_strength' AND p.value_text IS NULL
                 AND p.test_standard IN ('ASTM D638', 'ISO 527-1/-2') AND p.test_condition = '23 degC; dry'
               AND p.conflict_status = 'none'
        """).fetchall()
        assert len(rows) == 4
        assert db.execute("""
            SELECT test_standard FROM material_property_evidence WHERE evidence_fingerprint = ?
        """, (standards[0]["evidenceFingerprint"],)).fetchall() == [("ISO 527-1/-2",)]
        for c in conversions:
            assert (c["value"], c["unit"], c["evidenceFingerprint"], c["sourceFingerprint"]) in rows
    subprocess.run(["node", "-e", r"""
const assert = require("node:assert/strict");
const { readMaterials } = require("./scripts/read-materials-sqlite.js");
const { annotateMaterialQuality } = require("./material-quality.js");
const context = { window: {} };
require("node:vm").runInNewContext(require("node:fs").readFileSync("public/recommendation-engine.js", "utf8"), context);
const engine = context.window.MatFinderAI;
const materials = readMaterials(process.argv[1]).map(item => annotateMaterialQuality(item));
const grade = name => materials.find(item => item.grade_name === "TEST-ONLY-YIELD-" + name);
const check = (item, query) => engine.evaluateEvidenceRecommendation(
  { ...item, catalog_visibility: "public" }, engine.parseRequirement(query)
).bucket;
const both = grade("BOTH"), only = grade("ONLY");
assert.equal(both.evidence.properties.yield_strength.length, 1);
assert.equal(both.evidence.properties.yield_strength[0].value, 40);
assert.equal(both.evidence.properties.tensile_strength[0].value, 65);
assert.equal(check(both, "yield strength >= 50 MPa"), "rejected");
assert.equal(check(both, "tensile strength >= 50 MPa"), "verified");
assert.equal(only.evidence.properties.yield_strength[0].unit, "GPa");
assert.equal(only.evidence.properties.yield_strength[0].value, 0.04);
assert.equal(check(only, "屈服强度至少 35 MPa"), "verified");
assert.equal(check(only, "tensile strength >= 35 MPa"), "potential");
assert.ok(Math.abs(grade("PSI").evidence.properties.yield_strength[0].value - 41.36854376) < 1e-7);
for (const key of ["yield_strength", "tensile_strength"]) {
  assert.equal(grade("EQUAL").evidence.properties[key][0].value, 65);
}
""", str(database)], cwd=ROOT, check=True)

    for record, value in zip(records[:2], (100, 0.1)):
        claims = record["properties"][-1]["measurements"]
        claims.append({**claims[0], "value": value, "sourceUrl": "https://example.invalid/test-only-other"})
    write_fixture(source, {"materials": records[:2]})
    before_conflict = counts(database)
    try:
        execute_import(database, source, allow_test_fixtures=True, fail_after_entities=1)
        raise AssertionError("Injected failure must abort the yield update.")
    except RuntimeError as error:
        assert "Injected importer rollback test failure" in str(error)
    assert counts(database) == before_conflict
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("SELECT DISTINCT conflict_status FROM material_property_evidence").fetchall() == [("none",)]
    conflict = execute_import(database, source, allow_test_fixtures=True)
    assert conflict["counts"]["update"] == 2
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("""
            SELECT property_key, unit, COUNT(*), COUNT(DISTINCT conflict_group_id)
              FROM material_property_evidence WHERE conflict_status = 'conflicting'
             GROUP BY property_key, unit ORDER BY unit
        """).fetchall() == [("yield_strength", "GPa", 2, 1), ("yield_strength", "MPa", 2, 1)]
        assert db.execute("""
            SELECT value_numeric FROM material_property_evidence WHERE property_key='tensile_strength'
        """).fetchall() == [(65,)] * 3
    # A partial rollback must restore both the MPa and GPa readings.
    assert rollback_import(database, conflict["importBatchId"])["status"] == "rolled_back"
    assert counts(database)["material_property_evidence"] == expected_properties
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("SELECT DISTINCT conflict_status FROM material_property_evidence").fetchall() == [("none",)]
    receipt = rollback_import(database, result["importBatchId"])
    assert receipt["unitConversions"] == conversions
    assert receipt["standardNormalizations"] == standards
    assert all(n == 0 for name, n in counts(database).items() if name != "import_batches")
    print("Independent yield evidence, MPa/GPa, conversions, recommendation, conflict and rollback PASS")


def rollback_snapshot(database):
    with closing(sqlite3.connect(database)) as db:
        return {table: db.execute(f"SELECT * FROM {table} ORDER BY rowid").fetchall()
                for table in COUNTED_TABLES}


def check_source_ownership(database):
    with closing(sqlite3.connect(database)) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        expected = set()
        for kind, table in (("identity_evidence", "material_evidence"),
                            ("property_evidence", "material_property_evidence"),
                            ("certification", "material_certifications")):
            expected.update(db.execute(f"""
                SELECT l.import_batch_id, e.source_id FROM import_entity_links l
                JOIN {table} e ON e.id=l.entity_id WHERE l.entity_type=?
            """, (kind,)))
        actual = db.execute("""
            SELECT import_batch_id, CAST(entity_id AS INTEGER), created_by_batch
            FROM import_entity_links WHERE entity_type='source'
        """).fetchall()
        assert {(batch, sid) for batch, sid, _ in actual} == expected
        registered = set(db.execute("""
            SELECT created_by_batch_id, source_id FROM evidence_sources WHERE created_by_batch_id IS NOT NULL
        """))
        assert {(batch, sid) for batch, sid, created in actual if created} == registered
        assert not db.execute("""
            SELECT 1 FROM import_entity_links l LEFT JOIN import_batches b USING(import_batch_id)
            WHERE b.status IS NOT 'committed'
        """).fetchall()


def check_rollback_atomicity(database, batch):
    # Fail at the final batch-status update, after evidence and links have
    # changed. A partially applied rollback must never reach other readers.
    before = rollback_snapshot(database)
    connect = sqlite3.connect
    denied = []

    def authorize(action, table, column, *args):
        if action == sqlite3.SQLITE_UPDATE and table == "import_batches" and column == "status":
            denied.append(table)
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    def guarded_connect(*args, **kwargs):
        db = connect(*args, **kwargs)
        db.set_authorizer(authorize)
        return db

    with patch.object(sqlite3, "connect", guarded_connect):
        try:
            rollback_import(database, batch)
            raise AssertionError("A failed status update must abort the rollback.")
        except sqlite3.DatabaseError:
            assert denied
    assert rollback_snapshot(database) == before


for order in ("AB", "BA"):
    with tempfile.TemporaryDirectory() as directory:
        database = Path(directory) / "reuse.db"
        database.touch()
        prepare_database(database)
        source = Path(directory) / "reuse.json"
        # A different grade uses the same document URLs. A separately maintained
        # source with no owner or references must also survive all rollbacks.
        write_fixture(source, fixture("TEST-ONLY-UNAFFECTED"))
        execute_import(database, source, allow_test_fixtures=True)
        with closing(sqlite3.connect(database)) as db:
            db.execute("""
                INSERT INTO evidence_sources(source_fingerprint, source_type, created_at)
                VALUES ('TEST-ONLY-unowned', 'unknown', '2026-07-29')
            """)
            db.commit()
        baseline = rollback_snapshot(database)
        payload = fixture("TEST-ONLY-REUSE")
        tensile = payload["materials"][0]["properties"][1]["measurements"]
        batches = {}
        for name in "AB":
            if name == "B":
                tensile.append({**tensile[0], "value": 110, "sourceUrl": "https://example.invalid/other"})
            write_fixture(source, payload)
            batches[name] = execute_import(database, source, allow_test_fixtures=True)["importBatchId"]
        check_source_ownership(database)
        first, last = (batches[name] for name in order)
        check_rollback_atomicity(database, first)
        assert rollback_import(database, first)["status"] == "rolled_back"
        check_source_ownership(database)
        with closing(sqlite3.connect(database)) as db:
            actual = db.execute("""
                SELECT value_numeric, conflict_status FROM material_property_evidence
                WHERE import_batch_id=? AND property_key='tensile_strength' ORDER BY value_numeric
            """, (last,)).fetchall()
            expected = [(65, "conflicting"), (110, "conflicting")] if order == "AB" else [(65, "none")]
            assert actual == expected, (order, actual)
            assert db.execute("SELECT COUNT(*) FROM evidence_sources WHERE created_by_batch_id=?",
                              (last,)).fetchone()[0] == (7 if order == "AB" else 6)
        state = rollback_snapshot(database)
        try:
            rollback_import(database, first)
            raise AssertionError("The same batch must not be rolled back twice.")
        except ValueError as error:
            assert "Committed import batch not found" in str(error)
        assert rollback_snapshot(database) == state
        assert rollback_import(database, last)["status"] == "rolled_back"
        after = rollback_snapshot(database)
        for table in COUNTED_TABLES:
            if table != "import_batches":
                assert after[table] == baseline[table], (order, table)
        assert after["import_batches"][0] == baseline["import_batches"][0]


def test_conflict_units():
    # N04: compare persisted flags and a fresh, flag-free JS calculation on
    # the same evidence. Exercise both insertion orders and both withdrawals.
    def reading(value, unit="MPa", kind="typical", **extra):
        return {"value": value, "unit": unit, "valueType": kind, **extra}

    pairs = [
        (key, reading(65 * a, unit_a), reading(other * b, unit_b), True)
        for key in ("tensile_strength", "yield_strength", "flexural_strength")
        for a, unit_a, b, unit_b, other in [
            (1, "MPa", 1, "MPa", 110), (0.001, "GPa", 0.001, "GPa", 110),
            (1, "MPa", 0.001, "GPa", 110), (1, "MPa", 1, "MPa", 90),
        ]
    ]
    pairs.extend([
        ("tensile_strength", reading(65), reading(0.065, "GPa"), False),
        ("tensile_strength", reading(65), reading(0.0845, "GPa"), False),
        ("tensile_strength", reading(65), reading(0.084501, "GPa"), True),
        ("tensile_strength", reading(65), reading(16000, "psi"), True),
        ("yield_strength", reading(65), reading(110, "兆帕"), True),
        ("yield_strength", reading(65), reading(110, testCondition="23 DEGC; DRY"), True),
        ("yield_strength", reading(65), reading(110, testCondition="23 degC; wet"), False),
        ("yield_strength", reading(65), reading(110, testStandard="ISO 527"), False),
        ("yield_strength", reading(65, testStandard="ISO 527-1,-2"),
         reading(0.11, "GPa", testStandard="ISO 527-1/-2"), True),
        ("yield_strength", reading(65, kind="minimum"), reading(0.065, "GPa", "maximum"), False),
        ("yield_strength", reading(65, kind="minimum"), reading(0.064, "GPa", "maximum"), True),
        ("yield_strength", reading(65), reading(0.066, "GPa", "minimum"), True),
        ("yield_strength", reading(65), reading(0.064, "GPa", "maximum"), True),
        ("yield_strength", reading(65), reading(0.110, "GPa", "unknown"), False),
        ("density", reading(1, "g/cm3"), reading(1300, "kg/m3"), False),
        ("density", reading(1, "g/cm3"), reading(1301, "kg/m3"), True),
        ("density", reading(0.2, "g/cm3"), reading(400, "kg/m3"), True),
        ("hdt", reading(100, "degC"), reading(403.15, "K"), False),
        ("hdt", reading(100, "degC"), reading(404.15, "K"), True),
        ("hdt", reading(100, "degC"), reading(212, "°F"), False),
        ("glass_transition_temperature", reading(0, "degC"), reading(273.45, "K"), False),
        ("glass_transition_temperature", reading(0.3, "degC", "maximum"), reading(273.45, "K"), False),
        ("glass_transition_temperature", reading(-263.15, "degC"), reading(20, "K"), True),
        ("impact_strength", reading(10, "kJ/m2"), reading(50, "J/m"), False),
        ("impact_strength", reading(10, "kJ/m2"), reading(50, "kJ/m2"), True),
    ])
    pairs += [(key, right, left, conflict) for key, left, right, conflict in pairs]
    expected = {f"TEST-ONLY-CONFLICT-{i}": [key, flag]
                for i, (key, _, _, flag) in enumerate(pairs)}

    def verify(database, count):
        subprocess.run(["node", "-e", r"""
const assert = require("node:assert/strict");
const { readMaterials } = require("./scripts/read-materials-sqlite");
const { assessMaterialQuality } = require("./material-quality");
const expected = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
const count = Number(process.argv[2]);
for (const item of readMaterials(process.argv[1])) {
  const [key, disagree] = expected[item.grade_name];
  const claims = item.evidence.properties[key];
  const conflict = count === 2 && disagree;
  assert.equal(claims.length, count);
  for (const claim of claims) {
    assert.equal(claim.conflictStatus, conflict ? "conflicting" : "none", item.grade_name);
    claim.conflictStatus = "none"; // Never use the stored flag as proof of JS parity.
  }
  const quality = assessMaterialQuality(item);
  assert.equal(quality.issues.some(issue => issue.code === "property_source_conflict:" + key),
    conflict, item.grade_name);
  if (conflict) assert.equal(quality.level, "quarantined");
  delete expected[item.grade_name];
}
assert.deepEqual(expected, {});
""", str(database), str(count)], cwd=ROOT, check=True, input=json.dumps(expected), text=True)

    for removed in (0, 1):
        with tempfile.TemporaryDirectory() as directory:
            database = Path(directory) / "units.db"
            database.touch()
            prepare_database(database)
            source = Path(directory) / "pairs.json"
            batches = []
            for side in (0, 1):
                records = []
                for grade, (key, left, right, _) in zip(expected, pairs):
                    record = fixture(grade)["materials"][0]
                    record["materialFamily"] = "TEST-ONLY"
                    base = record["properties"][1]["measurements"][0]
                    record["properties"] = [{"propertyKey": key, "measurements": [{
                        **base, **(left, right)[side], "sourceUrl": f"https://example.invalid/{side}",
                    }]}]
                    records.append(record)
                write_fixture(source, {"materials": records})
                batches.append(execute_import(database, source, allow_test_fixtures=True)["importBatchId"])
            verify(database, 2)
            receipt = rollback_import(database, batches[removed])
            assert receipt["clearedPropertyConflicts"] == sum(flag for _, flag in expected.values())
            verify(database, 1)
            rollback_import(database, batches[1 - removed])
            assert all(n == 0 for table, n in counts(database).items() if table != "import_batches")


test_conflict_units()


def test_legacy_manual_threshold():
    # These pairs disagree under the new rule only. On an old database,
    # matching bare flags on both rows could only have been set manually.
    with tempfile.TemporaryDirectory() as directory:
        database = Path(directory) / "manual-threshold.db"
        database.touch()
        prepare_database(database)
        source = Path(directory) / "legacy.json"
        for mpa, gpa in [(65, 0.065), (90, 0.11)]:
            records = []
            for value, unit in [(mpa, "MPa"), (gpa, "GPa")]:
                record = fixture("TEST-ONLY-MANUAL-" + unit)["materials"][0]
                record["properties"][1]["measurements"][0].update(value=value, unit=unit)
                records.append(record)
            write_fixture(source, {"materials": records})
            batch = execute_import(database, source, allow_test_fixtures=True)["importBatchId"]
        with closing(sqlite3.connect(database)) as db:
            assert db.execute("""
                UPDATE material_property_evidence SET conflict_group_id=substr(conflict_group_id,9)
                 WHERE conflict_group_id LIKE 'auto:v1:%'
            """).rowcount == 4
            db.commit()
        assert rollback_import(database, batch)["clearedPropertyConflicts"] == 0
        with closing(sqlite3.connect(database)) as db:
            assert db.execute("""
                SELECT COUNT(*) FROM material_property_evidence
                 WHERE conflict_status='conflicting' AND length(conflict_group_id)=64
            """).fetchone()[0] == 2


test_legacy_manual_threshold()


# Keep the original tensile and yield measurements. The stricter JS threshold
# now catches B/C in both. The new mixed-unit controls retain the earlier
# one-pair and two-pair rollback cases across all six withdrawal orders.
triples = {
    "tensile_strength": ((65, 110, 80), ("MPa",) * 3, ("AB", "BC")),
    "yield_strength": ((0.04, 0.10, 0.07), ("GPa",) * 3, ("AB", "AC", "BC")),
    "flexural_strength": ((65, 100, 0.08), ("MPa", "MPa", "GPa"), ("AB",)),
    "hdt": ((100, 150, 413.15), ("degC", "degC", "K"), ("AB", "AC")),
    "electrical_insulation": (("insulating", "not insulating", "insulating"), ("1",) * 3, ("AB", "BC")),
}
for order in permutations("ABC"):
    with tempfile.TemporaryDirectory() as directory:
        database = Path(directory) / "three-batches.db"
        database.touch()
        prepare_database(database)
        source = Path(directory) / "three-batches.json"
        active = {}
        for index, name in enumerate("ABC"):
            payload = fixture("TEST-ONLY-THREE")
            groups = payload["materials"][0]["properties"]
            claim = groups[1]["measurements"][0]
            groups[1]["measurements"] = [{**claim, "testCondition": "conditioned", "value": 30}]
            for key, (values, units, _) in triples.items():
                groups.append({"propertyKey": key, "measurements": [{
                    **claim, "value": values[index], "unit": units[index],
                    "sourceUrl": f"https://example.invalid/{key}-{name}",
                }]})
            write_fixture(source, payload)
            active[name] = execute_import(database, source, allow_test_fixtures=True)["importBatchId"]
        for removed in (None, *order):
            if removed:
                assert rollback_import(database, active.pop(removed))["status"] == "rolled_back"
            check_source_ownership(database)
            with closing(sqlite3.connect(database)) as db:
                rows = db.execute("""
                    SELECT property_key, import_batch_id, conflict_status FROM material_property_evidence
                    WHERE test_standard='ASTM D638' AND test_condition='23 degC; dry'
                """).fetchall()
                expected = []
                for key, (_, _, pairs) in triples.items():
                    for name, batch in active.items():
                        conflicts = any(name in pair and set(pair) <= active.keys() for pair in pairs)
                        expected.append((key, batch, "conflicting" if conflicts else "none"))
                assert sorted(rows) == sorted(expected), (order, removed, rows)
                assert db.execute("""
                    SELECT value_numeric, conflict_status FROM material_property_evidence
                    WHERE test_condition='conditioned'
                """).fetchall() == ([(30, "none")] if active else [])
        assert all(n == 0 for table, n in counts(database).items() if table != "import_batches")

print("Shared sources, both rollback orders, atomicity and all six three-batch conflict orders PASS")


def check_reimport_versions(directory, withdrawn):
    database = Path(directory) / "versions.db"
    database.touch()
    prepare_database(database)
    files = [Path(directory) / f"{value}.json" for value in (65, 70)]
    batches = []
    for source, value in zip(files, (65, 70)):
        payload = fixture()
        payload["materials"][0]["properties"][1]["measurements"][0]["value"] = value
        write_fixture(source, payload)
        batches.append(execute_import(database, source, allow_test_fixtures=True)["importBatchId"])

    def versions():
        with closing(sqlite3.connect(database)) as db:
            return db.execute("""
                SELECT id, import_batch_id, value_numeric, evidence_version
                  FROM material_property_evidence WHERE property_key='tensile_strength'
                 ORDER BY id
            """).fetchall()

    before = versions()
    assert [row[3] for row in before] == [1, 2]
    rollback_import(database, batches[withdrawn])
    survivor = before[1 - withdrawn]
    assert versions() == [survivor]
    replay = execute_import(database, files[withdrawn], allow_test_fixtures=True)
    assert replay["status"] == "committed" and replay["importBatchId"] not in batches
    remaining, restored = versions()
    assert remaining == survivor
    assert restored[1:] == (replay["importBatchId"], before[withdrawn][2], survivor[3] + 1)
    check_source_ownership(database)


def check_journal_retry(database, source, batch):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event
    from material_import_schema import preflight_database
    from migrate import LifecycleError

    observed = Event()

    def observe_preflight(path):
        try:
            return preflight_database(path)
        except LifecycleError:
            observed.set()
            raise

    with closing(sqlite3.connect(database)) as db:
        db.execute("UPDATE import_batches SET operator='uncommitted'")
        journal = Path(f"{database}-journal")
        original = journal.read_bytes()
        for dry_run in (True, False):
            # A dry run or an expired wait may not bypass the sidecar guard.
            with patch("time.monotonic", side_effect=(0.0, 6.0)):
                try:
                    execute_import(database, source, dry_run=dry_run, allow_test_fixtures=True)
                except LifecycleError as error:
                    assert "side artifacts" in str(error)
                else:
                    raise AssertionError("A persistent rollback journal passed preflight")
            assert journal.read_bytes() == original
        with patch("material_import_schema.preflight_database", observe_preflight):
            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(execute_import, database, source, allow_test_fixtures=True)
                try:
                    assert observed.wait(10)
                finally:
                    db.rollback()
                retry = future.result()
                assert retry["status"] == "already_imported" and retry["importBatchId"] == batch


def check_concurrent_imports(directory, same_digest):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    database = Path(directory) / "concurrency.db"
    database.touch()
    prepare_database(database)
    first, second = Path(directory) / "first.json", Path(directory) / "second.json"
    write_fixture(first, fixture())
    second.write_bytes(first.read_bytes() + b" ")  # Same evidence, distinct digest.
    sources = [first] * 3 if same_digest else [first, second]
    barrier = Barrier(len(sources), timeout=15)
    connect = sqlite3.connect

    class SynchronizedConnection(sqlite3.Connection):
        def execute(self, sql, *args, **kwargs):
            # Synchronize only the start of SQLite's real write transactions.
            if sql == "BEGIN IMMEDIATE":
                barrier.wait()
            return super().execute(sql, *args, **kwargs)

    def synchronized_connect(*args, **kwargs):
        return connect(*args, factory=SynchronizedConnection, **kwargs)

    def submit(source):
        return execute_import(database, source, allow_test_fixtures=True)

    with patch.object(sqlite3, "connect", synchronized_connect):
        with ThreadPoolExecutor(max_workers=len(sources)) as pool:
            results = list(pool.map(submit, sources))
    expected = ["already_imported"] * 2 + ["committed"] if same_digest else ["committed"] * 2
    assert sorted(result["status"] for result in results) == expected
    assert sum(result["counts"]["add"] for result in results) == 1
    assert sum(result["counts"]["skip"] for result in results) == len(sources) - 1
    batches = {result["importBatchId"] for result in results}
    assert len(batches) == counts(database)["import_batches"] == len(set(sources))
    assert counts(database)["material_property_evidence"] == 4
    check_source_ownership(database)
    snapshot = rollback_snapshot(database)
    retry = submit(first)
    assert retry["status"] == "already_imported" and retry["importBatchId"] == results[0]["importBatchId"]
    if same_digest:
        check_journal_retry(database, first, retry["importBatchId"])
        # A real constraint error for a different file must still reach the caller.
        with patch("real_material_importer.uuid.uuid4", return_value=retry["importBatchId"][4:]):
            try:
                submit(second)
            except sqlite3.IntegrityError as error:
                assert "import_batches.import_batch_id" in str(error)
            else:
                raise AssertionError("A batch ID collision was treated as a digest retry")
    assert rollback_snapshot(database) == snapshot


for removed in (0, 1):
    with tempfile.TemporaryDirectory() as directory:
        check_reimport_versions(directory, removed)
for same_digest in (True, False):
    with tempfile.TemporaryDirectory() as directory:
        check_concurrent_imports(directory, same_digest)
print("Reimport after either rollback, concurrent digest retries and constraint propagation PASS")


def rollback_pair(directory, manual=None):
    database = Path(directory) / "rollback-pair.db"
    database.touch()
    prepare_database(database)
    source = Path(directory) / "pair.json"
    payload = fixture("TEST-ONLY-PAIR")
    claims = payload["materials"][0]["properties"][1]["measurements"]
    write_fixture(source, payload)
    first = execute_import(database, source, allow_test_fixtures=True)["importBatchId"]
    if manual:
        with closing(sqlite3.connect(database)) as db:
            db.execute("""
                UPDATE material_property_evidence
                   SET conflict_status=?, conflict_group_id=COALESCE(?, conflict_group_id)
                 WHERE property_key='tensile_strength'
            """, manual)
            db.commit()
    other = {**claims[0], "value": 110, "sourceUrl": "https://example.invalid/other"}
    if manual:
        claims[:] = [other]  # Each batch owns a different tensile measurement.
    else:
        claims.append(other)
    write_fixture(source, payload)
    second = execute_import(database, source, allow_test_fixtures=True)["importBatchId"]
    return database, first, second


# Model the old writer, including the intermediate state where the original
# batch was already withdrawn without transferring its six source links.
for stage in ("withdraw-owner", "withdraw-reuser", "owner-already-gone"):
    with tempfile.TemporaryDirectory() as directory:
        database, first, second = rollback_pair(directory)
        if stage == "owner-already-gone":
            rollback_import(database, first)
        with closing(sqlite3.connect(database)) as db:
            db.execute("""
                UPDATE material_property_evidence SET conflict_group_id=substr(conflict_group_id,9)
                WHERE conflict_group_id LIKE 'auto:v1:%'
            """)
            if stage == "owner-already-gone":
                db.execute("""
                    UPDATE evidence_sources SET created_by_batch_id=?
                     WHERE source_url != 'https://example.invalid/other'
                """, (first,))
            assert db.execute("""
                DELETE FROM import_entity_links WHERE import_batch_id=? AND entity_type='source'
                   AND entity_id IN (SELECT CAST(source_id AS TEXT) FROM evidence_sources
                                      WHERE created_by_batch_id=?)
            """, (second, first)).rowcount == 6
            db.commit()
        if stage == "withdraw-owner":
            rollback_import(database, first)
            check_source_ownership(database)
            rollback_import(database, second)
        else:
            receipt = rollback_import(database, second)
            if stage == "withdraw-reuser":
                assert receipt["clearedPropertyConflicts"] == 1
                with closing(sqlite3.connect(database)) as db:
                    assert db.execute("""
                        SELECT value_numeric,conflict_status FROM material_property_evidence
                         WHERE property_key='tensile_strength'
                    """).fetchall() == [(65, "none")]
                rollback_import(database, first)
        assert all(n == 0 for table, n in counts(database).items() if table != "import_batches")


# A and C agree, B disagrees with both. Dropping A cannot destroy the
# provenance needed to release C (or B) when its last opponent is removed.
for legacy_only in (True, False):
    with tempfile.TemporaryDirectory() as directory:
        database = Path(directory) / "legacy-chain.db"
        database.touch()
        prepare_database(database)
        source = Path(directory) / "chain.json"
        chain = []
        for index, value in enumerate([65, 110, 75]):
            payload = fixture("TEST-ONLY-LEGACY-CHAIN")
            payload["materials"][0]["properties"][1]["measurements"][0].update(
                value=value, sourceUrl=f"https://example.invalid/chain-{index}"
            )
            write_fixture(source, payload)
            chain.append(execute_import(database, source, allow_test_fixtures=True)["importBatchId"])
            if index == (2 if legacy_only else 1):
                with closing(sqlite3.connect(database)) as db:
                    db.execute("""
                        UPDATE material_property_evidence SET conflict_group_id=substr(conflict_group_id,9)
                        WHERE conflict_group_id LIKE 'auto:v1:%'
                    """)
                    db.commit()
        assert rollback_import(database, chain[0])["clearedPropertyConflicts"] == 0
        assert rollback_import(database, chain[1 if legacy_only else 2])["clearedPropertyConflicts"] == 1
        with closing(sqlite3.connect(database)) as db:
            assert db.execute("""
                SELECT conflict_status FROM material_property_evidence WHERE property_key='tensile_strength'
            """).fetchall() == [("none",)]


for manual in [("conflicting", "reviewer"), ("conflicting", None), ("none", "reviewer")]:
    with tempfile.TemporaryDirectory() as directory:
        database, first, second = rollback_pair(directory, manual)
        if manual[0] == "none":
            # Removing an unflagged, manually grouped row still affects its peer.
            assert rollback_import(database, first)["clearedPropertyConflicts"] == 1
            expected = (110, "none")
        else:
            assert rollback_import(database, second)["clearedPropertyConflicts"] == 0
            expected = (65, "conflicting")
        with closing(sqlite3.connect(database)) as db:
            row = db.execute("""
                SELECT value_numeric,conflict_status,conflict_group_id FROM material_property_evidence
                 WHERE property_key='tensile_strength'
            """).fetchone()
            assert row[:2] == expected
            if expected[0] == 65:
                if manual[1]:
                    assert row[2] == "reviewer"
                else:
                    assert len(row[2]) == 64


with tempfile.TemporaryDirectory() as directory:
    database, first, second = rollback_pair(directory)
    # A and C retain the same claims when withdrawing B. A remains the owner.
    third_file = Path(directory) / "third.json"
    write_fixture(third_file, {**fixture("TEST-ONLY-PAIR"), "templateVersion": "TEST-ONLY-3"})
    third = execute_import(database, third_file, allow_test_fixtures=True)["importBatchId"]
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("""
            DELETE FROM import_entity_links WHERE entity_type='source' AND created_by_batch=0
        """).rowcount == 12
        db.commit()
    rollback_import(database, second)
    check_source_ownership(database)
    rollback_import(database, first)
    check_source_ownership(database)
    rollback_import(database, third)
    assert counts(database)["evidence_sources"] == 0


with tempfile.TemporaryDirectory() as directory:
    database, first, second = rollback_pair(directory)
    rollback_import(database, second)
    with closing(sqlite3.connect(database)) as db:
        db.execute("UPDATE real_material_identities SET created_by_batch_id=?", (second,))
        db.commit()
    before = rollback_snapshot(database)
    try:
        rollback_import(database, first)
        raise AssertionError("Mismatched identity ownership must prevent deletion.")
    except ValueError as error:
        assert "Material owner" in str(error)
    assert rollback_snapshot(database) == before


with tempfile.TemporaryDirectory() as directory:
    database, first, second = rollback_pair(directory)
    with closing(sqlite3.connect(database)) as db:
        db.execute("UPDATE material_evidence SET import_batch_id=?", (second,))
        db.commit()
    before = rollback_snapshot(database)
    try:
        rollback_import(database, first)
        raise AssertionError("Disagreement about shared ownership must abort.")
    except ValueError as error:
        assert "Claim owner" in str(error)
    assert rollback_snapshot(database) == before

print("Legacy source links, legacy conflict pairs, manual flags and mismatched owners PASS")

# A single source document may describe two distinct grades. A certificate
# scoped to the first must not qualify the second through a shared URL.
with tempfile.TemporaryDirectory() as directory:
    database = Path(directory) / "two-grades.db"
    database.touch()
    prepare_database(database)
    records = [fixture("TEST-GRADE-A")["materials"][0], fixture("TEST-GRADE-B")["materials"][0]]
    for record in records:
        record["certifications"][0]["scope"] = "Grade: TEST-GRADE-A"
    file_path = Path(directory) / "two-grades.json"
    write_fixture(file_path, {"templateVersion": "TEST-ONLY", "materials": records})
    result = execute_import(database, file_path, allow_test_fixtures=True)
    assert result["counts"]["add"] == 2
    with sqlite3.connect(database) as isolated:
        assert isolated.execute(
            "SELECT COUNT(DISTINCT commercial_grade) FROM evidence_sources WHERE source_url=?",
            (records[0]["identitySources"][0]["sourceUrl"],)
        ).fetchone()[0] == 2
        # Only the disposable two-grade fixture is public for the scoped UI test.
        assert isolated.execute(
            "UPDATE materials SET catalog_visibility='public' WHERE catalog_visibility='review'"
        ).rowcount == 2
    isolated.close()
    subprocess.run(["node", "-e", r"""
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { MaterialRepository } = require("./material-repository.js");
const repository = new MaterialRepository(process.argv[1]);
try {
  const items = repository.getRecommendationCandidates();
  assert.equal(items.length, 2);
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync("public/recommendation-engine.js", "utf8"), context);
  const engine = context.window.MatFinderAI;
  for (const item of items) {
    const detail = repository.getMaterialById(item.id, { audit: true });
    assert.equal(item.name, item.commercialGrade);
    assert.equal(item.commercialGrade, detail.evidence.identity.commercialGrade);
    const expected = item.name === "TEST-GRADE-A" ? "verified" : "potential";
    for (const form of [item, detail]) {
      const checked = engine.evaluateEvidenceRecommendation(form, engine.parseRequirement("RoHS"));
      assert.equal(checked.bucket, expected);
    }
  }
} finally { repository.close(); }
""", str(database)], cwd=ROOT, check=True)
    print("Shared document, distinct grade identities and scoped certification PASS")

from test_catalog_release import verify_release

verify_release(fixture)
