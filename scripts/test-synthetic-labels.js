// Offline only. Rebuild in memory so the checkout's DB and JSON never change.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { generateBilingualMaterial } = require("./bilingual-material-rules");
const { buildFixtureMaterials } = require("./migrate-materials-to-sqlite");

const rows = buildFixtureMaterials();
const generated = rows.filter((row) => row.record_origin === "generated");
const legacy = rows.filter((row) => row.record_origin !== "generated");
function idDigest(records) {
  const ids = records.map((row) => row.material_id || row.id).sort();
  return createHash("sha256").update(ids.join("\n")).digest("hex");
}

// Frozen sorted ID sets from the pre-remediation snapshot, not just counts.
assert.equal(rows.length, 7531);
assert.equal(generated.length, 7437);
assert.equal(legacy.length, 94);
assert.equal(idDigest(generated), "5389dcd63e8470e8c82d9a25b799e0da091d67aac22d063a7ea45fac17d06a15");
assert.equal(idDigest(legacy), "031eaf90124012328a22e67180f18d8f9891ae59a8ed02928b3a50e3f4ad2e13");
assert.equal(new Set(generated.map((row) => row.name)).size, generated.length);

function checkFixture(row) {
  assert.equal(row.record_origin, "generated");
  assert.equal(row.record_type, "legacy");
  assert.equal(row.scope_status, "out_of_scope");
  assert.equal(row.catalog_visibility, "admin_only");
  assert.match(row.name, /^Synthetic fixture [A-F0-9]{12}$/);
  assert.equal(row.name_en, row.name);
  assert.equal(row.name_zh, "合成测试样本 " + row.name.slice(-12));
  assert.match(row.description_en, /^Synthetic data for isolated tests only/);
  assert.match(row.description_zh, /^合成数据仅供隔离测试/);
  for (const key of ["manufacturer", "brand", "grade_name", "trade_name", "supplier_or_brand"]) {
    assert.equal(row[key], null);
  }
  assert.equal(row.sources.length, 1);
  assert.equal(row.sources[0].source_type, "generated");
  assert.match(row.sources[0].source_url, /^local:/);
  const { identity, properties, certifications } = row.evidence;
  assert.equal(identity.verificationStatus, "quarantined");
  assert.equal(identity.confidenceLevel, "quarantined");
  assert.equal(identity.commercialGrade, null);
  assert.equal(identity.manufacturer, null);
  assert.equal(identity.brand, null);
  assert.equal(certifications.length, 0);
  assert.ok(properties.density.length > 0);
  for (const claims of Object.values(properties)) {
    for (const claim of claims) {
      assert.equal(claim.source.sourceType, "generated");
      assert.equal(claim.verificationStatus, "quarantined");
      assert.equal(claim.testStandard, null);
      assert.equal(claim.testCondition, null);
      assert.equal(claim.valueType, "estimated");
    }
  }
}
generated.forEach(checkFixture);

// Reprocessing an old, misleading snapshot must discard nested claims, even
// if a previous exporter omitted the record_origin column.
for (const marker of [
  { id: "comm-legacy-fixture" },
  { id: "gen-legacy-fixture" },
  { id: "old-seed", sources: [{ source_type: "internal_seed" }] },
  { id: "old-source", sources: [{ source_type: "generated_commercial_catalog" }] },
  { id: "old-origin", record_origin: "generated" }
]) {
  const fixture = generateBilingualMaterial({
    ...marker, name: "Untrusted", manufacturer: "Untrusted", trade_name: "Untrusted",
    grade_name: "Untrusted", source_note: "Untrusted", category: "Untrusted",
    description_zh: "Untrusted", notes: "Untrusted", tags: ["Untrusted"],
    flame_rating: "Untrusted", tensile_strength: "Untrusted", density: 1.2,
    record_type: "commercial_grade", catalog_visibility: "public",
    evidence: {
      identity: { manufacturer: "Untrusted", verificationStatus: "verified" },
      properties: { density: [{ testStandard: "Untrusted" }] },
      certifications: [{ certificationName: "Untrusted" }]
    }
  });
  checkFixture(fixture);
  assert.doesNotMatch(JSON.stringify(fixture), /Untrusted/);
  assert.equal(fixture.density, 1.2);
  assert.deepEqual(generateBilingualMaterial(fixture), fixture);
}

// A rule-based translation alone says nothing about grade provenance.
const imported = generateBilingualMaterial({
  id: "import-example", name: "Sample", abbr: "ABC", manufacturer: "Sample vendor",
  category: "Plastics", record_origin: "imported", translation_quality: "generated"
});
assert.equal(imported.record_origin, "imported");
assert.equal(imported.manufacturer, "Sample vendor");
console.log("Synthetic labels passed for 7,437 quarantined fixtures and 94 retained legacy IDs.");
