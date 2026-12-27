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
const missingPages = ["/not-a-page", "/missing.html", "/未找到", "/old%20page", "/资料/旧%20页面.html?from=404"];

async function checkHttp(origin, root) {
  for (const page of [...routes, "/index.html", "/families", "/audit", "/compare", "/pilot", "/copilot",
    "/favicon.ico", ...missingPages]) {
    const url = origin + page;
    const headers = { Accept: "text/html" };
    const response = await fetch(url, { headers });
    const head = await fetch(url, { headers, method: "HEAD" });
    const text = await response.text();
    assert.equal(response.status, missingPages.includes(page) ? 404 : 200, page);
    assert.equal(response.status, head.status);
    assert.equal(await head.text(), "");
    for (const key of ["content-type", "content-length", "cache-control", "etag"]) {
      assert.equal(head.headers.get(key), response.headers.get(key), page + " " + key);
    }
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    if (response.status === 404) {
      assert.match(response.headers.get("content-type"), /^text\/html/, page);
      assert.equal(response.headers.get("content-length"), String(Buffer.byteLength(text)), page);
      assert.equal(response.headers.get("x-robots-tag"), "noindex");
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("vary"), "Accept");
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
  for (const route of ["/assets/旧页", "/%64ocs/old%20page", "/data/无", "/scripts/x", "/%61pi/x",
    "/旧文件.js", "/.hidden", "/a%2Fb", "/a%5Cb", "/%2e%2e%2Ffile", "/bad%00path", "/bad%ZZ", "/%C0%AF"]) {
    const headers = { Accept: "text/html" };
    const response = await fetch(origin + route, { headers });
    const head = await fetch(origin + route, { method: "HEAD", headers });
    for (const res of [response, head]) {
      assert.equal(res.status, 404, route);
      assert.match(res.headers.get("content-type"), /^text\/plain/, route);
      assert.equal(res.headers.get("content-length"), "9", route);
    }
    assert.equal(await response.text(), "Not found", route);
    assert.equal(await head.text(), "", route);
  }
  assert.equal(await (await fetch(origin + "/old%20page")).text(), "Not found");
  // API routes keep their own method policy. Only page navigations get HTML.
  for (const method of ["GET", "HEAD"]) {
    const res = await fetch(origin + "/api/未找到", { method, headers: { Accept: "text/html" } });
    assert.equal(res.status, method === "GET" ? 404 : 405);
    assert.match(res.headers.get("content-type"), /^application\/json/);
    if (method === "GET") assert.deepEqual(await res.json(), { error: "Not found" });
    else assert.equal(await res.text(), "");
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

async function checkMissingNavigation(browser, origin, width) {
  const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width === 390, serviceWorkers: "block" });
  try {
    for (const [route, target] of [["/未找到", "/"], ["/old%20page", "/materials"]]) {
      const response = await page.goto(origin + route);
      assert.equal(response.status(), 404);
      assert.deepEqual(await page.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href"))),
        ["/", "/materials"]);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator('a[href="' + target + '"]').click();
      await page.locator(target === "/" ? "#content .card" : "#materialsHero").first().waitFor({ timeout: 6000 });
      assert.equal(new URL(page.url()).pathname, target);
    }
    console.log("F34 Chinese and encoded-space 404 links at", width, "px PASS");
  } finally { await page.close(); }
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
            if (run === 1 && route === "/") await checkMissingNavigation(browser, child.origin, width);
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
