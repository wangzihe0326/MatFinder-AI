// Browser-level failure isolation and recommendation state regressions.
// The synthetic origin is fulfilled entirely by Playwright. No server, keys or DB.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../public");
const origin = "https://matfinder.invalid";
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const catalog = {
  generation, items: [], total: 0, facets: {
    categories: { all: 0, options: [] }, domains: { all: 0, options: [] },
    performance: { all: 0, options: [], groups: [] }
  }
};
const stats = { generation, polymerFamilies: 7, verifiedCommercialGrades: 0,
  verifiedPropertyDataPoints: 0, materialsAwaitingVerification: 0 };
function envelope(values) {
  const items = values.map((value, index) => ({
    id: "SYN-" + index, name: "Test grade " + index, abbr: "PC", category: "Plastics",
    record_type: "commercial_grade", entityType: "commercial_grade", uses: [], tags: [], disadvantages: [],
    data_quality: { level: "high", recommendation_eligible: true, reference_only: false },
    evidence: { properties: { tensile_strength: value === null ? [] : [{
      propertyKey: "tensile_strength", value, unit: "MPa", testStandard: "ASTM D638", testCondition: "23 C",
      valueType: "typical", verificationStatus: "verified", confidenceLevel: "high", conflictStatus: "none",
      source: { sourceType: "manufacturer", sourceTitle: "TEST ONLY", sourceUrl: "https://example.invalid/test" }
    }] }, certifications: [] }
  }));
  return { items, total: items.length, eligibleTotal: items.length, referenceTotal: 0, complete: true, bounded: false };
}

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const errors = [], requests = [];
    const count = name => requests.filter(p => p === "/api/" + name).length;
    const failures = {};
    let candidates = envelope([]);
    page.on("pageerror", e => errors.push(e.message));
    await ctx.addInitScript(() => {
      // Exercise the same abort path in less time, even when response headers never arrive.
      const timeout = AbortSignal.timeout.bind(AbortSignal);
      AbortSignal.timeout = ms => timeout(ms === 12000 ? 550 : ms);
    });
    await ctx.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const name = url.pathname;
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push("Unexpected request: " + name);
        return route.abort();
      }
      if (["/index.html", "/pilot", "/materials", "/families"].includes(name)) {
        return route.fulfill({ path: path.join(root, "index.html") });
      }
      if (name === "/favicon.ico") return route.fulfill({ status: 204 });
      if (name.startsWith("/api/")) {
        requests.push(name);
        const key = name.slice(5);
        if (failures[key] === "timeout") return; // fetch must abort this pending request.
        if (failures[key]) return route.fulfill({ status: failures[key],
          headers: failures[key] === 429 ? { "Retry-After": "1" } : {}, json: { error: "PRIVATE_STACK" } });
        const data = { "catalog-stats": stats, materials: catalog, "polymer-families": [],
          "pilot-status": { counts: { planned: 12 }, slots: [] }, "recommendation-candidates": candidates };
        if (Object.hasOwn(data, key)) return route.fulfill({ json: data[key] });
        errors.push("Unexpected API: " + key);
        return route.abort();
      }
      return route.fulfill({ path: path.join(root, name) });
    });
    const go = route => page.locator('[data-route-link="' + route + '"]').first().click();
    const retry = key => page.locator('[data-retry-load="' + key + '"]');
    const language = code => page.selectOption("#languageSelect", code);
    const result = page.locator("#recommendationResults");
    const input = page.locator("#requirementInput");
    const button = page.locator("#recommendButton");
    const query = "拉伸强度至少 50 MPa";
    async function checkRoute(route) {
      assert.equal(await page.evaluate(() => document.body.dataset.route), route);
      assert.equal(await page.locator("[data-route-pages]:not([hidden])").evaluateAll(
        (nodes, current) => nodes.length > 0 && nodes.every(x => x.dataset.routePages.split(" ").includes(current)), route), true);
    }
    failures["pilot-status"] = 503;
    failures["catalog-stats"] = "timeout";
    await page.goto(origin + "/pilot");
    await retry("pilot").waitFor();
    await language("en");
    await checkRoute("pilot");
    await retry("stats").waitFor();
    assert.equal(await page.locator("#totalCount").textContent(), "Unavailable");
    assert.equal(count("polymer-families"), 0);
    delete failures["pilot-status"];
    await retry("pilot").click();
    await page.locator("#pilotStatusGrid strong").waitFor();
    assert.equal(count("pilot-status"), 2);
    assert.equal(count("materials"), 1);
    delete failures["catalog-stats"];
    await retry("stats").click();
    await page.waitForFunction(() => document.querySelector("#totalCount").textContent === "0");
    failures["polymer-families"] = 429;
    await go("families");
    await retry("families").waitFor();
    assert.equal(await retry("families").isDisabled(), true);
    await go("home");
    await go("families");
    assert.equal(count("polymer-families"), 1);
    delete failures["polymer-families"];
    await retry("families").click();
    await retry("families").waitFor({ state: "detached" });
    assert.equal(count("polymer-families"), 2);
    await checkRoute("families");
    console.log("F12 optional 503, timeout, 429, lazy requests, independent retries and routing PASS");

    failures.materials = 429;
    await page.goto(origin + "/index.html");
    await retry("catalog").waitFor();
    await input.fill(query);
    assert.equal(await button.isDisabled(), true);
    await input.press("Control+Enter");
    assert.equal(count("recommendation-candidates"), 0);
    await language("en");
    // The longer Unavailable count must not let the language selector cover About.
    await page.setViewportSize({ width: 1366, height: 850 });
    await go("about");
    await checkRoute("about");
    await go("materials");
    await checkRoute("materials");
    assert.doesNotMatch(await page.locator("#resultTitle").textContent(), /· 0/);
    await go("home");
    assert.equal(count("materials"), 2);
    delete failures.materials;
    await retry("catalog").click();
    await retry("catalog").waitFor({ state: "detached" });
    await checkRoute("home");
    assert.equal(await input.inputValue(), query);
    assert.equal(await button.isEnabled(), true);
    assert.equal(count("materials"), 3);
    assert.equal(count("catalog-stats"), 3);
    await language("zh");
    console.log("F12 catalog blocks selection on failure, keeps controls and recovers without reload PASS");

    const submit = async () => {
      await button.click();
      await page.waitForFunction(() => !state.recommendationLoading);
    };
    failures["recommendation-candidates"] = 429;
    await submit();
    const retryCandidates = result.locator("[data-retry-candidates]");
    assert.equal(await retryCandidates.isDisabled(), true);
    assert.equal(await result.locator('[role="alert"]').count(), 1);
    assert.doesNotMatch(await result.textContent(), /暂无|放宽|PRIVATE_STACK/);
    await input.press("Control+Enter");
    assert.equal(count("recommendation-candidates"), 1);
    delete failures["recommendation-candidates"];
    await retryCandidates.click();
    await result.locator('[data-result-state="empty-catalog"]').waitFor();
    assert.equal(await input.inputValue(), query);
    assert.equal(await result.locator("a").getAttribute("href"), "/");
    assert.doesNotMatch(await result.textContent(), /放宽/);
    await language("en");
    assert.match(await result.textContent(), /No public grades/);
    await language("zh");
    candidates = envelope([25]);
    await input.fill("拉伸强度至少 51 MPa");
    await submit();
    assert.equal(await result.locator('[data-result-state="no-match"]').count(), 1);
    assert.equal(await result.locator("[data-export-report]").count(), 0);
    candidates = envelope([null]);
    await input.fill("拉伸强度至少 52 MPa");
    await submit();
    assert.equal(await result.locator('[data-result-state="pending-evidence"]').count(), 1);
    assert.equal(await result.locator("[data-export-report]").count(), 0);
    candidates = envelope([75]);
    await input.fill("拉伸强度至少 53 MPa");
    await submit();
    assert.equal(await result.locator("[data-export-report]").count(), 1);
    assert.deepEqual(errors, []);
    console.log("F18 request failure, empty candidates, unmet requirements, missing evidence and success PASS");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
