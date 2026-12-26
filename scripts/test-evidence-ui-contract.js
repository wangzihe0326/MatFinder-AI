const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const appSource = fs.readFileSync(path.resolve(__dirname, "..", "public", "app.js"), "utf8");
const serverSource = fs.readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8");

[
  "Property data unavailable",
  "Test condition unavailable",
  "Source not verified",
  "Evidence version",
  "Conflict status",
  "Independent certification evidence"
].forEach((requiredMessage) => {
  assert.ok(
    appSource.includes(requiredMessage),
    `Material detail UI must visibly render: ${requiredMessage}`
  );
});

assert.ok(
  appSource.includes("${renderPropertyEvidence(item)}"),
  "Material detail must use the property-level evidence renderer."
);
assert.ok(
  appSource.includes("${renderCertificationEvidence(item)}"),
  "Material detail must render independent certification evidence."
);
assert.ok(
  appSource.includes("${renderRequirementEvidenceTable(candidate.requirementResults || [])}"),
  "Recommendation cards must render requirement-by-requirement evidence."
);
assert.ok(
  appSource.includes("Comparison and AI analysis blocked"),
  "Rejected recommendations must visibly block comparison and AI analysis."
);
// Check the shared policy itself and its ordering on both server routes.
// Separate HTTP tests also count provider calls and exercise cache hits.
const { externalAiDenial } = require("../api-protection");
const grade = { id: "TEST-E", record_type: "commercial_grade", record_origin: "imported",
  scope_status: "in_scope", catalog_visibility: "public", externalAiAllowed: true,
  data_quality: { level: "high", recommendation_eligible: true, reference_only: false } };
const medium = { ...grade, id: "TEST-M", data_quality: { ...grade.data_quality, level: "medium" } };
assert.equal(externalAiDenial([grade]), null);
assert.equal(externalAiDenial([grade, medium]), null);
for (const quality of [{ level: "low" }, { level: "unknown" },
  { reference_only: true }, { reference_only: undefined }, { recommendation_eligible: false }]) {
  const blocked = { ...medium, data_quality: { ...medium.data_quality, ...quality } };
  for (const records of [[blocked], [grade, blocked], [blocked, grade]]) {
    const denial = externalAiDenial(records);
    assert.equal(denial.status, 422);
    assert.deepEqual(denial.body.materialIds, [blocked.id]);
  }
}
assert.equal(externalAiDenial([{ ...grade, externalAiAllowed: false }]).status, 403);
assert.ok(serverSource.includes("const denial = externalAiDenial(materials)"));
for (const [route, argument] of [["Analysis", "[material]"], ["Comparison", "pair"]]) {
  const start = serverSource.indexOf("async function handleMaterial" + route + "(");
  assert.ok(start >= 0);
  const body = serverSource.slice(start, serverSource.indexOf("\n}", start));
  const load = body.indexOf("repository.getMaterialById(");
  const gate = body.indexOf("if (rejectBlockedAiRequest(response, " + argument + ")) return;");
  const prepare = body.indexOf("prepare" + route + "(");
  const cache = body.indexOf("aiCoordinator.run({ key: task.cacheKey");
  assert.ok(load >= 0 && load < gate && gate < prepare && prepare < cache,
    route + " requires public records and shared eligibility before provider and cache admission.");
}

process.stdout.write("Evidence UI contract tests passed.\n");
