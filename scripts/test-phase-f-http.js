"use strict";
// No request interception: measure the real browser cache against the real Node server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
const { prepareEmptyRuntime, buildFixtureStats, runtimeEnvironment,
  startServer, stopServer } = require("./test-safe-rendering");
const output = process.env.MATFINDER_UX_DIR;
const report = { environment: "isolated empty catalog, loopback, no throttling", bytes: {}, samples: [], results: [] };
const routes = ["/", "/about", "/materials"];

async function checkHttp(origin, root) {
  for (const page of [...routes, "/index.html", "/families", "/audit", "/compare", "/pilot", "/copilot",
    "/favicon.ico", "/not-a-page", "/missing.html"]) {
    const url = origin + page;
    const headers = { Accept: "text/html" };
    const response = await fetch(url, { headers });
    const head = await fetch(url, { headers, method: "HEAD" });
    const text = await response.text();
    assert.equal(response.status, /not-a-page|missing/.test(page) ? 404 : 200, page);
    assert.equal(response.status, head.status);
    assert.equal(await head.text(), "");
    for (const key of ["content-type", "content-length", "cache-control", "etag"]) {
      assert.equal(head.headers.get(key), response.headers.get(key), page + " " + key);
    }
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    if (response.status === 404) {
      assert.match(text, /href="\/"/);
      assert.match(text, /href="\/materials"/);
    } else if (page === "/favicon.ico") {
      assert.match(response.headers.get("content-type"), /image\/svg/);
      assert.match(text, /<svg/);
    } else {
      assert.match(text, /name="description"/);
      assert.match(text, /rel="icon"/);
      assert.match(text, /<title>[^<]+<\/title>/);
      if (!["/", "/materials", "/families"].includes(page)) assert.equal(response.headers.get("x-robots-tag"), "noindex");
    }
  }
  for (const name of ["/", "/materials", "/app.js", "/styles.css", "/assets/explorer/materials.json",
    "/assets/explorer/styles.css", "/assets/explorer/explorer.js"]) {
    const res = await fetch(origin + name, { headers: { "Accept-Encoding": "gzip" } });
    assert.equal(res.headers.get("content-encoding"), "gzip");
    const body = await res.text();
    report.bytes[name] = { raw: Buffer.byteLength(body), gzip: Number(res.headers.get("content-length")) };
    assert.ok(report.bytes[name].gzip < report.bytes[name].raw);
    const etag = res.headers.get("etag");
    assert.ok(etag);
    const revisit = await fetch(origin + name, { headers: { "If-None-Match": etag } });
    assert.equal(revisit.status, 304);
    assert.equal(await revisit.text(), "");
    const plain = await fetch(origin + name, { headers: { "Accept-Encoding": "gzip;q=0" } });
    assert.equal(plain.headers.get("content-encoding"), null);
    assert.equal(await plain.text(), body);
  }
  for (const [route, status, method = "GET"] of [["/api/unknown", 404], ["/api/admin/audit-summary", 401],
    ["/api/material-analysis", 400, "POST"], ["/api/material-comparison", 400, "POST"]]) {
    const response = await fetch(origin + route, { method, headers: { "Content-Type": "application/json" },
      body: method === "POST" ? "{}" : undefined });
    assert.equal(response.status, status, route);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok((await response.json()).error);
  }
  const shell = await fetch(origin + "/materials");
  const resource = html => html.match(/src="(app\.js\?v=[a-f0-9]+)"/)[1];
  const oldAsset = resource(await shell.text());
  assert.match((await fetch(origin + "/" + oldAsset)).headers.get("cache-control"), /immutable/);
  const copy = path.join(root, "public", "app.js");
  const original = fs.readFileSync(copy);
  try {
    fs.appendFileSync(copy, "\n// temporary version rollover\n");
    const next = await fetch(origin + "/materials", { headers: { "If-None-Match": shell.headers.get("etag") } });
    assert.equal(next.status, 200);
    const updated = resource(await next.text());
    assert.notEqual(updated, oldAsset);
    assert.match(await (await fetch(origin + "/" + updated)).text(), /temporary version rollover/);
    assert.doesNotMatch((await fetch(origin + "/" + oldAsset)).headers.get("cache-control"), /immutable/);
  } finally { fs.writeFileSync(copy, original); }
  console.log("F27/F31/F34 GET+HEAD, gzip, no-store, validators, asset rollover, headers, HTML and API 404 PASS");
}

function observeLayout() {
  window.shifts = [];
  window.violations = [];
  document.addEventListener("securitypolicyviolation", e => window.violations.push(e.violatedDirective));
  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) if (!entry.hadRecentInput) {
      window.shifts.push({ time: entry.startTime, value: entry.value,
        nodes: entry.sources.map(s => s.node?.id || s.node?.className || s.node?.nodeName || "removed") });
    }
  }).observe({ type: "layout-shift", buffered: true });
}
function sessionMax(entries) {
  let start = -Infinity, previous = -Infinity, score = 0, peak = 0;
  for (const { time, value } of entries) {
    if (time - previous >= 1000 || time - start >= 5000) { start = time; score = 0; }
    previous = time;
    score += value;
    peak = Math.max(peak, score);
  }
  return peak;
}
async function visit(browser, origin, route, width, run, mode) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 },
    isMobile: width === 390, serviceWorkers: "block" });
  try {
    await context.addInitScript(observeLayout);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (!r.url().startsWith(origin + "/")) errors.push("external " + r.url()); });
    page.on("response", r => { if (r.status() >= 400) errors.push(r.status() + " " + r.url()); });
    for (const cache of ["cold", "warm"]) {
      const navigation = await page.goto(origin + route, { waitUntil: "networkidle" });
      assert.equal(navigation.status(), 200);
      assert.ok(navigation.headers()[mode === "report-only" ? "content-security-policy-report-only" : "content-security-policy"]);
      await page.locator(route === "/" ? "#content .card" : route === "/about" ? "#aboutPage" : "#materialsHero")
        .first().waitFor({ timeout: 6000 });
      const observations = await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return { shifts: window.shifts, violations: window.violations,
          broken: Array.from(document.images).filter(img => !img.naturalWidth).map(img => img.src),
          supported: PerformanceObserver.supportedEntryTypes.includes("layout-shift"),
          overflow: document.documentElement.scrollWidth - innerWidth,
          resources: performance.getEntriesByType("resource").filter(item => item.name.includes("?v="))
            .map(r => [new URL(r.name).pathname, r.transferSize]) };
      });
      assert.equal(observations.supported, true);
      assert.deepEqual([...errors, ...observations.violations, ...observations.broken], [], route + " " + mode);
      assert.ok(observations.overflow <= 1, route + " horizontal overflow at " + width);
      assert.ok(observations.resources.length > 0);
      if (cache === "warm") assert.ok(observations.resources.some(([, bytes]) => bytes === 0), "no cache hit");
      if (mode === "enforce") {
        report.samples.push({ route, width, cache, run, cls: sessionMax(observations.shifts), ...observations });
        if (output && run === 1 && cache === "cold") await page.screenshot({
          path: path.join(output, (route.slice(1) || "explorer") + "-" + width + ".png") });
      }
      await page.goto("about:blank");
    }
  } finally { await context.close(); }
}

async function main() {
  if (output) fs.mkdirSync(output, { recursive: true });
  assert.equal(sessionMax([{time:0,value:1},{time:999,value:2},{time:1999,value:2}]), 3);
  const runtime = fs.mkdtempSync(path.join(os.tmpdir(), "phase-f-http-"));
  const relative = path.relative(process.cwd(), runtime);
  assert.ok(relative.startsWith(".." + path.sep) || path.isAbsolute(relative));
  let browser;
  try {
    const database = prepareEmptyRuntime(runtime);
    const data = "public/assets/explorer/materials.json";
    fs.copyFileSync(path.resolve(__dirname, "..", data), path.join(runtime, data));
    buildFixtureStats(runtime, database);
    browser = await chromium.launch({ headless: true, env: runtimeEnvironment(), channel: process.env.PLAYWRIGHT_CHANNEL });
    report.browser = browser.version();
    // Separate processes give each pair a fresh, production-sized rate limit.
    for (let run = 0; run <= 5; run++) {
      const mode = run ? "enforce" : "report-only";
      for (const width of run ? [390, 1440] : [1440]) {
        for (const route of routes) {
          const child = await startServer(runtime, database, null, mode);
          try {
            if (run === 1 && width === 390 && route === "/") await checkHttp(child.origin, runtime);
            await visit(browser, child.origin, route, width, run, mode);
            assert.doesNotMatch(child.logs(), /SEC01_UNEXPECTED_OUTBOUND/);
          } finally { await stopServer(child); }
        }
      }
      console.log("Browser sample", run, mode, "PASS");
    }
    for (const route of routes) for (const width of [390, 1440]) for (const cache of ["cold", "warm"]) {
      const scores = report.samples.filter(s => s.route === route && s.width === width && s.cache === cache)
        .map(s => s.cls).sort((a, b) => a - b);
      assert.equal(scores.length, 5);
      report.results.push({route, width, cache, median: scores[2], maximum: scores[4]});
    }
    console.table(report.results);
    assert.ok(report.results.every(row => row.median <= 0.1), "CLS median exceeded the lab target");
  } finally {
    if (output) fs.writeFileSync(path.join(output, "measurements.json"), JSON.stringify(report, null, 2));
    if (browser) await browser.close();
    assert.equal(path.dirname(runtime), path.resolve(os.tmpdir()));
    fs.rmSync(runtime, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
