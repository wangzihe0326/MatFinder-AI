// F42: check the three different count scopes without a database, server or external requests.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../public");
const origin = "https://matfinder.invalid";
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const grade = (id, level) => ({
  id, name: id, abbr: id, category: "Plastics", tags: [], uses: [],
  data_quality: { level, recommendation_eligible: ["high", "medium"].includes(level), reference_only: level === "low" }
});

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    let rows = [grade("PA66", "high"), grade("ABS", "low")];
    let statsError = false;
    let statsOverride = {};
    let pageGeneration = generation;
    page.on("pageerror", error => errors.push(error.message));
    await ctx.route("**/*", route => {
      const request = route.request();
      const { origin: base, pathname, searchParams } = new URL(request.url());
      if (base === origin && request.method() === "GET") {
        if (pathname === "/materials") return route.fulfill({ path: path.join(root, "index.html") });
        if (pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (pathname === "/api/polymer-families") return route.fulfill({ json: [] });
        if (pathname === "/api/catalog-stats") {
          if (statsError) return route.fulfill({ status: 503, json: { status: "unavailable" } });
          const verified = rows.filter(row => row.data_quality.recommendation_eligible).length;
          return route.fulfill({ json: { generation, polymerFamilies: 7, verifiedCommercialGrades: verified,
            verifiedPropertyDataPoints: verified * 4, materialsAwaitingVerification: rows.length - verified,
            ...statsOverride } });
        }
        if (pathname === "/api/materials") {
          const offset = Number(searchParams.get("offset"));
          const limit = Number(searchParams.get("limit"));
          const q = searchParams.get("q") || "";
          const filtered = rows.filter(row => row.id.toLowerCase().includes(q));
          const facet = { all: filtered.length, options: [] };
          return route.fulfill({ json: { generation: pageGeneration, items: filtered.slice(offset, offset + limit),
            total: filtered.length, offset, limit, hasMore: offset + limit < filtered.length,
            facets: { categories: facet, domains: facet, performance: { ...facet, groups: [] } } } });
        }
        if (/^\/(?:assets\/)?[\w.-]+\.(js|css|svg)$/.test(pathname)) return route.fulfill({ path: path.join(root, pathname) });
      }
      errors.push(request.method() + " " + pathname);
      return route.abort();
    });
    async function openCatalog() {
      await page.goto(origin + "/materials");
      await page.waitForFunction(() => !catalogInitializing && optionalLoads.stats.status !== "loading");
    }
    async function checkCounts(total, verified, pending, matches) {
      const stat = key => page.locator(`#catalogStats [data-stat="${key}"] strong`).textContent();
      assert.deepEqual(await Promise.all(["catalogTotal", "verifiedCommercialGrades",
        "materialsAwaitingVerification", "matches"].map(stat)), [total, verified, pending, matches].map(String));
      assert.equal(await page.locator("#totalCount").textContent(), String(total));
      assert.equal(await page.locator("#homeVerifiedGradeCount").textContent(), String(verified));
      assert.equal(await page.locator("#homeAwaitingCount").textContent(), String(pending));
      assert.equal(await page.locator("#aboutMaterialCount").textContent(), String(total));
    }
    const title = page.locator("#resultTitle");
    const summary = page.locator("#catalogPageSummary");
    const search = page.locator("#searchInput");
    await openCatalog();
    await checkCounts(2, 1, 1, 2);
    assert.equal(await title.textContent(), "匹配牌号 · 2");
    assert.equal(await summary.textContent(), "本页 2 · 已验证 1 · 待核 1");
    await page.selectOption("#languageSelect", "en");
    assert.equal(await title.textContent(), "Matching grades · 2");
    assert.equal(await summary.textContent(), "This page 2 · Verified 1 · Pending review 1");
    const pending = await search.evaluate(input => {
      input.value = "ABS";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return [document.querySelector("#resultTitle").textContent, document.querySelector("#catalogPageSummary").hidden,
        document.querySelector("#materialsGrid").hidden, document.querySelector("[data-stat=matches] strong").textContent];
    });
    assert.deepEqual(pending, ["Matching grades · Loading…", true, true, "Loading…"]);
    await page.waitForFunction(() => !catalogQueryResetPending);
    await checkCounts(2, 1, 1, 1);
    assert.equal(await summary.textContent(), "This page 1 · Verified 0 · Pending review 1");
    assert.equal(await page.locator(".catalog-entity-group-title").textContent(), "Grades pending review");
    await search.fill("not-a-grade");
    await page.waitForFunction(() => !catalogQueryResetPending);
    await checkCounts(2, 1, 1, 0);
    assert.equal(await summary.isVisible(), false);
    assert.match(await page.locator("#emptyState").textContent(), /no matching/i);

    rows = Array.from({ length: 62 }, (_, i) => grade("GRADE-" + i, i === 61 ? "low" : "high"));
    await openCatalog();
    assert.equal(await page.locator("#languageSelect").inputValue(), "en");
    assert.equal(await summary.textContent(), "This page 48 · Verified 48 · Pending review 0");
    await page.selectOption("#languageSelect", "zh");
    await checkCounts(62, 61, 1, 62);
    assert.equal(await summary.textContent(), "本页 48 · 已验证 48 · 待核 0");
    await page.locator("#materialsPagination select").selectOption("2");
    await page.waitForFunction(() => state.materialsPage === 2);
    await checkCounts(62, 61, 1, 62);
    assert.equal(await summary.textContent(), "本页 14 · 已验证 13 · 待核 1");
    pageGeneration = { ...generation, datasetDigest: "c".repeat(64) };
    await search.fill("GRADE-61");
    await page.waitForFunction(() => !catalogQueryResetPending);
    await checkCounts("不可用", "不可用", "不可用", 1);
    assert.equal(await summary.textContent(), "本页 1 · 已验证 0 · 待核 1");
    await page.locator("[data-retry-load=stats]").waitFor();

    pageGeneration = generation;
    statsError = true;
    await openCatalog();
    await checkCounts("不可用", "不可用", "不可用", 62);
    statsError = false;
    statsOverride = { verifiedCommercialGrades: Number.MAX_SAFE_INTEGER };
    await page.locator("[data-retry-load=stats]").click();
    await page.waitForFunction(() => optionalLoads.stats.status === "error");
    await checkCounts("不可用", "不可用", "不可用", 62);
    statsOverride = {};
    await page.locator("[data-retry-load=stats]").click();
    await page.waitForFunction(() => optionalLoads.stats.status === "ready");
    await checkCounts(62, 61, 1, 62);
    rows = [grade("PARTIAL", "medium"), grade("CONFLICT", "quarantined")];
    await openCatalog();
    await checkCounts(2, 1, 1, 2);
    assert.equal(await summary.textContent(), "本页 2 · 已验证（含部分验证） 1 · 待核（含隔离） 1");
    assert.deepEqual(await page.locator(".catalog-entity-group-title").allTextContents(), ["部分验证的商业牌号", "已隔离"]);
    rows = [];
    await openCatalog();
    await checkCounts(0, 0, 0, 0);
    assert.equal(await title.textContent(), "匹配牌号 · 0");
    assert.equal(await summary.isVisible(), false);
    assert.match(await page.locator("#emptyState").textContent(), /暂无可见/);
    assert.deepEqual(errors, []);
    console.log("F42 PASS: catalog 2/1/1 and 62/61/1, page vs matched totals, pending filters, zh/en, partial/quarantined, empty, stale/503/overflow and retry");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
