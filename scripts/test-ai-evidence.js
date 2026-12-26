"use strict";
// F15/F16. Exercise the actual Responses adapter without reading any catalog,
// credentials or network. Install the transport stub before loading the adapter.
const assert = require("node:assert/strict");
const { normalizePropertyEvidence } = require("../evidence-model");
const { projectProperties } = require("../property-projection-policy");

delete process.env.OPENAI_API_KEY;
const calls = [];
let selection;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  const input = JSON.parse(body.input);
  calls.push({ url, body, input });
  const chosen = selection(input);
  const text = typeof chosen === "string" ? chosen : JSON.stringify(chosen);
  return { ok: true, json: async () => ({ status: "completed", output: [
    { type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text }] }
  ] }) };
};
const { prepareAnalysis, prepareComparison } = require("../openai-responses");
const analysis = (grade, language = "zh") => prepareAnalysis("gpt-6-luna", grade, language);
const compare = (first, second) => prepareComparison("gpt-6-luna", [first, second], "zh");

function grade(n, ...measurements) {
  const id = "PRIVATE-ID-" + n;
  const name = "PRIVATE-GRADE-" + n;
  const identity = {
    manufacturer: "PRIVATE-MAKER", commercialGrade: name, materialFamily: "PC",
    verificationStatus: "verified", confidenceLevel: "high", sources: []
  };
  const rows = (measurements.length ? measurements : [{}]).map((fields, index) => ({
    id: 30 + n + index * 10, material_id: id, property_key: "tensile_strength", value_numeric: 80 + n,
    unit: "MPa", value_type: "typical", test_standard: "ISO 527-2", test_condition: "23 degC; dry",
    verification_status: "verified", confidence_level: "high", conflict_status: "none",
    source_type: "official_datasheet", source_title: "PRIVATE-DOCUMENT-" + n,
    source_url: "https://docs.example.invalid/PRIVATE-FILE-" + n + "-" + index + ".pdf#page=2",
    source_date: "2026-01-01", last_verified_at: "2026-01-03", evidence_version: 2,
    ...fields
  }));
  const properties = {};
  for (const row of rows) {
    const claim = normalizePropertyEvidence(row, identity);
    claim.evidenceId = "P-" + row.id;
    delete claim.importBatchId;
    delete claim.importedAt;
    (properties[claim.propertyKey] ||= []).push(claim);
  }
  return {
    id, name, material_id: id, grade_name: name, manufacturer: identity.manufacturer,
    record_origin: "imported", record_type: "commercial_grade", catalog_visibility: "public",
    scope_status: "in_scope", externalAiAllowed: true,
    data_quality: { level: "high", recommendation_eligible: true, reference_only: false },
    evidence: { identity, properties, certifications: [] },
    propertyProjections: projectProperties(id, rows),
    summary: "PRIVATE-SUMMARY", notes: "PRIVATE-NOTES", tags: ["PRIVATE-TAG"]
  };
}

async function run(task, select = input => ({ groupIds: [input.groups[0].groupId] })) {
  selection = select;
  return task(new AbortController().signal);
}

async function valid(task, materials, language = "zh") {
  const result = await run(task);
  const { url, body, input } = calls.at(-1);
  const kind = materials.length === 1 ? "analysis" : "comparison";
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(body.store, false);
  assert.equal(body.text.format.strict, true);
  assert.equal(body.text.format.schema.additionalProperties, false);
  assert.deepEqual(Object.keys(body.text.format.schema.properties), ["groupIds"]);
  assert.doesNotMatch(JSON.stringify(body), /PRIVATE-|docs\.example\.invalid|P-3[12]\b/);
  assert.equal(input.kind, kind);
  assert.equal(input.groups.length, 1);
  const { groupId, propertyKey, entries } = input.groups[0];
  assert.match(groupId, /^G-[0-9a-f]{24}$/);
  assert.equal(propertyKey, "tensile_strength");
  const expectedEntries = materials.map((m, i) => {
    const c = m.evidence.properties[propertyKey][0];
    const { sourceType, sourceTitle, sourceUrl, sourceDate } = c.source;
    const { value, unit, valueType, testStandard, testCondition } = c;
    const numeric = { value, unit, valueType, testStandard, testCondition };
    assert.deepEqual(entries[i], numeric);
    return { ...numeric, materialId: m.id, evidenceId: c.evidenceId, evidenceVersion: c.evidenceVersion,
      source: { sourceType, sourceTitle, sourceUrl, sourceDate } };
  });
  assert.equal(entries.length, materials.length);
  assert.deepEqual(result, { schemaVersion: 1, kind, language,
    groups: [{ groupId, propertyKey, entries: expectedEntries }] });
  return groupId;
}

function noRequest(prepare, status) {
  const count = calls.length;
  assert.throws(prepare, { status });
  assert.equal(calls.length, count);
}

async function multipleContexts() {
  const hdt = { property_key: "hdt", unit: "degC", test_standard: "ISO 75-2" };
  const pair = [1, 2].map(n => grade(n,
    { ...hdt, test_condition: "1.80 MPa", value_numeric: 120 + n },
    { ...hdt, test_condition: "0.45 MPa", value_numeric: 130 + n },
    { property_key: "density", unit: "g/cm3", test_standard: "ISO 1183-1",
      test_condition: "23 degC", value_numeric: 1 + n / 10 },
    { property_key: "continuous_use_temperature", unit: "degC", test_standard: "IEC 60216",
      test_condition: "20,000 h", value_numeric: 100 + n },
    ...[10, 23, 60, 80 + n].map(temperature => ({ test_condition: temperature + " degC; dry" }))
  ));
  const task = compare(...pair);
  // Both HDT loads must survive as separate pairs. The two different final
  // tensile test temperatures must never be paired, even by list position.
  const selectSix = ({ groups }) => ({ groupIds: groups.filter(group =>
    group.entries[0].testCondition !== "60 degC; dry").map(g => g.groupId).reverse() });
  const { groups } = await run(task, selectSix);
  const { input, body } = calls.at(-1);
  assert.equal(input.groups.length, 7);
  assert.equal(new Set(input.groups.map(g => g.groupId)).size, 7);
  assert.deepEqual(body.text.format.schema.properties.groupIds.items.enum, input.groups.map(g => g.groupId));
  assert.deepEqual(groups.map(g => g.groupId), selectSix(input).groupIds);
  assert.deepEqual(groups.map(g => g.propertyKey).sort(),
    ["continuous_use_temperature", "density", "hdt", "hdt", "tensile_strength", "tensile_strength"]);
  assert.deepEqual(groups.filter(g => g.propertyKey === "hdt").map(g =>
    [g.entries[0].testCondition, ...g.entries.map(e => e.value)]).sort(),
    [["0.45 MPa", 131, 132], ["1.80 MPa", 121, 122]]);
  for (const { propertyKey, entries } of groups) {
    assert.equal(entries.length, 2);
    for (const [index, entry] of entries.entries()) {
      const m = pair[index];
      assert.equal(entry.materialId, m.id);
      const claim = m.evidence.properties[propertyKey].find(c => c.evidenceId === entry.evidenceId);
      assert.equal(entry.source.sourceUrl, claim.source.sourceUrl);
      assert.equal(entry.value, claim.value);
      for (const key of ["unit", "valueType", "testStandard", "testCondition"]) {
        assert.equal(entry[key], entries[0][key]);
        assert.equal(entry[key], claim[key]);
      }
    }
  }
  await assert.rejects(run(task, input => ({ groupIds: input.groups.map(g => g.groupId) })));
  const ids = JSON.stringify(groups.map(g => g.groupId));
  await assert.rejects(run(task, () => '{"groupIds":[],"groupIds":' + ids + '}'));
  await assert.rejects(run(task, () => '{"group\\u0049ds":[],"groupIds":' + ids + '}'));

  const conflict = grade(1, { value_numeric: 80 }, { value_numeric: 81 });
  assert.equal(conflict.propertyProjections.tensile_strength.projectionState, "range");
  noRequest(() => analysis(conflict), 422);
  noRequest(() => compare(conflict, grade(2)), 422);
  console.log("F15 distinct HDT loads, six-group limit, conflicting sources and duplicate JSON keys PASS");
}

async function main() {
  await multipleContexts();
  const a = grade(1), b = grade(2);
  const task = analysis(a);
  assert.ok(typeof task.cacheKey === "string" && task.cacheKey.length);
  assert.equal(task.cacheKey, analysis(structuredClone(a)).cacheKey);
  const id = await valid(task, [a]);
  const pair = compare(a, b);
  const pairId = await valid(pair, [a, b]);
  assert.notEqual(id, pairId);
  const reverse = compare(b, a);
  assert.notEqual(pair.cacheKey, reverse.cacheKey);
  assert.notEqual(pairId, await valid(reverse, [b, a]));
  await assert.rejects(run(reverse, () => ({ groupIds: [pairId] })));
  await assert.rejects(run(pair, () => ({ groupIds: [id] })));
  console.log("F15 approved measurements, minimal outbound fields and ordered evidence reconstruction PASS");

  for (const output of [
    { groupIds: [] }, { groupIds: "text" }, { groupIds: [id, id] }, { groupIds: [null] },
    { groupIds: [id, "G-000000000000000000000000"] }, { groupIds: [id], unit: "GPa" },
    { groupIds: [id], testCondition: "wet" }, { groupIds: [id], overview: "unsupported" },
    { groupIds: [{ groupId: id, value: 999 }] }, { groupIds: ["P-31"] },
    { overview: "unsupported", advantages: [], limitations: [], recommendedApplications: [] }
  ]) await assert.rejects(run(task, () => output));

  for (const [material, language] of [
    [b], [a, "en"], [grade(1, { id: 41 })], [grade(1, { evidence_version: 3 })],
    [grade(1, { source_url: "https://docs.example.invalid/revised.pdf" })],
    [grade(1, { test_condition: "23 degC; wet" })], [grade(1, { value_numeric: 82 })]
  ]) {
    const updated = analysis(material, language);
    assert.notEqual(updated.cacheKey, task.cacheKey);
    await assert.rejects(run(updated, () => ({ groupIds: [id] })));
    assert.notEqual(await valid(updated, [material], language), id);
  }
  console.log("F15 fabricated groups, out-of-scope selections and stale cache keys rejected PASS");

  for (const change of [
    { unit: "degC" }, { source_url: null }, { source_title: "" }, { source_type: "generated" },
    { source_type: "distributor" }, { verification_status: "partially_verified" },
    { confidence_level: "low" }, { conflict_status: "conflicting" }, { value_type: "estimated" },
    { test_standard: null }, { test_condition: null }
  ]) {
    const unsupported = grade(2, change);
    noRequest(() => analysis(unsupported), 422);
    noRequest(() => compare(a, unsupported), 422);
  }
  for (const change of [
    { test_condition: "23 degC; wet" }, { test_standard: "ASTM D638" }, { value_type: "minimum" }
  ]) noRequest(() => compare(a, grade(2, change)), 422);
  // Replacing both payloads together must still fail against the selected grade.
  noRequest(() => analysis({ ...a, evidence: b.evidence, propertyProjections: b.propertyProjections }), 422);
  // A valid projection or a high overall rating cannot repair a mismatched row.
  for (const alter of [
    (claim) => { claim.source.commercialGrade = b.name; },
    (claim) => { claim.source.manufacturer = "UNRELATED-MAKER"; },
    (claim) => { claim.source.materialFamily = "PA66"; },
    (claim) => { claim.evidenceId = "P-32"; },
    (claim) => { claim.evidenceVersion++; },
    (claim) => { claim.testCondition = "23 degC; wet"; },
    (claim) => { claim.unit = "GPa"; },
    (claim) => { claim.value++; },
    (claim) => { claim.source = null; }
  ]) {
    const changed = structuredClone(a);
    alter(changed.evidence.properties.tensile_strength[0]);
    noRequest(() => analysis(changed), 422);
  }
  const hdt = { property_key: "hdt", unit: "degC", test_standard: "ISO 75-2" };
  noRequest(() => compare(grade(1, { ...hdt, test_condition: "1.80 MPa" }),
    grade(2, { ...hdt, test_condition: "0.45 MPa" })), 422);
  for (const override of [
    { data_quality: { level: "low", recommendation_eligible: false, reference_only: true } },
    { catalog_visibility: "review" }, { catalog_visibility: "admin_only" }, { record_origin: "generated" },
    { id: "gen-retagged" }, { id: "comm-retagged" }, { scope_status: "out_of_scope" }
  ]) {
    const excluded = { ...a, ...override };
    noRequest(() => analysis(excluded), 422);
    noRequest(() => compare(excluded, b), 422);
  }
  for (const grant of [false, "true", undefined]) {
    const revoked = { ...a, externalAiAllowed: grant };
    noRequest(() => analysis(revoked), 403);
    noRequest(() => compare(revoked, b), 403);
    noRequest(() => compare(b, revoked), 403);
  }
  console.log("F15/F16 source, quality, load, context and independent permission failures blocked before transport PASS");
}

main().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => { globalThis.fetch = originalFetch; });
