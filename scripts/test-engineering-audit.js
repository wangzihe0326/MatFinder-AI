"use strict";

// Frozen, synthetic inputs from the 43-issue follow-up. Exercise the same
// evidence in the engine and the isolated browser without relying on audit files.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { annotateMaterialQuality } = require("../material-quality");
const round3 = require("./engineering-audit-round3.json");

const source = {
  sourceType: "manufacturer", sourceTitle: "Synthetic test only",
  sourceUrl: "https://example.invalid/fixture"
};
const verified = { verificationStatus: "verified", confidenceLevel: "high", source };

function claim(propertyKey, value, unit, testStandard = "Fixture", testCondition = "23°C") {
  return { ...verified, propertyKey, value, unit, valueType: "typical", testStandard, testCondition };
}

function material(family, id, value) {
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
  return {
    id: family, name: "Synthetic " + family, abbr: family, family, category: "Plastics",
    evidence: {
      identity: { commercialGrade: "T-100", materialFamily: family, manufacturer: "Synthetic example",
        sources: [{ ...source, verificationStatus: "verified" }] },
      properties, certifications
    }
  };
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
].map(([id, query, value]) => ({ id, query, value, item: annotateMaterialQuality(material("PA66", id, value)) }));

// Rebuild each of the eight audited specimens independently, including the
// three different specimens queried with identical HDT wording.
function round3Material(key) {
  const item = material(key === "base" ? "PA66" : "PC");
  item.name_en = item.name;
  const { properties, certifications } = item.evidence;
  switch (key) {
    case "base": break;
    case "clear":
      properties.transparency = [claim("transparency", "transparent", "1", "ASTM D638")];
      break;
    case "conductive":
      properties.electrical_conductivity = [claim("electrical_conductivity", "conductive", "1", "ASTM D638")];
      break;
    case "rohs":
      certifications.push({ ...verified, certificationName: "RoHS", certificationStatus: "compliant", scope: "T-100" });
      break;
    case "longitudinal":
      properties.tensile_strength[0].testCondition = "23°C, longitudinal (纵向)";
      break;
    case "width":
    case "thick":
    case "thin": {
      const dimension = { width: "width 4 mm", thick: "thickness 4 mm", thin: "thickness 1.5 mm" }[key];
      properties.hdt = [claim("hdt", 160, "degC", "ISO 75-2", "1.8 MPa; " + dimension)];
      break;
    }
    default: assert.fail("Unknown audit specimen: " + key);
  }
  return annotateMaterialQuality(item);
}

function conflictingSpecimen(reverse) {
  const item = material("PC");
  item.name_en = item.name;
  const [tensile] = item.evidence.properties.tensile_strength;
  const pair = [
    { ...tensile, value: 55, evidenceId: "test-high" },
    { ...tensile, value: 45, evidenceId: "test-low", testCondition: "23°C, thickness 4 mm; width 10 mm",
      source: { ...tensile.source, sourceUrl: "https://example.invalid/second" } }
  ];
  item.evidence.properties.tensile_strength = reverse ? pair.reverse() : pair;
  return annotateMaterialQuality(item);
}

const round3Cases = round3.cases.map(test => ({ ...test, item: round3Material(test.key) }));
const groups = { verified: "verifiedMatches", potential: "potentialMatches", rejected: "rejectedMaterials" };
const checksOf = entry => Array.from(entry.requirementResults, row => row.detectedConstraint + ":" + row.status);

// Only the exact, individually recorded false positives are known failures.
// Neither exceptions nor a change of evidence, bucket or control are waived.
function checkOutcome(test, bucket, checks) {
  const { id, expected, query } = test;
  const label = id + " " + query;
  const known = round3.knownFalsePositives[id];
  assert.ok(checks.length, label + " missing evidence checks");
  if (known && bucket === "verified") {
    assert.deepEqual(checks, known, label + " changed failure signature");
    return false;
  }
  assert.equal(bucket, expected, label);
  assert.ok(!known, "XPASS " + label + " — retire its known failure to guard against recurrence");
  // A correct overall bucket alone can hide a missing certification or ban.
  if (test.expectedChecks) assert.deepEqual(checks, test.expectedChecks, label + " constraints");
  if (expected === "verified") assert.ok(checks.every(s => s.endsWith(":satisfied")), label);
  if (expected === "rejected") assert.ok(checks.some(s => s.endsWith(":not_satisfied")), label);
  if (expected === "potential") assert.ok(checks.some(s => /:(unknown|unverifiable)$/.test(s)), label);
  return true;
}

async function runRound3(engine, strict) {
  assert.equal(round3Cases.length, 32);
  assert.equal(new Set(round3Cases.map(t => t.id)).size, 32);
  assert.equal(new Set(round3Cases.map(t => t.key + "|" + t.query)).size, 32);
  assert.equal(new Set(round3Cases.map(t => t.key)).size, 8);
  for (const id of Object.keys(round3.knownFalsePositives)) {
    assert.ok(round3Cases.some(t => t.id === id && t.expected !== "verified"), "Invalid known failure " + id);
  }
  const outstanding = [];
  for (const test of round3Cases) {
    const { id, item, query, expected } = test;
    assert.equal(item.data_quality.level, "high", id);
    assert.equal(item.data_quality.recommendation_eligible, true, id);
    const entry = engine.evaluateEvidenceRecommendation(item, engine.parseRequirement(query));
    const result = await engine.createRecommendationService({ materials: [item] }).recommend(query);
    const { bucket } = entry;
    assert.ok(Object.hasOwn(groups, bucket) && Object.hasOwn(groups, expected), id);
    assert.equal(result.eligibleMaterialCount, 1, id);
    for (const [name, key] of Object.entries(groups)) {
      assert.equal(result.totals[name], Number(name === bucket), id);
      assert.deepEqual(Array.from(result.groups[key], row => row.material.id), name === bucket ? [item.id] : [], id);
    }
    assert.deepEqual(Array.from(result.rejectedMaterialIds), bucket === "rejected" ? [item.id] : [], id);
    assert.deepEqual(Array.from(result.recommendations, row => row.material.id), bucket === "rejected" ? [] : [item.id], id);
    const served = result.groups[groups[bucket]][0];
    assert.equal(served.bucket, bucket, id);
    assert.deepEqual(checksOf(served), checksOf(entry), id);
    if (!checkOutcome(test, bucket, checksOf(entry))) {
      outstanding.push(id);
      console.log((strict ? "FAIL " : "XFAIL ") + id + " expected " + expected + ", got " + bucket + " — " + query);
    }
  }
  console.log("Round 3 engine + service: 32 executed, " + (32 - outstanding.length) + " passed, " +
    outstanding.length + " unresolved false positives.");
  if (strict) assert.equal(outstanding.length, 0, "Unresolved cases: " + outstanding.join(", "));
}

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
  await runRound3(engine, process.argv.includes("--strict"));
}
module.exports = { cases, round3Cases, checkOutcome, checksOf, conflictingSpecimen };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
