const assert = require("node:assert/strict");
const {
  TEST_STANDARD_PATTERN,
  validateMaterialEvidence
} = require("../evidence-validator");

function validFixture() {
  const source = {
    sourceType: "official_datasheet",
    sourceTitle: "TEST FIXTURE ONLY — NOT A REAL DATASHEET",
    sourceUrl: "https://example.invalid/test-fixture-only",
    sourceDate: "2026-07-29"
  };
  return {
    id: "TEST-ONLY",
    evidence: {
      identity: {
        manufacturer: "TEST ONLY — NOT A REAL MANUFACTURER",
        brand: null,
        commercialGrade: "TEST-FIXTURE",
        materialFamily: "PC",
        verificationStatus: "verified",
        confidenceLevel: "high",
        lastVerifiedAt: "2026-07-29",
        sources: [{
          ...source,
          verificationStatus: "verified",
          confidenceLevel: "high"
        }]
      },
      properties: {
        density: [{
          propertyKey: "density",
          value: 1.2,
          unit: "g/cm3",
          testStandard: "ASTM D792",
          testCondition: "23 degC; dry specimen",
          valueType: "typical",
          verificationStatus: "verified",
          confidenceLevel: "high",
          source
        }]
      },
      certifications: []
    }
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function errorCodes(result) {
  return new Set(result.errors.map((entry) => entry.code));
}

const valid = validFixture();
assert.equal(validateMaterialEvidence(valid).valid, true, "A complete fixture should pass validation.");

assert.match("ASTM D638", TEST_STANDARD_PATTERN);
assert.match("ISO 527-1", TEST_STANDARD_PATTERN);
assert.match("GB/T 1040.2", TEST_STANDARD_PATTERN);
assert.doesNotMatch("D638", TEST_STANDARD_PATTERN);

const invalidUnit = clone(valid);
invalidUnit.evidence.properties.density[0].unit = "psi";
assert.ok(errorCodes(validateMaterialEvidence(invalidUnit)).has("unit_invalid"));

for (const [propertyKey, value, unit, expected] of [
  ["density", 1200, "kg/m3", true], ["density", 1200, "g/cm3", false],
  ["density", 1.2, "MPa", false], ["density", 1.2, "", false],
  ["tensile_strength", 0.06, "GPa", true], ["tensile_strength", 60, "K", false],
  ["hdt", 400, "K", true], ["hdt", 400, "degC", false],
  ["waterproof_sealing", "leak test passed", "1", true],
  ["electrical_insulation", "insulating", "1", true],
  ["electrical_conductivity", "conductive", "MPa", false]
]) {
  const fixture = clone(valid);
  const claim = fixture.evidence.properties.density[0];
  fixture.evidence.properties = { [propertyKey]: [{ ...claim, propertyKey, value, unit }] };
  assert.equal(validateMaterialEvidence(fixture).valid, expected, [propertyKey, value, unit].join(" "));
}

const { assessMaterialQuality } = require("../material-quality");
const { normalizePropertyEvidence, buildLegacyEvidence, comparisonReading } = require("../evidence-model");
function dimensionFixture(value, unit) {
  const material = clone(valid);
  material.category = "Plastics";
  const props = material.evidence.properties;
  for (const [propertyKey, n, u] of [["tensile_strength", value, unit], ["hdt", 125, "degC"],
    ["continuous_use_temperature", 100, "degC"]]) {
    props[propertyKey] = [{ ...props.density[0], propertyKey, value: n, unit: u }];
  }
  return material;
}

// Only an explicit yield measurement can supply this property. It never
// changes the four required quality keys, even with the same unit and source.
assert.equal(buildLegacyEvidence({ tensile: 82, yield_strength: 70 }).properties.yield_strength, undefined);
{
  const material = clone(valid);
  const props = material.evidence.properties;
  const measurement = { ...props.density[0], propertyKey: "yield_strength", testStandard: "ISO 527-1/-2",
    testCondition: "23 degC; 50 mm/min", value: 52, unit: "MPa" };
  for (const [value, unit, mpa] of [[52, "MPa", 52], [0.052, "GPa", 52], [52, "兆帕", 52], [1000, "psi", 6.894757293168]]) {
    const claim = { ...measurement, value, unit };
    props.yield_strength = [claim];
    assert.equal(comparisonReading("yield_strength", claim), mpa);
    const result = validateMaterialEvidence(material);
    assert.ok(result.valid);
    assert.deepEqual(result.warnings, []);
    assert.equal(assessMaterialQuality(material).level, "low");
  }
  for (const [value, unit] of [[null, "MPa"], [0, "MPa"], [-5, "MPa"], [true, "MPa"],
    ["yield", "MPa"], [Number.MAX_VALUE, "GPa"], [52, "K"], [52, ""]]) {
    props.yield_strength = [{ ...measurement, value, unit }];
    assert.ok(errorCodes(validateMaterialEvidence(material)).has("property_value_invalid"));
  }
  props.tensile_strength = [{ ...measurement, propertyKey: "tensile_strength", value: 92 }];
  props.yield_strength = [measurement, { ...measurement, testStandard: "ISO 527-1,-2", value: 0.052, unit: "GPa" }];
  assert.equal(validateMaterialEvidence(material).valid, true);
  assert.equal(assessMaterialQuality(material).level, "medium");
  props.yield_strength[1].value = 0.095;
  assert.equal(assessMaterialQuality(material).level, "quarantined");
  props.yield_strength[1].testCondition = "23 degC; 5 mm/min";
  assert.equal(assessMaterialQuality(material).level, "medium");
}

for (const [n, unit] of [[999, "K"], ["unknown", "MPa"], [true, "MPa"], [65, ""]]) {
  const bad = dimensionFixture(n, unit);
  assert.equal(validateMaterialEvidence(bad).valid, false, n + " " + unit);
  if (unit) {
    assert.equal(assessMaterialQuality(bad).recommendation_eligible, false, n + " " + unit);
  } else {
    // T26: keep unrelated, independently verified measurements available.
    // test-engineering-evidence.js separately rejects the unitless comparison.
    assert.equal(assessMaterialQuality(bad).level, "high");
    assert.ok(errorCodes(validateMaterialEvidence(bad)).has("unit_invalid"));
  }
}
for (const [n, unit] of [[65, "MPa"], [0.065, "GPa"], [9500, "psi"], [65, "兆帕"]]) {
  const good = dimensionFixture(n, unit);
  assert.equal(validateMaterialEvidence(good).valid, true, n + " " + unit);
  assert.equal(assessMaterialQuality(good).level, "high");
}
for (const [n, unit] of [[35, "MPa"], [0.035, "GPa"]]) {
  const mixed = dimensionFixture(65, "MPa");
  const claims = mixed.evidence.properties.tensile_strength;
  claims.push({ ...claims[0], value: n, unit });
  for (const order of [claims, claims.slice().reverse()]) {
    mixed.evidence.properties.tensile_strength = order;
    assert.equal(assessMaterialQuality(mixed).level, "quarantined");
  }
}

// F19: the quality gate must distinguish an interval from source disagreement.
function assertTensileQuality(level, readings) {
  const material = dimensionFixture(55, "MPa");
  const properties = material.evidence.properties;
  const claims = readings.map(reading => ({ ...properties.tensile_strength[0],
    testStandard: "ASTM D638", testCondition: "23°C", ...reading }));
  for (const order of [claims, claims.slice().reverse()]) {
    properties.tensile_strength = order;
    const quality = assessMaterialQuality(material);
    assert.equal(quality.level, level, JSON.stringify(readings));
    assert.equal(quality.issues.some(i => i.code === "property_source_conflict:tensile_strength"),
      level === "quarantined");
  }
}

const lower = { valueType: "minimum", value: 55 };
const upper = { valueType: "maximum", value: 75 };
assertTensileQuality("high", [lower, upper]);
assertTensileQuality("high", [lower, { ...upper, value: 0.075, unit: "GPa" }, { value: 70 }]);
assertTensileQuality("high", [lower, { ...upper, value: 0.055, unit: "GPa" }]);
assertTensileQuality("quarantined", [lower, { ...upper, value: 0.054, unit: "GPa" }]);
assertTensileQuality("quarantined", [lower, upper, { value: 54 }]);
assertTensileQuality("quarantined", [lower, upper, { value: 76 }]);
assertTensileQuality("quarantined", [lower, { ...lower, value: 75 }]);
assertTensileQuality("quarantined", [lower, { ...upper, conflictStatus: "conflicting" }]);
assertTensileQuality("high", [{ value: 35, state: "dry" }, { value: 65, state: "wet" }]);
assertTensileQuality("high", [{ value: 35, specimen: "1 mm" }, { value: 65, specimen: "4 mm" }]);
assertTensileQuality("quarantined", [{ value: 35, state: "DRY" }, { value: 65, state: "dry" }]);

// N04: 30% is inclusive, measured from the lower value in MPa. The importer
// exercises the same rule with stored flags removed before the JS calculation.
for (const [unit, scale] of [["MPa", 1], ["GPa", 0.001]]) {
  const at = value => ({ value: value * scale, unit });
  assertTensileQuality("high", [at(65), at(84.5)]);
  assertTensileQuality("quarantined", [at(65), at(84.501)]);
  assertTensileQuality("quarantined", [at(65), at(90)]);
  assertTensileQuality("quarantined", [{ value: 65, unit: "MPa" }, at(110)]);
}
assertTensileQuality("high", [lower, { value: 0.055, unit: "GPa" }]);
assertTensileQuality("quarantined", [upper, { value: 0.075001, unit: "GPa" }]);

const testRow = { property_key: "tensile_strength", value_numeric: 60, unit: "MPa",
  test_standard: "ASTM D638", test_condition: "23°C", value_type: "typical" };
for (const [state, specimen] of [["dry", "1 mm"], ["wet", "4 mm"]]) {
  const claim = normalizePropertyEvidence({ ...testRow, state, specimen, internal: "not public" });
  assert.deepEqual([claim.state, claim.specimen, claim.testCondition, claim.valueType],
    [state, specimen, "23°C", "typical"]);
  assert.ok(!Object.hasOwn(claim, "internal"));
}
const plain = normalizePropertyEvidence(testRow, { state: "dry", specimen: "4 mm" });
assert.ok(!Object.hasOwn(plain, "state") && !Object.hasOwn(plain, "specimen"));

const invalidRange = clone(valid);
invalidRange.evidence.properties.density[0].value = 9;
assert.ok(errorCodes(validateMaterialEvidence(invalidRange)).has("family_range_violation"));

const invalidStandard = clone(valid);
invalidStandard.evidence.properties.density[0].testStandard = "D792";
assert.ok(errorCodes(validateMaterialEvidence(invalidStandard)).has("test_standard_invalid"));

const missingUrl = clone(valid);
missingUrl.evidence.properties.density[0].source.sourceUrl = null;
assert.ok(errorCodes(validateMaterialEvidence(missingUrl)).has("source_url_missing"));

const missingIdentity = clone(valid);
missingIdentity.evidence.identity.manufacturer = null;
missingIdentity.evidence.identity.commercialGrade = null;
const identityErrors = errorCodes(validateMaterialEvidence(missingIdentity));
assert.ok(identityErrors.has("manufacturer_missing"));
assert.ok(identityErrors.has("commercial_grade_missing"));

const generated = clone(valid);
generated.evidence.properties.density[0].source.sourceType = "generated";
generated.evidence.properties.density[0].valueType = "estimated";
generated.evidence.properties.density[0].verificationStatus = "quarantined";
generated.evidence.properties.density[0].confidenceLevel = "quarantined";
assert.ok(errorCodes(validateMaterialEvidence(generated)).has("generated_source"));

process.stdout.write("Evidence quality validation tests passed.\n");
