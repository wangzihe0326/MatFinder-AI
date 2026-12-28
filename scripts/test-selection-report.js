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
    let detailOverride, holdDetail;
    const detailRequests = [];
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
          detailRequests.push(id);
          const detail = structuredClone(detailOverride || catalog.find(item => item.id === id));
          const response = () => json({ ...detail, generation: catalogVersion });
          return holdDetail ? holdDetail(response) : response();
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
    // An explicit null means there is no proof that two responses use the
    // same evidence. Reuse the ID, change both the values and decision.
    catalogVersion = version = null;
    await page.evaluate(() => loadPublicMaterialPage(1));
    await routeTo("home");
    await page.fill("#requirementInput", query);
    const id = "REJECT-ABS";
    const openGrade = async () => {
      await card(id).locator("[data-detail-id]").click();
      await dialog.locator(".requirement-evidence-table").waitFor();
      return dialog.innerText();
    };
    const revise = (revision, strength, temp) => {
      const claims = items[3].evidence.properties;
      Object.assign(claims.tensile_strength[0], { value: strength, evidenceVersion: revision });
      Object.assign(claims.continuous_use_temperature[0], { value: temp, evidenceVersion: revision });
    };
    await page.click("#recommendButton");
    assert.match(await openGrade(), /0\.042 GPa/);
    await page.keyboard.press("Escape");
    revise(8, 0.071, 118);
    await page.evaluate(() => loadPublicMaterialPage(2));
    assert.equal(await page.locator("[data-export-report]").count(), 0);
    assert.equal(await page.evaluate(() => state.activeMaterial), null);
    await page.click("#recommendButton");
    const newDetail = await openGrade();
    assert.match(newDetail, /0\.071 GPa/);
    assert.doesNotMatch(newDetail, /0\.042 GPa|Evidence version 7\b/);
    await page.keyboard.press("Escape");
    const answer = await page.evaluate(() => buildCopilotAnswer("Tensile strength?"));
    assert.match(answer, /0\.071 GPa.*v8/);
    assert.doesNotMatch(answer, /0\.042 GPa/);
    assert.match(await generate(), /0\.071 GPa/);
    await card(id).locator("[data-compare-id]").click();
    await page.waitForFunction(value => state.selected.has(value), id);
    await routeTo("compare");
    const current = await page.locator("#compareTableWrap").innerText();
    assert.match(current, /0\.071 GPa/);
    assert.doesNotMatch(current, /0\.042 GPa/);
    await routeTo("home");
    const before = recalls;
    revise(9, 0.072, 119);
    await page.click("#recommendButton");
    await card(id).waitFor();
    assert.equal(recalls, before + 1);
    assert.deepEqual(await selected(), []);
    assert.equal(await page.evaluate(() => state.activeMaterial), null);
    assert.match(await openGrade(), /0\.072 GPa/);
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => materialDetailCache.size + state.recommendationCache.size), 0);
    // Reordered, more detailed records are legitimate. A conflicting claim
    // even under the same revision must never appear alongside the decision.
    detailOverride = structuredClone(items[3]);
    detailOverride.evidence.properties = Object.fromEntries(Object.entries(detailOverride.evidence.properties).reverse());
    detailOverride.evidence.properties.tensile_strength[0].source.detailOnly = "Test metadata";
    assert.match(await openGrade(), /0\.072 GPa/);
    await page.keyboard.press("Escape");
    detailOverride.evidence.properties.tensile_strength[0].value = 0.03;
    await card(id).locator("[data-detail-id]").click();
    await page.waitForFunction(() => !state.recommendationResult);
    assert.equal(await page.locator("[data-export-report]").count(), 0);
    assert.equal(await page.evaluate(() => getCopilotContext().item), null);
    assert.match(await page.innerText("#loadNotices"), /evidence.*changed/i);
    assert.equal(await page.inputValue("#requirementInput"), query);
    detailOverride = null;
    await page.click("#recommendButton");
    await card(id).waitFor();
    // An older, delayed detail cannot claim a comparison slot after a resubmit.
    let release;
    const requested = page.waitForRequest(req => req.url().endsWith("/materials/" + id));
    holdDetail = respond => { release = respond; };
    await card(id).locator("[data-compare-id]").click();
    await requested;
    revise(10, 0.073, 120);
    await page.click("#recommendButton");
    await card(id).waitFor();
    holdDetail = null;
    const beforeRelease = detailRequests.length;
    const stale = page.waitForEvent("requestfinished", req => req.url().endsWith("/materials/" + id));
    await release();
    await stale;
    assert.match(await openGrade(), /0\.073 GPa/);
    assert.deepEqual(await selected(), []);
    assert.deepEqual(detailRequests.slice(beforeRelease), [id]);
    assert.deepEqual(await page.evaluate(() => [state.compareErrors.size, compareSelectionIntents.size]), [0, 0]);
    await saveScreen(dialog, "unsealed-detail-v10");
    await page.keyboard.press("Escape");
    for (const change of [
      detail => { detail.evidence.properties.tensile_strength[0].source.sourceDate = "2026-01-01"; },
      detail => { detail.evidence.properties.tensile_strength[0].source.sourcePage = "4"; },
      detail => { detail.evidence.properties.tensile_strength[0].source.sourceVersion = "stale"; },
      detail => { detail.evidence.properties.tensile_strength[0].originalValue = 73000; },
      detail => { detail.evidence.properties.tensile_strength[0].originalUnit = "kPa"; },
      detail => { detail.evidence.properties.tensile_strength[0].originalTestStandard = "ISO 527"; },
      detail => { detail.evidence.properties.tensile_strength[0].testCondition = "wet"; },
      detail => { detail.evidence.certifications.push({ certificationName: "TEST", scope: "unconfirmed" }); }
    ]) {
      detailOverride = structuredClone(items[3]);
      change(detailOverride);
      await card(id).locator("[data-compare-id]").click();
      await page.waitForFunction(() => !state.recommendationResult);
      assert.equal(await page.locator("[data-export-report]").count(), 0);
      assert.deepEqual(await selected(), []);
      detailOverride = null;
      await page.click("#recommendButton");
      await card(id).waitFor();
    }
    console.log("F10 null generations v7-v10, detail/answers/comparison/report, evidence drift and late response PASS");

    // One document, two measurements and two distinct pages. The document
    // revision is independent of both evidence versions and the identity page.
    const sheet = "https://example.invalid/same.pdf#page=";
    const properties = items[3].evidence.properties;
    const tensile = properties.tensile_strength[0];
    const sourcePage = n => ({ ...tensile.source, sourceVersion: "R-4", sourcePage: String(n), sourceUrl: sheet + n });
    items[3].evidence.identity = { sources: [sourcePage(1)] };
    Object.assign(tensile, { value: 65, unit: "MPa", originalValue: 0.065, originalUnit: "GPa", source: sourcePage(3) });
    properties.yield_strength = [{
      ...tensile, propertyKey: "yield_strength", evidenceId: id + "-yield_strength", evidenceVersion: 11,
      testStandard: "ISO 527-1/-2", originalTestStandard: "ISO 527-1,-2",
      value: 41.36854, originalValue: 6000, originalUnit: "psi", source: sourcePage(6)
    }];
    const projected = { ...tensile.source, value: 65, unit: "MPa", originalValue: 0.065,
      originalUnit: "GPa", verificationStatus: "verified" };
    const contextInfo = { valueType: "typical", standard: "ASTM D638", condition: "dry, 23 °C", sourceState: "verified", unit: "MPa" };
    items[3].propertyProjections = { tensile_strength: {
      ...contextInfo, projectionState: "single", complete: true, value: 65,
      entries: [{ ...contextInfo, values: [65], claimCount: 1, distinctValueCount: 1, sourceCount: 1,
        sourceReferenceCount: 1, supportingClaimRefs: [projected] }]
    } };
    const misplaced = items[2].evidence.properties.tensile_strength[0];
    misplaced.source = { ...sourcePage(3), sourcePage: "6", sourceVersion: "<mark>review</mark>" };
    misplaced.originalTestStandard = "<mark>draft</mark>";
    items[4].evidence.properties.tensile_strength[0].source.sourceUrl = "https://test-user@example.invalid/sheet.pdf";
    const checkPages = async (container, detail = false) => {
      for (const [key, n, conversion] of [["tensile_strength", 3, /0\.065 GPa → 65 MPa/],
        ["yield_strength", 6, /6000 psi → 41\.36854 MPa/]]) {
        const selector = detail ? '.property-evidence-row[data-property-key="' + key + '"]'
          : '.evidence-reference[data-evidence-id="' + id + "-" + key + '"]';
        const row = container.locator(selector);
        const text = await row.textContent();
        assert.match(text, conversion);
        assert.match(text, new RegExp("Document revision R-4 · Page " + n));
        if (n === 6) assert.match(text, /ISO 527-1\/-2 · Original standard ISO 527-1,-2/);
        assert.equal(await row.locator("a").getAttribute("href"), sheet + n);
      }
    };
    await page.fill("#requirementInput", "Tensile strength ≥ 50 MPa, yield strength ≥ 40 MPa");
    await page.click("#recommendButton");
    await card(id).locator('[data-evidence-id="' + id + '-yield_strength"]').waitFor();
    await checkPages(card(id));
    for (const invalidId of ["PENDING", "BAD-SOURCE"]) {
      const rejected = card(invalidId).locator('.is-unverifiable [data-evidence-id="' + invalidId + '-tensile_strength"]');
      assert.match(await rejected.textContent(), /No independent source link/);
      assert.equal(await rejected.locator("a, mark").count(), 0);
    }
    await card("PENDING").locator("[data-detail-id]").click();
    const badRow = dialog.locator('.property-evidence-row[data-property-key="tensile_strength"]');
    assert.match(await badRow.textContent(), /<mark>draft<\/mark>[\s\S]*Unverified[\s\S]*Source not verified/);
    assert.equal(await badRow.locator("a, mark").count(), 0);
    await page.keyboard.press("Escape");
    await openGrade();
    await checkPages(dialog);
    await checkPages(dialog, true);
    assert.equal(await dialog.locator('.source-item a[href="' + sheet + '1"]').count(), 1);
    const reply = await page.evaluate(() => buildCopilotAnswer("Yield strength?"));
    assert.match(reply, /6000 psi → 41\.36854 MPa.*ISO 527-1,-2.*v11.*same.pdf#page=6.*Document revision R-4 · Page 6/);
    assert.doesNotMatch(reply, /0\.065 GPa|Page 1|Page 3/);
    await page.keyboard.press("Escape");
    const printWait = page.waitForEvent("popup");
    await page.locator("[data-export-report]").click();
    const printed = await printWait;
    await printed.waitForFunction(() => document.body.dataset.printed === "true");
    await checkPages(printed);
    assert.match(await printed.locator('[data-evidence-id="PENDING-tensile_strength"]').textContent(), /<mark>review<\/mark>/);
    assert.equal(await printed.locator(".evidence-reference mark").count(), 0);
    assert.doesNotMatch(await printed.content(), /test-user@/);
    await printed.close();
    await page.selectOption("#languageSelect", "zh");
    const localized = await generate();
    assert.match(localized, /原始值 6000 psi → 41\.36854 MPa.*原始标准 ISO 527-1,-2[^<]*<\/small>\s*<small>[^<]*文档版次 R-4 · 页码 6/);
    await page.selectOption("#languageSelect", "en");
    await card(id).locator("[data-compare-id]").click();
    await page.waitForFunction(value => state.selected.has(value), id);
    await routeTo("compare");
    await checkPages(page.locator(".comparison-evidence"));
    await page.evaluate(() => { invalidateRecommendations(); renderCompare(); });
    const table = page.locator("#compareTableWrap");
    assert.match(await table.innerText(), /0\.065 GPa → 65 MPa.*Document revision R-4 · Page 3/);
    assert.equal(await table.locator('a[href="' + sheet + '3"]').count(), 1);
    assert.match(await table.innerText(), /6000 psi → 41\.36854 MPa.*Document revision R-4 · Page 6/);
    console.log("F10 distinct same-document pages, original values, standards and revisions across all views PASS");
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
