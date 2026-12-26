"use strict";

// F37. Confirm that each public entry uses the same complete-record detail
// path. Compare the UI activity against actual V8 execution, not just markup.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const origin = "https://detail.invalid";
const root = path.resolve(__dirname, "../public");
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const items = ["TEST-A", "TEST-B"].map((id, index) => ({
  id, name: "Synthetic " + id, abbr: id, category: "Plastics", record_type: "commercial_grade",
  entityType: "commercial_grade", uses: ["Test only"], tags: [], disadvantages: [], summary: "Fixture",
  data_quality: { level: "high", recommendation_eligible: true, reference_only: false },
  evidence: { properties: { tensile_strength: [{
    evidenceId: id + "-strength", propertyKey: "tensile_strength", value: 80 - index, unit: "MPa",
    testStandard: "ASTM D638", testCondition: "dry, 23 C", valueType: "typical", evidenceVersion: 1,
    verificationStatus: "verified", confidenceLevel: "high", conflictStatus: "none",
    source: { sourceType: "manufacturer", sourceTitle: "Synthetic " + id, sourceUrl: origin + "/test.pdf" }
  }] }, certifications: [] }
}));
const options = { all: items.length, options: [] };
const routes = {
  "/api/catalog-stats": { generation, polymerFamilies: 0, verifiedCommercialGrades: items.length,
    verifiedPropertyDataPoints: items.length, materialsAwaitingVerification: 0 },
  "/api/polymer-families": [],
  "/api/materials": { generation, items, total: items.length,
    facets: { categories: options, domains: options, performance: { ...options, groups: [] } } },
  "/api/recommendation-candidates": { generation, items, total: items.length, complete: true, bounded: false,
    eligibleTotal: items.length, referenceTotal: 0 }
};
for (const item of items) routes["/api/materials/" + item.id] = { ...item, generation };

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    const errors = [];
    page.setDefaultTimeout(7000);
    page.on("pageerror", error => errors.push(error.message));
    await ctx.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname;
      if (url.origin === origin && request.method() === "GET") {
        if (Object.hasOwn(routes, file)) return route.fulfill({ json: routes[file] });
        if (file === "/favicon.ico") return route.fulfill({ status: 204 });
        if (/^\/(?:index\.html|[\w-]+\.(?:js|css)|assets\/polymer-network\.svg)$/.test(file)) {
          return route.fulfill({ path: path.join(root, file) });
        }
      }
      errors.push("Unexpected request " + file);
      return route.abort();
    });
    const visit = route => page.locator('a[data-route-link="' + route + '"]').click();
    const card = id => page.locator('.recommendation-card[data-grade-id="' + id + '"]');
    const show = async (button, id) => {
      await button.click();
      await page.waitForFunction(value => document.querySelector("#detailDialog").open &&
        state.activeMaterial?.id === value, id);
      await page.locator("#detailContent [data-analysis-slot]").waitFor();
    };
    await page.coverage.startJSCoverage();
    await page.goto(origin + "/index.html");
    await visit("materials");
    await show(page.locator('.detail-button[data-id="TEST-A"]'), "TEST-A");
    await page.locator("#detailDialog .detail-score-card.is-pending").waitFor();
    await page.keyboard.press("Escape");
    await visit("home");
    await page.selectOption("#languageSelect", "en");
    await page.fill("#requirementInput", "Tensile strength at least 50 MPa");
    await page.click("#recommendButton");
    await show(card("TEST-A").locator("[data-detail-id]"), "TEST-A");
    await page.locator("#detailDialog .requirement-evidence-table").waitFor();
    await show(page.locator('#detailDialog [data-profile-id="TEST-B"]'), "TEST-B");
    await page.keyboard.press("Escape");
    for (const { id } of items) {
      await card(id).locator("[data-compare-id]").click();
      await page.waitForFunction(value => state.selected.has(value), id);
    }
    await visit("compare");
    await page.selectOption("#languageSelect", "zh");
    await show(page.locator('#compareSelection [data-detail-id="TEST-A"]'), "TEST-A");
    const coverage = await page.coverage.stopJSCoverage();
    const app = coverage.find(entry => entry.url.endsWith("/app.js"));
    const engine = coverage.find(entry => entry.url.endsWith("/recommendation-engine.js"));
    const calls = (script, name) => script.functions.find(fn => fn.functionName === name)?.ranges[0].count;
    for (const name of ["showDetail", "renderRecommendationDetail", "selectMaterialForAnalysis"]) {
      assert.equal(calls(app, name), 4, name);
    }
    assert.equal(calls(engine, "createLocalRecommendationProvider"), 1);
    assert.doesNotMatch(engine.source, /createOpenAIRecommendationProviderPlaceholder|openai-provider-placeholder/);
    assert.doesNotMatch(app.source, /legacyShowDetail|function (materialNotes|renderSources|similarMaterials|renderSimilarMaterials)\(/);
    assert.doesNotMatch(app.source, /selectMaterialForAnalysis\(item, requestId\);\s*return;\s*elements\.detailContent/);
    assert.deepEqual(errors, []);
    console.log("F37 catalog, recommendation, alternate and comparison detail routes share one active renderer PASS");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
