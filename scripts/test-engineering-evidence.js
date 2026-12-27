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
async function checkFamilyHdt() {
  const specimen = (id, family, high, low) => {
    const item = { ...grade([], family), id };
    item.evidence.properties.hdt = [[high, "1.80 MPa"], [low, "0.45 MPa"]]
      .filter(([value]) => value != null)
      .map(([value, testCondition]) => claim(value, { propertyKey: "hdt", unit: "degC", testStandard: "ISO 75-2", testCondition }));
    return item;
  };
  const samples = [specimen("Z", "PC", 110, 122), specimen("A", "PC", 111, 123),
    specimen("B", "PC", null, 121), specimen("X", "ABS", 142, null)];
  const check = async (q, ids, limit = 10, materials = samples) => {
    const r = await engine.createRecommendationService({ materials }).recommend(q, { limit });
    assert.deepEqual(Array.from(r.groups.verifiedMatches, x => x.material.id), ids, q);
    return r;
  };
  for (const q of ["PC材料的HDT A≥110℃", "PC: HDT A≥110℃", "推荐符合HDT A≥110℃的PC材料",
    "PC grades with HDT A ≥110°C", "聚碳酸酯热变形温度A法至少110℃", "Screen PC, HDT A ≥110℃",
    "HDT A ≥110℃ for polycarbonate", "请初筛 PC，HDT A ≥110℃", "PC HDT ≥110℃，A法"]) {
    const result = await check(q, ["A", "Z"]);
    assert.deepEqual(Array.from(result.rejectedMaterialIds), ["X"], q);
    assert.deepEqual(Array.from(result.groups.potentialMatches, x => x.material.id), ["B"], q);
  }
  await check("PC HDT A ≥110°C, sort by HDT A ascending", ["Z"], 1);
  await check("PC HDT A ≤111°C, sort by HDT A descending", ["A", "Z"]);
  await check("PC HDT A ≤111°C, sort by HDT A ascending", ["Z", "A"]);
  await check("PC HDT ≥110°C at 1.8 MPa，按 HDT A 升序", ["Z", "A"]);
  await check("PC HDT A ≥110°C, HDT B ≥123°C", ["A"]);
  await check("PC HDT A ≥112°C", []);
  await check("PC HDT B ≥122°C，按 HDT B 降序", ["A", "Z"]);
  await check("PC or ABS, HDT A ≥110°C", []);
  await check("禁用 PC，HDT A ≥110°C", ["X"]);
  await check("优先 PC，HDT A ≥110°C", ["A", "X", "Z"]);
  const mixed = structuredClone(samples);
  mixed[1].evidence.properties.hdt[0].testCondition += ", 4 mm";
  await check("PC HDT A ≥110°C，按余量升序", ["A", "Z"], 10, mixed);
  console.log("F01 synthetic family scope, two HDT methods, comparable tie order and pre-limit sorting PASS");
}
async function run() {
  await checkFamilyHdt();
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
  const min = claim(55, { valueType: "minimum" });
  const max = claim(0.075, { valueType: "maximum", unit: "GPa" });
  for (const pair of [[min, max], [max, min]]) {
    const selected = evaluate("保证拉伸强度 ≥ 50 MPa", pair);
    assert.equal(selected.bucket, "verified");
    assert.equal(selected.requirementResults[0].evidenceDetails.length, 2);
    assert.equal(evaluate("TS ≤ 80 MPa", pair).bucket, "verified");
    assert.equal(evaluate("TS ≤ 70 MPa", pair).bucket, "rejected");
    assert.equal(evaluate(strength, [...pair, claim(40)]).bucket, "potential");
    assert.equal(evaluate(strength, [...pair, claim(45, { valueType: "maximum" })]).bucket, "potential");
  }
  const wet = claim(45, { testCondition: "23°C", state: "wet", specimen: "4 mm" });
  const dry = claim(70, { testCondition: "23°C", state: "dry", specimen: "1 mm" });
  for (const pair of [[wet, dry], [dry, wet]]) {
    assert.equal(evaluate(strength, pair).bucket, "potential");
    assert.equal(evaluate(strength + "，湿态", pair).bucket, "rejected");
    assert.equal(evaluate(strength + "，干态", pair).bucket, "verified");
    assert.equal(evaluate(strength + "，湿态，1 mm", pair).bucket, "potential");
  }
  // F19: only an explicit mismatch rules a claim out. Preserve potentially
  // conflicting sources even if one has incomplete or ambiguous metadata.
  const { conflictingSpecimen } = require("./test-engineering-audit");
  for (const reverse of [false, true]) {
    const item = conflictingSpecimen(reverse);
    for (const q of [strength, strength + "，试样厚度4 mm", strength + "，试样宽度10 mm"]) {
      const r = await engine.createRecommendationService({ materials: [item] }).recommend(q);
      assert.equal(r.verifiedTotal, 0, q);
      assert.equal(r.groups.potentialMatches.length, 1, q);
      const row = r.groups.potentialMatches[0].requirementResults[0];
      assert.equal(row.status, "unverifiable", q);
      assert.deepEqual(Array.from(row.evidenceDetails, c => [c.evidenceId, c.value, c.source.sourceUrl]).sort(), [
        ["test-high", "55 MPa", "https://example.invalid/fixture"],
        ["test-low", "45 MPa", "https://example.invalid/second"]
      ], q);
    }
  }
  const high = claim(55, { specimen: "thickness 4 mm" });
  for (const specimen of ["thickness 4 mm; width 10 mm", "thickness 4 mm or 5 mm", "thickness ≥4 mm",
    "wet; dry", "50 mm/min; 100 mm/min", "80×10×4 mm", "23°C; 50°C", ""]) {
    const low = claim(45, { specimen });
    const q = strength + ", thickness 4 mm";
    const result = evaluate(q, [high, low]);
    assert.equal(result.bucket, "potential", specimen);
    assert.equal(result.requirementResults[0].evidenceDetails.length, 2, specimen);
    assert.deepEqual(result.requirementResults, evaluate(q, [low, high]).requirementResults);
  }
  for (const [direction, other] of [["横向取样", "纵向取样"], ["TD", "MD"], ["perpendicular to flow", "along flow"],
    ["transverse specimen", "longitudinal specimen"], ["试样必须垂直于流动方向取样", "平行流动方向"],
    ["试样方向必须垂直于流向", "沿流向"], ["试样须与流动方向垂直", "流向平行"],
    ["垂直于注塑流动方向", "沿注塑流动方向"], ["normal to flow", "parallel to the melt flow"]]) {
    const transverse = claim(45, { orientation: "transverse" });
    const longitudinal = claim(55, { testCondition: "23°C longitudinal" });
    for (const pair of [[transverse, longitudinal], [longitudinal, transverse]]) {
      assert.equal(evaluate(strength, pair).bucket, "potential");
      assert.equal(evaluate(strength + ", " + direction, pair).bucket, "rejected", direction);
      assert.equal(evaluate(strength + ", " + other, pair).bucket, "verified", other);
    }
    assert.equal(evaluate(strength + ", " + direction, [claim(55)]).bucket, "potential", direction);
    assert.equal(evaluate(strength + ", " + other, [longitudinal, claim(45)]).bucket, "potential", other);
  }
  for (const orientation of ["not in transverse direction", "非沿横向取样", "transverse and longitudinal"]) {
    assert.equal(evaluate(strength + ", 横向取样", [claim(55, { orientation })]).bucket, "potential", orientation);
  }
  for (const condition of ["orientation unknown", "试样方向待确认", "specimen direction: 45 degrees"]) {
    assert.equal(evaluate(strength + ", " + condition, [claim(55, { orientation: "longitudinal" })]).bucket, "potential", condition);
  }
  console.log("F19 specimen conflicts, missing fields, source IDs and directional controls PASS");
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
  // F07: aliases, blends, passive lists and separate positive/optional clauses.
  for (const q of [
    "不得选用尼龙66与聚碳酸酯", "不准用 PA66 或 PC", "PA66、PC 均不可用",
    "PA66, PC must not be used", "PC or nylon 6,6 is not permitted",
    "must not contain PA66 or PC", "PA66 and PC are disallowed", "cannot use PA66/PC",
    "don't use PC or PA66", "不许用 PC 和 PA66", "can't include PA66 and PC",
    "除 PA66 和 PC 以外", "materials other than PC and PA66", "except for PA66 or PC",
    "严禁使用PA66和PC，不要求透明", "不需要透明且不能用 PA66 和 PC",
    "PA66 and PC are prohibited, prefer ABS", "禁用 PA66，PC，优先 PP"
  ]) {
    const query = q + ", " + strength;
    const materials = ["PA66", "PC", "PC/ABS", "PA66+GF30", "PP", "PE"].map(f => grade([claim(60)], f));
    const result = await engine.createRecommendationService({ materials }).recommend(query);
    assert.deepEqual(Array.from(result.recommendations, x => x.material.id).sort(), ["PE", "PP"], q);
    assert.deepEqual(Array.from(result.rejectedMaterialIds).sort(), ["PA66", "PA66+GF30", "PC", "PC/ABS"], q);
  }
  for (const q of ["不要求使用 PC", "PC is not required", "优先 PC", "ABS prohibited, prefer PC",
    "PC is permitted", "PC not prohibited", "no need to use PC", "prefer not to use PC", "尽量不用 PC",
    "must not exceed 80 MPa tensile strength", "PC lead-free"]) {
    assert.ok(!parse(q).exclusions.includes("PC"), q);
  }
  for (const q of ["tensile strength >= 50 MPa without PC", "tensile strength >= 50 MPa and PC is prohibited",
    "PC and ABS not permitted, tensile strength >= 50 MPa", "拉伸强度 ≥ 50 MPa 且不能用 PC"]) {
    assert.equal(engine.scoreMaterial(q, grade([claim(70)], "PC")).bucket, "rejected", q);
    assert.equal(engine.scoreMaterial(q, grade([claim(40)], "PP")).bucket, "rejected", q);
    assert.equal(engine.scoreMaterial(q, grade([claim(70)], "PP")).bucket, "verified", q);
  }
  assert.ok(parse("禁用 PE 和 XYZ").unsupportedConstraints.length);
  assert.equal(engine.scoreMaterial("禁止PE，" + strength, grade([claim(70)], "LLDPE")).bucket, "rejected");
  assert.equal(engine.scoreMaterial("禁止PE，" + strength, grade([claim(70)], "PET")).bucket, "verified");
  assert.equal(engine.scoreMaterial("禁用 PA6，" + strength, grade([claim(70)], "PA66")).bucket, "verified");

  // F20: parse the whole negated expression before detecting the affirmative root.
  const insulator = "electrical_insulation", conductor = "electrical_conductivity";
  function electricalItem(properties) {
    const item = grade([claim(65)]);
    for (const [key, value] of Object.entries(properties)) {
      item.evidence.properties[key] = [claim(value, { propertyKey: key, unit: null, testStandard: "Fixture" })];
    }
    return item;
  }
  for (const q of ["不能导电", "不应具有导电性", "没有导电性", "非导电材料",
    "不可以导电", "不 可以 导电", "不允许导电", "不应该导电", "不可以是导电材料", "不许导电",
    "不能够导电", "不可以具有导电性", "不得产生导电性", "严禁导电", "不能传导电流",
    "not allowed to be conductive", "must not conduct current", "non‑conductive", "non-conducting",
    "must not be electrically conductive", "non-electrically conductive", "does not conduct electricity",
    "don't conduct electricity", "mustn't be electrically conductive", "doesn’t conduct electricity"]) {
    const query = q + ", " + strength;
    assert.ok(has(q, "electrical") && !has(q, "conductive"), q);
    assert.equal(engine.scoreMaterial(query, electricalItem({ [conductor]: "conductive" })).bucket, "rejected", q);
    assert.equal(engine.scoreMaterial(query, electricalItem({ [insulator]: "insulating" })).bucket, "verified", q);
    assert.equal(engine.scoreMaterial(query, electricalItem({})).bucket, "potential", q);
    assert.equal(engine.scoreMaterial(query, electricalItem({ [insulator]: "insulating",
      [conductor]: "conductive" })).bucket, "potential", q);
  }
  for (const q of ["无需导电", "不要求绝缘", "不要求导电性", "conductivity not required",
    "not required to be conductive", "no need for electrical insulation", "prefer non-conductive"]) {
    assert.ok(!has(q, "electrical") && !has(q, "conductive"), q);
  }
  for (const q of ["thermally conductive", "conductive heat transfer", "thermal conductivity",
    "thermally non-conductive", "thermally non-conducting", "non-electrical component", "thermal insulator", "热绝缘"]) {
    assert.ok(!has(q, "conductive") && !has(q, "electrical"), q);
  }
  assert.equal(engine.scoreMaterial("electrically conductive", electricalItem({ [conductor]: "conductive" })).bucket, "verified");
  assert.equal(engine.scoreMaterial("electrically conductive", electricalItem({ [insulator]: "insulating" })).bucket, "rejected");
  const unverified = electricalItem({ [conductor]: "conductive" });
  unverified.evidence.properties[conductor][0].verificationStatus = "unverified";
  assert.equal(engine.scoreMaterial("不导电", unverified).bucket, "potential");
  const conflict = engine.scoreMaterial("not conductive", electricalItem({ [insulator]: "insulating",
    [conductor]: "conductive" })).requirementResults[0];
  assert.equal(conflict.status, "unverifiable");
  assert.equal(conflict.evidenceSources.length, 2);
  assert.ok(has("thermally conductive, electrically insulating", "electrical"));
  assert.ok(!has("thermally conductive, electrically insulating", "conductive"));

  // F03: a negative optical requirement must retain its own polarity, even
  // with a second filter. Missing, mixed and translucent evidence is not proof.
  const optical = (...values) => {
    const item = grade([claim(65)]);
    item.evidence.properties.transparency = values.map(value =>
      claim(value, { propertyKey: "transparency", unit: "1", testStandard: "Fixture" }));
    return item;
  };
  const clarity = (q, ...values) => engine.scoreMaterial(q, optical(...values)).bucket;
  for (const term of ["必须不透光", "必须不透明", "不能够透光", "不允许透明", "不应该透光", "不可以是透明的",
    "非透明材料", "遮光", "opaque", "lightproof", "not transparent", "non-transparent", "non‑transparent",
    "nontransparent", "non transparent", "cannot be transparent", "must not be transparent", "must not transmit light"]) {
    const q = term + ", " + strength;
    assert.ok(has(q, "opaque") && !has(q, "transparent"), term);
    assert.equal(clarity(q, "transparent"), "rejected", term);
    assert.equal(clarity(q, "透明"), "rejected", term);
    assert.equal(clarity(q, "opaque"), "verified", term);
    assert.equal(clarity(q, "不透光"), "verified", term);
    for (const v of [[], ["translucent"], ["black"], ["opaque", "transparent"], ["transparent", "opaque"]]) {
      assert.equal(clarity(q, ...v), "potential", term + " / " + v);
    }
  }
  for (const q of ["透明", "transparent", "optically clear"]) {
    assert.equal(clarity(q, "opaque"), "rejected", q);
    assert.equal(clarity(q, "transparent"), "verified", q);
  }
  for (const q of ["半透明", "translucent", "not opaque", "透明且不透明", "opaque and transparent"]) {
    for (const value of ["opaque", "transparent"]) assert.equal(clarity(q, value), "potential", q);
  }
  for (const q of ["不要求不透明", "不要求透明", "优先不透明", "non-transparent is optional", "prefer opaque"]) {
    assert.equal(clarity(q + ", " + strength, "transparent"), "verified", q);
  }
  const mixedItem = electricalItem({ transparency: "opaque", [insulator]: "insulating" });
  const dual = "必须不透光且不可以导电";
  assert.equal(engine.scoreMaterial(dual, mixedItem).bucket, "verified");
  mixedItem.evidence.properties.transparency[0].value = "transparent";
  assert.equal(engine.scoreMaterial(dual, mixedItem).bucket, "rejected");
  const unknownOptics = optical("opaque");
  unknownOptics.evidence.properties.transparency[0].verificationStatus = "unverified";
  assert.equal(engine.scoreMaterial("不透光", unknownOptics).bucket, "potential");
  console.log("F03/F20 optical and electrical polarity, soft clauses and mixed evidence PASS");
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
