// F17: exercise real detail, question and language controls with intercepted fixtures only.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");

const origin = "https://matfinder.invalid";
const root = path.resolve(__dirname, "../public");
const generation = { formatVersion: 1, datasetDigest: "a".repeat(64), policyDigest: "b".repeat(64) };
const catalog = { generation, items: [], total: 0, facets: {
  categories: { all: 0, options: [] }, domains: { all: 0, options: [] },
  performance: { all: 0, options: [], groups: [] }
} };
const stats = { generation, polymerFamilies: 0, verifiedCommercialGrades: 0,
  verifiedPropertyDataPoints: 0, materialsAwaitingVerification: 0 };

function grade(id, temp, hdt, load, tg, tm, use) {
  const claim = (value, testStandard, testCondition) => ({
    value, unit: "degC", testStandard, testCondition, valueType: "typical",
    confidenceLevel: "high", verificationStatus: "verified", conflictStatus: "none", evidenceVersion: 3,
    source: { sourceTitle: id + " TDS", sourceType: "manufacturer", sourceUrl: "https://example.invalid/" + id }
  });
  return {
    id, name: "Test PA66", abbr: "PA66", category: "Plastics", record_type: "commercial_grade",
    entityType: "commercial_grade", tags: [], uses: [use], notes: "", summary: "Synthetic only",
    // Deliberately disagree with evidence, so any legacy fallback fails the test.
    maxTemp: 999, continuous_use_temperature: 999, tg: 999, tm: 999,
    data_quality: { level: "high", recommendation_eligible: true, reference_only: false, issues: [] },
    evidence: { properties: {
      continuous_use_temperature: [claim(temp, "UL 746B", "dry")],
      hdt: [claim(hdt, "ISO 75", load + " MPa")],
      glass_transition_temperature: tg == null ? [] : [claim(tg, "ISO 11357-2", "10 K/min")],
      melting_temperature: [claim(tm, "ISO 11357-3", "10 K/min")]
    }, certifications: [] }
  };
}

async function main() {
  const a = grade("GRADE-A", 107, 125, 1.8, 56, 252, "Harnesses");
  const b = grade("GRADE-B", 89, 95, 0.45, null, 240, "Connectors");
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const ctx = await browser.newContext({ serviceWorkers: "block" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const routes = { "/api/catalog-stats": stats, "/api/materials": catalog,
      "/api/materials/GRADE-A": a, "/api/materials/GRADE-B": b };
    await ctx.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const key = url.pathname;
      if (url.origin === origin && request.method() === "GET") {
        if (Object.hasOwn(routes, key)) return route.fulfill({ json: routes[key] });
        if (key === "/favicon.ico") return route.fulfill({ status: 204 });
        if (key === "/copilot") return route.fulfill({ path: path.join(root, "index.html") });
        if (/^\/(?:[\w-]+\.(?:js|css)|assets\/polymer-network\.svg)$/.test(key)) {
          return route.fulfill({ path: path.join(root, key) });
        }
      }
      errors.push("Unexpected request: " + key);
      return route.abort();
    });
    await page.goto(origin + "/copilot");
    await page.waitForFunction(() => !catalogInitializing);
    const conversation = page.locator("#copilotMessages");
    const ask = async question => {
      await page.fill("#copilotInput", question);
      await page.press("#copilotInput", "Enter");
      const reply = await conversation.locator(".is-assistant").last().innerText();
      assert.doesNotMatch(reply, /999|GF-ABS|1000°C|undefined/);
      return reply;
    };
    const select = async id => {
      await page.evaluate(id => showDetail(id), id);
      assert.equal(await page.locator("[data-ask-copilot]").count(), 1, await page.innerText("#detailContent"));
      await page.locator("[data-ask-copilot]").click();
      assert.ok((await page.innerText("#copilotContext")).includes(id));
      assert.equal(await conversation.locator(".copilot-message").count(), 0);
    };

    assert.match(await page.innerText("#copilotLabel"), /规则问答/);
    assert.match(await ask("温度？"), /打开/);
    await select(a.id);
    assert.match(await ask("连续使用温度？"), /GRADE-A[\s\S]*107 degC.*UL 746B.*dry.*v3.*GRADE-A TDS/);
    assert.match(await ask("HDT 的载荷？"), /125 degC.*ISO 75.*1\.8 MPa/);
    assert.match(await ask("Tg 是多少？"), /56 degC.*ISO 11357-2/);
    assert.match(await ask("熔点？"), /252 degC.*ISO 11357-3/);
    assert.match(await ask("用途？"), /Harnesses/);
    assert.match(await ask("HDT 0.45 MPa？"), /证据不足/);
    assert.match(await ask("HDT B？"), /证据不足/);
    for (const invalid of ["HDT A 0.45 MPa？", "HDT A/B？", "HDT D？"]) {
      assert.match(await ask(invalid), /请.*载荷/);
    }
    // Equivalent pressures must take the same path even when no claim matches.
    const at045 = ["450 kPa", "450 千帕", "0.45 兆帕", "0.45 兆帕斯卡", "0.00045 GPa",
      "0.00045 吉帕", "450000 Pa", "4.5 bar", "0.45 N/mm²", "０．４５ ＭＰａ", "0,45 MPa"];
    for (const load of at045) {
      const answer = await ask("HDT " + load + "？");
      assert.match(answer, /0\.45 MPa.*证据不足/, load);
      assert.doesNotMatch(answer, /125 degC|已验证/);
    }
    for (const question of ["HDT 450?", "HDT 0.45 kg?", "HDT 0.45 MPa / 1800 kPa?",
      "热变形温度不低于 1.8 MPa？", "HDT 0.45~1.8 MPa?", "HDT 1..8 MPa?", "HDT ≥1.8 MPa?",
      "HDT -1.8 MPa?", "HDT at 1,800 kPa?", "HDT 1.8 MPa or 0.45?"]) {
      const answer = await ask(question);
      assert.match(answer, /请.*载荷/, question);
      assert.doesNotMatch(answer, /125 degC|已验证/);
    }
    assert.match(await ask("HDT1.8MPa？"), /125 degC.*1\.8 MPa/);
    assert.doesNotMatch(await conversation.innerText(), /已隔离|已阻断|GRADE-B/);
    assert.match(await ask("本周售价？"), /现有规则无法判断/);
    assert.match(await ask("为什么推荐？"), /没有该牌号的推荐结论/);
    await page.evaluate(() => {
      const claims = state.activeMaterial.evidence.properties.hdt;
      claims.push({ ...claims[0], value: 140, testCondition: "0.45 MPa" });
    });
    const specified = await ask("HDT 0.45 MPa？");
    const aOnly = await ask("HDT A？");
    assert.match(await ask("热变型温度 A 法？"), /125 degC.*1\.8 MPa/);
    assert.match(await ask("Temperature of deflection under load B?"), /140 degC.*0\.45 MPa/);
    const bOnly = await ask("热变形温度 B 法？");
    assert.match(aOnly, /125 degC.*1\.8 MPa/);
    assert.doesNotMatch(aOnly, /140 degC/);
    assert.match(bOnly, /140 degC.*0\.45 MPa/);
    assert.doesNotMatch(bOnly, /125 degC/);
    assert.match(specified, /140 degC.*0\.45 MPa/);
    assert.doesNotMatch(specified, /125 degC/);
    for (const load of at045) {
      const answer = await ask("热变形温度，载荷 " + load);
      assert.match(answer, /140 degC.*0\.45 MPa/, load);
      assert.doesNotMatch(answer, /125 degC/);
    }
    assert.match(await ask("HDT 450 kPa (0.45 MPa)?"), /140 degC.*0\.45 MPa/);
    assert.match(await ask("HDT 1.8 兆帕？"), /125 degC.*1\.8 MPa/);
    assert.match(await ask("HDT 的载荷？"), /125 degC.*1\.8 MPa[\s\S]*140 degC.*0\.45 MPa/);
    console.log("F17 GRADE-A: 107 degC, HDT 125 at 1.8 MPa, Tg 56, Tm 252, Harnesses PASS");

    await select(b.id);
    await page.selectOption("#languageSelect", "en");
    assert.match(await page.innerText("#copilotLabel"), /Rule-based/i);
    assert.match(await ask("Temperature?"), /GRADE-B[\s\S]*89 degC.*GRADE-B TDS/);
    assert.match(await ask("HDT at 0.45 MPa?"), /95 degC.*0\.45 MPa/);
    assert.match(await ask("HDT at 450 kPa?"), /95 degC.*0\.45 MPa/);
    assert.match(await ask("Heat deflection at 0.0018 GPa?"), /1\.8 MPa.*Insufficient evidence/);
    for (const question of ["HDT at 0.45 or 1.8 MPa?", "HDT at 0.45 MPa and 1.8 MPa?",
      "HDT at about 450 kPa?", "HDT not at 450 kPa?", "HDT at 4.5 barsm?", "HDT at 0.45 MPa/s?"]) {
      const answer = await ask(question);
      assert.match(answer, /Specify.*load/, question);
      assert.doesNotMatch(answer, /95 degC|Verified/);
    }
    assert.match(await ask("Tg?"), /Insufficient evidence/);
    assert.match(await ask("Melting point?"), /240 degC/);
    assert.match(await ask("Applications?"), /Connectors/);
    assert.doesNotMatch(await conversation.innerText(), /GRADE-A|Harnesses|blocked/);
    await page.selectOption("#languageSelect", "zh");
    assert.equal(await conversation.locator(".copilot-message").count(), 0);
    await page.locator('[data-copilot-prompt-en="Continuous use temperature?"]').click();
    assert.match(await conversation.innerText(), /GRADE-B[\s\S]*89 degC/);
    await page.selectOption("#languageSelect", "en");
    console.log("F17 GRADE-B: 89 degC, HDT 95 at 0.45 MPa, missing Tg, Tm 240, Connectors PASS");

    const setCondition = testCondition => page.evaluate(value => {
      state.activeMaterial.evidence.properties.hdt[0].testCondition = value;
    }, testCondition);
    for (const reading of ["450 kPa", "0.00045 GPa", "450 千帕", "0.45 兆帕", "4.5 bar"]) {
      await setCondition(reading);
      const answer = await ask("HDT at 0.45 MPa?");
      assert.match(answer, /Verified.*95 degC/);
      assert.ok(answer.includes(reading), "Preserve the evidence unit");
    }
    for (const reading of ["0.45 MPa, 1.8 MPa", "> 450 kPa", "0.45–1.8 MPa",
      "not 450 kPa", "450", "dry", "0.45 MPa/s"]) {
      await setCondition(reading);
      const answer = await ask("HDT at 450 kPa?");
      assert.match(answer, /Insufficient evidence/, reading);
      assert.doesNotMatch(answer, /95 degC|Verified/);
      assert.doesNotMatch(await ask("HDT?"), /95 degC|Verified/);
    }
    await setCondition("450 kPa");
    await page.evaluate(() => { state.activeMaterial.evidence.properties.hdt[0].conflictStatus = "conflicting"; });
    assert.match(await ask("HDT at 0.45 MPa?"), /Conflicting evidence/);
    console.log("F17 equivalent loads, ambiguous pressures, missing conditions and conflict handling PASS");

    await page.evaluate(() => {
      const props = state.activeMaterial.evidence.properties;
      props.melting_temperature[0].conflictStatus = "conflicting";
      props.hdt[0].conflictStatus = "none";
      props.hdt[0].testCondition = "dry";
      props.continuous_use_temperature[0].source = {};
    });
    assert.match(await ask("Tm?"), /Conflicting evidence/);
    assert.match(await ask("What is the HDT load?"), /Load unconfirmed/);
    assert.match(await ask("Continuous use temperature?"), /Reference only.*Source incomplete/);
    await page.evaluate(() => {
      state.recommendationResult = { rejectedMaterialIds: [state.activeMaterial.id] };
      updateCopilotContext();
    });
    assert.equal(await conversation.locator(".copilot-message").count(), 0);
    assert.match(await ask("Recommend alternatives"), /Rejected for this request/);
    await page.evaluate(() => {
      state.recommendationResult = null;
      state.activeMaterial.data_quality = { level: "quarantined", recommendation_eligible: false };
    });
    const blocked = await ask("Temperature?");
    assert.match(blocked, /Quarantined/);
    assert.doesNotMatch(blocked, /89 degC/);
    assert.deepEqual(errors, []);
    console.log("F17 incomplete sources, missing load, conflicts, rejected and quarantined records, no external calls PASS");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
