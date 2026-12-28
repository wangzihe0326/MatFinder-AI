"use strict";

// Both HTML entry points and the actual family projection, with all traffic
// intercepted. No listening socket, production database or AI credentials.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { families, familyTerm, familyStudies, reviewedRange, propertyName } = require("../public/polymer-families");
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

// Measurements belong to individual studies. They must stay separate from
// typical family ranges and from the engineering-grade catalog.
async function checkFamilyStudies(card, family, code, width) {
  const id = family.familyId;
  const label = id + " " + code + " " + width + "px";
  const section = card.locator(".family-studies");
  const studies = section.locator("details.family-study");
  const count = await studies.count();
  assert.ok(count > 0, label + " has no study examples");
  const samples = familyStudies(id, code);
  assert.equal(count, samples.length, label);
  const notice = code === "zh"
    ? "仅用于理解试验差异，不代表家族典型范围，也不参与工程选材。"
    : "For learning only. These samples do not establish family ranges and are excluded from grade matching.";
  assert.ok((await section.innerText()).includes(notice), label);
  const guide = card.locator('.family-guide a[href^="https://analyzing-testing.netzsch.com/"]');
  assert.ok(await guide.first().isVisible(), label + " missing learning guide");
  assert.deepEqual(await guide.evaluateAll(links => links.map(link => link.href)),
    family.learningSources.map(source => source.sourceUrl), label);
  for (const [index, expected] of samples.entries()) {
    const study = studies.nth(index);
    const summary = study.locator("summary");
    if (!await study.evaluate(node => node.open)) await summary.click();
    assert.ok(await study.locator(".study-context").first().isVisible(), label);
    assert.ok(await study.locator("table").first().isVisible(), label);
    const sample = await study.evaluate(node => {
      const texts = (parent, selector) => [...parent.querySelectorAll(selector)].map(el => el.textContent.trim());
      const bounds = node.querySelector("table").getBoundingClientRect();
      return {
        title: node.querySelector("summary").innerText.trim(),
        context: node.querySelector(".study-context").innerText.trim(),
        columns: texts(node, 'th[scope="col"]'),
        rows: [...node.querySelectorAll("tbody tr")].map(row => texts(row, 'th[scope="row"], td')),
        links: [...node.querySelectorAll("a")].filter(a => a.getClientRects().length).map(a => a.href),
        fits: bounds.left >= -1 && bounds.right <= innerWidth + 1
      };
    });
    assert.ok(sample.fits, label + " " + sample.title);
    assert.equal(sample.title, expected.title, label);
    assert.equal(sample.context, expected.context, label);
    assert.deepEqual(sample.columns, expected.columns, label);
    assert.deepEqual(sample.rows, expected.rows.map(row => row.map(String)), label);
    assert.match(expected.doi, /^10\.3390\/[a-z0-9]+$/);
    assert.deepEqual(sample.links, ["https://doi.org/" + expected.doi, "https://creativecommons.org/licenses/by/4.0/"], label);
    if (code === "zh") assert.match(sample.context, /[\u3400-\u9fff]/, label);
    else assert.doesNotMatch(await study.innerText(), /[\u3400-\u9fff]/, label);
  }
  // Lock units and column assignments independently of the display source.
  const byDoi = suffix => studies.filter({ has: card.page().locator('a[href="https://doi.org/10.3390/' + suffix + '"]') });
  if (id === "PF-PP") {
    const hdt = byDoi("polym15244692");
    assert.match(await hdt.innerText(), /ISO 75-B.*0\.45 MPa/, label);
    assert.equal(await hdt.locator("thead th").last().innerText(), "HDT (°C)");
    assert.deepEqual(await hdt.locator("tbody td:last-child").allTextContents(), ["65", "60"]);
  } else if (id === "PF-PEEK") {
    const tensile = byDoi("polym18141694");
    assert.match(await tensile.innerText(), /ASTM D638/, label);
    assert.match(await tensile.locator("thead th").last().innerText(), /MPa/);
    assert.deepEqual(await tensile.locator("td").allTextContents(), ["37.85", "39.54", "41.25", "42.38"]);
  } else if (id === "PF-TPU") {
    const thermal = byDoi("polym14102033");
    assert.deepEqual((await thermal.locator("thead th").allTextContents()).slice(1, 3), code === "zh"
      ? ["软段 Tg (°C)", "硬段 Tg (°C)"] : ["Soft Tg (°C)", "Hard Tg (°C)"]);
    assert.deepEqual((await thermal.locator("tbody tr").first().locator("td").allTextContents()).slice(0, 2),
      ["-4.86", "93.57"]);
  }
  assert.equal(await card.locator('.family-studies a:not([rel~="noreferrer"]), .family-guide a:not([rel~="noreferrer"])').count(), 0, label);
}

async function checkBrowser(browser, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 850 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  const catalogQueries = [];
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
      if (file === "/api/materials") catalogQueries.push(url.searchParams.get("q"));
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
  async function reloadCatalog(search, lang) {
    const offset = catalogQueries.length;
    await page.reload();
    await page.locator("[data-family-route=PF-PEEK]").waitFor();
    await page.waitForFunction(() => !catalogInitializing);
    assert.equal(page.url(), origin + "/materials");
    assert.equal(await language.inputValue(), lang);
    assert.equal(await page.inputValue("#searchInput"), search, "Wrong search after catalog refresh");
    assert.equal(await page.locator("[data-family-route]").count(), search ? 1 : families.length);
    assert.deepEqual(catalogQueries.slice(offset), [search ? search.toLowerCase() : null],
      "Refresh must start with the right filter and issue a single catalog request");
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])), /PEEK/i);
    await fits();
  }
  async function checkScreening(en) {
    const alloys = new Set(data.filter(r => r.cat === "Metals" && r.zh.startsWith("铝合金")).map(r => r.code));
    const titanium = new Set(data.filter(r => r.cat === "Metals" && r.zh.startsWith("钛合金")).map(r => r.code));
    const alternatives = en ? [
      "heat sink must be aluminum alloy or titanium alloy",
      "heat sink must be aluminum alloy, or titanium alloy",
      "heat sink must be titanium alloy, or aluminum alloy"
    ] : [
      "散热器必须采用铝合金或者钛合金",
      "散热器必须采用铝合金，或者钛合金",
      "散热器必须采用钛合金，或者铝合金"
    ];
    const baseline = new Map();
    const auditQuery = en ? "phone case ABS should be avoided" : "手机外壳，不接受ABS";
    const multiple = en ? "phone case PC and ABS should be avoided" : "手机外壳，不接受PC和ABS";
    const unresolved = en ? "phone case XYZ and ABS should be avoided" : "手机外壳，不接受ABS和XYZ";
    const noABS = code => !code.includes("ABS");
    const queries = [
      [en ? "phone case, ABS is not permitted" : "手机外壳，不得使用ABS", "PC", noABS],
      [auditQuery, "PC", noABS],
      [multiple, "TPU", code => noABS(code) && !/(?:^|[ /-])PC(?:$|[ /-])/.test(code)],
      [en ? "Aluminum heat sink, must be an aluminum alloy" : "散热器用铝材，必须是铝合金", "Al 6061", code => alloys.has(code)],
      ...alternatives.map(query => [query, "Al 6061", code => alloys.has(code) || titanium.has(code)]),
      [alternatives[1] + (en ? ", exclude titanium alloy" : "，禁用钛合金"), "Al 6061", code => alloys.has(code)],
      [en ? "phone case, XYZ prohibited" : "手机外壳，不得使用XYZ", null],
      [unresolved, null],
      // A failed exclusion must not leave a stale filter on a subsequent exact search.
      ["PC/ABS", "PC/ABS", code => code === "PC/ABS"]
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
          assert.equal(await page.locator("#content [data-go=all]").count(), 0, query);
          await fits();
          continue;
        }
        if (expected === "PC" || query === multiple) {
          const note = await page.locator("#content .screening-note").innerText();
          assert.match(note, en ? /Exclusions use/ : /已按材料名称、代码或类别排除/, query);
          assert.match(note, en ? /Check the actual formulation separately/ : /请另核实际配方/, query);
        } else if (query === "PC/ABS") {
          assert.equal(await page.locator("#content .screening-note").count(), 0, query);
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
        if (alternatives.includes(query)) {
          // The advisor renders only the first three. A titanium record
          // present below the fold in the library alone is insufficient.
          const label = view + " " + width + "px " + query;
          assert.ok(codes.includes("Ti-6Al-4V"), label + " missing Ti-6Al-4V");
          if (query === alternatives[0]) baseline.set(view, [...codes].sort());
          if (query === alternatives[1]) {
            assert.deepEqual([...codes].sort(), baseline.get(view), label);
            const target = rows.filter({ has: page.locator(".code", { hasText: /^Ti-6Al-4V$/ }) });
            await target.locator("[data-go=detail]").click();
            const detail = page.locator("#detail[open]");
            assert.equal(await detail.locator("h2").innerText(), "Ti-6Al-4V", label);
            const record = data.find(r => r.code === "Ti-6Al-4V");
            assert.equal(await detail.getAttribute("aria-label"), en ? record.en : record.zh, label);
            await fits();
            await detail.locator("[data-go=close]").click();
            assert.equal(await page.inputValue("#q"), query);
            if (view === "ai") {
              await page.locator("#content [data-go=all]").click();
              await page.locator(".compare table").waitFor();
              assert.deepEqual(await page.locator(".compare table .code").allTextContents(), codes, label);
              assert.deepEqual(await ids(), codes.map(code => data.find(r => r.code === code).id), label);
              await fits();
              await page.locator("#content [data-go=empty]").click();
              assert.deepEqual(await ids(), [], label);
            }
          }
        }
      }
      await page.locator("#nav [data-go=home]").click();
    }
    console.log("F22 F40 search and advisor exclusions and alloy scope " + (en ? "en" : "zh") + " at " + width + "px PASS");
    console.log("F22 negative phrasing, blends, multiple exclusions, unknowns and recovery " + (en ? "en" : "zh") + " at " + width + "px PASS");
    console.log("F40 alloy alternatives, comma, reversed order, detail and comparison " + (en ? "en" : "zh") + " at " + width + "px PASS");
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
    await reloadCatalog("PEEK", "en");
    await language.selectOption("zh");
    await reloadCatalog("PEEK", "zh");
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
        await checkFamilyStudies(cards.and(page.locator("#" + family.familyId)), family, code, width);
        await fits();
      }
      console.log("F29 seven family study panels, source attribution, conditions and sample-only notice " + code + " at " + width + "px PASS");
    }
    await page.goBack();
    await page.locator("[data-family-route=PF-PEEK]").waitFor();
    assert.equal(await page.inputValue("#searchInput"), "PEEK");
    await page.fill("#searchInput", "");
    await reloadCatalog("", "en");
    await page.fill("#searchInput", "PEEK");
    await page.locator("[data-family-route=PF-PEEK]").click();
    await checkPeek();
    await page.goBack();
    if (!await page.locator("#resetButton").isVisible()) await page.click("#filterToggleButton");
    await page.click("#resetButton");
    await reloadCatalog("", "en");
    for (const entry of [
      { route: "families", familySearch: "PEEK" },
      { route: "materials", familySearch: ["PEEK"] },
      { route: "materials", familySearch: "a".repeat(121) }
    ]) {
      await page.evaluate(value => history.replaceState(value, ""), entry);
      await reloadCatalog("", "en");
    }
    console.log("F41 back, refresh, language, forward, clear and invalid history at " + width + "px PASS");
    for (const code of ["zh", "en"]) {
      await language.selectOption(code);
      const cards = await page.locator("#familySearchResults .family-card").evaluateAll(nodes =>
        nodes.map(node => [node.querySelector("h3").innerText, node.querySelector("button").dataset.familyRoute]));
      assert.equal(cards.length, families.length);
      for (const [title, id] of cards) {
        await page.fill("#searchInput", title);
        assert.deepEqual(await page.locator("[data-family-route]").evaluateAll(nodes =>
          nodes.map(node => node.dataset.familyRoute)), [id], title);
      }
      await page.fill("#searchInput", "");
    }
    // A partial or malformed API response must not erase missing-property notices
    // or publish a duplicate or misattributed range.
    const density = { propertyKey: "density", familyId: "PF-PC", verificationStatus: "verified",
      range: [1, 2], unit: "g/cm³", materialState: "fixture", testStandard: "fixture", testCondition: "fixture",
      source: { sourceTitle: "TEST ONLY", sourceUrl: "https://example.invalid/fixture" } };
    await page.route(origin + "/api/polymer-families", route => route.fulfill({ json: families.map(family => ({
      ...family, typicalProperties: family.familyId === "PF-PC" ? [density, density]
        : family.familyId === "PF-ABS" ? [density] : null
    })) }));
    await page.goto(origin + "/families");
    await page.locator(".family-ranges-pending").first().waitFor();
    for (const code of ["zh", "en"]) {
      await language.selectOption(code);
      const notices = await page.locator(".family-ranges-pending").allInnerTexts();
      assert.equal(notices.length, families.length);
      for (const copy of notices) for (const row of families[0].typicalProperties) {
        assert.ok(copy.includes(propertyName(row.propertyKey, code)), copy);
      }
      assert.equal(await page.locator('#familyLearningGrid a[href*="example.invalid"]').count(), 0);
    }
    console.log("F29 copied bilingual titles and incomplete or ambiguous API records at " + width + "px PASS");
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
