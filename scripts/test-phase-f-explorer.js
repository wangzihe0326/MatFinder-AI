"use strict";

// Both HTML entry points and the actual family projection, with all traffic
// intercepted. No listening socket, production database or AI credentials.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { families, familyTerm, reviewedRange, propertyName } = require("../public/polymer-families");
const data = require("../public/assets/explorer/materials.json");
const publicRoot = path.resolve(__dirname, "../public");
const origin = "https://matfinder.invalid";
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const api = {
  "/api/materials": { generation, total: 0, items: [], facets: {
    categories: { all: 0, options: [] }, domains: { all: 0, options: [] },
    performance: { all: 0, options: [], groups: [] }
  } },
  "/api/catalog-stats": { generation, polymerFamilies: families.length, verifiedCommercialGrades: 0,
    verifiedPropertyDataPoints: 0, materialsAwaitingVerification: 0 },
  "/api/polymer-families": families
};

function checkRanges() {
  assert.equal(families.length, 7);
  for (const family of families) {
    assert.equal(family.recommendationEligible, false);
    for (const item of [family.polymerType, ...family.advantages, ...family.limitations, ...family.commonApplications,
      ...family.processingMethods, ...family.modificationMethods]) {
      assert.notEqual(familyTerm(item, "zh"), item, item);
    }
    assert.equal(family.typicalProperties.length, 6);
    for (const item of family.typicalProperties) {
      assert.equal(reviewedRange(item), null);
      assert.equal(item.range, null);
      assert.equal(item.source, null);
    }
  }
  const example = { propertyKey: "density", verificationStatus: "verified", range: [1, 2], unit: "g/cm³",
    materialState: "fixture", testStandard: "test standard", testCondition: "test condition",
    source: { sourceTitle: "TEST ONLY", sourceUrl: "https://example.invalid/fixture" } };
  const reviewed = reviewedRange(example);
  assert.equal(reviewed.title, example.source.sourceTitle);
  assert.equal(reviewed.url, example.source.sourceUrl);
  assert.equal(reviewed.value, "1–2 g/cm³");
  assert.equal(reviewed.context, "fixture · test standard · test condition");
  for (const key of Object.keys(example)) assert.equal(reviewedRange({ ...example, [key]: null }), null, key);
  for (const range of [[1, NaN], [2, 1], ["1", "2"], [1, 2, 3]]) {
    assert.equal(reviewedRange({ ...example, range }), null);
  }
  for (const sourceUrl of ["javascript:alert(1)", "data:text/plain,x", "broken"]) {
    assert.equal(reviewedRange({ ...example, source: { ...example.source, sourceUrl } }), null);
  }
  console.log("F29 all 42 unknown ranges labelled and excluded, source and condition requirements PASS");
}

async function checkBrowser(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  let failExplorer = false;
  await ctx.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const file = url.pathname;
    if (url.origin === origin && request.method() === "GET") {
      if (file === "/") return route.fulfill({ path: path.join(publicRoot, "assets/explorer/index.html") });
      if (file === "/materials" || file === "/families") {
        return route.fulfill({ path: path.join(publicRoot, "index.html") });
      }
      if (file === "/assets/explorer/materials.json" && failExplorer) return route.fulfill({ status: 503 });
      if (Object.hasOwn(api, file)) return route.fulfill({ json: api[file] });
      if (file === "/favicon.ico" || file === "/favicon.svg") return route.fulfill({ status: 204 });
      if (/^\/(assets\/(explorer\/)?)?[\w.-]+\.(js|css|svg|json)$/.test(file)) {
        return route.fulfill({ path: path.join(publicRoot, file) });
      }
    }
    errors.push(request.method() + " " + file);
    return route.abort();
  });
  const rows = page.locator("#content .card");
  const active = page.locator("#nav [aria-current=page]");
  const ids = () => page.evaluate(() => history.state.explorer.ids);
  const language = page.locator("#languageSelect");
  const heading = page.locator("#PF-PEEK h2");
  async function fits() {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert(overflow <= 1, width + "px: horizontal overflow by " + overflow + "px at " + page.url());
  }
  async function checkPeek() {
    await heading.waitFor();
    await page.waitForFunction(() => document.activeElement === document.querySelector("#PF-PEEK h2"));
    const bounds = await heading.boundingBox();
    assert(bounds.y >= 0 && bounds.y + bounds.height < 850, JSON.stringify(bounds));
    assert.match(await heading.innerText(), /PEEK/);
    assert.equal(new URL(page.url()).search, "?family=PF-PEEK");
    await fits();
  }
  async function checkScreening(en) {
    const alloys = new Set(data.filter(r => r.cat === "Metals" && r.zh.startsWith("铝合金")).map(r => r.code));
    const queries = [
      [en ? "phone case, ABS is not permitted" : "手机外壳，不得使用ABS", "PC", code => !code.includes("ABS")],
      [en ? "Aluminum heat sink, must be an aluminum alloy" : "散热器用铝材，必须是铝合金", "Al 6061", code => alloys.has(code)],
      [en ? "phone case, XYZ prohibited" : "手机外壳，不得使用XYZ", null]
    ];
    for (const [query, expected, eligible] of queries) {
      await page.locator("#q").fill(query);
      await page.waitForFunction(value => history.state?.explorer.query === value, query);
      for (const view of ["home", "ai"]) {
        if (view === "ai") await page.locator("#recommend").click();
        assert.equal(await active.getAttribute("data-go"), view);
        if (!expected) {
          assert.equal(await rows.count(), 0, query);
          assert.match(await page.locator("#content").innerText(), en ? /Unrecognized exclusion/ : /无法可靠解析排除条件/);
          continue;
        }
        if (expected === "PC") {
          assert.match(await page.locator("#content .screening-note").innerText(), en ? /Exclusions use/ : /已按材料名称、代码或类别排除/);
        }
        const more = page.locator("#content [data-go=more]");
        while (await more.count()) {
          const before = await rows.count();
          await more.click();
          const after = await rows.count();
          assert.ok(after > before && after <= data.length, "Load more failed for " + query);
        }
        const codes = await rows.locator(".code").allTextContents();
        assert.ok(codes.includes(expected), view + " missing " + expected + " for " + query);
        for (const code of codes) assert.ok(eligible(code), view + " returned " + code + " for " + query);
        await fits();
      }
      await page.locator("#nav [data-go=home]").click();
    }
    console.log("F22 F40 search and advisor exclusions and alloy scope " + (en ? "en" : "zh") + " at " + width + "px PASS");
  }
  try {
    await page.goto(origin);
    await rows.first().waitFor();
    await fits();
    assert.equal(await page.locator("#content").getAttribute("aria-busy"), "false");
    assert(await page.getByRole("searchbox", { name: /搜索材料/ }).count());
    await checkScreening(false);
    await page.locator("#actions [data-go=lang]").press("Enter");
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    await fits();
    assert(await page.getByRole("searchbox", { name: /Search materials/ }).count());
    assert.match(await page.locator("meta[name=description]").getAttribute("content"), /commercial grade/);
    await checkScreening(true);
    const query = "transparent cover without PC";
    await page.locator("#q").fill(query);
    await page.locator("#q").press("Enter");
    await page.waitForFunction(value => history.state?.explorer.query === value, query);
    assert.equal(page.url(), origin + "/");
    assert(!await page.evaluate(value => JSON.stringify(localStorage).includes(value), query));
    await page.locator("#recommend").click();
    await page.locator("[data-go=all]").click();
    await page.locator(".compare table").waitFor();
    const selected = await ids();
    assert(selected.length >= 2 && selected.every(id => data.some(item => item.id === id)));
    assert.equal(page.url(), origin + "/");
    await fits();
    await page.goBack();
    await page.locator("[data-go=all]").waitFor();
    assert.equal(await active.getAttribute("data-go"), "ai");
    assert.equal(await page.locator("#q").inputValue(), query);
    assert.deepEqual(await ids(), selected);
    await page.goForward();
    await page.reload();
    await page.locator(".compare table").waitFor();
    assert.equal(await active.getAttribute("data-go"), "compare");
    assert.deepEqual(await ids(), selected);
    await page.locator("[data-go=swap]").press("Enter");
    assert.deepEqual(await ids(), selected.slice().reverse());
    await page.locator(".catalog-link").click();
    await page.locator("[data-family-route=PF-PEEK]").waitFor();
    assert.equal(await language.inputValue(), "en");
    assert.equal(await page.locator("#searchInput").inputValue(), "");
    await page.fill("#searchInput", "PEEK");
    assert.equal(await page.locator("[data-family-route]").count(), 1);
    await page.locator("[data-family-route=PF-PEEK]").press("Enter");
    await checkPeek();
    await page.reload();
    await checkPeek();
    await page.goBack();
    await page.waitForFunction(() => document.querySelector("#searchInput").value.toUpperCase() === "PEEK");
    assert.equal(await page.locator("[data-family-route]").count(), 1);
    await page.goForward();
    await checkPeek();
    for (const code of ["zh", "en"]) {
      await language.selectOption(code);
      await checkPeek();
      const cards = page.locator(".family-learning-card");
      assert.equal(await cards.count(), families.length);
      const content = await page.locator("#familyLearningGrid").innerText();
      assert.doesNotMatch(content, /unverified|melting_temperature|heat_deflection_temperature|tensile_strength/);
      if (code === "en") assert.doesNotMatch(content, /[\u3400-\u9fff]/);
      else assert.doesNotMatch(content, /Thermoplastic|Injection molding|High-performance/);
      for (const family of families) {
        const missing = page.locator("#" + family.familyId + " .family-ranges-pending");
        assert.equal(await missing.count(), 1);
        const copy = await missing.innerText();
        for (const item of family.typicalProperties) assert(copy.includes(propertyName(item.propertyKey, code)), copy);
      }
    }
    await language.selectOption("zh");
    await page.locator('nav a[href="/"]').click();
    await rows.first().waitFor();
    assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
    await page.goto(origin + "/#view=ai&lang=en&q=gear");
    await page.waitForFunction(() => document.querySelector("#q").value === "gear");
    assert.equal(page.url(), origin + "/");
    await page.evaluate(() => {
      history.replaceState({ explorer: { page: "compare", ids: ["PF-PEEK", "hdpe", "hdpe", "secret-id"] } }, "");
    });
    await page.reload();
    await page.locator("[data-go=preset]").waitFor();
    assert.equal(await page.locator("#content [data-go=add]").count(), 1);
    assert.deepEqual(await ids(), ["hdpe"]);
    failExplorer = true;
    await page.reload();
    await page.getByRole("button", { name: "Retry" }).waitFor();
    assert.equal(errors.length, 0, errors.join("\n"));
    console.log("F25 F35 F36 F41 browser history, ID filtering, languages, PEEK focus and reload at " + width + "px PASS");
  } finally {
    await ctx.close();
  }
}

async function main() {
  checkRanges();
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    for (const width of [320, 390, 1440]) await checkBrowser(browser, width);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
