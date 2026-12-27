const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { MaterialRepository } = require("../catalog-policy").loadCanonicalPolicy().repository;
const { families, matchesFamily, familyStudies, familyDisplayName, familyRanges, reviewedRange } = require("../public/polymer-families");
const {
  isPolymerFamily,
  partitionSearchResults
} = require("../public/catalog-layer");

const root = path.resolve(__dirname, "..");
const properties = families.flatMap(family => family.typicalProperties);
assert.equal(new Set(properties).size, 42, "Each family must own six independent property records");
for (const family of families) {
  for (const lang of ["zh", "en"]) {
    const name = lang === "zh" ? family.chineseName : family.canonicalName;
    const title = familyDisplayName(family, lang);
    assert.equal(title, name + " (" + family.abbreviations.join(" / ") + ")");
    for (const query of [title, title.replace(" (", "（").replace(")", "）").replace(" / ", "／").toUpperCase()]) {
      assert.deepEqual(families.filter(item => matchesFamily(item, query)).map(item => item.familyId),
        [family.familyId], query);
    }
  }
  assert.ok(family.typicalProperties.every(row => row.familyId === family.familyId));
  assert.equal(family.recommendationEligible, false);
  assert.ok(family.learningSources.length > 0);
  assert.ok(family.learningSources.every(source => new URL(source.sourceUrl).hostname === "analyzing-testing.netzsch.com"));
  assert.equal(family.typicalProperties.some(row => reviewedRange(row)), false);
  const zh = familyStudies(family.familyId, "zh");
  const en = familyStudies(family.familyId, "en");
  assert.ok(zh.length && zh.length === en.length);
  for (const [index, study] of zh.entries()) {
    assert.deepEqual(study.rows, en[index].rows);
    assert.equal(study.doi, en[index].doi);
    assert.match(study.doi, /^10\.3390\/[a-z0-9]+$/);
    assert.ok(study.authors && study.location && study.context && study.title);
    assert.notEqual(study.context, en[index].context);
    assert.ok(study.rows.length >= 2 && study.rows.every(row => row.length === study.columns.length));
    assert.equal(reviewedRange(study), null, "A study is not a verified family range");
    assert.equal(JSON.stringify(family).includes(study.doi), false, "Study measurements stay out of the catalog API");
  }
}
for (const query of ["Polycarbonate (PP)", "聚酰胺66（PA66／Nylon 6）", "PPX", "absorption"]) {
  assert.ok(!families.some(item => matchesFamily(item, query)), query);
}
assert.deepEqual(families.filter(item => matchesFamily(item, "PP")).map(item => item.familyId), ["PF-PP"]);
for (const id of ["", "PF-UNKNOWN", "constructor", "__proto__"]) assert.deepEqual(familyStudies(id, "zh"), []);
const density = { propertyKey: "density", unit: "g/cm³", range: [1, 2], verificationStatus: "verified",
  materialState: "fixture", testStandard: "test", testCondition: "23 °C",
  source: { sourceTitle: "TEST ONLY", sourceUrl: "https://example.invalid/paper" } };
for (const wrong of [
  { unit: "MPa" }, { range: [1, 1] }, { range: [-2, -1] }, { testCondition: "  " },
  { source: { ...density.source, sourceUrl: "https:///missing-host" } },
  { source: { ...density.source, sourceUrl: "https://user@example.invalid" } },
  { propertyKey: "melting_temperature", unit: "°C", range: [-300, 0] }
]) assert.equal(reviewedRange({ ...density, ...wrong }), null);
const pcDensity = { ...density, familyId: "PF-PC" };
const slots = (typicalProperties, familyId = "PF-PC") => familyRanges({ familyId, typicalProperties });
const expectedKeys = ["density", "tensile_strength", "glass_transition_temperature", "melting_temperature",
  "heat_deflection_temperature", "continuous_use_temperature"];
for (const rows of [undefined, null, {}, [], [null], [density], [pcDensity, pcDensity],
  [pcDensity, { ...pcDensity, range: [2, 3] }], [{ ...pcDensity, familyId: "PF-ABS" }],
  [{ ...pcDensity, source: { ...density.source, familyId: "PF-ABS" } }],
  [{ ...pcDensity, source: { ...density.source, propertyKey: "tensile_strength" } }]]) {
  assert.deepEqual(slots(rows), expectedKeys.map(propertyKey => ({ propertyKey, reviewed: null })));
}
assert.deepEqual(slots([null, { propertyKey: "unknown" }, pcDensity]),
  expectedKeys.map(propertyKey => ({ propertyKey, reviewed: propertyKey === "density" ? reviewedRange(density) : null })));
assert.ok(slots([{ ...density, familyId: "PF-UNKNOWN" }], "PF-UNKNOWN").every(item => item.reviewed === null));
console.log("F29 bilingual family titles, exact aliases and complete, family-bound range slots PASS");
console.log("F29 independent family properties, citation and study isolation checks PASS");
const os = require("node:os");
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "matfinder-catalog-layer-"));
const databasePath = path.join(directory, "fixture.db");
require("./schema-test-fixtures").copyPreparedFixture(databasePath);
let repository;
(async () => {
await require("./build-catalog-stats").buildCatalogStats(databasePath);
repository = new MaterialRepository(databasePath);
await repository.initializeCatalogStats();
const absFamily = families.find((family) => family.abbreviations.includes("ABS"));

assert.ok(absFamily, "ABS polymer family must exist.");
assert.equal(matchesFamily(absFamily, "ABS"), true);
assert.equal(
  matchesFamily(absFamily, "absorption"),
  false,
  "ABS must not match the word absorption."
);
assert.equal(isPolymerFamily(absFamily), true);
assert.equal(absFamily.recommendationEligible, false);
assert.ok(
  absFamily.typicalProperties.every(
    (property) => property.range === null && property.source === null
  ),
  "Unsourced family ranges must remain null."
);

const trustedStats = repository.getCatalogStats();
const auditStats = repository.getAuditStats();
assert.equal(trustedStats.polymerFamilies, 7);
assert.equal(trustedStats.verifiedCommercialGrades, 0);
assert.equal(trustedStats.verifiedPropertyDataPoints, 0);
assert.equal(trustedStats.materialsAwaitingVerification, 0);
assert.equal(auditStats.legacyMaterialRecords, 7531);
assert.equal(auditStats.legacyPropertyRecords, 120496);
assert.equal(auditStats.quarantinedRecords, 128314);
assert.equal(auditStats.quarantinedMaterialRecords, 7531);
assert.ok(auditStats.generatedRecords > 0);
assert.equal(
  repository.listMaterials({ limit: 48 }).total,
  0,
  "Quarantined legacy records must not enter the default commercial-grade catalog."
);
const audited = repository.listMaterials({ audit: true, limit: 48 }).items;
assert.equal(
  audited.some((material) => material.data_quality?.recommendation_eligible),
  false,
  "Quarantined legacy records must not enter the default commercial-grade catalog."
);
assert.equal(
  partitionSearchResults(audited).referenceOrLegacyRecords.length,
  audited.length
);
// FA-004 A-A deliberately hydrates only SQL-selected audit pages.
assert.ok(repository.getMetrics().propertyEvidenceRowsRead > 0,
  "Audit quality must actually read canonical evidence");
assert.ok(repository.getMetrics().maximumRowsInSingleQuery <= 1000,
  "Audit hydration must retain bounded reads");
for (const material of audited) {
  assert.equal(material.audit_state.access, "audit_only");
  assert.equal(material.audit_state.hold, "quarantined");
}
repository.close();
repository = null;

const browserContext = { window: {} };
vm.createContext(browserContext);
vm.runInContext(
  fs.readFileSync(path.join(root, "public", "recommendation-engine.js"), "utf8"),
  browserContext,
  { filename: "recommendation-engine.js" }
);
const fakeFamilyForBoundaryTest = {
  ...absFamily,
  record_type: "polymer_family",
  data_quality: {
    level: "high",
    recommendation_eligible: true,
    verification_status: "verified"
  },
  evidence: {
    identity: {
      manufacturer: "TEST ONLY",
      commercialGrade: "TEST ONLY",
      materialFamily: "ABS"
    },
    properties: {
      tensile_strength: [{
        propertyKey: "tensile_strength",
        value: 999,
        unit: "MPa",
        testStandard: "TEST ONLY",
        testCondition: "TEST ONLY",
        valueType: "typical",
        verificationStatus: "verified",
        confidenceLevel: "high",
        source: {
          sourceType: "official_datasheet",
          sourceTitle: "TEST ONLY",
          sourceUrl: "https://example.invalid/test-only"
        }
      }]
    },
    certifications: []
  }
};

  const service = browserContext.window.MatFinderAI.createRecommendationService({
    materials: [fakeFamilyForBoundaryTest]
  });
  const result = await service.recommend("tensile strength at least 50 MPa");
  assert.equal(result.groups.verifiedMatches.length, 0);
  assert.equal(result.groups.potentialMatches.length, 0);
  assert.equal(result.groups.rejectedMaterials.length, 0);

  const frontEndSource = [
    fs.readFileSync(path.join(root, "public", "index.html"), "utf8"),
    fs.readFileSync(path.join(root, "public", "app.js"), "utf8")
  ].join("\n");
  assert.equal(
    frontEndSource.includes("120,496") || frontEndSource.includes("120496"),
    false,
    "The UI must not hard-code legacy property rows as a material count."
  );
  assert.ok(
    fs.readFileSync(path.join(root, "server.js"), "utf8")
      .includes("new MaterialRepository"),
    "The public API must use the SQL-backed material repository."
  );
  assert.equal(
    fs.readFileSync(path.join(root, "server.js"), "utf8")
      .includes("readMaterials("),
    false,
    "Server startup must not load the full material database."
  );
  process.stdout.write(
    "Catalog layering, family separation, trusted statistics, and recommendation boundary tests passed.\n"
  );
})().finally(() => {
  try { repository?.close(); }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
