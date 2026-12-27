"use strict";

// Offline regression pairs. All evidence below is synthetic and stays in memory.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../public/recommendation-engine.js"), "utf8"), context);
const engine = context.window.MatFinderAI;
let checks = 0;
function numbers(query) {
  return engine.parseRequirement(query).numericConstraints;
}
function expectOne(query, propertyKey, op, value, upper) {
  const list = numbers(query);
  assert.equal(list.length, 1, query);
  const [bound] = list;
  assert.equal(bound.propertyKey, propertyKey, query);
  assert.equal(bound.op, op, query);
  assert.ok(Math.abs(bound.value - value) < 1e-6, query);
  assert.equal(bound.upper, upper, query);
  assert.ok(!bound.issue, query);
  assert.ok(bound.raw, query);
  checks++;
  return bound;
}
function reading(propertyKey, value, unit, overrides = {}) {
  const isHdt = propertyKey === "hdt";
  return {
    propertyKey, value, unit, valueType: "typical", verificationStatus: "verified", confidenceLevel: "high",
    testStandard: isHdt ? "ASTM D648" : "ASTM D638", testCondition: isHdt ? "1.8 MPa" : "23 degC",
    source: { sourceType: "manufacturer", sourceTitle: "Fixture only", sourceUrl: "https://example.invalid/fixture" },
    ...overrides
  };
}
function evaluateProperties(query, properties) {
  const fixture = {
    id: "synthetic", name: "Synthetic",
    data_quality: { level: "high", confidence_level: "high", verification_status: "verified", recommendation_eligible: true },
    evidence: { properties }
  };
  return engine.evaluateEvidenceRecommendation(fixture, engine.parseRequirement(query));
}
function evaluate(query, propertyKey, value, unit, overrides) {
  return evaluateProperties(query, { [propertyKey]: [reading(propertyKey, value, unit, overrides)] });
}

const strength = "tensile_strength";
const heat = "continuous_use_temperature";
for (const [op, zh, en, expected] of [
  [">=", "不低于", "at least", [false, true, true]],
  [">", "大于", "greater than", [false, false, true]],
  ["=", "等于", "equal to", [false, true, false]],
  ["<", "低于", "below", [true, false, false]],
  ["<=", "不超过", "no more than", [true, true, false]]
]) {
  for (const query of [`拉伸强度${zh}50 MPa`, `tensile strength ${en} 50 MPa`, `TS ${op} 50 MPa`]) {
    expectOne(query, strength, op, 50);
    for (const [i, value] of [49.9, 50, 50.1].entries()) {
      const entry = evaluate(query, strength, value, "MPa");
      assert.equal(entry.bucket, expected[i] ? "verified" : "rejected", query + " @ " + value);
      assert.equal(entry.requirementResults.find(r => r.propertyKey === strength).status,
        expected[i] ? "satisfied" : "not_satisfied");
      checks++;
    }
  }
}
for (const [query, key, op, value, upper] of [
  ["TS ≥ 0.05 GPa", strength, ">=", 50],
  ["TS [50, 80] MPa", strength, "range", 50, 80],
  ["TS < = 50 MPa", strength, "<=", 50],
  ["抗拉强度不低于60 兆帕", strength, ">=", 60],
  ["must reach 50 MPa tensile strength", strength, ">=", 50],
  ["tensile strength at least 8000 psi", strength, ">=", 55.1580583],
  ["拉伸强度 50~80 MPa", strength, "range", 50, 80],
  ["tensile strength between 0.05 GPa and 80 MPa", strength, "range", 50, 80],
  ["密度不超过1300 kg/m³", "density", "<=", 1.3],
  ["density < 1.25 g/cm3", "density", "<", 1.25],
  ["连续使用温度 ≤ 90℃", heat, "<=", 90],
  ["continuous use temperature 200°F", heat, ">=", 93.3333333],
  ["长期使用温度 400K", heat, ">=", 126.85],
  ["耐温100度以上", heat, ">=", 100],
  ["一百度高温", heat, ">=", 100],
  ["HDT at least 250 °F", "hdt", ">=", 121.1111111],
  ["玻璃化转变温度高于140°C", "glass_transition_temperature", ">", 140],
  ["Tg above 140 °C", "glass_transition_temperature", ">", 140],
  ["熔点高于 220°C", "melting_temperature", ">", 220],
  ["melting point above 220°C", "melting_temperature", ">", 220],
  ["注塑加工温度 280°C", "processing_temperature", ">=", 280],
  ["弯曲强度不低于 90 MPa", "flexural_strength", ">=", 90],
  ["弯曲模量 2300 MPa", "flexural_modulus", ">=", 2300],
  ["tensile modulus above 2000 MPa", "tensile_modulus", ">", 2000],
  ["压缩强度 80 MPa", "compressive_strength", ">=", 80],
  ["屈服强度 60 MPa", "yield_strength", ">=", 60],
  ["冲击强度不低于 60 kJ/m²", "impact_strength", ">=", 60]
]) expectOne(query, key, op, value, upper);
for (const [query, low, high] of [
  ["使用温度 80-120°C", 80, 120], ["工作温度范围 -40°C 到 120°C", -40, 120], ["operating from -20 to 80 °C", -20, 80]
]) {
  const [bound] = numbers(query);
  assert.equal(bound.op, "range");
  assert.equal(bound.value, low);
  assert.equal(bound.upper, high);
  assert.notEqual(evaluate(query, heat, 110, "degC").bucket, "verified");
  checks++;
}
for (const query of [
  "热变形温度在 1.8 MPa 载荷下不低于 120°C",
  "HDT ≥ 120℃ at 1.8 MPa",
  "HDT 1.8 MPa ≥ 120 °C",
  "HDT under 1.8 MPa 120 °C",
  "HDT at 1.8 MPa, 120 °C",
  "热变形温度不低于 120°C，测试条件: 1.8 MPa"
]) {
  assert.equal(expectOne(query, "hdt", ">=", 120).loadMpa, 1.8);
  assert.equal(evaluate(query, "hdt", 125, "degC").bucket, "verified", query);
  assert.equal(evaluate(query, "hdt", 125, "degC", {testCondition: "0.45 MPa"}).bucket, "potential", query);
}
assert.equal(expectOne("HDT (1.82 MPa) at least 120 °C", "hdt", ">=", 120).loadMpa, 1.82);
// F01. A high result at a different load, under a different standard or
// on a different test bar cannot establish compliance with a named ISO method.
const hdtDecision = (query, testCondition, testStandard = "ISO 75-1/-2") =>
  evaluate(query, "hdt", 111, "degC", { testStandard, testCondition }).bucket;
for (const [q, method, pressure] of [
  ["HDT A ≥110°C", "A", 1.8], ["HDT/A ≥110°C", "A", 1.8], ["HDT-B ≥110°C", "B", 0.45],
  ["HDT (C) ≥110°C", "C", 8], ["热变形温度 B 法至少 110℃", "B", 0.45],
  ["HDT method A ≥110°C at 1800 kPa", "A", 1.8], ["HDT B @ 450 kPa >= 110°C", "B", 0.45],
  ["HDT ≥110℃，A法", "A", 1.8], ["HDT ≥110℃，Method A", "A", 1.8],
  ["HDT（方法：A）≥110℃", "A", 1.8], ["HDT ≥110℃，按 HDT A 升序", "A", 1.8]
]) {
  const bound = expectOne(q, "hdt", ">=", 110);
  assert.equal(bound.hdtMethod, method);
  assert.equal(bound.loadMpa, pressure);
  for (const load of [1.8, 0.45, 8]) {
    assert.equal(hdtDecision(q, load + " MPa"), load === pressure ? "verified" : "potential", q);
  }
  assert.equal(hdtDecision(q, pressure + " MPa", "ASTM D648"), "potential");
  assert.equal(hdtDecision(q, pressure + " MPa", "ISO 75-2:2013"), "verified");
  assert.equal(hdtDecision(q, "dry"), "potential");
}
for (const q of ["HDT A/B ≥110°C", "HDT D ≥110°C", "HDT A ≥110°C at 0.45 MPa",
  "HDT B ≥110°C，负荷 1.8 MPa", "HDT A ≥110°C (ASTM D648)", "HDT B ≥110°C at 0.455 MPa",
  "HDT A ≥110°C at 1.82 MPa", "HDT A ≥110°C at 1.8 MPa and 0.45 MPa",
  "HDT A or B ≥110°C", "HDT A ≥110°C，HDT B ≥110°C", "HDT A及B ≥110°C",
  "HDT A ≥110°C，B法", "HDT A ≥110°C，按 HDT B 降序", "HDT ≥110℃ @ 0.45 MPa，按 HDT A 升序"]) {
  for (const load of ["0.45 MPa", "1.80 MPa"]) assert.notEqual(hdtDecision(q, load), "verified", q);
}
const hdtA = "HDT A ≥110°C";
assert.equal(hdtDecision(hdtA, "1.80 MPa; method B"), "potential");
assert.equal(hdtDecision(hdtA, "1.80 MPa，方法 B"), "potential");
assert.equal(hdtDecision(hdtA, "1.80 MPa; test method: B"), "potential");
assert.equal(hdtDecision(hdtA, "1.80 MPa", "ISO 75-B"), "potential");
assert.equal(hdtDecision(hdtA, "1.8 MPa, 0.45 MPa"), "potential");
assert.equal(hdtDecision(hdtA, "1.8 MPa", "ISO 75-3"), "potential");
assert.equal(hdtDecision(hdtA + ", ISO 75-1/-2", "1.8 MPa"), "verified");
assert.equal(hdtDecision(hdtA, "1.8 MPa", "ISO 75-1,-2"), "verified");
assert.equal(hdtDecision("热变型温度 A 法 ≥ 110 °C，ISO 75-1, -2", "1.8 MPa"), "verified");
assert.equal(hdtDecision("Temperature of deflection under load B ≥ 110 °C", "1.8 MPa"), "potential");
assert.equal(hdtDecision("Temperature of deflection under load B ≥ 110 °C", "0.45 MPa", "ISO 75-1, -2"), "verified");
assert.equal(hdtDecision(hdtA, "1.8 MPa", "ISO 75-1,-3"), "potential");
assert.equal(hdtDecision(hdtA + ", ISO 75-2:2013", "1.8 MPa", "ISO 75-2:2019"), "potential");
assert.equal(hdtDecision(hdtA + ", 4 mm", "1.8 MPa, 1.5 mm"), "potential");
assert.equal(hdtDecision("HDT at least 110 °C", "0.45 MPa", "ASTM D648"), "verified");
assert.equal(hdtDecision("HDT a minimum of 110 °C", "0.45 MPa", "ASTM D648"), "verified");
console.log("F01 named ISO HDT methods, pressure conflicts, standards and specimen isolation PASS");
assert.equal(evaluate("HDT 1.8 MPa ≥150°C", "hdt", 125, "degC").bucket, "rejected");
assert.equal(evaluate("拉伸强度大于63 MPa", strength, 63, "MPa").bucket, "rejected");
assert.equal(evaluate("拉伸强度不低于50 MPa", strength, 0.06, "GPa").bucket, "verified");
assert.equal(evaluate("拉伸强度不低于50 MPa", strength, 6000, "psi").bucket, "rejected");
assert.equal(evaluate("连续使用温度不低于150°C", heat, 400, "K").bucket, "rejected");
for (const unit of ["", "K", "MPa/m", "unlisted"]) {
  assert.notEqual(evaluate("拉伸强度不低于50 MPa", strength, 70, unit).bucket, "verified", unit);
}
for (const query of [
  "TS ≥50", "拉伸强度不低于50°C", "HDT 1.8 MPa", "拉伸强度 > 80-50 MPa", "TS >= 50 MPa以下",
  "TS 50 MPa < ", "TS = x > 50 MPa", "HDT 120°C at 1.8 MPa and 0.45 MPa",
  "拉伸强度 ≠ 50 MPa", "拉伸强度 ≥ 50 MPa 或 < 20 MPa", "TS 1.2.3 MPa", "TS 1e3 MPa"
]) {
  assert.ok(numbers(query).some(bound => bound.issue), query);
  assert.notEqual(evaluate(query, strength, 70, "MPa").bucket, "verified", query);
  checks++;
}
const pair = numbers("TS ≥ 60 MPa, 耐温100℃");
assert.deepEqual(Array.from(pair, b => [b.propertyKey, b.value]), [[strength, 60], [heat, 100]]);
const double = numbers("拉伸强度 > 50 MPa 且 ≤ 80 MPa");
assert.deepEqual(Array.from(double, b => [b.op, b.value]), [[">", 50], ["<=", 80]]);
assert.deepEqual(Array.from(numbers("50 MPa < TS ≤ 80 MPa"), b => [b.op, b.value]), [[">", 50], ["<=", 80]]);
assert.equal(numbers("耐矿物油，矿物油密封，试验条件：23°C 24 h").length, 0);
assert.equal(numbers("mineral oil resistant, seal for mineral oil, test condition: 23°C 24 h").length, 0);
const contextPair = numbers("拉伸强度 60 MPa，ASTM D638，测试条件：23°C；HDT 120°C，ASTM D648，测试条件：1.8 MPa");
assert.deepEqual(Array.from(contextPair, b => [b.testStandard, b.testCondition, b.loadMpa]),
  [["ASTM D638", "23°C", undefined], ["ASTM D648", undefined, 1.8]]);
assert.equal(evaluate("拉伸强度 > 50 MPa 且 ≤ 80 MPa", strength, 85, "MPa").bucket, "rejected");

// F04. Check both the decision at the boundary and its direction. A parser
// that blocks every unfamiliar sentence would fail the positive controls.
for (const phrase of [
  "cannot exceed 50 MPa", "must not exceed 50 MPa", "can't exceed 50 MPa",
  "shall not exceed 50 MPa", "must not be greater than 50 MPa", "never exceed 50 MPa",
  "may not be above 50 MPa", "up to 50 MPa", "50 MPa max", "50 MPa maximum",
  "50 MPa at most", "50 MPa or lower", "limited to 50 MPa", "capped at 50 MPa",
  "50 MPa封顶", "50 MPa，封顶", "以50 MPa为上限", "50 MPa作为上界", "50,000 kPa封顶",
  "0.05 GPa cap", "50 MPa, at most", "cap of 50 MPa", "cap 50 MPa", "ceiling: 50 MPa",
  "50 MPa upper limit", "50 MPa as the ceiling",
  "不得超过 50 MPa", "上限为 50 MPa", "最高 50 MPa", "最大 50MPa", "不可以超过50 MPa",
  "不应该超过50 MPa", "上界 50 MPa", "最大允许值 50 MPa"
]) {
  const query = "tensile strength " + phrase;
  expectOne(query, strength, "<=", 50);
  for (const value of [49, 50, 51]) {
    assert.equal(evaluate(query, strength, value, "MPa").bucket, value <= 50 ? "verified" : "rejected", query);
    checks++;
  }
}
expectOne("TS cannot fall below 50 MPa", strength, ">=", 50);
expectOne("TS 50 MPa at least", strength, ">=", 50);
for (const q of ["密度1.05 g/cm³封顶", "密度 1050 kg/m³ 为上限", "density 1.05 g/cm3 upper bound"]) {
  expectOne(q, "density", "<=", 1.05);
  for (const value of [1049, 1050, 1051]) {
    assert.equal(evaluate(q, "density", value, "kg/m3").bucket, value <= 1050 ? "verified" : "rejected", q);
    checks++;
  }
}
for (const q of ["TS 50 MPa max or higher", "TS ≥50 MPa max", "TS ≤50 MPa minimum", "拉伸强度限值：50 MPa",
  "拉伸强度≥50 MPa封顶", "TS 50 MPa以上封顶", "TS at least 50 MPa, capped", "拉伸强度50封顶"]) {
  assert.notEqual(evaluate(q, strength, 50, "MPa").bucket, "verified", q);
}

// F05. A typical reading cannot establish a guarantee in either direction.
for (const [query, kind, value] of [
  ["拉伸强度须保证不低于50 MPa", "minimum", 55],
  ["拉伸强度的最小值≥50 MPa", "minimum", 55],
  ["拉伸强度≥50 MPa，要求保证值", "minimum", 55],
  ["tensile strength minimum value ≥ 50 MPa", "minimum", 55],
  ["guarantee tensile strength ≥ 50 MPa", "minimum", 55],
  ["保证拉伸强度 ≤ 50 MPa", "maximum", 45],
  ["tensile strength 50 MPa max, guaranteed", "maximum", 45]
]) {
  assert.ok(numbers(query)[0].guaranteed);
  assert.equal(evaluate(query, strength, value, "MPa").bucket, "potential");
  assert.equal(evaluate(query, strength, value, "MPa", { valueType: kind }).bucket, "verified");
  assert.match(engine.describeNumeric(numbers(query)[0], "zh"), /保证值/);
}

// A value-kind clause binds to its own property. Do not substitute a typical
// reading (even a very favorable one) or the opposite end of an interval.
for (const [kind, phrases] of [
  ["minimum", ["拉伸强度≥50 MPa，只接受最小值", "tensile strength ≥50 MPa, minimum values only",
    "拉伸强度至少50 MPa；仅取最小值", "最小保证值，拉伸强度≥50 MPa", "TS ≥50 MPa, min. values only",
    "TS ≥ 0.05 GPa; only accept the minimum", "minimum readings only, TS ≥ 50 MPa",
    "TS ≥50 MPa, minimum data only", "TS ≥50 MPa, minimum acceptable values only"]],
  ["maximum", ["拉伸强度50 MPa封顶，只接受最大值", "TS ≤ 50 MPa, maximum values only",
    "TS 50 MPa, max only", "maximum guaranteed value, TS ≤50000 kPa"]]
]) {
  const minimum = kind === "minimum";
  for (const q of phrases) {
    const bound = expectOne(q, strength, minimum ? ">=" : "<=", 50);
    assert.equal(bound.valueType, kind, q);
    assert.ok(bound.guaranteed, q);
    assert.ok(engine.describeNumeric(bound, "en").includes("guaranteed " + kind), q);
    assert.ok(engine.describeNumeric(bound, "zh").includes(minimum ? "最小保证值" : "最大保证值"), q);
    for (const value of [49, 50, 51]) {
      const pass = minimum ? value >= 50 : value <= 50;
      assert.equal(evaluate(q, strength, value * 1000, "kPa", { valueType: kind }).bucket, pass ? "verified" : "rejected", q);
      checks++;
    }
    for (const valueType of [undefined, "unknown", "typical", minimum ? "maximum" : "minimum"]) {
      assert.equal(evaluate(q, strength, minimum ? 75 : 25, "MPa", { valueType }).bucket, "potential", q);
      checks++;
    }
  }
}
for (const q of ["TS ≥ 50 MPa, minimum values only, maximum values only", "TS 50 MPa，最小值和最大值",
  "TS 50 MPa, guaranteed typical value", "TS ≤ 50 MPa, minimum values only", "TS ≥ 50 MPa, maximum values only"]) {
  for (const valueType of ["minimum", "maximum", "typical"]) {
    assert.equal(evaluate(q, strength, 50, "MPa", { valueType }).bucket, "potential", q);
    checks++;
  }
}
const typedQuery = "TS ≥50 MPa, minimum values only, density 1050 kg/m³ cap";
assert.deepEqual(Array.from(numbers(typedQuery), b => [b.propertyKey, b.valueType, b.op]),
  [[strength, "minimum", ">="], ["density", undefined, "<="]]);
for (const [min, typ, max, density, expected] of [
  [50, 70, 90, 1.05, "verified"], [49, 70, 90, 1.05, "rejected"], [50, 70, 90, 1.06, "rejected"],
  [55, 45, 90, 1.05, "potential"], [55, 70, 45, 1.05, "potential"]
]) {
  const claims = [reading(strength, min, "MPa", { valueType: "minimum" }), reading(strength, typ, "MPa"),
    reading(strength, max, "MPa", { valueType: "maximum" })];
  for (const readings of [claims, [...claims].reverse()]) {
    const result = evaluateProperties(typedQuery, { [strength]: readings, density: [reading("density", density, "g/cm3")] });
    assert.equal(result.bucket, expected, typedQuery);
    assert.equal(result.requirementResults[0].evidenceDetails.length, 3);
    checks++;
  }
}
assert.equal(evaluate("TS ≥50 MPa, typical values only", strength, 55, "MPa").bucket, "verified");
assert.equal(evaluate("TS ≥50 MPa, typical values only", strength, 55, "MPa", { valueType: "minimum" }).bucket, "potential");
console.log("F04/F05 postfix caps, converted boundaries, typed claims and interval consistency PASS");

// F06/F19. Select the load, state, temperature and specimen from one reading.
const hdt = "HDT at 1800 kPa ≥150°C, test condition: 4 mm";
for (const q of ["HDT 1.8MPa ≥150°C，样品厚度4mm", "HDT 1.8MPa ≥150°C, sample 4mm"]) {
  assert.equal(evaluate(q, "hdt", 160, "degC", { testCondition: "1.8 MPa, 1.5 mm" }).bucket, "potential", q);
  assert.equal(evaluate(q, "hdt", 160, "degC", { testCondition: "1.8 MPa, 4 mm" }).bucket, "verified", q);
}
for (const prefix of ["<", ">", "not ", "非", "约", "0.5-"]) {
  for (const testCondition of [prefix + "1.8 MPa, 4 mm", "1.8 MPa, " + prefix + "4 mm"]) {
    assert.equal(evaluate(hdt, "hdt", 160, "degC", { testCondition }).bucket, "potential", testCondition);
  }
}
assert.equal(numbers(hdt)[0].loadMpa, 1.8);
assert.equal(numbers(hdt)[0].thicknessMm, 4);
for (const [testCondition, specimen, expected] of [
  ["1.8 MPa, 4.00 mm", undefined, "verified"], ["1800 kPa", "4 mm", "verified"],
  ["1.8 MPa", undefined, "potential"], ["0.45 MPa", "4 mm", "potential"],
  ["1.8 MPa, 14 mm", "4 mm", "potential"], ["1.8 MPa, 1.5 mm", undefined, "potential"],
  ["1.8 MPa, 0.45 MPa", "4 mm", "potential"]
]) assert.equal(evaluate(hdt, "hdt", 160, "degC", { testCondition, specimen }).bucket, expected);
// F06: a matching number and unit do not identify the requested dimension.
const thickness = hdt.replace("4 mm", "specimen thickness 4 mm");
for (const [label, key, example] of [
  ["width", "widthMm", "宽度4毫米"], ["length", "lengthMm", "4 mm long"],
  ["diameter", "diameterMm", "直径4mm"], ["radius", "radiusMm", "半径4 mm"],
  ["gauge length", "gaugeLengthMm", "标距4mm"], ["span", "spanMm", "跨距4 mm"],
  ["height", "heightMm", "高度4 mm"], ["depth", "depthMm", "4 mm deep"]
]) {
  const query = hdt.replace("4 mm", label + " 4 mm");
  const [bound] = numbers(query);
  assert.equal(bound[key], 4, query);
  assert.equal(bound.thicknessMm, undefined, query);
  assert.ok(engine.describeNumeric(bound, "en").includes(label + " 4 mm"), query);
  for (const q of [thickness, query]) {
    for (const specimen of [example, "4 mm thick"]) {
      const expected = (q === query) === (specimen === example) ? "verified" : "potential";
      assert.equal(evaluate(q, "hdt", 160, "degC", { specimen }).bucket, expected, q + " " + specimen);
      checks++;
    }
  }
}
for (const specimen of ["4 mm wide", "4 mm/min", "4 mm in width", "80 × 10 × 4 mm", "80x10x4mm",
  "4 mm (width)", "4 mm plate width", "4 mm（宽度）", "4 mm (W)", "宽度（4 mm）",
  "4 mm·s^-1", "4 mm per minute", "4 mm s⁻¹",
  "80 mm x 10 mm x 4 mm", "4 mm ± 0.1 mm", "thickness ≥ 4 mm", "not thickness 4 mm", "W=4 mm"]) {
  assert.equal(evaluate(thickness, "hdt", 160, "degC", { specimen }).bucket, "potential", specimen);
  checks++;
}
const twoDimensions = thickness + ", width 10 mm";
for (const specimen of ["4 mm thick, 10 mm wide", "宽度10毫米，厚度4毫米", "thickness 4 mm width 10 mm",
  "4 mm (thickness), 10 mm (width)"]) {
  assert.equal(evaluate(twoDimensions, "hdt", 160, "degC", { specimen }).bucket, "verified", specimen);
  assert.equal(evaluate(twoDimensions, "hdt", 140, "degC", { specimen }).bucket, "rejected", specimen);
  checks += 2;
}
assert.equal(evaluateProperties(twoDimensions, { hdt: ["width 10 mm", "thickness 4 mm"].map(specimen =>
  reading("hdt", 160, "degC", { specimen })) }).bucket, "potential");
checks++;
const wet = "拉伸强度 ≥ 50 MPa，湿态，试验条件：23°C 4 mm";
for (const q of ["拉伸强度≥50 MPa，状态为湿态", "拉伸强度≥50 MPa，湿润态", "tensile strength≥50 MPa, measured wet"]) {
  for (const testCondition of ["23°C dry", "23°C non-wet", "23°C 未在湿态测试"]) {
    assert.equal(evaluate(q, strength, 70, "MPa", { testCondition }).bucket, "potential", q + testCondition);
  }
  assert.equal(evaluate(q, strength, 70, "MPa", { testCondition: "23°C wet" }).bucket, "verified", q);
}
assert.equal(numbers(wet)[0].state, "wet");
assert.match(engine.describeNumeric(numbers(wet)[0], "zh"), /4 mm.*湿态/);
for (const [testCondition, state, specimen, expected] of [
  ["23 degC", "wet", "4 mm", "verified"], ["23°C wet 4 mm", null, null, "verified"],
  ["23°C dry", "wet", "4 mm", "potential"], ["23°C", "调湿态", "4 mm", "potential"],
  ["23°C wet", null, "14 mm", "potential"], ["123°C wet", null, "4 mm", "potential"],
  ["23°C", null, "4 mm", "potential"]
]) assert.equal(evaluate(wet, strength, 70, "MPa", { testCondition, state, specimen }).bucket, expected);
for (const [query, reading] of [["TS ≥ 50 MPa, wet and dry", "wet"], ["TS ≥ 50 MPa, 1 mm, 4 mm", "4 mm"]]) {
  assert.notEqual(evaluate(query, strength, 70, "MPa", { testCondition: reading }).bucket, "verified");
}

// A yield reading is distinct from ordinary tensile strength, including in
// phrases with a shared prefix. Exercise both sides of the threshold in MPa.
const yieldKey = "yield_strength";
assert.equal(engine.removeYieldStrengthTerms("拉伸屈服、拉伸强度、tensile strength at the yield"), " 、拉伸强度、 ");
for (const strain of ["拉伸屈服应变", "拉伸屈服伸长率", "拉伸屈服延伸率", "tensile strain at yield"]) {
  assert.equal(engine.removeYieldStrengthTerms(strain), strain);
}
for (const name of [
  "屈服应力", "拉伸屈服", "拉伸屈服强度", "屈服拉伸强度", "拉伸强度（屈服）", "yield stress",
  "tensile yield strength", "tensile stress at yield", "tensile strength  at  yield", "tensile strength at the yield point"
]) {
  const query = name + " ≥ 60 MPa";
  expectOne(query, yieldKey, ">=", 60);
  assert.deepEqual(Array.from(engine.parseRequirement(query).criteria, c => c.propertyKey), [yieldKey]);
  assert.equal(evaluate(query, yieldKey, 0.06, "GPa").bucket, "verified", query);
  assert.equal(evaluate(query, yieldKey, 59999, "kPa").bucket, "rejected", query);
  assert.equal(evaluate(query, strength, 95, "MPa").requirementResults[0].status, "unknown", query);
}
const yieldQuery = "屈服强度 ≥ 60 MPa";
const tensileQuery = "拉伸强度 ≥ 80 MPa";
const both = { [strength]: [reading(strength, 85, "MPa")], [yieldKey]: [reading(yieldKey, 65, "MPa")] };
assert.equal(evaluate(tensileQuery, yieldKey, 95, "MPa").requirementResults[0].status, "unknown");
assert.equal(evaluate(yieldQuery, yieldKey, 95, "MPa", { propertyKey: strength }).bucket, "potential");
for (const value of [0, "0", -1, "-0.002"]) {
  const result = evaluate("屈服强度不超过 60 MPa", yieldKey, value, "MPa");
  assert.equal(result.bucket, "potential");
  assert.equal(result.requirementResults[0].status, "unverifiable");
}
assert.equal(evaluate("屈服强度不超过 60 MPa", yieldKey, 55, "MPa").bucket, "verified");
assert.equal(evaluate("禁用 PC 且屈服应力 ≥ 60 MPa", yieldKey, 55, "MPa").bucket, "rejected");
for (const query of [yieldQuery + "，" + tensileQuery, "tensile strength ≥ 80 MPa and tensile stress at yield ≥ 60 MPa"]) {
  assert.equal(evaluateProperties(query, both).bucket, "verified", query);
  for (const key of [strength, yieldKey]) {
    const result = evaluateProperties(query, { ...both, [key]: [reading(key, 45, "MPa")] });
    assert.equal(result.bucket, "rejected", query);
    assert.equal(result.requirementResults.find(r => r.propertyKey === key).status, "not_satisfied");
    assert.equal(result.requirementResults.find(r => r.propertyKey !== key).status, "satisfied");
    assert.equal(evaluateProperties(query, { ...both, [key]: [] }).bucket, "potential", query);
  }
}
for (const query of [yieldQuery + "，拉伸强度", tensileQuery + "，屈服应力", "tensile strength at yield"]) {
  assert.equal(evaluateProperties(query, both).bucket, "potential", query);
}
for (const missing of [{ testStandard: "" }, { testCondition: "" }]) {
  assert.equal(engine.claimIsVerifiable(reading(yieldKey, 65, "MPa", missing), yieldKey), false);
  assert.equal(evaluate(yieldQuery, yieldKey, 65, "MPa", missing).bucket, "potential");
}

// The two parts of ISO 527, test speed, specimen thickness, state and
// temperature must all be supported by the same reading.
const qualified = yieldQuery + "，ISO 527-1,-2，干态，试验条件 23°C 4 mm 50 mm/min";
const yieldBound = expectOne(qualified, yieldKey, ">=", 60);
assert.equal(yieldBound.testStandard, "ISO 527-1/-2");
assert.equal(yieldBound.thicknessMm, 4);
assert.equal(yieldBound.speedMmPerMin, 50);
assert.match(engine.describeNumeric(yieldBound), /50 mm\/min.*4 mm/);
const qualifiedReading = reading(yieldKey, 65, "MPa", {
  testStandard: "ISO 527-1/-2", testCondition: "dry; 50 mm/min; 23 °C", specimen: "4 mm"
});
for (const mismatch of [
  { testStandard: "ISO 527-1" }, { testCondition: "conditioned; 50 mm/min; 23 °C" },
  { testCondition: "dry; 5 mm/min; 23 °C" }, { testCondition: "dry; 50 mm/min; 123 °C" }, { specimen: "1 mm" }
]) {
  const other = { ...qualifiedReading, ...mismatch };
  assert.equal(evaluateProperties(qualified, { [yieldKey]: [other] }).bucket, "potential");
  assert.equal(evaluateProperties(qualified, { [yieldKey]: [qualifiedReading, { ...other, value: 45 }] }).bucket, "verified");
  assert.equal(evaluateProperties(qualified, { [yieldKey]: [{ ...qualifiedReading, value: 45 }, other] }).bucket, "rejected");
}
assert.equal(evaluate(yieldQuery + "，50 mm/min", yieldKey, 65, "MPa", { testCondition: "50 mm" }).bucket, "potential");
assert.equal(evaluate(yieldQuery + "，50 mm", yieldKey, 65, "MPa", { testCondition: "50 mm/min" }).bucket, "potential");
for (const [requested, recorded] of [
  ["ISO 527-1,-3", "ISO 527-1"], ["ISO 527-1,-2,-3", "ISO 527-1/-2"]
]) {
  assert.equal(evaluate(yieldQuery + "，" + requested, yieldKey, 65, "MPa", { testStandard: recorded }).bucket, "potential");
}
const climate = { ...qualifiedReading, testCondition: "23 °C; 50% RH; 50 mm/min" };
for (const query of [yieldQuery + "，ISO 527-1,-2，23 °C，50% RH，50 mm/min",
  "Tensile stress at yield ≥ 60 MPa, ISO 527-1 / -2, 23 °C, 50% RH, 50 mm/min"]) {
  const bound = expectOne(query, yieldKey, ">=", 60);
  assert.equal(bound.humidityPercent, 50);
  assert.match(engine.describeNumeric(bound), /50% RH/);
  assert.equal(evaluateProperties(query, { [yieldKey]: [climate] }).bucket, "verified");
  for (const condition of ["23 °C; 50 mm/min", "23 °C; 70% RH; 50 mm/min", "23 °C; 50%; 50 mm/min",
    "23 °C; 50% RH; 70% RH; 50 mm/min", "25 °C; 50% RH; 50 mm/min", "23 °C; 50% RH; 5 mm/min"]) {
    assert.equal(evaluateProperties(query, { [yieldKey]: [{ ...climate, testCondition: condition }] }).bucket, "potential");
  }
}
for (const qualifier of ["120% RH", "50% RH，70% RH", "40–50% RH"]) {
  assert.equal(evaluateProperties(yieldQuery + "，试验条件 " + qualifier, { [yieldKey]: [climate] }).bucket, "potential");
}
console.log(`Engineering numeric regressions PASS (${checks} boundary, parsing and refusal cases plus context and conversion pairs)`);
