// Offline synthetic evidence only. Check individual decisions, not just the final bucket.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/recommendation-engine.js"), "utf8"), context);
const engine = context.window.MatFinderAI;
const verified = {
  verificationStatus: "verified", confidenceLevel: "high",
  source: { sourceType: "manufacturer", sourceTitle: "Synthetic test only", sourceUrl: "https://example.invalid/fixture" }
};
const certificate = (certificationName, certificationStatus = "compliant", scope = "Grade: T-100") =>
  ({ ...verified, certificationName, certificationStatus, scope });
const property = (propertyKey, value, options = {}) => ({
  [propertyKey]: [{ ...verified, propertyKey, value, testStandard: "Fixture", testCondition: "23 °C", ...options }]
});
const tensile = property("tensile_strength", 70, { unit: "MPa", testStandard: "ISO 527", valueType: "typical" });
function evaluate(query, properties, certifications = [], extraIdentity = {}) {
  const item = {
    name: "Test", id: "TEST", ...extraIdentity,
    data_quality: { level: "high", confidence_level: "high", verification_status: "verified", recommendation_eligible: true },
    evidence: { identity: { commercialGrade: "T-100" }, properties, certifications }
  };
  return engine.evaluateEvidenceRecommendation(item, engine.parseRequirement(query));
}
let checks = 0;
function decision(result, key, status) {
  const row = result.requirementResults.find((r) => r.propertyKey === key ||
    (!r.propertyKey && r.requirement.startsWith(key)));
  assert.ok(row, "No result for " + key + " in " + JSON.stringify(result.requirementResults));
  assert.equal(row.status, status, key + " expected " + status + ", got " + JSON.stringify(row));
  if (status !== "satisfied") assert.notEqual(result.bucket, "verified", key);
  checks++;
}

// E119–128. Pending or absent proof is distinct from a verified negative decision.
for (const [status, expected] of [
  ["non-compliant", "not_satisfied"], ["not compliant", "not_satisfied"], ["expired", "not_satisfied"],
  ["pending approval; not yet approved", "unverifiable"], ["uncertified", "not_satisfied"],
  ["不合规", "not_satisfied"], ["尚未批准", "unverifiable"], ["compliant", "satisfied"], ["符合", "satisfied"],
  ["possibly compliant", "unverifiable"], ["approved pending review", "unverifiable"]
]) {
  const result = evaluate("RoHS, tensile strength at least 50 MPa", tensile, [certificate("RoHS", status)]);
  decision(result, "RoHS", expected);
  decision(result, "tensile_strength", "satisfied");
  if (expected === "satisfied") assert.equal(result.bucket, "verified");
}
for (const proof of [
  certificate("RoHS", "approved", "Grade: T-1000 only"),
  certificate("RoHS", "approved", ""), certificate("RoHS", "approved", "仅适用其他牌号"),
  { ...certificate("RoHS"), verificationStatus: "unverified" }, { ...certificate("RoHS"), source: {} }
]) decision(evaluate("RoHS", {}, [proof]), "RoHS", "unverifiable");
decision(evaluate("RoHS", {}, [certificate("Ro")]), "RoHS", "unknown");
for (const status of ["non-compliant", "not compliant", "expired"]) {
  decision(evaluate("RoHS", {}, [certificate("RoHS", status, "Unspecified scope")]), "RoHS", "not_satisfied");
}
decision(evaluate("RoHS", {}, [certificate("RoHS", "compliant", "Unspecified scope")]), "RoHS", "unverifiable");
decision(evaluate("FDA", {}, [certificate("FDA 21 CFR 177.1580", "approved", "other grade: X-200 only")]),
  "FDA", "unverifiable");
const conflicting = [certificate("RoHS"), certificate("RoHS", "noncompliant")];
for (const pair of [conflicting, [...conflicting].reverse()]) {
  decision(evaluate("RoHS", {}, pair), "RoHS", "unverifiable");
}
// Only explicit, whole-grade bindings count. A single matching word inside a
// restricted or unresolved scope is not a grant for every variant of that grade.
for (const scope of ["T-100", "Ｔ－１００", "Valid only for grade T-100", "Only grades X-200 and T-100",
  "仅适用于牌号 T-100、X-200", "牌号：T-100", "T-100 only", "仅限 T-100"]) {
  const result = evaluate("RoHS", {}, [certificate("RoHS", "compliant", scope)]);
  decision(result, "RoHS", "satisfied");
  assert.equal(result.bucket, "verified", scope);
}
for (const scope of ["Only grades T-1000 and T-100B", "Valid for grade T-100 except black",
  "T-100，仅限华北", "适用范围待确认", "pending", "all grades", "T-100 excluding X-200",
  "牌号：X-200 或 T-1000", "For grades X-200 and Z-300", "仅限 X-200", ["T-100"]]) {
  decision(evaluate("RoHS", {}, [certificate("RoHS", "compliant", scope)]), "RoHS", "unverifiable");
}
for (const scope of ["Excludes grade T-100", "All grades except X-200 and T-100",
  "T-100 excluded", "不适用于牌号 T-100", "仅限 T-100，排除 T-100"]) {
  decision(evaluate("RoHS", {}, [certificate("RoHS", "compliant", scope)]), "RoHS", "not_satisfied");
}
for (const name of ["RoHS pending approval", "RoHS not certified", "RoHS 仅限X-200", "RoHS 不合格"]) {
  decision(evaluate("RoHS", {}, [certificate(name)]), "RoHS", "unverifiable");
}
decision(evaluate("RoHS 2", {}, [certificate("RoHS 2.0")]), "RoHS", "satisfied");
decision(evaluate("RoHS 3", {}, [certificate("RoHS 2.0")]), "RoHS", "unverifiable");
decision(evaluate("FDA", {}, [certificate("FDA 21 CFR 177.1580")]), "FDA", "satisfied");
decision(evaluate("RoHS", {}, [certificate("RoHS")], { commercialGrade: "X-200" }), "RoHS", "unverifiable");
decision(evaluate("RoHS", {}, [certificate("RoHS", ["compliant"])]), "RoHS", "unverifiable");
decision(evaluate("RoHS", {}, [certificate(["RoHS"])]), "RoHS", "unverifiable");
for (const query of ["must reach 50 MPa tensile strength", "无需 RoHS", "RoHS is not required"]) {
  assert.equal(engine.parseRequirement(query).certificationRequirements.length, 0, query);
}
for (const [query, code] of [["REACH compliance", "REACH"], ["reach compliant", "REACH"],
  ["UL94 V0 housing", "UL 94"], ["ISO 10993 medical housing", "ISO 10993"]]) {
  assert.ok(engine.parseRequirement(query).certificationRequirements.some((r) => r.code === code), query);
}

// E116–118. UL 94 never supplies the tensile test standard. Require the requested class and thickness.
for (const [grade, expected] of [["V-0", "satisfied"], ["V-1", "not_satisfied"], ["HB", "not_satisfied"]]) {
  const result = evaluate("UL 94 V-0 required, tensile strength at least 50 MPa",
    { ...tensile, ...property("flame_rating", grade) }, [certificate("UL 94 " + grade, "certified")]);
  decision(result, "UL 94", expected);
  decision(result, "tensile_strength", "satisfied");
  if (expected === "satisfied") assert.equal(result.bucket, "verified");
}
for (const [suffix, expected] of [["", "unverifiable"], [" at 3 mm", "unverifiable"], [" at 1.50 mm", "satisfied"]]) {
  const result = evaluate("UL94 V0 at 1.5 mm", property("flame_rating", "V-0" + suffix),
    [certificate("UL 94 V-0" + suffix)]);
  decision(result, "UL 94", expected);
}

// Parse the complete result, not a target class mentioned in a failure or plan.
for (const [value, expected] of [
  ["未通过 V-0", "not_satisfied"], ["V-0 不符合", "not_satisfied"],
  ["V-0 test failed", "not_satisfied"], ["does not meet V-0", "not_satisfied"],
  ["failed to achieve V-0", "not_satisfied"], ["目标 V-0", "unverifiable"],
  ["V-0 not tested", "unverifiable"], ["V-0 awaiting approval", "unverifiable"],
  ["V-0 or V-1", "unverifiable"], ["V-0 at 1.5 mm, HB at 0.8 mm", "unverifiable"],
  ["V-0", "satisfied"], ["V0 (1.50 mm)", "satisfied"], ["阻燃等级：V-0", "satisfied"]
]) {
  const result = evaluate("UL 94 V-0, tensile strength at least 50 MPa",
    { ...tensile, ...property("flame_rating", value) }, [certificate("UL 94 " + value)]);
  decision(result, "flame_rating", expected);
  decision(result, "UL 94", expected);
  decision(result, "tensile_strength", "satisfied");
}
for (const [specimen, expected] of [["1.50 mm", "satisfied"], ["0.8 mm", "unverifiable"],
  ["1.5–3 mm", "unverifiable"], ["", "unverifiable"]]) {
  decision(evaluate("阻燃 V-0 1.5 mm", property("flame_rating", "V-0", { specimen })), "flame_rating", expected);
}
decision(evaluate("阻燃 V-0", property("flame_rating", "V-0", { testCondition: "1.5 mm; fail" })),
  "flame_rating", "not_satisfied");
decision(evaluate("阻燃 V-0", property("flame_rating", "not tested", { testCondition: "V-0" })),
  "flame_rating", "unverifiable");
for (const [scope, expected] of [
  ["Grade: T-100; V-0 at 1.5 mm", "satisfied"], ["Grade: X-200; V-0 at 1.5 mm", "unverifiable"],
  ["Grade: T-100; V-0 at 3.0 mm", "unverifiable"], ["Grade: T-100; HB at 1.5 mm", "not_satisfied"],
  ["Grade: T-100; V-0 fail at 1.5 mm", "not_satisfied"], ["Grade: T-100; target V-0 at 1.5 mm", "unverifiable"]
]) {
  decision(evaluate("UL 94 V-0 at 1.5 mm", property("flame_rating", "V-0 at 1.5 mm"),
    [certificate("UL 94", "certified", scope)]), "UL 94", expected);
}

// E098–110 and bilingual equivalents. Different properties cannot substitute for one another.
for (const [query, key, value, expected] of [
  ["transparent material", "transparency", "transparent", "satisfied"],
  ["透明材料", "transparency", "不透明", "not_satisfied"],
  ["transparent material", "transparency", "not transparent", "not_satisfied"],
  ["transparent material", "transparency", "translucent, not optical grade", "unverifiable"],
  ["chemical resistant material", "chemical_resistance", "not resistant to solvents", "not_satisfied"],
  ["chemical resistant material", "chemical_resistance", "poor", "not_satisfied"],
  ["chemical resistant material", "chemical_resistance", "good against water only; poor against acids", "unverifiable"],
  ["flexible material", "flexibility", "not flexible", "not_satisfied"],
  ["柔性材料", "flexibility", "柔性", "satisfied"],
  ["flame retardant housing", "flame_rating", "not flame retardant", "not_satisfied"],
  ["flame retardant housing", "flame_rating", "V-0", "satisfied"],
  ["V-0 flame retardant housing", "flame_rating", "V-1", "not_satisfied"],
  ["阻燃 V-0", "flame_rating", "HB", "not_satisfied"],
  ["V-0 flame retardant housing at 1.5 mm", "flame_rating", "V-0 at 3 mm", "unverifiable"]
]) decision(evaluate(query, property(key, value)), key, expected);
for (const [query, wrongKey, value] of [
  ["electrical insulation", "dielectric_constant", 12], ["密封", "flexibility", "flexible"],
  ["导电", "electrical_insulation", "insulating"], ["耐化学", "chemical_resistance", "good"]
]) {
  const row = evaluate(query, property(wrongKey, value));
  assert.ok(row.requirementResults.length, query);
  assert.notEqual(row.bucket, "verified", query);
}
for (const query of [
  "耐矿物油，矿物油密封，试验条件：23°C 24 h",
  "mineral oil resistant, seal for mineral oil, test condition: 23°C 24 h"
]) {
  const oil = { testCondition: "mineral oil; 23°C; 24 h" };
  const chemistry = property("chemical_resistance", "resistant to mineral oil", oil);
  const sealing = property("waterproof_sealing", "leak test passed in mineral oil", oil);
  const full = evaluate(query, { ...chemistry, ...sealing });
  decision(full, "chemical_resistance", "satisfied");
  decision(full, "waterproof_sealing", "satisfied");
  assert.equal(full.bucket, "verified");
  for (const condition of ["mineral oil; 23°C; 2 h", "mineral oil; 50°C; 24 h", "water; 23°C; 24 h"]) {
    const result = evaluate(query, { ...chemistry, ...property("waterproof_sealing", "leak test passed",
      { testCondition: condition }) });
    decision(result, "waterproof_sealing", "unverifiable");
  }
  const missing = evaluate(query, { ...chemistry, ...property("flexibility", "flexible") });
  assert.notEqual(missing.bucket, "verified");
}
console.log("Engineering certifications and qualitative evidence PASS (" + checks + " condition checks)");
