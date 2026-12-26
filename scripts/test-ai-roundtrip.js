"use strict";
// Phase E. Real Chrome -> local HTTP -> temporary SQLite -> Responses adapter.
// Only the final provider transport is replaced. The loopback preloader in
// test-safe-rendering independently rejects outbound sockets in the server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { chromium } = require("playwright");
const { runtimeEnvironment, inputMaterial, prepareEmptyRuntime, importTestFixtures,
  buildFixtureStats, startServer, stopServer } = require("./test-safe-rendering");

const output = process.env.MATFINDER_AI_EVIDENCE_DIR;
const summary = { testOnly: true, requests: [], provider: [], errors: [] };

function prepare(runtime) {
  const database = prepareEmptyRuntime(runtime);
  const grades = ["TEST-ONLY-E01", "TEST-ONLY-E02"].map(inputMaterial);
  for (const [index, material] of grades.entries()) {
    const find = key => material.properties.find(p => p.propertyKey === key).measurements[0];
    find("tensile_strength").value = 82 - index;
    find("hdt").testCondition = index ? "0.45 MPa" : "1.8 MPa";
    for (const group of material.properties) {
      group.measurements[0].sourceUrl += "/" + material.commercialGrade + ".pdf#page=4";
    }
  }
  importTestFixtures(runtime, database, grades);
  const db = new DatabaseSync(database);
  let ids;
  try {
    const show = db.prepare("UPDATE materials SET catalog_visibility='public' " +
      "WHERE grade_name=? AND catalog_visibility='review' RETURNING material_id");
    ids = grades.map(item => show.get(item.commercialGrade).material_id);
    assert.equal(db.prepare("UPDATE import_batches SET import_source='reviewed-release-v1', " +
      "report_json=json_set(report_json, '$.externalAiIds', json(?)) " +
      "WHERE operator='TEST ONLY' AND import_source='SEC-01B browser regression' AND status='committed'")
      .run(JSON.stringify(ids)).changes, 1);
  } finally { db.close(); }
  buildFixtureStats(runtime, database);
  return { database, ids };
}

// Serialized into a child-process preload. Never delegate to a real transport.
function fakeProvider() {
  const fs = require("node:fs");
  const assert = require("node:assert/strict");
  let count = 0;
  global.fetch = async (url, { body }) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const request = JSON.parse(body);
    assert.equal(request.store, false);
    assert.doesNotMatch(body, /REAL-|TEST.ONLY|example\.invalid|P-\d+|sourceUrl/);
    const prompt = JSON.parse(request.input);
    const keys = prompt.groups.map(g => g.propertyKey);
    assert.equal(keys.includes("hdt"), prompt.kind === "analysis");
    const picked = ["tensile_strength", "density"].map(key =>
      prompt.groups.find(g => g.propertyKey === key).groupId);
    const invalid = ++count === 1;
    const answer = invalid ? { groupIds: picked, overview: "99999 MPa TEST ONLY" } : { groupIds: picked };
    fs.appendFileSync("provider.jsonl", JSON.stringify({ kind: prompt.kind, keys, picked, invalid }) + "\n");
    return Response.json({ status: "completed", output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(answer) }]
    }] });
  };
}

async function checkPanel(panel, groups, image) {
  await panel.locator(".ai-evidence-entries").first().waitFor();
  const text = await panel.innerText();
  assert.doesNotMatch(text, /99999|Unsupported fixture/);
  assert.equal(await panel.locator(".ai-evidence-entries").count(), groups.length);
  for (const group of groups) {
    assert.ok(text.includes(group.groupId));
    for (const entry of group.entries) {
      assert.ok(text.includes(entry.evidenceId));
      assert.ok(text.includes(entry.value + " " + entry.unit));
      assert.ok(text.includes(entry.testStandard) && text.includes(entry.testCondition));
      assert.equal(await panel.locator('a[href="' + entry.source.sourceUrl + '"]').count(), 1);
    }
  }
  for (const width of [390, 1440]) {
    await panel.page().setViewportSize({ width, height: 930 });
    const overflow = await panel.evaluate(element => [element, ...element.querySelectorAll(".ai-evidence-entries, .ai-evidence-entries > div")]
      .filter(node => node.scrollWidth > node.clientWidth + 1).length);
    assert.equal(overflow, 0, image + " " + width + "px overflow");
    if (output) await panel.screenshot({ path: path.join(output, image + "-" + width + ".png") });
  }
}

async function verify(origin, ids) {
  const browser = await chromium.launch({ headless: true, env: runtimeEnvironment(),
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    summary.browser = browser.version();
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 930 } });
    context.setDefaultTimeout(10000);
    await context.route("**/*", route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== origin || !["GET", "POST"].includes(req.method())) {
        summary.errors.push(req.method() + " " + url.pathname);
        return route.abort();
      }
      if (req.method() === "POST") summary.requests.push(url.pathname);
      return route.continue();
    });
    await context.routeWebSocket("**/*", socket => { summary.errors.push(socket.url()); socket.close(); });
    const page = await context.newPage();
    page.on("pageerror", error => summary.errors.push(error.message));
    await page.goto(origin + "/index.html");
    await page.selectOption("#languageSelect", "zh");
    await page.fill("#requirementInput", "拉伸强度至少 50 MPa");
    await page.click("#recommendButton");
    const cards = ids.map(id => page.locator('.recommendation-card[data-grade-id="' + id + '"]'));
    await cards[0].locator("[data-detail-id]").click();
    await page.waitForFunction(() => !document.querySelector("#runAiAnalysisButton").disabled);
    assert.deepEqual(summary.requests, []);
    async function send(kind, status) {
      const [res] = await Promise.all([
        page.waitForResponse(r => r.url() === origin + "/api/material-" + kind),
        page.click(kind === "analysis" ? "#runAiAnalysisButton" : "#runAiCompareButton")
      ]);
      assert.equal(res.status(), status, await res.text());
      return res.json();
    }
    const analysis = page.locator("#analysisContent");
    const failure = await send("analysis", 502);
    assert.doesNotMatch(JSON.stringify(failure), /99999/);
    await analysis.locator(".ai-local-evidence summary").click();
    await page.waitForFunction(() => document.querySelector("#analysisContent").innerText.includes("82 MPa"));
    assert.doesNotMatch(await analysis.innerText(), /99999/);
    assert.equal(await page.evaluate(() => state.analysisCache.size), 0);
    if (output) {
      // Capture the visible local rows inside the scrollable modal. A full
      // element screenshot would include the backdrop below the dialog.
      await analysis.evaluate(panel => panel.scrollIntoView({ block: "start", behavior: "instant" }));
      const bounds = await analysis.boundingBox();
      const row = await analysis.locator('[data-property-key="tensile_strength"]').first().boundingBox();
      await page.screenshot({ path: path.join(output, "fallback.png"),
        clip: { x: bounds.x, y: bounds.y, width: bounds.width, height: row.y + row.height - bounds.y } });
    }
    console.log("F15 unsupported claim rejected, local evidence visible and failed request uncached PASS");

    const valid = await send("analysis", 200);
    assert.equal(valid.materialId, ids[0]);
    await checkPanel(analysis, valid.analysis.groups, "analysis");
    await page.click("#runAiAnalysisButton");
    assert.equal(summary.requests.length, 2, "verified analysis should be cached");
    await page.keyboard.press("Escape");
    for (const [index, card] of cards.entries()) {
      await card.locator("[data-compare-id]").click();
      await page.waitForFunction(id => state.selected.has(id), ids[index]);
    }
    await page.locator('a[data-route-link="compare"]').click();
    assert.equal(summary.requests.length, 2, "local compare must not invoke a model");
    const pair = await send("comparison", 200);
    assert.deepEqual(pair.materialIds, ids);
    assert.deepEqual(pair.comparison.groups[0].entries.map(entry => entry.value), [82, 81]);
    await checkPanel(page.locator("#aiCompareContent"), pair.comparison.groups, "comparison");
    await page.click("#runAiCompareButton");
    assert.equal(summary.requests.length, 3);
    assert.deepEqual(summary.errors, []);
    console.log("F15/F16 Chrome to real HTTP, same-context evidence, traceability and verified caches at 390/1440px PASS");
  } finally { await browser.close(); }
}

async function main() {
  if (output) fs.mkdirSync(output, { recursive: true });
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "phase-e-"));
  const relative = path.relative(process.cwd(), runtime);
  assert.ok(relative.startsWith(".." + path.sep) || path.isAbsolute(relative));
  let child;
  try {
    const { database, ids } = prepare(runtime);
    const preload = path.join(runtime, "fake-provider.cjs");
    fs.writeFileSync(preload, "(" + fakeProvider.toString() + ")();", { flag: "wx" });
    child = await startServer(runtime, database, preload);
    await verify(child.origin, ids);
    assert.doesNotMatch(child.logs(), /SEC01_UNEXPECTED_OUTBOUND/);
    summary.provider = fs.readFileSync(path.join(runtime, "provider.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(summary.provider.map(call => call.invalid), [true, false, false]);
    assert.deepEqual(summary.provider[0].picked, summary.provider[1].picked);
    if (output) fs.writeFileSync(path.join(output, "roundtrip.json"), JSON.stringify(summary, null, 2));
  } finally {
    if (child) await stopServer(child);
    assert.equal(path.dirname(runtime), path.resolve(os.tmpdir()));
    fs.rmSync(runtime, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
