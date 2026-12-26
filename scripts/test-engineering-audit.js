"use strict";

// Frozen, synthetic inputs from the 43-issue follow-up. Exercise the same
// evidence in the engine and the isolated browser without relying on audit files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { annotateMaterialQuality } = require("../material-quality");

const source = {
  sourceType: "manufacturer", sourceTitle: "Synthetic test only",
  sourceUrl: "https://example.invalid/fixture"
};
const verified = { verificationStatus: "verified", confidenceLevel: "high", source };

function material(id, value) {
  function claim(propertyKey, value, unit, testStandard = "Fixture", testCondition = "23°C") {
    return { ...verified, propertyKey, value, unit, valueType: "typical", testStandard, testCondition };
  }
  const tensile = claim("tensile_strength", 70, "MPa", "ASTM D638");
  const properties = {
    tensile_strength: [tensile],
    density: [claim("density", 1.1, "g/cm3")],
    hdt: [claim("hdt", 160, "degC", "Fixture", "1.8 MPa")],
    continuous_use_temperature: [claim("continuous_use_temperature", 120, "degC")]
  };
  const certifications = [];
  if (id === "F02") certifications.push({ ...verified, certificationName: "RoHS",
    certificationStatus: "compliant", scope: value });
  if (id === "F03") properties.flame_rating = [claim("flame_rating", value)];
  if (id === "F06") properties.hdt = [claim("hdt", 160, "degC", "ASTM D648", "1.8 MPa, 1.5 mm")];
  if (id === "F19") Object.assign(tensile, { testCondition: "23°C dry", specimen: "1 mm", state: "dry" });
  if (id === "F20") properties.electrical_conductivity = [claim("electrical_conductivity", "conductive")];
  return annotateMaterialQuality({
    id: "PA66", name: "Synthetic PA66", abbr: "PA66", family: "PA66", category: "Plastics",
    evidence: {
      identity: { commercialGrade: "T-100", materialFamily: "PA66", manufacturer: "Synthetic example",
        sources: [{ ...source, verificationStatus: "verified" }] },
      properties, certifications
    }
  });
}

const cases = [
  ...["仅适用于 X-200", "Excludes T-100", "Only grades X-200 and Z-300", "Valid only for X-200"]
    .map(scope => ["F02", "RoHS", scope]),
  ...["未达到 V-0", "V-0 不合格", "V-0 fail"].map(rating => ["F03", "阻燃 V-0", rating]),
  ["F04", "tensile strength cannot exceed 50 MPa"],
  ["F04", "tensile strength up to 50 MPa"],
  ["F04", "tensile strength 50 MPa max"],
  ["F05", "拉伸强度须保证不低于50 MPa"],
  ["F05", "保证拉伸强度 ≥ 50 MPa"],
  ["F05", "guarantee tensile strength ≥ 50 MPa"],
  ["F06", "HDT 1.8 MPa ≥150°C，试验条件：4 mm"],
  ["F06", "HDT at 1.8 MPa ≥150°C, test condition: 4 mm"],
  ["F07", "不能用 PA66 和 PC，拉伸强度 ≥ 50 MPa"],
  ["F07", "PC and PA66 are not permitted, tensile strength ≥ 50 MPa"],
  ["F07", "不可选用 PA66 和 PC，拉伸强度 ≥ 50 MPa"],
  ["F19", "拉伸强度 ≥ 50 MPa，湿态"],
  ["F19", "tensile strength ≥ 50 MPa, wet state"],
  ["F19", "tensile strength ≥ 50 MPa, test condition: 23°C 4 mm"],
  ["F20", "not electrically conductive"],
  ["F20", "不具有导电性"]
].map(([id, query, value]) => ({ id, query, value, item: material(id, value) }));

async function run() {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/recommendation-engine.js"), "utf8"), context);
  const engine = context.window.MatFinderAI;
  assert.equal(cases.length, 23);
  const failures = [];
  for (const { id, query, value, item } of cases) {
    const label = [id, query, value].filter(Boolean).join(" / ");
    try {
      assert.equal(item.data_quality.level, "high");
      assert.equal(item.data_quality.recommendation_eligible, true);
      const parsed = engine.parseRequirement(query);
      const entry = engine.evaluateEvidenceRecommendation(item, parsed);
      const expected = ["F03", "F04", "F07", "F20"].includes(id) || value === "Excludes T-100"
        ? "rejected" : "potential";
      assert.equal(entry.bucket, expected);
      assert.ok(entry.requirementResults.some(row => row.status ===
        (expected === "rejected" ? "not_satisfied" : "unverifiable")));
      if (id === "F04") assert.equal(parsed.numericConstraints[0].op, "<=");
      if (id === "F05") assert.equal(parsed.numericConstraints[0].guaranteed, true);
      if (id === "F07") assert.deepEqual(Array.from(parsed.exclusions).sort(), ["PA66", "PC"]);
      const result = await engine.createRecommendationService({ materials: [item] }).recommend(query);
      assert.equal(result.totals.verified, 0);
      assert.equal(result.totals[expected], 1);
      assert.equal(result.groups.verifiedMatches.length, 0);
      if (expected === "rejected") assert.equal(result.recommendations.length, 0);
    } catch (error) {
      failures.push(label + " — " + error.message);
    }
  }
  assert.equal(failures.length, 0, failures.length + "/23 failed\n" + failures.join("\n"));
  console.log("Engineering audit PASS: 23/23 high-quality synthetic false positives blocked in engine and service.");
}
module.exports = { cases };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
