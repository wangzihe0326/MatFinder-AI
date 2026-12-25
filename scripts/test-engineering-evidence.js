"use strict";
// Phase B. All values are synthetic. No catalog access or calls to a model.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../public/recommendation-engine.js"), "utf8"), context);
const engine = context.window.MatFinderAI;
const strength = "拉伸强度 ≥ 50 MPa";
function claim(value, extra = {}) {
  return { value, propertyKey: "tensile_strength", unit: "MPa", valueType: "typical",
    testStandard: "ASTM D638", testCondition: "23 degC; dry", verificationStatus: "verified",
    confidenceLevel: "high", source: { sourceUrl: "https://example.invalid/" + value,
      sourceTitle: "Synthetic " + value, sourceType: "manufacturer" }, ...extra };
}
function grade(claims, family = "PA66") {
  return { id: family, family, name: "Synthetic " + family, abbr: family,
    data_quality: { level: "high", recommendation_eligible: true },
    evidence: { properties: { tensile_strength: claims }, certifications: [] } };
}
const evaluate = (q, claims) => engine.evaluateEvidenceRecommendation(grade(claims), engine.parseRequirement(q));
const parse = q => engine.parseRequirement(q);
const has = (q, id) => parse(q).criteria.some(criterion => criterion.id === id);
async function run() {
  const mixed = [claim(55), claim(45), claim(60)];
  for (const claims of [mixed, [mixed[1], mixed[0], mixed[2]], [mixed[2], mixed[1], mixed[0]],
    [mixed[0], mixed[2], mixed[1]], [mixed[1], mixed[2], mixed[0]], [mixed[2], mixed[0], mixed[1]]]) {
    const r = evaluate(strength, claims);
    assert.equal(r.bucket, "potential", "F19: conflicts spanning the threshold cannot be verified");
    const row = r.requirementResults[0];
    assert.equal(row.status, "unverifiable");
    assert.equal(row.evidenceSources.length, 3);
    assert.deepEqual(row, evaluate(strength, mixed).requirementResults[0]);
  }
  for (const claims of [[claim(45), claim(55)], [claim(55), claim(45)]]) {
    assert.equal(evaluate(strength, claims).bucket, "potential");
  }
  const ctx = [claim(70), claim(45, { testCondition: "50 degC; dry" })];
  assert.equal(evaluate(strength + "，ASTM D638", ctx).bucket, "potential");
  assert.equal(evaluate(strength + "，ASTM D638，测试条件: 23°C", ctx).bucket, "verified");
  assert.equal(evaluate(strength + "，ASTM D638，测试条件: 50°C", ctx).bucket, "rejected");
  assert.equal(evaluate(strength + "，ASTM D638，测试条件: 23°C", [claim(70, { testCondition: "123 °C" })]).bucket, "potential");
  assert.equal(evaluate(strength + "，ISO 527", [claim(70, { testStandard: "ISO 527-2" })]).bucket, "potential");
  for (const extra of [{ valueType: "maximum" }, { valueType: "unknown" }, { valueType: "estimated" },
    { unit: "K" }, { unit: "" }, { confidenceLevel: "low" }, { conflictStatus: "conflicting" }]) {
    assert.equal(evaluate(strength, [claim(70, extra)]).bucket, "potential", JSON.stringify(extra));
  }
  assert.equal(evaluate(strength, [claim(70, { valueType: "minimum" })]).bucket, "verified");
  assert.equal(evaluate("拉伸强度不超过50 MPa", [claim(40, { valueType: "minimum" })]).bucket, "potential");
  for (const q of ["禁止使用 PC、PA66，拉伸强度 ≥ 50 MPa", "Exclude PC and PA66, tensile strength ≥ 50 MPa",
    "不要 PC 和 PA66，拉伸强度 ≥ 50 MPa", "avoid PA66, PC, tensile strength ≥ 50 MPa"]) {
    const materials = ["PA66", "PC", "PC/ABS", "PP", "PE"].map(f => grade([claim(60)], f));
    const r = await engine.createRecommendationService({ materials }).recommend(q);
    assert.deepEqual(Array.from(r.recommendations, x => x.material.id).sort(), ["PE", "PP"], q);
    assert.deepEqual(Array.from(r.rejectedMaterialIds).sort(), ["PA66", "PC", "PC/ABS"], q);
  }
  for (const q of ["无需透明", "不需要透明", "透明度不作要求", "transparency is not required", "no need for transparency"]) {
    assert.equal(evaluate(q + ", " + strength, [claim(70)]).bucket, "verified", q);
    assert.equal(has(q, "transparent"), false, q);
  }
  for (const q of ["不要求透明、阻燃", "无需透明和阻燃", "no need for transparency or flame retardancy"]) {
    assert.equal(evaluate(q + ", " + strength, [claim(70)]).bucket, "verified", q);
  }
  for (const [term, id] of [["flight component", "lightweight"], ["photo frame", "heat"], ["louver", "uv"],
    ["biological", "sustainable"], ["nuclear-free", "transparent"], ["热塑性塑料", "heat"], ["瓶盖夹具", "food"],
    ["导电塑料", "electrical"], ["non-conductive", "conductive"], ["not flexible", "flexible"]]) {
    assert.equal(has(term + ", " + strength, id), false, term);
  }
  assert.ok(has("导电塑料", "conductive"));
  assert.ok(has("non-conductive housing", "electrical"));
  assert.equal(evaluate("不使用含氟材料，" + strength, [claim(70)]).bucket, "potential");
  assert.equal(evaluate("必须满足特殊未知规范，" + strength, [claim(70)]).bucket, "potential");
  assert.equal(evaluate("优先透明，" + strength, [claim(70)]).bucket, "verified");
  assert.equal(evaluate("优先透明，" + strength, [claim(30)]).bucket, "rejected");
  assert.equal(engine.scoreMaterial(strength, grade([claim(70)])).bucket, "verified");
  assert.equal(engine.scoreMaterial(strength, grade([claim(30)])).bucket, "rejected", "Same ID, revised evidence");
  const pc = grade([claim(70)], "PC");
  const pcResult = part => engine.evaluateEvidenceRecommendation(pc, parse(part + "，" + strength));
  for (const part of ["不能使用 PC", "PC prohibited", "PC-free", "必须选用 PA66", "Only PA66"]) {
    assert.equal(pcResult(part).bucket, "rejected", part);
  }
  assert.equal(pcResult("必须选用 PC").bucket, "verified");
  for (const part of ["必须达到 IP67", "must meet IP67", "无需透明且必须阻燃",
    "Transparency not required but RoHS required", "must withstand 300 N", "无铅", "不含石棉"]) {
    assert.equal(pcResult(part).bucket, "potential", part);
  }
  assert.ok(has("无需透明且必须阻燃", "flame"));
  assert.equal(parse("Transparency not required but RoHS required").certificationRequirements[0].code, "RoHS");
  assert.ok(parse("RoHS, 必须无铅").unsupportedConstraints.length);
  assert.equal(evaluate("拉伸强度不得超过 50 MPa", [claim(70)]).bucket, "rejected");
  assert.equal(evaluate("拉伸强度需 ≥50 MPa，但不要求透明", [claim(40)]).bucket, "rejected");
  assert.equal(evaluate("TS >= 50 MPa, must meet IP67", [claim(70)]).bucket, "potential");
  assert.equal(evaluate("TS >= 50 MPa, 需通过 IP67", [claim(70)]).bucket, "potential");
  assert.equal(evaluate("拉伸强度至少 50 MPa，必须不含铅", [claim(70)]).bucket, "potential");
  const r = await engine.createRecommendationService({ materials: [grade([claim(70)])] }).recommend("无需透明");
  assert.equal(r.status, "needs_clarification");
  console.log("F07/F19/F20 conditions, permutations, intent, exclusions and revised evidence PASS");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
