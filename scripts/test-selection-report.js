// F09 / F10 / F32. All network requests are intercepted on a synthetic origin.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const origin = "https://matfinder.invalid";
const root = path.resolve(__dirname, "../public");
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const query = "Tensile strength at least 50 MPa, continuous use temperature at least 100°C";
const output = process.env.MATFINDER_REPORT_DIR;

function grade(id, strength, temp, url = "https://example.invalid/test.pdf#page=12") {
  const properties = {};
  for (const [key, value, unit, standard] of [
    ["tensile_strength", strength, "GPa", "ASTM D638"],
    ["continuous_use_temperature", temp, "degC", "UL 746B"]
  ]) {
    if (value == null) continue;
    properties[key] = [{
      evidenceId: id + "-" + key, propertyKey: key, value, unit, testStandard: standard, testCondition: "dry, 23 °C",
      valueType: "typical", evidenceVersion: 7, verificationStatus: "verified", confidenceLevel: "high",
      source: { sourceType: "manufacturer", sourceTitle: "Synthetic sheet " + id, sourceUrl: url, sourceDate: "2025-10-02" }
    }];
  }
  return {
    id, name: "Synthetic " + id, abbr: id, category: "Plastics", record_type: "commercial_grade",
    entityType: "commercial_grade", uses: ["Testing"], tags: [], tensile: null, maxTemp: 999,
    disadvantages: ["Legacy: tensile strength is missing"], summary: "Legacy value is 999",
    data_quality: { level: "high", recommendation_eligible: true, reference_only: false },
    evidence: { properties, certifications: [] }
  };
}

async function main() {
  if (output) fs.mkdirSync(output, { recursive: true });
  const items = [grade("PASS-A", 0.082, 107), grade("PASS-B", 0.075, 115), grade("PENDING", 0.080, null),
    grade("REJECT-ABS", 0.042, 80), grade("BAD-SOURCE", 0.080, 110, "https:///missing-host")];
  const catalog = [...items, ...Array.from({ length: 44 }, (_, i) => grade("CATALOG-" + i, 0.040, 70))];
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1380, height: 930 } });
    await context.addInitScript(() => { window.print = () => { document.body.dataset.printed = "true"; }; });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    let recalls = 0, failFourth = true, version = generation, catalogVersion = generation;
    page.on("pageerror", e => errors.push(e.message));
    await context.route("**/*", route => {
      const request = route.request();
      const { pathname, searchParams } = new URL(request.url());
      const json = data => route.fulfill({ json: data });
      if (new URL(request.url()).origin === origin && request.method() === "GET") {
        if (pathname === "/api/polymer-families") return json([]);
        if (pathname === "/favicon.ico") return route.fulfill({ status: 204 });
        if (pathname === "/api/catalog-stats") return json({ generation, polymerFamilies: 1,
          verifiedCommercialGrades: 49, verifiedPropertyDataPoints: 97, materialsAwaitingVerification: 0 });
        if (pathname === "/api/materials") {
          const filtered = catalog.filter(item => item.id.includes(searchParams.get("q") || ""));
          const offset = Number(searchParams.get("offset"));
          const options = { all: filtered.length, options: [] };
          return json({ generation: catalogVersion, total: filtered.length, items: filtered.slice(offset, offset + 48),
            facets: { categories: options, performance: { ...options, groups: [] }, domains: options } });
        }
        if (pathname.startsWith("/api/materials/")) {
          const id = decodeURIComponent(pathname.slice("/api/materials/".length));
          if (failFourth && id === "CATALOG-43") return route.fulfill({ status: 404, json: { error: "TEST missing" } });
          return json({ ...catalog.find(item => item.id === id), generation: catalogVersion });
        }
        if (pathname === "/api/recommendation-candidates") {
          recalls++;
          return json({ generation: version, items, complete: true, bounded: false, total: items.length,
            eligibleTotal: items.length, referenceTotal: 0 });
        }
        if (!pathname.startsWith("/api/")) return route.fulfill({ path: path.join(root, pathname) });
      }
      errors.push("Unexpected request " + pathname);
      return route.abort();
    });
    const routeTo = name => page.locator('a[data-route-link="' + name + '"]').click();
    const selected = () => page.evaluate(() => [...state.selected]);
    const card = id => page.locator('.recommendation-card[data-grade-id="' + id + '"]');
    const generate = () => page.evaluate(() => buildMaterialSelectionReportHtml());
    const saveScreen = async (locator, name) => {
      if (output) await locator.screenshot({ path: path.join(output, name + ".png") });
    };
    await page.goto(origin + "/index.html");
    await page.selectOption("#languageSelect", "en");
    await page.fill("#requirementInput", query);
    await page.click("#recommendButton");
    await card("PASS-A").waitFor();
    assert.deepEqual(await page.evaluate(() => state.recommendationResult.totals), { verified: 2, potential: 2, rejected: 1 });
    assert.ok(await page.evaluate(() => Object.isFrozen(state.recommendationResult.groups.verifiedMatches[0]
      .requirementResults[0].evidenceDetails[0].source)));
    const report = await generate();
    for (const pattern of [/PASS-A/, /PASS-B/, /PENDING/, /BAD-SOURCE/, /0\.082 GPa/, /82 MPa/, /107 degC/,
      /ASTM D638/, /dry, 23 °C/, /2025-10-02/, /Evidence version 7/, /Page 12/, /Document revision not supplied/,
      /PASS-A-tensile_strength/, /example.invalid\/test.pdf#page=12/, /a{64}/, /b{64}/, /Review required/]) {
      assert.match(report, pattern);
    }
    assert.doesNotMatch(report, /REJECT-ABS|CATALOG-|Legacy|999 deg|missing-host/);
    const expected = await card("PASS-A").locator(".requirement-evidence-table").textContent();
    await page.fill("#requirementInput", "draft only");
    await card("PASS-A").locator("[data-detail-id]").click();
    const dialog = page.locator("#detailDialog");
    assert.equal(await dialog.locator(".requirement-evidence-table").textContent(), expected);
    assert.deepEqual(await dialog.locator("[data-profile-id]").evaluateAll(nodes => nodes.map(n => n.dataset.profileId)), ["PASS-B"]);
    await page.keyboard.press("Escape");
    await card("REJECT-ABS").locator("[data-detail-id]").click();
    await dialog.locator(".requirement-evidence-table").waitFor();
    assert.equal(await dialog.locator("[data-profile-id]").count(), 0);
    assert.equal(await dialog.locator("#runAiAnalysisButton").isDisabled(), true);
    await page.keyboard.press("Escape");
    for (const id of ["PASS-A", "PASS-B", "PENDING"]) {
      await card(id).locator("[data-compare-id]").click();
      await page.waitForFunction(value => state.selected.has(value), id);
    }
    const three = ["PASS-A", "PASS-B", "PENDING"];
    await routeTo("compare");
    const cell = page.locator(".comparison-evidence").first();
    assert.equal(await cell.locator(".requirement-evidence-table").textContent(), expected);
    assert.ok((await cell.textContent()).includes("Verified match"));
    await routeTo("materials");
    assert.equal(await page.locator('.compare-button[data-id="REJECT-ABS"]').count(), 0);
    await page.selectOption("#materialsPagination select", "2");
    await page.waitForFunction(() => state.materialsPage === 2);
    assert.equal(await generate(), report);
    const fourth = page.locator('.compare-button[data-id="CATALOG-43"]');
    const replace = page.locator("#compareReplacement");
    await fourth.click();
    await saveScreen(replace, "replace");
    await replace.locator("[data-keep-comparison]").click();
    assert.deepEqual(await selected(), three);
    await fourth.click();
    await page.keyboard.press("Escape");
    assert.deepEqual(await selected(), three);
    await fourth.click();
    await replace.locator("[data-replace-index]").nth(1).click();
    await page.waitForFunction(() => state.compareErrors.has("CATALOG-43"));
    assert.deepEqual(await selected(), three);
    failFourth = false;
    await fourth.click();
    await replace.locator("[data-replace-index]").nth(1).click();
    await page.waitForFunction(() => state.selected.has("CATALOG-43"));
    assert.deepEqual(await selected(), ["PASS-A", "PENDING", "CATALOG-43"]);
    await page.fill("#searchInput", "CATALOG-43");
    await page.waitForFunction(() => materials.length === 1 && state.materialsPage === 1);
    assert.equal(await generate(), report);
    assert.deepEqual(await page.evaluate(() => rankSimilarMaterials(state.recommendations.find(c =>
      c.material.id === "PASS-A").material).map(c => c.material.id)), ["PASS-B"]);
    console.log("F09/F10 fixed recommendation, source IDs, conversions, reasons, page/filter and comparison parity PASS");
    await routeTo("home");
    await page.selectOption("#languageSelect", "zh");
    const translated = await generate();
    assert.match(translated, /PASS-A-tensile_strength/);
    assert.match(translated, /证据版本 7/);
    assert.match(translated, /页码 12/);
    assert.doesNotMatch(translated, /draft only|REJECT-ABS|CATALOG-43|Legacy/);
    await page.selectOption("#languageSelect", "en");
    assert.equal(await generate(), report);
    assert.equal(recalls, 1);
    await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
    await page.locator("[data-export-report]").click();
    const preview = page.locator("#reportPreview");
    await preview.waitFor();
    const frame = page.frameLocator("#reportFrame");
    await frame.locator(".material").first().waitFor();
    assert.equal(await page.locator("#reportFrame").getAttribute("srcdoc"), report);
    assert.equal(await frame.locator('[data-grade-id="PASS-A"] .requirement-evidence-table').textContent(), expected);
    assert.equal(await frame.locator(".pending .alternatives").count(), 0);
    assert.equal(await frame.locator(".pending .material").count(), 2);
    for (const list of await frame.locator(".alternatives").allTextContents()) assert.doesNotMatch(list, /PENDING|BAD-SOURCE/);
    const previewBody = await frame.locator("body").innerHTML();
    await saveScreen(preview, "blocked");
    await page.evaluate(() => {
      window.open = window.originalOpen;
      state.language = "zh";
      invalidateRecommendations();
    });
    const popupPromise = page.waitForEvent("popup");
    await page.locator("#retryReport").click();
    const popup = await popupPromise;
    await popup.waitForFunction(() => document.body.dataset.printed === "true");
    assert.equal(await popup.locator("body").innerHTML(), previewBody);
    assert.equal(await preview.isVisible(), false);
    if (output) {
      fs.writeFileSync(path.join(output, "synthetic-report.html"), report);
      await popup.pdf({ path: path.join(output, "synthetic-report.pdf"), format: "A4", printBackground: true });
    }
    await popup.close();
    console.log("F32 cancel / Escape / failed replacement / selected replacement / blocked popup and exact print retry PASS");
    version = { ...generation, datasetDigest: "c".repeat(64) };
    await page.fill("#requirementInput", query);
    await page.click("#recommendButton");
    await page.waitForFunction(() => state.recommendationLoadError);
    assert.equal(await page.locator("[data-export-report]").count(), 0);
    catalogVersion = version;
    const updated = items[0];
    updated.evidence.properties.tensile_strength[0].value = 0.042;
    updated.evidence.properties.tensile_strength[0].evidenceVersion = 8;
    await page.evaluate(() => loadPublicMaterialPage(1));
    assert.deepEqual(await selected(), []);
    await page.click("#recommendButton");
    await card("PASS-A").locator("[data-detail-id]").click();
    await dialog.locator(".requirement-evidence-table").waitFor();
    assert.match(await dialog.innerText(), /0\.042 GPa/);
    assert.doesNotMatch(await dialog.innerText(), /0\.082 GPa/);
    assert.equal(await dialog.locator("#runAiAnalysisButton").isDisabled(), true);
    await page.keyboard.press("Escape");
    await page.selectOption("#languageSelect", "en");
    const eligible = items[1];
    eligible.tg = 12;
    eligible.evidence.properties.glass_transition_temperature = [{
      ...eligible.evidence.properties.continuous_use_temperature[0],
      evidenceId: "PASS-B-TG", propertyKey: "glass_transition_temperature", value: 126
    }];
    await page.fill("#requirementInput", "Tg ≥ 100°C");
    await page.click("#recommendButton");
    await card("PASS-B").locator("[data-compare-id]").click();
    await routeTo("compare");
    await page.locator(".comparison-evidence").waitFor();
    const tg = await page.locator("#compareTableWrap").innerText();
    assert.match(tg, /126 degC/);
    assert.doesNotMatch(tg, /12 deg C/);
    assert.deepEqual(errors, []);
    console.log("F09 version mismatch blocked, no unexpected network, AI or page errors PASS");
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
