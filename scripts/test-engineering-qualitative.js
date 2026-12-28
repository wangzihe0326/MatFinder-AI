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
// F02. Canonicalise typography only. Matching the scheme is insufficient
// when the query identifies a directive or edition.
for (const [edition, variants] of [
  ["2011/65/EU", ["RoHS (2011/65/EU)", "rohs: 2011 / 65 / eu", "RoHS（2011／65／EU）", "2011/65/EU RoHS", "RoHS, 2011/65/EU"]],
  ["(EU) 2015/863", ["RoHS (EU) 2015/863", "rohs directive (eu) 2015 / 863", "RoHS（ＥＵ）2015／863",
    "RoHS（欧盟）2015/863", "RoHS合规 (EU) 2015/863"]]
]) {
  const label = "RoHS " + edition;
  for (const query of variants) {
    const generic = evaluate(query, {}, [certificate("RoHS")]);
    decision(generic, label, "unverifiable");
    assert.equal(generic.bucket, "potential", query);
    for (const name of [label, query]) {
      const yes = evaluate(query, {}, [certificate(name)]);
      decision(yes, label, "satisfied");
      assert.equal(yes.bucket, "verified", query);
      decision(evaluate(query, {}, [certificate(name, "noncompliant")]), label, "not_satisfied");
      decision(evaluate(query, {}, [certificate(name, "approved", "Grade: X-200")]), label, "unverifiable");
    }
    for (const other of ["RoHS 2.0", "RoHS 3.0", "RoHS 2011/651/EU", "RoHS (EU) 2015/8630"]) {
      decision(evaluate(query, {}, [certificate(other)]), label, "unverifiable");
    }
    const conflict = [certificate(label), certificate(query, "expired")];
    for (const pair of [conflict, [...conflict].reverse()]) {
      const result = evaluate(query, {}, pair);
      decision(result, label, "unverifiable");
      assert.equal(result.requirementResults[0].evidenceDetails.length, 2);
    }
    const combined = evaluate(query + " and tensile strength ≥ 50 MPa", tensile, [certificate(label)]);
    decision(combined, "tensile_strength", "satisfied");
    assert.equal(combined.requirementResults.length, 2);
    assert.equal(combined.bucket, "verified", query);
    const high = evaluate(query + " and tensile strength ≥ 80 MPa", tensile, [certificate(label)]);
    decision(high, "tensile_strength", "not_satisfied");
  }
}
for (const query of ["RoHS (2011/65/EC)", "RoHS 2011/65", "RoHS 4", "RoHS 3.1", "RoHS 未注明版本 2011/65/EU"]) {
  decision(evaluate(query, {}, [certificate("RoHS")]), "RoHS", "unverifiable");
}
decision(evaluate("RoHS 2.0 (2011/65/EU)", {}, [certificate("RoHS 2")]), "RoHS", "unverifiable");
decision(evaluate("RoHS 2011/65/EU + (EU) 2015/863", {}, [certificate("RoHS 2011/65/EU")]), "RoHS", "unverifiable");

// F20. Every named scheme needs its own evidence, independent of case,
// order, punctuation and the presence of another satisfied property.
for (const query of ["必须符合RoHS和reach", "RoHS and reach", "rohs + ReAcH", "ROHS、reach", "RoHS / reach",
  "reach and RoHS", "RoHS & REACH", "reach, rohs", "RoHS与reach双认证", "必须满足ＲｏＨＳ及ｒｅａｃｈ",
  "RoHS and reach both required", "符合RoHS及reach的材料"]) {
  const rohs = certificate("RoHS"), reach = certificate("REACH");
  const missing = evaluate(query, {}, [rohs]);
  assert.equal(missing.requirementResults.length, 2, query);
  decision(missing, "RoHS", "satisfied");
  decision(missing, "REACH", "unknown");
  decision(evaluate(query, {}, [reach]), "RoHS", "unknown");
  decision(evaluate(query, {}, [rohs, certificate("REACH", "pending")]), "REACH", "unverifiable");
  decision(evaluate(query, {}, [rohs, certificate("REACH", "noncompliant")]), "REACH", "not_satisfied");
  for (const proofs of [[rohs, reach], [reach, rohs]]) {
    const both = evaluate(query, {}, proofs);
    assert.equal(both.bucket, "verified", query);
    decision(both, "RoHS", "satisfied");
    decision(both, "REACH", "satisfied");
  }
}
const regulations = "RoHS (EU) 2015/863 and reach, tensile strength ≥50 MPa";
const exactCertificate = certificate("RoHS (EU) 2015/863");
decision(evaluate(regulations, tensile, [exactCertificate]), "REACH", "unknown");
assert.equal(evaluate(regulations, tensile, [exactCertificate, certificate("REACH")]).bucket, "verified");
for (const query of ["must REACH 50 MPa", "RoHS and reach 50 MPa tensile strength",
  "RoHS and reach a tensile strength of at least 50 MPa", "RoHS, must reach at least 50 MPa", "must REACH the target",
  "RoHS, 无需 REACH", "RoHS, reach is not required"]) {
  assert.ok(!engine.parseRequirement(query).certificationRequirements.some(r => r.code === "REACH"), query);
}
assert.equal(engine.parseRequirement("RoHS 2 MPa tensile strength").numericConstraints[0].value, 2);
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
for (const [testCondition, expected] of [
  ["width 4 mm", "unverifiable"], ["4 mm/min", "unverifiable"], ["80 × 10 × 4 mm", "unverifiable"],
  ["thickness 4 mm, width 10 mm", "satisfied"], ["宽度4毫米，厚度1毫米", "unverifiable"]
]) {
  decision(evaluate("阻燃 V-0 厚度4 mm", property("flame_rating", "V-0", { testCondition })), "flame_rating", expected);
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
// F07. Check the separate constraints, not just rejection of a single grade.
function families(query, excluded, required = []) {
  const parsed = engine.parseRequirement(query);
  assert.deepEqual(Array.from(parsed.exclusions).sort(), [...excluded].sort(), query);
  assert.deepEqual(Array.from(parsed.requiredFamilies).sort(), [...required].sort(), query);
  assert.equal(parsed.unsupportedConstraints.length, 0, query);
  return parsed;
}
function familyResult(query, family, expected, measurements = tensile) {
  const result = evaluate(query, measurements, [], { family });
  assert.equal(result.bucket, expected, query + " / " + family + " / " + JSON.stringify(result.requirementResults));
  checks++;
}
// F22. The same exclusion must survive the transition to engineering
// screening. A passing tensile measurement must not override it.
for (const phrase of [
  "手机外壳，不接受ABS", "phone case ABS should be avoided", "手机外壳，ABS不可接受", "手机外壳，ABS不接受",
  "手机外壳，ABS除外", "手机外壳，不能接受丙烯腈-丁二烯-苯乙烯", "phone case ABS is unacceptable",
  "phone case ABS excluded", "phone case ABS is not accepted", "phone case acrylonitrile butadiene styrene should be avoided",
  "phone case, prefer PC and ABS should be avoided", "phone case prefer PC and ABS is unacceptable",
  "手机外壳，拒绝使用ＡＢＳ", "phone case, avoid ABS and prefer PC"
]) {
  const query = phrase + ", tensile strength ≥50 MPa";
  families(query, ["ABS"]);
  for (const family of ["ABS", "PC/ABS", "GF-ABS", "MABS", "PC/MABS"]) familyResult(query, family, "rejected");
  for (const family of ["PC", "PP"]) familyResult(query, family, "verified");
}
for (const phrase of ["phone case neither PC nor ABS", "phone case ABS and PC are not accepted", "手机外壳，PC与ABS均不可接受"]) {
  const query = phrase + ", tensile strength ≥50 MPa";
  families(query, ["PC", "ABS"]);
  for (const family of ["PC", "ABS", "PC/ABS"]) familyResult(query, family, "rejected");
  familyResult(query, "PP", "verified");
}
familyResult("ABS required, tensile strength ≥50 MPa", "MABS", "rejected");
familyResult("不接受尼龙六六，拉伸强度≥50 MPa", "PA66", "rejected");
familyResult("不接受尼龙六六，拉伸强度≥50 MPa", "PA6", "verified");
console.log("F22 bilingual family exclusions, permitted alternatives and modified ABS PASS");
for (const prefix of [
  "优先 PC 并禁止使用 PA66", "优先使用 PC 且不接受尼龙66", "优先 PC 和 PA66 不可用",
  "prefer ABS and PA66 is banned", "PC preferred and nylon 6,6 is prohibited",
  "prefer PC and PA66 must not be used", "PA66 is banned and PC preferred",
  "prefer PC and do not use PA66", "prefer PC but PA66 should be avoided",
  "prefer PC and do not allow PA66", "prefer PC and no PA66", "优先 PC 不接受 PA66",
  "优先聚碳酸酯并不使用尼龙66", "优先PC并不含PA66", "优先PC且不能含有聚酰胺66",
  "prioritize PC and PA66 is banned", "prefer PC and not PA66", "优先PC不要PA66",
  "prefer PC without PA66", "prefer PC and PA66-free", "prefer PC free of PA66",
  "prefer PC and ban PA66", "prefer PC and prohibit nylon 6/6", "优先PC且拒绝PA66", "优先PC并不采用PA66"
]) {
  const query = prefix + ", tensile strength ≥50 MPa";
  const parsed = families(query, ["PA66"]);
  assert.equal(parsed.preferences.length, 1, query);
  assert.doesNotMatch(parsed.preferences[0], /PA66|nylon|尼龙/i);
  for (const f of ["PA66", "PA66+GF30", "PC/PA66", "PA66GF30", "Nylon 6,6"]) familyResult(query, f, "rejected");
  for (const f of ["PC", "ABS", "PA6", "PP"]) familyResult(query, f, "verified");
}
for (const prefix of [
  "avoid PC, PA66 and ABS resins", "禁用 PC，PA66 或 ABS 材料", "禁用 PC，尼龙66 以及 ABS 树脂",
  "exclude PC grades, PA66, and ABS plastics", "PC, PA66 and ABS materials are not allowed",
  "禁止 PC、PA66 和 ABS", "聚碳酸酯，PA66 与 ABS 均不可用", "禁用 PC，PA66/ABS混合料"
]) {
  const query = prefix + "，拉伸强度≥50 MPa";
  families(query, ["PC", "PA66", "ABS"]);
  for (const f of ["PC", "PA66", "ABS", "PC/ABS", "PA66-GF30"]) familyResult(query, f, "rejected");
  familyResult(query, "PP", "verified");
}
for (const query of [
  "推荐拉伸强度≥50 MPa的PC材料", "PC tensile strength ≥50 MPa", "聚碳酸酯拉伸强度至少50 MPa",
  "PC resin with tensile strength ≥50 MPa", "tensile strength ≥50 MPa for PC grades",
  "只接受 PC，拉伸强度≥50 MPa", "PC required, tensile strength ≥50 MPa",
  "推荐符合拉伸强度≥50 MPa 的聚碳酸酯材料", "请找 PC，拉伸强度≥50 MPa",
  "require PC, tensile strength ≥50 MPa", "使用 PC，拉伸强度≥50 MPa", "只要PC，拉伸强度≥50 MPa",
  "只采用PC，拉伸强度≥50 MPa", "仅使用 PC，拉伸强度≥50 MPa", "必须选PC，拉伸强度≥50 MPa"
]) {
  families(query, [], ["PC"]);
  familyResult(query, "PC", "verified");
  familyResult(query, "PA66", "rejected");
  familyResult(query, "PC/ABS", "potential");
  familyResult(query, "", "potential");
}
for (const prefix of ["PC is not required and PA66 is banned", "不要求 PC 并且禁用 PA66",
  "不要求透明并禁止使用 PA66", "PC not prohibited but PA66 is disallowed"]) {
  const query = prefix + "，拉伸强度≥50 MPa";
  const parsed = families(query, ["PA66"]);
  assert.equal(parsed.waived.length, 1, query);
  familyResult(query, "PC", "verified");
  familyResult(query, "PA66", "rejected");
}
for (const prefix of ["prefer not to use PC", "尽量不用 PC", "PC is optional", "PC is not required",
  "PC is permitted", "PC not prohibited", "不要求 PC", "优先 PC", "prefer PC or ABS", "do not ban PC", "不排除 PC",
  "PC is not excluded", "PC should not be avoided", "do not reject PC"]) {
  const query = prefix + "，拉伸强度≥50 MPa";
  families(query, []);
  familyResult(query, "PC", "verified");
  familyResult(query, "PA66", "verified");
}
for (const q of ["PC or ABS, tensile strength ≥50 MPa", "禁用 PA66 和 XYZ，拉伸强度≥50 MPa"]) {
  familyResult(q, "PP", "potential");
}
for (const q of ["优先 PC 并禁止 PA66 且拉伸强度 ≥50 MPa",
  "prefer PC and PA66 is prohibited and tensile strength ≥50 MPa",
  "PA66 banned and PC permitted, tensile strength ≥50 MPa"]) {
  families(q, ["PA66"]);
  familyResult(q, "PC", "verified");
  familyResult(q, "PA66", "rejected");
}
familyResult("禁用PA66，拉伸强度≥50 MPa", "PA", "potential");
familyResult("ban PA66, tensile strength ≥50 MPa", "PA66", "rejected");
familyResult("禁用尼龙6/6，拉伸强度≥50 MPa", "PA6", "verified");
familyResult("PA66 restricted, tensile strength ≥50 MPa", "PA66", "potential");
familyResult("禁用PA66，拉伸强度≥50 MPa", "PA6", "verified");
familyResult("禁用PA66，拉伸强度≥50 MPa", "Polyamide 66", "rejected");
familyResult("禁用PC，拉伸强度≥50 MPa", "PCTG", "potential");
familyResult("禁用PC，拉伸强度≥50 MPa", "PEEK", "verified");
familyResult("avoid PC, PA66 and XYZ resins, tensile strength ≥50 MPa", "PA66", "rejected");
familyResult("avoid PC, PA66 and XYZ resins, tensile strength ≥50 MPa", "PP", "potential");
for (const q of ["禁用PA66，PC及ABS塑料且拉伸强度≥50 MPa", "avoid PA66, PC and ABS resins and tensile strength ≥50 MPa"]) {
  families(q, ["PA66", "PC", "ABS"]);
  familyResult(q, "PC", "rejected");
  familyResult(q, "PP", "verified");
  familyResult(q, "PP", "rejected", property("tensile_strength", 30, { unit: "MPa", valueType: "typical" }));
}
console.log("Engineering certifications and qualitative evidence PASS (" + checks + " condition checks)");
