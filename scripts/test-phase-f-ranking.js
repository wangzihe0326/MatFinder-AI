// F21 / E136 / E138. Synthetic grades only; intercept every request before navigation.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const origin = "https://ranking.invalid";
const root = path.resolve(__dirname, "../public");
const query = "Tensile strength at least 50 MPa";

function grade(id, strength, level = "high") {
  const properties = strength == null ? {} : { tensile_strength: [{
    evidenceId: id + "-strength", propertyKey: "tensile_strength", value: strength, unit: "MPa",
    testStandard: "ASTM D638", testCondition: "dry, 23 °C", valueType: "typical", evidenceVersion: 1,
    confidenceLevel: level, verificationStatus: "verified",
    source: { sourceType: "manufacturer", sourceTitle: "Test only", sourceUrl: origin + "/sheet.pdf" }
  }] };
  return {
    id, abbr: id, name: "Synthetic " + (12 - Number(id.slice(1))), category: "Plastics",
    record_type: "commercial_grade", entityType: "commercial_grade", tags: [], uses: [],
    data_quality: { level, recommendation_eligible: true, reference_only: false },
    evidence: { properties, certifications: [] }
  };
}

// TEST ONLY. A deliberately high reading from an unrelated polymer and a PC
// with only the lighter load must never rescue an HDT A request.
function hdtGrade(id, family, a, b) {
  const item = grade(id, null);
  item.family = family;
  item.evidence.properties.hdt = [[a, "1.80 MPa"], [b, "0.45 MPa"]]
    .filter(([value]) => value != null).map(([value, testCondition]) => ({
      evidenceId: id + "-" + testCondition, propertyKey: "hdt", value, unit: "degC",
      testStandard: "ISO 75-1/-2", testCondition, valueType: "typical", evidenceVersion: 1,
      confidenceLevel: "high", verificationStatus: "verified",
      source: { sourceType: "manufacturer", sourceTitle: "Test only", sourceUrl: origin + "/" + id + ".pdf" }
    }));
  return item;
}

async function checkHdtPair(page) {
  await page.goto(origin + "/index.html");
  const run = async (text, expected, method) => {
    await page.selectOption("#languageSelect", "zh");
    await page.fill("#requirementInput", text);
    await Promise.all([
      page.waitForResponse(origin + "/api/recommendation-candidates"),
      page.click("#recommendButton")
    ]);
    await page.locator('#recommendationResults[aria-busy="false"] .recommendation-card').first().waitFor();
    for (const language of ["zh", "en"]) {
      await page.selectOption("#languageSelect", language);
      const ids = bucket => page.locator(".recommendation-card.is-" + bucket)
        .evaluateAll(nodes => nodes.map(node => node.dataset.gradeId));
      assert.deepEqual(await ids("verified"), expected, text + " / " + language);
      const pending = method === "A" ? ["H6"] : [];
      assert.deepEqual(await ids("potential"), pending, text);
      assert.deepEqual((await ids("rejected")).sort(),
        ["H0", "H1", "H6", "H9"].filter(id => !expected.includes(id) && !pending.includes(id)), text);
      // For B a plain ID sort could accidentally produce the correct order.
      if (expected.length > 1) {
        const control = page.locator("[data-tie-order]");
        const order = method === "A" ? "margin-small-0" : "margin-0";
        assert.equal(await control.inputValue(), order);
        if (language === "zh") {
          await control.selectOption("id");
          assert.deepEqual(await ids("verified"), ["H1", "H9"]);
          await control.selectOption(order);
          assert.deepEqual(await ids("verified"), expected);
        }
        const help = await page.locator("#rankingHelp").innerText();
        assert.match(help, method === "A" ? /从小到大|smallest margin first/ : /从大到小|largest margin first/);
      }
      assert.equal(await page.locator("[data-export-report]").count(), Number(expected.length > 0));
      if (!expected.length) continue;
      const report = await page.evaluate(() => {
        const doc = new DOMParser().parseFromString(buildMaterialSelectionReportHtml(), "text/html");
        return [...doc.querySelectorAll("section:not(.pending) > article[data-grade-id]")]
          .map(node => ({ id: node.dataset.gradeId, text: node.textContent }));
      });
      assert.deepEqual(report.map(entry => entry.id), expected, "Verified report order: " + text);
      for (const entry of report) {
        assert.match(entry.text, language === "zh" ? /指定 PC/ : /Require PC/);
        assert.doesNotMatch(entry.text, language === "zh" ? /Require PC/ : /指定 PC/);
        assert.match(entry.text, method === "A" ? /1\.80?\s*MPa/ : /0\.45\s*MPa/);
        assert.doesNotMatch(entry.text, method === "A" ? /0\.45\s*MPa/ : /1\.80?\s*MPa/);
      }
    }
  };
  await run("PC 的 HDT A 至少 110 °C，按超出下限的幅度升序。", ["H9", "H1"], "A");
  await run("PC 的 HDT B ≥ 122 °C，按 HDT B 降序。", ["H1", "H9"], "B");
  await run("请初筛 PC，HDT A 至少 111 °C", ["H1"], "A");
  await run("只在两款 PC 中，推荐 HDT A 至少 115 °C 的牌号。", [], "A");
}

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 850 } });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    let recalls = 0;
    const pass = Array.from({ length: 6 }, (_, i) => grade("V" + i, 51 + i));
    let generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
    let records = [...pass, ...pass.map((_, i) => grade("P" + i, null)),
      ...pass.map((_, i) => grade("R" + i, 30))].reverse();
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const json = data => route.fulfill({ json: data });
      if (url.origin === origin && request.method() === "GET") {
        const file = url.pathname;
        if (file === "/api/polymer-families") return json([]);
        if (file === "/api/catalog-stats") return json({ generation, polymerFamilies: 0,
          verifiedCommercialGrades: records.length, verifiedPropertyDataPoints: records.reduce((count, item) =>
            count + Object.values(item.evidence.properties).flat().length, 0), materialsAwaitingVerification: 0 });
        if (file === "/api/materials") {
          const options = { all: records.length, options: [] };
          return json({ generation, items: records, total: records.length,
            facets: { categories: options, domains: options, performance: { ...options, groups: [] } } });
        }
        if (file === "/api/recommendation-candidates") {
          recalls++;
          return json({ generation, items: records, total: records.length, eligibleTotal: records.length,
            referenceTotal: 0, bounded: false, complete: true });
        }
        if (file === "/favicon.ico") return route.fulfill({ status: 204 });
        if (!file.startsWith("/api/")) return route.fulfill({ path: path.join(root, file) });
      }
      errors.push(request.method() + " " + url.pathname);
      return route.abort();
    });
    await page.goto(origin + "/index.html");
    await page.selectOption("#languageSelect", "en");
    await page.fill("#requirementInput", query);
    await page.click("#recommendButton");
    const verified = page.locator(".recommendation-card.is-verified");
    const ids = () => verified.evaluateAll(nodes => nodes.map(node => node.dataset.gradeId));
    const all = pass.map(item => item.id);
    await verified.first().waitFor();
    assert.deepEqual(await ids(), all.slice(0, 5));
    assert.ok((await verified.locator(".rank").allTextContents()).every(rank => /Tied 1/.test(rank)));
    assert.match(await page.locator("#rankingHelp").innerText(), /grade ID/);
    assert.match(await page.locator("#rankingHelp").innerText(), /Expand a group before export/);
    const preview = await page.evaluate(() => buildMaterialSelectionReportHtml());
    assert.match(preview, /5 \/ 6/);
    assert.doesNotMatch(preview, /data-grade-id="[VP]5"/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    for (const bucket of ["verified", "potential", "rejected"]) {
      const group = page.locator(".recommendation-group.is-" + bucket);
      const count = group.locator(".recommendation-group-heading span");
      assert.equal(await count.textContent(), "Showing 5 of 6");
      const more = group.locator("[data-more-group]");
      await more.focus();
      await page.keyboard.press("Enter");
      assert.equal(await count.textContent(), "Showing 6 of 6");
      assert.equal(await more.count(), 0);
      assert.equal(await group.locator(".recommendation-card").count(), 6);
      assert.equal(await group.locator(".recommendation-card:focus").getAttribute("data-grade-id"),
        bucket[0].toUpperCase() + "5");
    }
    assert.deepEqual(await ids(), all);
    assert.equal(await page.locator(".recommendation-card.is-rejected [data-compare-id]").count(), 0);
    await page.selectOption("[data-tie-order]", "margin-0");
    assert.deepEqual(await ids(), [...all].reverse());
    const report = await page.evaluate(() => buildMaterialSelectionReportHtml());
    assert.match(report, /largest margin first/);
    assert.match(report, /6 \/ 6/);
    assert.match(report, /Alternative materials · 4 \/ 5/);
    assert.doesNotMatch(report, /data-grade-id="R/);
    assert.ok(report.indexOf('data-grade-id="V5"') < report.indexOf('data-grade-id="V0"'));
    await page.selectOption("#languageSelect", "zh");
    assert.match(await page.locator("#rankingHelp").innerText(), /同分并列.*余量/);
    assert.deepEqual(await ids(), [...all].reverse());
    await page.selectOption("[data-tie-order]", "id");
    assert.deepEqual(await ids(), all);
    assert.equal(recalls, 1);

    const cases = await page.evaluate(async ({ pass, query, medium }) => {
      const api = window.MatFinderAI;
      const run = (materials, q = query, limit = 99) => api.createRecommendationService({ materials }).recommend(q, { limit });
      const readIds = list => list.map(entry => entry.material.id);
      const sorted = async (items, q) => api.orderVerified((await run(items, q)).groups.verifiedMatches, "margin-0");
      const limited = await run(pass.concat(medium), query, 5);
      const shuffled = pass.slice(2).concat(pass.slice(0, 2));
      const upper = await sorted(shuffled, "Tensile strength at most 60 MPa");
      const mixed = await sorted(shuffled.concat(medium));
      const different = structuredClone(pass);
      different[2].evidence.properties.tensile_strength[0].testCondition = "wet, 80 °C";
      const multiple = structuredClone(pass);
      const claim = multiple[5].evidence.properties.tensile_strength[0];
      multiple[5].evidence.properties.tensile_strength.push({ ...claim, evidenceId: "second", value: 50.1 });
      return { preview: readIds(limited.groups.verifiedMatches), total: limited.verifiedTotal,
        shuffled: readIds((await run(shuffled)).groups.verifiedMatches), upper: readIds(upper.sorted),
        mixed: readIds(mixed.sorted), lastScore: mixed.sorted.at(-1).score,
        unsupported: (await sorted(different)).order, multiple: readIds((await sorted(multiple)).sorted) };
    }, { pass, query, medium: [grade("A6", 90, "medium"), grade("A7", 80, "medium")] });
    assert.deepEqual(cases, { preview: all.slice(0, 5), total: 8, shuffled: all, upper: all,
      mixed: [...all].reverse().concat("A6", "A7"), lastScore: 96, unsupported: "id",
      multiple: ["V4", "V3", "V2", "V1", "V0", "V5"] });
    assert.deepEqual(errors, []);
    console.log("F21 E136/E138 PASS: full counts, ties, disclosure, stable IDs, comparable margins and report parity.");
    generation = { ...generation, datasetDigest: "c".repeat(64) };
    records = [hdtGrade("H0", "ABS", 135, 150), hdtGrade("H1", "PC", 111, 123),
      hdtGrade("H6", "PC", null, 121), hdtGrade("H9", "PC", 110, 122)];
    await checkHdtPair(page);
    assert.deepEqual(errors, []);
    console.log("F01 TEST ONLY: PC family, HDT A/B loads, limits, bilingual ordering and report parity PASS");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
