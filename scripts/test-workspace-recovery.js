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

    // Phase B. Keep all responses on the synthetic origin, including catalog
    // records that might otherwise leak back into alternatives in the report.
    console.log("Offline Chromium version " + browser.version());
    const claims = result.locator(".requirement-evidence-row");
    const exportButton = result.locator("[data-export-report]");
    const sample = envelope([50]).items[0].evidence.properties.tensile_strength[0];
    function proof(propertyKey, value, unit = null, testCondition = "23 °C") {
      return { ...sample, propertyKey, value, unit, testStandard: "Fixture", testCondition };
    }
    async function runFixture(data, trigger) {
      candidates = data;
      const before = count("recommendation-candidates");
      await page.evaluate(() => state.recommendationCache.clear());
      if (typeof trigger === "number") {
        // Use the real translated examples, never a test replacement for the query.
        await page.locator("[data-example]").nth(trigger).click();
        await page.waitForFunction(() => !state.recommendationLoading);
      } else {
        await input.fill(trigger);
        await submit();
      }
      assert.equal(count("recommendation-candidates"), before + 1);
      assert.equal(await page.evaluate(() => state.recommendationResult?.query), await input.inputValue());
      assert.deepEqual(errors, []);
    }
    // Reuse the exact 23 audit fixtures. Neither a rejected nor a pending
    // record can enable export or appear as a verified match on its own.
    for (const { id, query, item } of require("./test-engineering-audit").cases) {
      const data = envelope([null]);
      Object.assign(data.items[0], item);
      await runFixture(data, query);
      const totals = await page.evaluate(() => state.recommendationResult.totals);
      assert.equal(totals.verified, 0, id + " " + query);
      assert.equal(totals.potential + totals.rejected, 1, id + " " + query);
      assert.equal(await exportButton.count(), 0, id + " " + query);
    }
    console.log("Engineering audit browser PASS: 23/23 blocked from verified matches and export.");
    // Check the rendered card, export button and the actual printable document
    // independently of the engine's classification. No UI drift is waived.
    const { round3Cases, checkOutcome, checksOf, conflictingSpecimen } = require("./test-engineering-audit");
    assert.equal(round3Cases.length, 32);
    async function inspectPreview(prompt, verify) {
      const expected = await page.evaluate(() => buildMaterialSelectionReportHtml());
      await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
      try {
        await exportButton.click();
        const frame = page.frameLocator("#reportFrame");
        await frame.locator("article.material").first().waitFor();
        assert.equal(await page.locator("#reportFrame").getAttribute("srcdoc"), expected, prompt);
        assert.ok((await frame.locator(".requirement").innerText()).includes(prompt), prompt);
        await verify(frame);
      } finally {
        if (await page.locator("#reportPreview").isVisible()) await page.click("#closeReport");
        await page.evaluate(() => { window.open = window.originalOpen; delete window.originalOpen; });
      }
    }
    const gradeIds = locator => locator.evaluateAll(nodes => nodes.map(n => n.dataset.gradeId).sort());
    for (const test of round3Cases) {
      const { id, item, query } = test;
      const data = envelope([null]);
      Object.assign(data.items[0], item);
      await runFixture(data, query);
      const actual = await page.evaluate(() => {
        const { groups, totals } = state.recommendationResult;
        const entries = [...groups.verifiedMatches, ...groups.potentialMatches, ...groups.rejectedMaterials];
        const doc = new DOMParser().parseFromString(buildMaterialSelectionReportHtml(), "text/html");
        const ids = selector => Array.from(doc.querySelectorAll(selector), node => node.dataset.gradeId);
        return {
          totals, entries: entries.map(({ bucket, requirementResults }) => ({ bucket, requirementResults })),
          verified: ids("section:not(.pending) article[data-grade-id]"),
          pending: ids("section.pending article[data-grade-id]")
        };
      });
      assert.equal(actual.entries.length, 1, id);
      const [entry] = actual.entries;
      const { bucket } = entry;
      assert.deepEqual(actual.totals, {
        verified: Number(bucket === "verified"), potential: Number(bucket === "potential"),
        rejected: Number(bucket === "rejected")
      }, id);
      const card = result.locator(".recommendation-card");
      assert.equal(await card.count(), 1, id);
      assert.equal(await card.getAttribute("data-grade-id"), item.id, id);
      assert.ok(await card.evaluate((node, name) => node.classList.contains("is-" + name), bucket), id);
      assert.equal(await exportButton.count(), Number(bucket === "verified"), id);
      assert.deepEqual(actual.verified, bucket === "verified" ? [item.id] : [], id);
      assert.deepEqual(actual.pending, bucket === "potential" ? [item.id] : [], id);
      if (id === "F07-11") {
        assert.equal(bucket, "rejected", id);
        assert.equal(await exportButton.count(), 0, id);
        assert.equal(await card.locator("[data-compare-id]").count(), 0, id);
      }
      if (id === "F06-27") {
        await inspectPreview(query, async frame => {
          assert.deepEqual(await gradeIds(frame.locator("article.material")), [item.id], id);
        });
      }
      assert.equal(bucket, test.expected, id + " " + query);
      assert.equal(checkOutcome(test, bucket, checksOf(entry)), true, id);
    }
    console.log("Round 3 browser + report: 32/32 passed, no waived outcomes.");
    async function checkConflict(container) {
      const refs = container.locator("[data-evidence-id]");
      assert.deepEqual(await refs.evaluateAll(nodes => nodes.map(n => n.dataset.evidenceId).filter(Boolean).sort()),
        ["test-high", "test-low"]);
      for (const [key, value, url] of [["test-high", 55, "fixture"], ["test-low", 45, "second"]]) {
        const ref = container.locator('[data-evidence-id="' + key + '"]');
        assert.match(await ref.innerText(), new RegExp(value + "\\s*MPa"));
        assert.equal(await ref.locator("a").getAttribute("href"), "https://example.invalid/" + url);
      }
    }
    // Additional two-source reproduction, separate from the 32 single-specimen cases.
    for (const reverse of [false, true]) {
      const data = envelope([null]);
      const grade = Object.assign(data.items[0], conflictingSpecimen(reverse));
      assert.equal(grade.data_quality.level, "high");
      await runFixture(data, "拉伸强度≥50 MPa");
      const observation = await page.evaluate(() => {
        const r = state.recommendationResult;
        const entry = r.groups.potentialMatches[0];
        return { totals: r.totals,
          evidence: entry?.requirementResults[0].evidenceDetails.map(d => d.evidenceId).sort() };
      });
      const label = reverse ? "F19 45/55 MPa" : "F19 55/45 MPa";
      assert.deepEqual(observation.totals, { verified: 0, potential: 1, rejected: 0 }, label);
      assert.deepEqual(observation.evidence, ["test-high", "test-low"], label);
      assert.equal(await exportButton.count(), 0, label);
      await checkConflict(result.locator(".recommendation-card.is-potential"));
    }
    console.log("F19 both evidence orders retain 55/45 MPa and both source IDs, review only PASS");

    // A verified pair enables a real export. A review-only grade must travel
    // with its evidence but must never become an alternative for either match.
    const auditCase = id => round3Cases.find(test => test.id === id);
    async function checkMixed(id, lang, query, data, constraints = []) {
      const verified = ["PASS-A", "PASS-B"];
      const ids = [...verified, "REVIEW", "BLOCKED"];
      data.items.forEach((grade, i) => { grade.id = ids[i]; });
      await language(lang);
      await runFixture(data, query);
      // Inspect the actual evidence heading, independently of the echoed query,
      // property value, source text and explanations shown elsewhere.
      const rendered = (container, grade) => container.locator('[data-grade-id="' + grade + '"] .requirement-evidence-row')
        .evaluateAll(rows => rows.map(row => ({
          title: row.children[0].textContent.replace(/\s+/g, " ").trim(),
          status: row.children[2].querySelector("strong").textContent,
          state: Array.from(row.classList).find(c => c.startsWith("is-"))
        })));
      const cards = {};
      for (const grade of ids) {
        const rows = cards[grade] = await rendered(result, grade);
        assert.ok(rows.length, id + " " + grade);
        if (!constraints.length) continue;
        assert.equal(rows.length, constraints.length, id + " " + grade);
        for (const [index, pattern] of constraints.entries()) {
          assert.match(rows[index].title, pattern, id + " " + grade);
          const last = index === constraints.length - 1;
          const expected = last && grade === "BLOCKED" ? /^is-not_satisfied$/ :
            last && grade === "REVIEW" ? /^is-(unknown|unverifiable)$/ : /^is-satisfied$/;
          assert.match(rows[index].state, expected, id + " " + grade);
        }
      }
      assert.deepEqual(await gradeIds(result.locator(".recommendation-card.is-verified")), verified, id);
      assert.deepEqual(await gradeIds(result.locator(".recommendation-card.is-potential")), ["REVIEW"], id);
      assert.deepEqual(await gradeIds(result.locator(".recommendation-card.is-rejected")), ["BLOCKED"], id);
      assert.equal(await result.locator(".is-rejected [data-compare-id]").count(), 0, id);
      const selection = await page.evaluate(() => {
        const { groups, rejectedMaterialIds } = state.recommendationResult;
        const alternatives = Object.fromEntries(groups.verifiedMatches.map(({ material }) => {
          const doc = new DOMParser().parseFromString(renderRankedAlternatives(material), "text/html");
          return [material.id, Array.from(doc.querySelectorAll("[data-profile-id]"), node => node.dataset.profileId)];
        }));
        return { alternatives, rejectedMaterialIds, ids: state.recommendations.map(c => c.material.id).sort() };
      });
      assert.deepEqual(selection.ids, [...verified, "REVIEW"], id);
      assert.deepEqual(selection.rejectedMaterialIds, ["BLOCKED"], id);
      assert.deepEqual(selection.alternatives, { "PASS-A": ["PASS-B"], "PASS-B": ["PASS-A"] }, id);
      await inspectPreview(query, async frame => {
        assert.equal(await frame.locator("html").getAttribute("lang"), lang === "zh" ? "zh-CN" : "en", id);
        assert.deepEqual(await gradeIds(frame.locator("section:not(.pending) article.material")), verified, id);
        assert.deepEqual(await gradeIds(frame.locator(".pending article.material")), ["REVIEW"], id);
        assert.equal(await frame.locator(".pending .alternatives").count(), 0, id);
        assert.doesNotMatch(await frame.locator("body").innerText(), /BLOCKED/, id);
        for (const grade of verified) {
          const other = verified.find(value => value !== grade);
          const list = frame.locator('[data-grade-id="' + grade + '"] .alternatives li');
          assert.equal(await list.count(), 1, id);
          assert.ok((await list.innerText()).includes(other), id);
        }
        for (const grade of [...verified, "REVIEW"]) {
          assert.deepEqual(await rendered(frame, grade), cards[grade], id + " preview " + grade);
        }
        if (id.startsWith("F07")) await checkConflict(frame.locator(".pending article.material"));
      });
    }
    for (const [id, lang] of [["F07-11", "zh"], ["F07-12", "en"], ["F06-09", "zh"], ["F06-10", "en"]]) {
      const { query, item } = auditCase(id);
      const data = envelope([70, 65, null, null]);
      const [first, second, pending, blocked] = data.items;
      if (id.startsWith("F06")) {
        for (const grade of [first, second, blocked]) Object.assign(grade, structuredClone(auditCase("F06-27").item));
        blocked.evidence.properties.hdt[0].value = 125;
        Object.assign(pending, item); // width alone cannot prove the required thickness
      } else {
        first.family = "PC";
        Object.assign(second, { abbr: "PP", family: "PP" }); // preference is not a hard filter
        Object.assign(pending, conflictingSpecimen(lang === "en"));
        Object.assign(blocked, item);
      }
      await checkMixed(id, lang, query, data);
    }
    await language("zh");
    console.log("F06/F07/F19 bilingual mixed candidates, alternatives and print preview evidence PASS");

    // The original failing specimen stays in the batch as either REVIEW or
    // BLOCKED. Change only the relevant evidence to construct the controls.
    for (const [id, lang, prompt] of [
      ["F02-01", "zh"], ["F02-02", "en"], ["F03-03", "zh"], ["F03-04", "en"],
      ["F04-05", "zh"], ["F04-06", "en"], ["F05-07", "zh"], ["F05-08", "en"],
      ["F20-19", "zh"], ["F20-19", "en", "must not be electrically conductive"],
      ["F20-20", "zh"], ["F20-21", "en"]
    ]) {
      const { query, item } = auditCase(id);
      const data = envelope([null, null, null, null]);
      const [first, second, pending, blocked] = data.items.map(grade =>
        Object.assign(grade, structuredClone(item)).evidence);
      let constraints;
      if (id.startsWith("F02")) {
        const earlier = id === "F02-01";
        constraints = [earlier ? /RoHS.*2011\/65\/EU/i : /RoHS.*2015\/863/i];
        for (const e of [first, second, blocked]) {
          e.certifications[0].certificationName = earlier ? "RoHS 2011/65/EU" : "RoHS (EU) 2015/863";
        }
        blocked.certifications[0].certificationStatus = "noncompliant";
      } else if (id.startsWith("F03")) {
        constraints = [lang === "zh" ? /不透明|不透光/ : /opaque/i];
        for (const e of [first, second]) e.properties.transparency[0].value = "opaque";
        delete pending.properties.transparency;
      } else if (id.startsWith("F04")) {
        const density = id === "F04-05";
        const key = density ? "density" : "tensile_strength";
        constraints = [density ? /≤\s*1\.05\s*g\/cm[³3]/ : /≤\s*50\s*MPa/];
        first.properties[key][0].value = density ? 1.05 : 50;
        second.properties[key][0].value = density ? 1 : 49;
        delete pending.properties[key];
      } else if (id.startsWith("F05")) {
        constraints = [lang === "zh" ? /≥\s*50\s*MPa.*最小保证值/ : /≥\s*50\s*MPa.*guaranteed minimum/i];
        for (const [e, value] of [[first, 50], [second, 51], [blocked, 49]]) {
          Object.assign(e.properties.tensile_strength[0], { valueType: "minimum", value });
        }
      } else if (id === "F20-19") {
        constraints = [lang === "zh" ? /电绝缘|不导电/ : /electrical insulation/i];
        for (const e of [first, second, pending]) delete e.properties.electrical_conductivity;
        for (const e of [first, second]) e.properties.electrical_insulation = [proof("electrical_insulation", "insulating")];
      } else {
        constraints = [/RoHS/i, /REACH/i];
        for (const e of [first, second, blocked]) {
          e.certifications.push({ ...e.certifications[0], certificationName: "REACH",
            certificationStatus: e === blocked ? "noncompliant" : "compliant" });
        }
      }
      await checkMixed(id, lang, prompt || query, data, constraints);
    }
    await language("zh");
    console.log("F02/F03/F04/F05/F20 bilingual mixed candidates, alternative exclusions and print constraints 12/12 PASS");
    const oil = "mineral oil; 23°C; 24 h";
    const examples = [
      [proof("flexibility", "flexible"), proof("continuous_use_temperature", 110, "degC")],
      [proof("transparency", "transparent"), proof("impact_strength", 25, "kJ/m2")],
      [proof("chemical_resistance", "resistant to mineral oil", null, oil),
        proof("waterproof_sealing", "leak test passed in mineral oil", null, oil)]
    ];
    const labels = {
      zh: ["柔性与耐温初筛", "透明抗冲击件", "矿物油密封试验"],
      en: ["Flexibility and service temperature", "Transparent impact cover", "Mineral oil seal test"]
    };
    assert.equal(await page.locator("[data-example]").count(), examples.length);
    for (const code of ["zh", "en"]) {
      await language(code);
      assert.deepEqual(await page.locator("[data-example]").allInnerTexts(), labels[code]);
      for (const [i, pair] of examples.entries()) {
        // Drop one property at a time. A verified match requires both proofs.
        for (const missing of [null, ...pair]) {
          const data = envelope([null]);
          data.items[0].evidence.properties = Object.fromEntries(
            pair.filter(p => p !== missing).map(p => [p.propertyKey, [p]]));
          await runFixture(data, i);
          const label = code + " example " + (i + 1) + " missing " + (missing?.propertyKey || "none");
          assert.equal(/[\u4e00-\u9fff]/.test(await input.inputValue()), code === "zh", label);
          assert.equal(await result.locator(".recommendation-card.is-verified").count(), missing ? 0 : 1, label);
          assert.equal(await exportButton.count(), missing ? 0 : 1, label);
          const rows = await page.evaluate(() => state.recommendations[0]?.requirementResults || []);
          for (const p of pair) {
            const status = rows.find(row => row.propertyKey === p.propertyKey)?.status;
            assert.ok(p === missing ? ["unknown", "unverifiable"].includes(status) : status === "satisfied",
              label + " / " + p.propertyKey + " -> " + status);
          }
          assert.equal(await result.locator(".requirement-evidence-row.is-satisfied").count(), missing ? 1 : 2, label);
          if (missing) {
            assert.equal(await result.locator('[data-result-state="pending-evidence"]').count(), 1, label);
          } else {
            const report = await page.evaluate(() => {
              const doc = new DOMParser().parseFromString(buildMaterialSelectionReportHtml(), "text/html");
              return {
                lang: doc.documentElement.lang, title: doc.querySelector("h1").textContent,
                query: doc.querySelector(".requirement .decision-context strong").textContent
              };
            });
            assert.deepEqual(report, {
              lang: code === "zh" ? "zh-CN" : "en",
              title: code === "zh" ? "材料选型报告" : "Material Selection Report",
              query: await input.inputValue()
            }, label);
          }
        }
      }
    }
    console.log("F08 bilingual examples PASS (6 complete, 12 missing one independent property)");
    console.log("F36 bilingual example labels, submitted properties and report language/query PASS");

    await language("zh");
    await runFixture(envelope([70]), "拉伸强度不超过 50 MPa");
    assert.match(await claims.innerText(), /≤\s*50\s*MPa/);
    assert.doesNotMatch(await claims.innerText(), /≥\s*50\s*MPa/);
    assert.equal(await result.locator(".recommendation-card.is-rejected").count(), 1);
    assert.equal(await exportButton.count(), 0);
    const thermal = envelope([null]);
    thermal.items[0].evidence.properties = { hdt: [proof("hdt", 125, "degC", "1.8 MPa")] };
    await runFixture(thermal, "HDT 1.8 MPa ≥ 150°C");
    assert.equal(await claims.count(), 1);
    assert.match(await claims.innerText(), /1\.8\s*MPa/);
    assert.match(await claims.innerText(), /≥\s*150\s*°C/);
    assert.doesNotMatch(await claims.innerText(), /拉伸|tensile/i);
    assert.equal(await result.locator(".recommendation-card.is-rejected").count(), 1);
    assert.equal(await exportButton.count(), 0);
    for (const values of [[55, 45], [45, 55]]) {
      const data = envelope([null]);
      data.items[0].evidence.properties.tensile_strength = values.map(value => ({
        ...sample, value, source: { ...sample.source, sourceTitle: "TEST " + value,
          sourceUrl: "https://example.invalid/claim-" + value }
      }));
      await runFixture(data, query);
      assert.equal(await result.locator(".recommendation-card.is-potential").count(), 1);
      assert.equal(await exportButton.count(), 0);
      assert.match(await claims.innerText(), /冲突|conflict/i);
      for (const value of values) {
        assert.match(await claims.innerText(), new RegExp(value + "\\s*MPa"));
        const link = claims.locator('a[href="https://example.invalid/claim-' + value + '"]');
        assert.equal(await link.isVisible(), true);
        assert.match(await link.innerText(), new RegExp("TEST " + value));
      }
    }
    console.log("F04/F06/F19 upper bound, HDT load, two-source conflict and export blocking PASS");

    // The workbench occupies only part of a wide viewport. Check its actual
    // available width, including the sources column and the action controls.
    for (const width of [360, 768, 1024, 1366, 1600]) {
      await page.setViewportSize({ width, height: 880 });
      const geometry = await result.evaluate(node => {
        const card = node.querySelector(".recommendation-card");
        const bounds = card.getBoundingClientRect();
        const actions = card.querySelector(".score-box").getBoundingClientRect();
        const rows = [...card.querySelectorAll(".requirement-evidence-row")].map(e => e.getBoundingClientRect());
        return {
          within: rows.every(r => r.left >= bounds.left - 1 && r.right <= bounds.right + 1),
          separate: rows.every(r => r.right <= actions.left + 1 || r.bottom <= actions.top + 1 || r.top >= actions.bottom - 1),
          overflow: card.scrollWidth - card.clientWidth
        };
      });
      assert.ok(geometry.within && geometry.separate && geometry.overflow <= 1, width + "px " + JSON.stringify(geometry));
    }
    await page.setViewportSize({ width: 1366, height: 850 });
    console.log("F19 source columns and action controls remain separate at 360/768/1024/1366/1600px");
    const mixed = envelope([70, 65, 60]);
    for (const [i, family] of ["PC", "PP", "PA66"].entries()) {
      Object.assign(mixed.items[i], {
        id: "GRADE-" + i, name: "Synthetic grade " + i, abbr: family, family,
        maxTemp: 100, density: 1.2, uses: ["fixture"], tags: ["fixture"]
      });
    }
    // Keep the rejected PC grade in the current catalog and give it the same
    // similarity features as both allowed records, so omission is meaningful.
    Object.assign(catalog, { items: mixed.items, total: mixed.total });
    await page.evaluate(() => loadPublicMaterialPage(1));
    assert.equal(await page.evaluate(() => materials.some(item => item.id === "GRADE-0")), true);
    for (const [code, prompt] of [
      ["zh", "禁止使用 PC，拉伸强度不低于 50 MPa"],
      ["en", "Exclude PC, tensile strength at least 50 MPa"],
      ["zh", "不能用 PC，拉伸强度不低于 50 MPa"],
      ["en", "PC is not permitted, tensile strength at least 50 MPa"]
    ]) {
      await language(code);
      await runFixture(mixed, prompt);
      assert.equal(await exportButton.count(), 1);
      assert.equal(await result.locator('.is-rejected [data-detail-id="GRADE-0"]').count(), 1);
      const output = await page.evaluate(() => ({
        ids: state.recommendations.map(entry => entry.material.id).sort(),
        alternatives: state.recommendations.map(entry => renderRankedAlternatives(entry.material)),
        report: buildMaterialSelectionReportHtml()
      }));
      assert.deepEqual(output.ids, ["GRADE-1", "GRADE-2"]);
      for (const html of [...output.alternatives, output.report]) {
        assert.doesNotMatch(html, /GRADE-0|Synthetic grade 0/);
        assert.match(html, /Synthetic grade [12]/);
      }
      assert.match(output.report, /Synthetic grade 1/);
      assert.match(output.report, /Synthetic grade 2/);
    }
    assert.deepEqual(errors, []);
    console.log("F07/F28 excluded material absent from recommendations, alternatives and reports PASS");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
