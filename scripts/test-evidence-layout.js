// F23: exercise the real selection pane and its container queries without a server.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const origin = "https://matfinder.invalid";
const root = path.resolve(__dirname, "../public");
const widths = [390, 768, 1440, 1920];
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const sourceTitle = "SyntheticSource" + "LongUnbrokenDocumentID".repeat(8);
const items = [[75], [55, 45], [35]].map((values, index) => ({
  id: "LAYOUT-" + index, name: "Synthetic grade " + index, abbr: "PC", category: "Plastics",
  record_type: "commercial_grade", entityType: "commercial_grade", uses: [], tags: [], disadvantages: [],
  data_quality: { level: "high", recommendation_eligible: true, reference_only: false },
  evidence: { certifications: [], properties: { tensile_strength: values.map(value => ({
    evidenceId: "FIXTURE-" + value, evidenceVersion: 1,
    propertyKey: "tensile_strength", value, unit: "MPa", testStandard: "ASTM D638", testCondition: "23 C",
    valueType: "typical", verificationStatus: "verified", confidenceLevel: "high", conflictStatus: "none",
    source: { sourceType: "manufacturer", sourceTitle: sourceTitle + value,
      sourceVersion: "12", sourcePage: "7",
      sourceDate: "2026-01-01", sourceUrl: "https://example.invalid/fixture-" + value }
  })) } }
}));
const api = {
  "/api/catalog-stats": { generation, polymerFamilies: 1, verifiedCommercialGrades: 3,
    verifiedPropertyDataPoints: 4, materialsAwaitingVerification: 0 },
  "/api/materials": { generation, items, total: items.length, facets: {
    categories: { all: 3, options: [] }, domains: { all: 3, options: [] },
    performance: { all: 3, options: [], groups: [] }
  } },
  "/api/recommendation-candidates": { generation, items, total: 3, eligibleTotal: 3, referenceTotal: 0,
    complete: true, bounded: false }
};

function measure(card) {
  const box = el => el.getBoundingClientRect();
  const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const inside = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 &&
    a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
  const actions = card.querySelector(".score-box");
  const row = card.querySelector(".requirement-evidence-row");
  const links = [...row.querySelectorAll("a")];
  const sources = row.querySelector(".requirement-evidence-sources");
  const controls = [...actions.querySelectorAll("button, .recommendation-action-blocked, .score-label, .score-track")];
  const cells = [...row.children];
  const intersect = list => list.some((el, i) => list.slice(i + 1).some(next => overlaps(box(el), box(next))));
  const overflow = [card, row, actions, ...cells, ...links, ...controls].filter(el =>
    el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 || !inside(box(el), box(card)));
  // A fixed-size cell can fit while its actual text paints over the next control.
  const readable = links.every(link => {
    const range = document.createRange();
    range.selectNodeContents(link);
    const lines = [...range.getClientRects()];
    const details = link.parentElement.querySelector("small");
    return lines.length > 1 && details && box(details).top >= box(link).bottom - 1 &&
      lines.every(line => inside(line, box(row)) && !overlaps(line, box(actions)));
  });
  return {
    sources: links.map(a => a.innerText), controls: controls.length, readable,
    usesSpace: box(row).width > 565 || box(sources).width >= box(row).width * 0.85,
    overlap: overlaps(box(row), box(actions)) || intersect(cells) || intersect(controls),
    overflow: overflow.map(el => el.className || el.tagName)
  };
}

async function main() {
  const screenshots = process.env.MATFINDER_LAYOUT_DIR;
  if (screenshots) fs.mkdirSync(screenshots, { recursive: true });
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== "GET" ||
          (url.pathname.startsWith("/api/") && !Object.hasOwn(api, url.pathname))) {
        errors.push("Unexpected request " + url.pathname);
        return route.abort();
      }
      if (url.pathname === "/favicon.ico") return route.fulfill({ status: 204 });
      if (Object.hasOwn(api, url.pathname)) return route.fulfill({ json: api[url.pathname] });
      return route.fulfill({ path: path.join(root, url.pathname) });
    });
    await page.goto(origin + "/index.html");
    console.log("F23 offline Chromium " + browser.version());
    for (const [language, query] of [["zh", "拉伸强度至少 50 MPa"], ["en", "Tensile strength at least 50 MPa"]]) {
      await page.selectOption("#languageSelect", language);
      await page.fill("#requirementInput", query);
      await page.click("#recommendButton");
      await page.waitForFunction(q => state.recommendationResult?.query === q && !state.recommendationLoading, query);
      for (const width of widths) {
        await page.setViewportSize({ width, height: 950 });
        const label = language + " " + width + "px";
        for (const [bucket, values] of [["verified", [75]], ["potential", [55, 45]], ["rejected", [35]]]) {
          const card = page.locator("#recommendationResults .recommendation-card.is-" + bucket);
          const result = await card.evaluate(measure);
          assert.deepEqual(result.sources.sort(), values.map(v => sourceTitle + v).sort(), label + " " + bucket);
          assert.equal(result.controls, 4, label + " " + bucket);
          assert.ok(result.readable && result.usesSpace && !result.overlap && !result.overflow.length,
            label + " " + bucket + " " + JSON.stringify({ ...result, sources: result.sources.length }));
          if (screenshots && bucket === "potential") {
            await card.screenshot({ path: path.join(screenshots, language + "-" + width + ".png") });
          }
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label);
        console.log(label + " verified / potential / rejected cards and four long source labels PASS");
      }
    }
    // Isolate wrapping from the rule engine: render a record ID and a pair of
    // messages whose entire contents are unbroken document identifiers.
    await page.evaluate(id => {
      setRoute("copilot");
      document.getElementById("copilotContext").textContent = id;
      state.copilotMessages = ["user", "assistant"].map(role => ({ role, text: id }));
      renderCopilotMessages();
    }, sourceTitle);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 950 });
      const nodes = page.locator("#copilotContext, #copilotMessages, .copilot-message");
      assert.equal(await nodes.count(), 4);
      assert.ok(await nodes.evaluateAll(elements => elements.every(e => e.clientWidth > 0 &&
        e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth + 1)),
      "Copilot source labels at " + width + "px");
    }
    console.log("Copilot long record and source identifiers wrap at all four widths PASS");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
