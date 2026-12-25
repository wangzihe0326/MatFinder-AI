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
