"use strict";
// F01 / F14. Five TEST ONLY records in a canonical temporary database. Public
// test visibility exercises the UI and is not a production approval or import.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { chromium } = require("playwright");
const { runtimeEnvironment, inputMaterial, prepareEmptyRuntime, importTestFixtures, assignBrowserGrants,
  buildFixtureStats, startServer, stopServer } = require("./test-safe-rendering");

const output = process.env.MATFINDER_AUTHORIZED_DIR;
const query = "拉伸强度至少 50 MPa，连续使用温度至少 100°C，RoHS";
const summary = { testOnly: true, query, readiness: [], blocked: [], grades: [] };
const fixtures = ["TEST-ONLY-D01", "TEST-ONLY-D02", "TEST-ONLY-REVIEW", "TEST-ONLY-ADMIN", "TEST-ONLY-GENERATED"]
  .map((name, index) => {
    const item = inputMaterial(name);
    // Bind the identity, property and certificate references to this grade.
    // The source registry distinguishes the grade context of these documents.
    item.identitySources[0].sourceUrl += "/" + name;
    item.officialTdsLinks = [item.identitySources[0].sourceUrl];
    item.certifications[0].sourceUrl += "/" + name + "-rohs";
    for (const { propertyKey, measurements: [claim] } of item.properties) {
      if (propertyKey === "tensile_strength") claim.value = 82 - index;
      if (propertyKey === "continuous_use_temperature") claim.value = 107 + index;
      claim.sourceUrl += "/" + name + ".pdf#page=4";
    }
    item.certifications[0].scope = name;
    return item;
  });

function fixtureRows(database, samples = fixtures) {
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const rows = db.prepare("SELECT material_id AS id, grade_name AS grade, catalog_visibility AS visibility FROM materials").all();
    assert.equal(rows.length, samples.length);
    assert.ok(rows.every(row => row.visibility === "review"), "Fresh imports must await review");
    return samples.map(item => {
      const row = rows.find(r => r.grade === item.commercialGrade);
      assert.ok(row?.id, item.commercialGrade);
      return row;
    });
  } finally { db.close(); }
}

function configureTestVisibility(database, rows) {
  const db = new DatabaseSync(database);
  try {
    const publish = db.prepare("UPDATE materials SET catalog_visibility='public' WHERE material_id=?");
    for (const { id } of rows.slice(0, 2)) assert.equal(publish.run(id).changes, 1);
    // Keep row 3 in review. Exercise two independent exclusions for rows 4 and 5.
    assert.equal(db.prepare("UPDATE materials SET catalog_visibility='admin_only' WHERE material_id=?")
      .run(rows[3].id).changes, 1);
    assert.equal(db.prepare("UPDATE materials SET record_origin='generated', catalog_visibility='public' WHERE material_id=?")
      .run(rows[4].id).changes, 1);
  } finally { db.close(); }
}

// Exercise full receipts separately from the mixed-visibility catalog.
async function verifyBatchGrants(runtime) {
  const { MaterialRepository } = require("../catalog-policy").loadCanonicalPolicy().repository;
  const database = prepareEmptyRuntime(runtime);
  const samples = fixtures.slice(0, 2);
  importTestFixtures(runtime, database, samples);
  const rows = fixtureRows(database, samples);
  const db = new DatabaseSync(database);
  const repo = new MaterialRepository(database);
  try {
    const [first, second] = rows.map(row => row.id);
    assert.equal(db.prepare("UPDATE materials SET catalog_visibility='public' WHERE catalog_visibility='review'").run().changes, 2);
    const receipt = assignBrowserGrants(db, [first, second], [first]);
    const update = db.prepare("UPDATE import_batches SET import_source=?, status=?, report_json=? " +
      "WHERE operator='TEST ONLY' AND import_batch_id=(SELECT created_by_batch_id FROM real_material_identities WHERE material_id=?)");
    const reviewed = "reviewed-release-v1";
    const allowFirst = JSON.stringify(receipt);
    const fragment = JSON.stringify({ externalAiIds: [first] });
    const invalid = [
      ["manual", "committed", allowFirst],
      [reviewed, "rolled_back", allowFirst],
      [reviewed, "committed", "broken json"],
      [reviewed, "committed", "{}"],
      [reviewed, "committed", fragment],
      [reviewed, "committed", allowFirst.replace("{", '{"format":1,')],
      ...[
        { format: true }, { format: "1" }, { extra: true }, { reviewSha256: undefined },
        { reviewSha256: "z".repeat(64) }, { reviewSha256: "a".repeat(64) + "\0" },
        { inputSha256: "0".repeat(64) }, { approvedIds: [second] }, { approvedIds: [first, first] },
        { approvedIds: [first, "unknown"] }, { externalAiIds: first }, { externalAiIds: [[first]] },
        { externalAiIds: [first, null] }, { externalAiIds: [first, "unknown"] }, { externalAiIds: [first, first] }
      ].map(change => [reviewed, "committed", JSON.stringify({ ...receipt, ...change })])
    ];
    for (const [source, status, report] of invalid) {
      assert.equal(update.run(source, status, report, first).changes, 1);
      assert.equal(repo.getMaterialById(first).externalAiAllowed, false, report);
      for (const items of [repo.listMaterials().items, repo.getRecommendationCandidates()]) {
        assert.equal(items.length, 2);
        assert.ok(items.every(item => item.externalAiAllowed === false));
      }
    }
    assert.equal(update.run(reviewed, "committed", allowFirst, first).changes, 1);
    for (const items of [repo.listMaterials().items, repo.getRecommendationCandidates(),
      [repo.getMaterialById(first), repo.getMaterialById(second)]]) {
      assert.deepEqual(Object.fromEntries(items.map(item => [item.id, item.externalAiAllowed])),
        { [first]: true, [second]: false });
      assertAbsent(items, []);
    }
    db.prepare("UPDATE materials SET catalog_visibility='review' WHERE material_id=?").run(second);
    assert.equal(repo.getMaterialById(first).externalAiAllowed, false, "Mixed batch");
    db.prepare("UPDATE materials SET catalog_visibility='public' WHERE material_id=?").run(second);
    for (const [field, bad, original] of [["rolled_back_at", "2026-01-02", null],
      ["imported_record_count", 1, 2], ["rejected_record_count", 1, 0]]) {
      db.prepare(`UPDATE import_batches SET ${field}=?`).run(bad);
      assert.equal(repo.getMaterialById(first).externalAiAllowed, false, field);
      db.prepare(`UPDATE import_batches SET ${field}=?`).run(original);
    }
    const partial = JSON.stringify({ ...receipt, approvedIds: [first] });
    db.prepare("UPDATE import_batches SET imported_record_count=1, report_json=?").run(partial);
    assert.equal(repo.getMaterialById(first).externalAiAllowed, false, "Unlisted batch identity");
    db.prepare("UPDATE import_batches SET imported_record_count=2, report_json=?").run(fragment);
    console.log("Independent per-grade AI grants and", invalid.length + 5, "invalid batch cases PASS");
  } finally { repo.close(); db.close(); }
  buildFixtureStats(runtime, database);
  await probe(runtime, database, "incomplete receipt", null, async origin => {
    const ids = rows.map(row => row.id);
    for (const [endpoint, payload] of [["material-analysis", { materialId: ids[0] }],
      ["material-comparison", { materialIds: ids }]]) {
      const result = await request(origin, "/api/" + endpoint, 403, payload);
      assert.equal(result.error, "external_ai_not_authorized");
      assertAbsent(result, []);
    }
  });
}

async function request(origin, uri, status, body) {
  const response = await fetch(origin + uri, {
    redirect: "error", signal: AbortSignal.timeout(10000),
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ language: "zh", ...body }) } : {})
  });
  assert.equal(response.status, status, uri);
  return response.json();
}

async function probe(runtime, db, label, reason, run) {
  const child = await startServer(runtime, db);
  try {
    assert.deepEqual(await request(child.origin, "/api/health", 200), { status: "ok" });
    const http = reason ? 503 : 200;
    const result = await request(child.origin, "/api/ready", http);
    assert.deepEqual(result, reason ? { status: "not_ready", reason } : { status: "ready" });
    summary.readiness.push({ label, http, ...result });
    await run(child.origin);
    assert.ok(!child.logs().includes("SEC01_UNEXPECTED_OUTBOUND"));
    console.log("F01", label, http, reason || "ready", "PASS");
  } finally { await stopServer(child); }
}

async function expectNoPublicGrades(origin) {
  const stats = await request(origin, "/api/catalog-stats", 200);
  assert.equal(stats.verifiedCommercialGrades, 0);
  assert.equal(stats.materialsAwaitingVerification, 0);
  assert.equal(stats.verifiedPropertyDataPoints, 0);
  for (const uri of ["/api/materials", "/api/recommendation-candidates"]) {
    const data = await request(origin, uri, 200);
    assert.equal(data.total, 0);
    assert.deepEqual(data.items, []);
  }
}

async function expectUnavailableStats(origin) {
  const unavailable = await request(origin, "/api/catalog-stats", 503);
  assert.equal(unavailable.reason, "catalog_stats_unavailable");
}

function assertAbsent(data, hidden) {
  const text = JSON.stringify(data);
  assert.doesNotMatch(text, /importBatchId|importedAt|created_by_batch_id|import_source|report_json|externalAiIds|claimProvenance/);
  for (const { id, grade } of hidden) {
    assert.equal(text.includes(id), false, id);
    assert.equal(text.includes(grade), false, grade);
  }
}

const revision = "TEST REV 7";
const sheetUrl = (grade, page) => `https://example.invalid/${grade}.pdf#page=${page}`;
const firstGradeUrl = n => sheetUrl(fixtures[0].commercialGrade, n);
const convertedYield = 6000 * 0.006894757293168;

function assertSourcePage(source, page) {
  assert.deepEqual([source.sourceUrl, source.sourcePage, source.sourceVersion],
    [firstGradeUrl(page), String(page), revision]);
}

function assertTensileProjection(item) {
  const refs = item.propertyProjections.tensile_strength.entries[0].supportingClaimRefs;
  assert.equal(refs.length, 1);
  assertSourcePage(refs[0], 3);
  assert.deepEqual([refs[0].originalValue, refs[0].originalUnit], [82, "MPa"]);
}

function assertStrengthClaims(properties) {
  const [tensile] = properties.tensile_strength, [yieldClaim] = properties.yield_strength;
  assert.notEqual(yieldClaim.evidenceId, tensile.evidenceId);
  assertSourcePage(tensile.source, 3);
  assertSourcePage(yieldClaim.source, 6);
  assert.deepEqual([tensile.value, tensile.unit, tensile.originalValue, tensile.originalUnit],
    [82, "MPa", 82, "MPa"]);
  assert.deepEqual([yieldClaim.value, yieldClaim.unit, yieldClaim.originalValue, yieldClaim.originalUnit,
    yieldClaim.testStandard, yieldClaim.originalTestStandard],
    [convertedYield, "MPa", 6000, "psi", "ISO 527-1/-2", "ISO 527-1,-2"]);
}

// Exercise the actual importer, SQLite, public API and browser together.
// The first grade has both strengths. The second has no tensile measurement.
async function checkYieldWorkflow(runtime) {
  const database = prepareEmptyRuntime(runtime);
  const materials = structuredClone(fixtures);
  for (const [index, item] of materials.entries()) {
    const location = n => ({ sourceUrl: sheetUrl(item.commercialGrade, n), sourceVersion: revision });
    Object.assign(item.identitySources[0], location(1));
    item.officialTdsLinks = [item.identitySources[0].sourceUrl];
    const pages = { density: 2, tensile_strength: 3, hdt: 4, continuous_use_temperature: 5 };
    for (const { measurements, propertyKey } of item.properties) Object.assign(measurements[0], location(pages[propertyKey]));
    const tensile = item.properties.find(p => p.propertyKey === "tensile_strength");
    const measurement = { ...tensile.measurements[0], ...location(6), testStandard: "ISO 527-1,-2",
      testCondition: "23 degC; 50% RH; 50 mm/min",
      value: index === 1 ? 0.073 : 6000, unit: index === 1 ? "GPa" : "psi" };
    if (index === 1) item.properties = item.properties.filter(p => p !== tensile);
    item.properties.push({ propertyKey: "yield_strength", measurements: [measurement] });
  }
  importTestFixtures(runtime, database, materials);
  const rows = fixtureRows(database);
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    const registry = db.prepare(`SELECT source_id FROM material_evidence WHERE material_id=?
      UNION ALL SELECT source_id FROM material_property_evidence WHERE material_id=?`).all(rows[0].id, rows[0].id);
    assert.equal(registry.length, 6);
    assert.ok(registry.every(row => row.source_id != null && row.source_id === registry[0].source_id),
      "Identity and measurements must reference a single registered document");
  } finally { db.close(); }
  configureTestVisibility(database, rows);
  buildFixtureStats(runtime, database);
  await probe(runtime, database, "independent yield evidence", null, async origin => {
    const list = await request(origin, "/api/materials?minTensileMpa=50", 200);
    assert.deepEqual(list.items.map(item => item.id), [rows[0].id]);
    assertTensileProjection(list.items[0]);
    assertAbsent(list, rows.slice(2));
    await runBrowser(origin, rows, checkYieldReport);
  });
}

async function checkYieldReport(page, response, ids, hidden) {
  const query = "屈服强度至少 60 MPa，ISO 527-1,-2，23 °C，50% RH，50 mm/min";
  await page.fill("#requirementInput", query);
  const [recall] = await Promise.all([response("/api/recommendation-candidates"), page.click("#recommendButton")]);
  await page.waitForFunction(() => state.recommendationResult && !state.recommendationLoading);
  const result = await page.evaluate(() => state.recommendationResult);
  assert.deepEqual(result.totals, { verified: 1, potential: 0, rejected: 1 });
  const winner = result.groups.verifiedMatches[0];
  assert.equal(winner.material.id, ids[1]);
  const first = recall.items.find(item => item.id === ids[0]).evidence.properties;
  assertStrengthClaims(first);
  const proof = winner.requirementResults[0].evidenceDetails[0];
  assert.deepEqual([proof.value, proof.comparisonValue, proof.standard, proof.condition],
    ["0.073 GPa", 73, "ISO 527-1/-2", "23 degC; 50% RH; 50 mm/min"]);
  const card = page.locator('.recommendation-card[data-grade-id="' + ids[1] + '"]');
  const table = await card.locator(".requirement-evidence-table").textContent();
  assert.match(table, /屈服强度/);
  assert.match(table, /73 MPa/);
  assert.match(table, /50% RH/);
  const [detail] = await Promise.all([response("/api/materials/" + ids[1]), card.locator("[data-detail-id]").click()]);
  assert.equal(detail.tensile, null);
  assert.equal(detail.data_quality.level, "medium");
  assert.equal(detail.externalAiAllowed, false);
  assert.equal(detail.evidence.properties.yield_strength[0].evidenceId, proof.evidenceId);
  assert.equal(await page.locator("#detailContent .requirement-evidence-table").textContent(), table);
  await page.click("#closeDialogButton");
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.locator("[data-export-report]").click()]);
  await popup.waitForFunction(() => document.body.dataset.printed === "true");
  assert.equal(await popup.locator(".material").count(), 1);
  assert.equal(await popup.locator(".material .requirement-evidence-table").textContent(), table);
  assertAbsent([recall, detail, result, await popup.content()], hidden);
  if (output) await popup.screenshot({ path: path.join(output, "yield-report.png"), fullPage: true });
  summary.yield = { query, totals: result.totals, verifiedId: ids[1], proof, tensileFilterIds: [ids[0]] };
  await popup.close();
  await checkDocumentPages(page, response, ids[0], first, hidden);
}

async function checkDocumentPages(page, response, id, claims, hidden) {
  const card = page.locator('.recommendation-card[data-grade-id="' + id + '"]');
  const query = "拉伸强度至少 50 MPa，屈服强度至少 40 MPa";
  await page.fill("#requirementInput", query);
  await page.click("#recommendButton");
  const checkRows = async (container, fullClaims = false) => {
    for (const [key, n] of [["tensile_strength", 3], ["yield_strength", 6]]) {
      const selector = fullClaims ? '.property-evidence-row[data-property-key="' + key + '"]'
        : '.evidence-reference[data-evidence-id="' + claims[key][0].evidenceId + '"]';
      const row = container.locator(selector);
      const text = await row.textContent();
      assert.ok(text.includes("文档版次 " + revision + " · 页码 " + n), text);
      assert.equal(await row.locator("a").getAttribute("href"), firstGradeUrl(n));
      if (n === 6) {
        assert.ok(text.includes("原始值 6000 psi → " + convertedYield + " MPa"), text);
        assert.match(text, /ISO 527-1\/-2 · 原始标准 ISO 527-1,-2/);
      } else {
        assert.match(text, /82 MPa/);
        assert.doesNotMatch(text, /6000 psi/);
      }
    }
  };
  await checkRows(card);
  const [detail] = await Promise.all([response("/api/materials/" + id), card.locator("[data-detail-id]").click()]);
  assertSourcePage(detail.evidence.identity.sources[0], 1);
  assertTensileProjection(detail);
  assertStrengthClaims(detail.evidence.properties);
  const content = page.locator("#detailContent");
  const source = content.locator(".source-item");
  assert.equal(await source.locator("a").getAttribute("href"), firstGradeUrl(1));
  assert.match(await source.textContent(), /文档版次 TEST REV 7 · 页码 1/);
  await checkRows(content);
  await checkRows(content, true);
  await page.click("#closeDialogButton");
  await card.locator("[data-compare-id]").click();
  await page.waitForFunction(value => state.selected.has(value), id);
  await page.locator('a[data-route-link="compare"]').click();
  await checkRows(page.locator(".comparison-evidence"));
  assertAbsent(await page.locator("#comparePanel").textContent(), hidden);
  await page.locator('a[data-route-link="home"]').click();
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.locator("[data-export-report]").click()]);
  await popup.waitForFunction(() => document.body.dataset.printed === "true");
  await checkRows(popup.locator('.material[data-grade-id="' + id + '"]'));
  assertAbsent([detail, await popup.content()], hidden);
  if (output) await popup.screenshot({ path: path.join(output, "document-pages.png"), fullPage: true });
  await popup.close();
  // Clear the request so ordinary comparison reads the projection and yield claims directly.
  await page.locator("#clearRecommendationButton").click();
  await page.locator('a[data-route-link="compare"]').click();
  assert.equal(await page.locator(".comparison-evidence").count(), 0);
  const cells = page.locator("#compareTableWrap td");
  const tensile = cells.filter({ has: page.locator('a[href="' + firstGradeUrl(3) + '"]') });
  assert.match(await tensile.textContent(), /82 MPa.*文档版次 TEST REV 7 · 页码 3/s);
  const yieldCell = cells.filter({ hasText: "6000 psi" });
  assert.match(await yieldCell.textContent(), /6000 psi → 41\.368543759008 MPa.*#page=6.*文档版次 TEST REV 7 · 页码 6/s);
  assertAbsent(await page.locator("#comparePanel").textContent(), hidden);
  summary.document = { query, id, revision, claims: [claims.tensile_strength[0], claims.yield_strength[0]] };
  console.log("F10 same PDF pages, revision and original measurements in actual API, detail, comparison and print PASS");
}

async function runBrowser(origin, rows, extraCheck) {
  const visible = rows.slice(0, 2), hidden = rows.slice(2);
  const ids = visible.map(r => r.id);
  const browser = await chromium.launch({ headless: true, env: runtimeEnvironment(),
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 950 } });
    ctx.setDefaultTimeout(10000);
    const errors = [], calls = [];
    ctx.on("page", tab => tab.on("pageerror", error => errors.push(error.message)));
    await ctx.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin || req.method() !== "GET") {
        errors.push(req.method() + " " + url.pathname);
        return route.abort();
      }
      if (url.pathname.startsWith("/api/")) calls.push(url.pathname);
      return route.continue();
    });
    await ctx.routeWebSocket("**/*", socket => { errors.push(socket.url()); socket.close(); });
    await ctx.addInitScript(() => { window.print = () => { document.body.dataset.printed = "true"; }; });
    const page = await ctx.newPage();
    const response = pathname => page.waitForResponse(r => new URL(r.url()).pathname === pathname).then(r => {
      assert.equal(r.status(), 200, pathname);
      return r.json();
    });
    const [stats, catalog] = await Promise.all([
      response("/api/catalog-stats"), response("/api/materials"), page.goto(origin + "/index.html")
    ]);
    assert.equal(stats.verifiedCommercialGrades, 2);
    assert.equal(stats.materialsAwaitingVerification, 0);
    assert.match(stats.generation.datasetDigest, /^[a-f0-9]{64}$/);
    await page.selectOption("#languageSelect", "zh");
    if (extraCheck) {
      assert.equal(stats.verifiedPropertyDataPoints, 9);
      assertAbsent([stats, catalog], hidden);
      await extraCheck(page, response, ids, hidden);
      assert.deepEqual(errors, []);
      return;
    }
    assert.equal(stats.verifiedPropertyDataPoints, 8);
    await page.fill("#requirementInput", query);
    const [recall] = await Promise.all([response("/api/recommendation-candidates"), page.click("#recommendButton")]);
    await page.waitForFunction(() => state.recommendationResult && !state.recommendationLoading);
    const result = await page.evaluate(() => state.recommendationResult);
    assert.deepEqual(result.totals, { verified: 2, potential: 0, rejected: 0 });
    assert.equal(recall.eligibleTotal, 2);
    for (const data of [catalog, recall]) {
      assert.deepEqual(data.generation, stats.generation);
      assert.equal(data.total, 2);
      assert.deepEqual(data.items.map(item => item.id).sort(), [...ids].sort());
      assert.ok(data.items.every(item => item.externalAiAllowed === false));
    }
    assertAbsent([stats, catalog, recall, result], hidden);
    const tables = [];
    for (const [index, { id, grade }] of visible.entries()) {
      const candidate = result.groups.verifiedMatches.find(c => c.material.id === id);
      assert.equal(candidate.material.commercialGrade, grade);
      const requirements = candidate.requirementResults;
      assert.equal(requirements.length, 3);
      assert.ok(requirements.every(row => row.status === "satisfied"));
      const [strength, temp] = ["tensile_strength", "continuous_use_temperature"]
        .map(key => requirements.find(row => row.propertyKey === key).evidenceDetails[0]);
      assert.deepEqual([strength.value, strength.standard, strength.condition],
        [(82 - index) + " MPa", "ASTM D638", "23 degC; dry"]);
      assert.deepEqual([temp.value, temp.standard, temp.condition],
        [(107 + index) + " degC", "IEC 60216", "20,000 h criterion"]);
      const evidenceIds = requirements.flatMap(row => row.evidenceDetails.map(e => e.evidenceId)).sort();
      assert.deepEqual(evidenceIds.map(ref => ref.slice(0, 2)), ["C-", "P-", "P-"]);
      const card = page.locator('.recommendation-card[data-grade-id="' + id + '"]');
      tables.push(await card.locator(".requirement-evidence-table").textContent());
      const [detail] = await Promise.all([response("/api/materials/" + id), card.locator("[data-detail-id]").click()]);
      assert.equal(detail.id, id);
      assert.equal(detail.externalAiAllowed, false);
      assert.deepEqual(detail.generation, stats.generation);
      assertAbsent(detail, hidden);
      const claims = [...Object.values(detail.evidence.properties).flat(), ...detail.evidence.certifications];
      assert.ok(evidenceIds.every(ref => claims.some(claim => claim.evidenceId === ref)));
      assert.equal(await page.locator("#detailContent .requirement-evidence-table").textContent(), tables[index]);
      assert.equal(await page.locator("#runAiAnalysisButton").isDisabled(), true);
      assert.match(await page.locator("#analysisContent").textContent(), /未获向外部 AI/);
      await page.locator("#detailContent [data-ask-copilot]").click();
      assert.ok((await page.locator("#copilotContext").textContent()).includes("分数 " + candidate.score));
      await page.fill("#copilotInput", "拉伸强度");
      await page.locator('#copilotForm button[type="submit"]').click();
      assert.match(await page.locator(".copilot-message").last().textContent(), new RegExp(strength.value));
      await page.locator('a[data-route-link="home"]').click();
      await card.locator("[data-compare-id]").click();
      await page.waitForFunction(id => state.selected.has(id), id);
      summary.grades.push({ id, grade, evidenceIds, strength, temp });
    }
    await page.locator('a[data-route-link="compare"]').click();
    assert.deepEqual(await page.locator(".comparison-evidence .requirement-evidence-table").allTextContents(), tables);
    assert.equal(await page.locator("#runAiCompareButton").isDisabled(), true);
    assert.match(await page.locator("#aiCompareContent").textContent(), /未获向外部 AI/);
    assertAbsent(await page.locator("#comparePanel").innerText(), hidden);
    if (output) await page.locator("#comparePanel").screenshot({ path: path.join(output, "comparison.png") });
    await page.locator('a[data-route-link="home"]').click();
    const [popup] = await Promise.all([page.waitForEvent("popup"), page.locator("[data-export-report]").click()]);
    await popup.waitForFunction(() => document.body.dataset.printed === "true");
    assert.equal(await popup.locator(".material").count(), 2);
    for (const [index, id] of ids.entries()) {
      const proof = popup.locator('[data-grade-id="' + id + '"] .requirement-evidence-table');
      assert.equal(await proof.textContent(), tables[index]);
    }
    assertAbsent([await popup.content(), calls], hidden);
    if (output) await popup.pdf({ path: path.join(output, "two-grades.pdf"), format: "A4", printBackground: true });
    assert.deepEqual(errors, []);
    Object.assign(summary, { browser: browser.version(), generation: stats.generation, calls, errors });
    console.log("F01 two-grade catalog, recall, details, same-condition comparison and print PASS");
  } finally { await browser.close(); }
}

async function main() {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "matfinder-phase-d-"));
  const relative = path.relative(path.resolve(__dirname, ".."), runtime);
  assert.ok(relative.startsWith(".." + path.sep) || path.isAbsolute(relative));
  try {
    if (output) fs.mkdirSync(output, { recursive: true });
    const database = prepareEmptyRuntime(runtime);
    await probe(runtime, database, "missing statistics", "catalog_stats_unavailable", expectUnavailableStats);
    buildFixtureStats(runtime, database);
    await probe(runtime, database, "empty", "no_verified_public_grades", expectNoPublicGrades);
    importTestFixtures(runtime, database, fixtures);
    const rows = fixtureRows(database);
    buildFixtureStats(runtime, database);
    await probe(runtime, database, "review only", "no_verified_public_grades", expectNoPublicGrades);
    configureTestVisibility(database, rows);
    // Keep the previous statistics to ensure a change of visible rows invalidates them.
    await probe(runtime, database, "stale statistics", "catalog_stats_unavailable", expectUnavailableStats);
    buildFixtureStats(runtime, database);
    // Each server permits exactly three AI requests per client in this interval.
    // Test both routes with real limits and current statistics on each host.
    const hidden = rows.slice(2);
    await probe(runtime, database, "public without external AI permission", null, async origin => {
      const ids = rows.slice(0, 2).map(row => row.id);
      const expected = { error: "external_ai_not_authorized" };
      for (const materialId of ids) {
        assert.deepEqual(await request(origin, "/api/material-analysis", 403, { materialId }), { ...expected, materialIds: [materialId] });
      }
      assert.deepEqual(await request(origin, "/api/material-comparison", 403, { materialIds: ids }), { ...expected, materialIds: ids });
      summary.externalAi = { ids, analysis: 403, comparison: 403 };
    });
    await probe(runtime, database, "current statistics and hidden rows", null, async origin => {
      for (const { id, grade } of hidden) {
        const search = await request(origin, "/api/materials?q=" + encodeURIComponent(grade), 200);
        assert.equal(search.total, 0);
        assert.deepEqual(search.items, []);
        const detail = await request(origin, "/api/materials/" + id, 404);
        const analysis = await request(origin, "/api/material-analysis", 404, { materialId: id });
        assertAbsent([search, detail, analysis], hidden);
      }
    });
    await probe(runtime, database, "same-condition selection", null, async origin => {
      await runBrowser(origin, rows);
      for (const { id, grade } of hidden) {
        const blocked = await request(origin, "/api/material-comparison", 400, { materialIds: [rows[0].id, id] });
        assertAbsent(blocked, hidden);
        summary.blocked.push({ id, grade, detail: 404, analysis: 404, comparison: 400 });
      }
      console.log("F14 review, admin_only and mislabeled generated grades excluded from public views and both AI endpoints PASS");
    });
    await verifyBatchGrants(path.join(runtime, "grants"));
    await checkYieldWorkflow(path.join(runtime, "yield"));
    if (output) fs.writeFileSync(path.join(output, "workflow.json"), JSON.stringify(summary, null, 2));
  } finally {
    const tempPath = path.relative(os.tmpdir(), runtime);
    assert.ok(tempPath && !tempPath.startsWith("..") && !path.isAbsolute(tempPath));
    fs.rmSync(runtime, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 });
  }
}

if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
