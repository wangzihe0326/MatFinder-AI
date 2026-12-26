"use strict";
// F30. Only synthetic records in a temporary database, with outbound calls blocked.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { chromium } = require("playwright");
const { runtimeEnvironment, inputMaterial, prepareEmptyRuntime, importTestFixtures,
  buildFixtureStats, startServer, stopServer } = require("./test-safe-rendering");
const endpoint = "/api/recommendation-candidates";
const requirement = "Tensile strength at least 50 MPa";

function visibility(database, name, from, to) {
  const db = new DatabaseSync(database);
  try {
    assert.equal(db.prepare("UPDATE materials SET catalog_visibility=? WHERE grade_name=? AND catalog_visibility=?")
      .run(to, name, from).changes, 1);
  } finally { db.close(); }
}

async function verifyServer(origin, database, removed) {
  const url = origin + endpoint;
  const first = await fetch(url);
  const tag = first.headers.get("etag");
  const before = await first.json();
  assert.equal(before.total, 9);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(tag, `W/"public-candidates-v1-1-${before.generation.datasetDigest}-${before.generation.policyDigest}"`);
  const headers = { "If-None-Match": tag };
  const unchanged = await fetch(url, { headers });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.headers.get("etag"), tag);
  assert.equal(unchanged.headers.get("cache-control"), "no-store");
  assert.equal(await unchanged.text(), "");
  assert.equal((await fetch(url + "?audit=1", { headers })).status, 400);
  for (const identity of [{ Authorization: "Bearer TEST-ONLY" }, { Cookie: "test=only" }]) {
    const response = await fetch(url, { headers: { ...headers, ...identity } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("etag"), null);
    assert.deepEqual(await response.json(), before);
  }
  // Simulate revoking a grade while a server is running. An old validator must
  // immediately stop working, even before catalog statistics are rebuilt.
  visibility(database, removed, "public", "review");
  const changed = await fetch(url, { headers });
  assert.equal(changed.status, 200);
  assert.equal(changed.headers.get("etag"), null);
  const current = await changed.json();
  assert.equal(current.generation, null);
  assert.equal(current.total, 8);
  assert.ok(!JSON.stringify(current).includes(removed));
  console.log("F30 HTTP 304, no-store, credential isolation and live fixture visibility change PASS");
}

async function verifyBrowser(origin) {
  const browser = await chromium.launch({ headless: true, env: runtimeEnvironment(),
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    await context.addCookies([{ name: "fixture", value: "only", url: origin }]);
    const page = await context.newPage();
    const failures = [], calls = [], statuses = [];
    page.setDefaultTimeout(8000);
    page.on("pageerror", error => failures.push(error.message));
    page.on("response", response => {
      if (response.url() === origin + endpoint) statuses.push(response.status());
    });
    await context.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET") {
        failures.push(url.pathname);
        return route.abort();
      }
      if (url.pathname === endpoint) {
        const headers = await request.allHeaders();
        if (headers.authorization || headers.cookie || url.search) failures.push("non-public candidate request");
        calls.push(headers["if-none-match"] || null);
      }
      return route.continue();
    });
    await page.goto(origin + "/index.html");
    await page.waitForFunction(() => !catalogInitializing && catalogPageGeneration);
    const submit = (query = requirement) => page.evaluate(async text => {
      elements.requirementInput.value = text;
      await runRecommendation();
      return state.recommendationResult?.totals?.verified || 0;
    }, query);
    const first = await page.evaluate(async text => {
      elements.requirementInput.value = "Tensile strength at least 900 MPa";
      const old = runRecommendation();
      elements.requirementInput.value = text;
      await Promise.all([old, runRecommendation()]);
      return { total: state.recommendationResult.totals.verified, query: state.recommendationResult.query,
        payload: candidatePool.payload, etag: candidatePool.etag };
    }, requirement);
    assert.equal(first.total, 8);
    assert.equal(first.query, requirement);
    assert.deepEqual(calls, [null]);
    assert.equal(await submit(), 8);
    assert.equal(await submit("Tensile strength at least 70 MPa"), 0);
    assert.deepEqual(calls, [null, first.etag, first.etag]);
    assert.deepEqual(statuses, [200, 304, 304]);
    console.log("F30 Chrome coalesced overlapping queries, latest wins, three submissions transferred one full body PASS");

    // Exercise bad or stale replies independently of rate limits using the
    // real fixture payload captured above. No synthetic response touches disk.
    let mode = "ok";
    const probes = [];
    const invalidTag = first.etag.replace(first.payload.generation.policyDigest, "f".repeat(64));
    await page.route(origin + endpoint, async route => {
      probes.push((await route.request().allHeaders())["if-none-match"] || null);
      if (mode === "denied") return route.fulfill({ status: 403, json: {} });
      if (mode === "invalid304") return route.fulfill({ status: 304, headers: { ETag: invalidTag } });
      const json = structuredClone(first.payload);
      if (mode === "partial") json.complete = false;
      if (mode === "changed") json.generation.policyDigest = "f".repeat(64);
      return route.fulfill({ json, headers: { ETag: mode === "wrongTag" ? invalidTag : first.etag } });
    });
    await page.evaluate(() => { candidatePool.expires = Date.now() - 1; });
    assert.equal(await submit(), 8);
    assert.equal(probes.at(-1), null, "Expired entry must reload");
    for (const failure of ["invalid304", "denied", "partial", "changed"]) {
      mode = failure;
      assert.equal(await submit(), 0);
      assert.equal(probes.at(-1), first.etag);
      assert.ok(await page.evaluate(() => state.recommendationLoadError && !state.recommendationResult &&
        !state.recommendationCache.size && !candidatePool && !candidateFlight));
      mode = "ok";
      assert.equal(await submit(), 8, "Retry the same query after " + failure);
      assert.equal(probes.at(-1), null);
    }
    mode = "wrongTag";
    assert.equal(await submit(), 8);
    assert.equal(await page.evaluate(() => candidatePool), null);
    mode = "ok";
    assert.equal(await submit(), 8);
    assert.equal(probes.at(-1), null);
    await page.evaluate(() => { adminToken = "TEST-ONLY"; clearAuditAccess(); });
    assert.equal(await submit(), 8);
    assert.equal(probes.at(-1), null, "A permission transition discards the anonymous snapshot");
    assert.deepEqual(failures, []);
    console.log("F30 expiry, wrong ETags, denied access, incomplete data, policy changes and clean retries PASS");
  } finally { await browser.close(); }
}

async function main() {
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "phase-g-recall-"));
  const relative = path.relative(path.resolve(__dirname, ".."), runtime);
  assert.ok(relative.startsWith(".." + path.sep) || path.isAbsolute(relative));
  let child;
  try {
    const database = prepareEmptyRuntime(runtime);
    const grades = Array.from({ length: 9 }, (_, index) => inputMaterial("TEST-ONLY-F30-" + index));
    importTestFixtures(runtime, database, grades);
    for (const grade of grades) visibility(database, grade.commercialGrade, "review", "public");
    buildFixtureStats(runtime, database);
    child = await startServer(runtime, database);
    await verifyServer(child.origin, database, grades[8].commercialGrade);
    assert.doesNotMatch(child.logs(), /SEC01_UNEXPECTED_OUTBOUND/);
    await stopServer(child);
    buildFixtureStats(runtime, database);
    child = await startServer(runtime, database);
    await verifyBrowser(child.origin);
    assert.doesNotMatch(child.logs(), /SEC01_UNEXPECTED_OUTBOUND/);
  } finally {
    await stopServer(child);
    fs.rmSync(runtime, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
