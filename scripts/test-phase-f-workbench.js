// All pages and APIs are fulfilled in-process. No database, token or network.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright");
const { families } = require("../public/polymer-families");
const pilot = require("../pilot-status").readPilotStatus();

const root = path.resolve(__dirname, "../public");
const origin = "https://workbench.invalid";
const generation = { formatVersion: 1, datasetDigest: "1".repeat(64), policyDigest: "2".repeat(64) };
const items = ["TEST-A", "TEST-B"].map(id => ({
  id, name: id, abbr: "PC", category: "Plastics", tags: [], uses: [],
  record_type: "commercial_grade", catalog_visibility: "public", scope_status: "in_scope",
  record_origin: "imported", data_quality: { level: "medium", recommendation_eligible: true },
  evidence: { identity: { verificationStatus: "partially_verified" }, properties: {} }
}));
function catalogPage(rows, params) {
  const offset = Number(params.get("offset"));
  const limit = Number(params.get("limit") || 48);
  const all = rows.length;
  return {
    generation, items: rows.slice(offset, offset + limit), total: all, facets: {
      categories: { options: [], all }, performance: { options: [], groups: [], all },
      domains: { options: [], all }
    }
  };
}
const routes = ["index.html", "materials", "compare", "pilot", "families", "about", "copilot", "audit"];

async function checkMobile(page) {
  const nav = page.locator(".top-nav");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 820 });
    for (const language of ["zh", "en"]) {
      await page.selectOption("#languageSelect", language);
      const metrics = await nav.evaluate(node => {
        const links = [...node.querySelectorAll("a")];
        const header = node.closest("header");
        const controls = [...links, header.querySelector("#languageSelect"), header.querySelector("#compareCountButton")];
        return {
          height: header.getBoundingClientRect().height,
          rows: new Set(links.map(link => link.offsetTop)).size,
          clipped: controls.filter(control => {
            const r = control.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return r.left < 0 || r.right > innerWidth || !control.contains(top) ||
              control.scrollWidth > control.clientWidth + 1 || r.height > 40;
          }).map(control => control.textContent.trim()),
          overflow: node.scrollWidth - node.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - innerWidth
        };
      });
      const context = JSON.stringify({ width, language, metrics });
      assert.equal(metrics.rows, 2, context);
      assert.deepEqual(metrics.clipped, [], context);
      assert.ok(metrics.overflow <= 1 && metrics.pageOverflow <= 1, context);
      assert.ok(metrics.height <= 120, context);
      console.log("F24", width, language, metrics.height, "px header, 2 rows, 7 reachable links");
    }
  }
  await nav.locator("a").last().focus();
  await page.keyboard.press("Enter");
  assert.equal(new URL(page.url()).pathname, "/about");
  assert.equal(await nav.locator("[aria-current=page]").textContent(), "About");
}

async function checkSliders(page) {
  await page.locator('.top-nav [data-route-link="materials"]').click();
  await page.locator("#filterToggleButton").click();
  for (const language of ["zh", "en"]) {
    await page.selectOption("#languageSelect", language);
    for (const [id, name, unit, step] of [
      ["tempRange", language === "zh" ? "连续使用温度" : "Continuous use temperature", "°C", -190],
      ["strengthRange", language === "zh" ? "最低拉伸强度" : "Minimum tensile strength", "MPa", 5]
    ]) {
      const slider = page.getByRole("slider", { name: name + " (" + unit + ")", exact: true });
      assert.equal(await slider.getAttribute("id"), id);
      await slider.focus();
      await page.keyboard.press("Home");
      assert.equal(await slider.getAttribute("aria-valuetext"), language === "zh" ? "不限" : "Any");
      await page.keyboard.press("ArrowRight");
      assert.ok((await slider.getAttribute("aria-valuetext")).endsWith(step + " " + unit));
      assert.equal(await slider.evaluate(el => getComputedStyle(el).outlineStyle), "solid");
    }
  }
  await page.locator("#resetButton").click();
  await page.waitForFunction(() => document.querySelector("#strengthRange").getAttribute("aria-valuetext") === "Any");
  // Read opaque badge colors directly. For translucent white cards use the gray page background.
  const ratios = await page.evaluate(() => {
    const luminance = values => values.map(channel => Number(channel) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
      .reduce((sum, c, i) => sum + [0.2126, 0.7152, 0.0722][i] * c, 0);
    return [".analysis-status", ".catalog-stat span", ".workflow-step small", ".brand .eyebrow",
      ".home-stat span", ".result-label", ".top-nav a", ".property-facet strong"].map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      const bg = style.backgroundColor.startsWith("rgb(") ? style.backgroundColor.match(/\d+/g) : [245, 245, 247];
      const light = luminance(bg), ink = luminance(style.color.match(/\d+/g).slice(0, 3));
      const ratio = (Math.max(light, ink) + 0.05) / (Math.min(light, ink) + 0.05);
      return { selector, ratio, size: parseFloat(style.fontSize) };
    });
  });
  for (const sample of ratios) assert.ok(sample.ratio >= 4.5 && sample.size >= 12, JSON.stringify(sample));
  console.log("F35 bilingual keyboard range labels, spoken units and status contrast PASS");
}

async function checkPagination(page) {
  const pager = page.locator("#materialsPagination");
  const first = page.locator('.compare-button[data-id="PAGE-1"]');
  const last = page.locator('.compare-button[data-id="PAGE-49"]');
  await first.waitFor();
  for (const lang of ["zh", "en"]) {
    await page.selectOption("#languageSelect", lang);
    const zh = lang === "zh";
    const select = pager.getByRole("combobox", { name: zh ? "材料页码" : "Material page", exact: true });
    const previous = pager.getByRole("button", { name: zh ? "上一页" : "Previous page", exact: true });
    const next = pager.getByRole("button", { name: zh ? "下一页" : "Next page", exact: true });
    assert.equal(await select.count(), 1, await pager.ariaSnapshot());
    assert.equal(await select.inputValue(), zh ? "1" : "2", "Changing language must preserve the current page");
    assert.equal(await previous.isDisabled(), zh);
    assert.equal(await next.isDisabled(), !zh);
    await select.selectOption(zh ? "2" : "1");
    await (zh ? last : first).waitFor();
    assert.equal(await pager.locator("span").innerText(), zh ? "49-49 / 49" : "1-48 / 49");
    assert.equal(await previous.isDisabled(), !zh);
    assert.equal(await next.isDisabled(), zh);
  }
  await page.selectOption("#languageSelect", "zh");
  await pager.getByRole("button", { name: "下一页" }).click();
  await last.waitFor();
  await pager.getByRole("button", { name: "上一页" }).click();
  await first.waitFor();
  console.log("F36 bilingual pagination names, page selection across language changes and 49th grade PASS");
}

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    let adminStatus = 401;
    let details = 0;
    let rows = items;
    page.on("pageerror", e => errors.push(e.message));
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      const name = url.pathname.slice(1);
      const send = json => route.fulfill({ json });
      if (url.origin !== origin || request.method() !== "GET") {
        errors.push("Unexpected request " + url.pathname);
        return route.abort();
      }
      if (routes.includes(name)) return route.fulfill({ path: path.join(root, "index.html") });
      if (name === "favicon.ico") return route.fulfill({ status: 204 });
      if (name === "api/catalog-stats") return send({
        generation, polymerFamilies: families.length, verifiedCommercialGrades: rows.length,
        verifiedPropertyDataPoints: 0, materialsAwaitingVerification: 0
      });
      if (name === "api/polymer-families") return send(families);
      if (name === "api/pilot-status") return send(pilot);
      if (name === "api/admin/audit-summary") return route.fulfill({ status: adminStatus, json: {} });
      if (name === "api/materials") return send(catalogPage(rows, url.searchParams));
      if (name.startsWith("api/materials/")) {
        details++;
        const item = rows.find(grade => name === "api/materials/" + grade.id);
        if (!item) errors.push("Untrusted ID " + name);
        return send({ ...item, generation });
      }
      if (name.startsWith("api/")) { errors.push(name); return route.abort(); }
      return route.fulfill({ path: path.join(root, name) });
    });
    const ready = () => page.waitForFunction(() => !catalogInitializing && !catalogLoadError);
    const selected = () => page.waitForFunction(() => document.querySelector("#selectedCount").textContent === "2");
    await page.goto(origin + "/index.html");
    await ready();
    await checkMobile(page);
    await checkSliders(page);
    await page.locator(".top-nav [data-route-link=home]").click();
    await page.locator("#requirementInput").fill("PRIVATE REQUIREMENT");
    await page.locator(".top-nav [data-route-link=materials]").click();
    for (const item of items) await page.locator('.compare-button[data-id="' + item.id + '"]').click();
    await selected();
    await page.locator(".top-nav [data-route-link=compare]").click();
    await page.waitForURL(origin + "/compare");
    await page.goBack();
    await page.waitForURL(origin + "/materials");
    assert.equal(new URL(page.url()).pathname, "/materials");
    await page.goForward();
    await page.waitForURL(origin + "/compare");
    assert.equal(new URL(page.url()).pathname, "/compare");
    await page.reload();
    await selected();
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    assert.deepEqual(await page.locator("#compareSelection h3").allTextContents(), ["TEST-A", "TEST-B"]);
    assert.equal(details, 4);
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([history.state, location.href, sessionStorage, localStorage])),
      /PRIVATE REQUIREMENT|partially_verified|record_type/);
    generation.policyDigest = "3".repeat(64);
    await page.reload();
    await ready();
    assert.equal(await page.locator("#selectedCount").textContent(), "0");
    assert.equal(details, 4, "A superseded catalog cannot restore prior IDs.");
    await page.evaluate(() => {
      sessionStorage.setItem("matfinder.v1.workbench.grades", JSON.stringify({
        ids: ["../audit", "TEST-A"], generation: catalogPageGeneration
      }));
      localStorage.setItem("matfinder.v1.en", "false");
    });
    await page.reload();
    await ready();
    assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
    assert.equal(details, 4, "Invalid saved IDs must not produce requests.");
    assert.equal(await page.locator("#selectedCount").textContent(), "0");
    console.log("F25 tab-local grade restoration, fresh authorization, generation changes and shared language PASS");

    for (const route of routes) {
      await page.goto(origin + "/" + route);
      await ready();
      if (route === "pilot") await page.locator("#pilotStatusGrid strong").first().waitFor();
      if (route === "families") await page.locator("#familyLearningGrid h2").first().waitFor();
      for (const lang of ["zh", "en"]) {
        await page.selectOption("#languageSelect", lang);
        assert.equal(await page.locator("html").getAttribute("lang"), lang === "en" ? "en" : "zh-CN");
        assert.equal(await page.locator(".top-nav a").first().textContent(), lang === "en" ? "Explore" : "通用选材");
        const text = await page.locator("body").innerText();
        assert.doesNotMatch(text, /\b[a-z]+_[a-z_]+\b/, route);
        if (lang === "zh") assert.doesNotMatch(text, /Open audit|Administrator token|Explore|Validation failed/, route);
        if (lang === "en") assert.doesNotMatch(text, /通用选材|管理员令牌|打开工作台|合成测试样本|进入审计/, route);
        if (route === "copilot") {
          await page.getByRole("textbox", { name: lang === "zh" ? "询问当前材料" : "Ask about the selected material" }).first().waitFor();
        }
      }
    }
    const login = async () => {
      await page.locator("#auditAdminToken").fill("OFFLINE TEST");
      await page.locator("#auditAuthForm button").click();
    };
    await login();
    await page.waitForFunction(() => document.querySelector("#auditAuthStatus").textContent.includes("rejected"));
    await page.selectOption("#languageSelect", "zh");
    assert.match(await page.locator("#auditAuthStatus").textContent(), /令牌无效/);
    adminStatus = 200;
    await login();
    await page.locator(".audit-record-card").first().waitFor();
    for (const lang of ["zh", "en"]) {
      await page.selectOption("#languageSelect", lang);
      const text = await page.locator("#auditRecordsGrid").innerText();
      assert.doesNotMatch(text, /commercial_grade|in_scope/);
      assert.match(text, lang === "zh" ? /商业牌号/ : /Commercial grade/);
    }
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([history.state, location.href, sessionStorage, localStorage])), /OFFLINE TEST/);
    rows = Array.from({ length: 49 }, (_, index) => ({
      ...items[0], id: "PAGE-" + (index + 1), name: "Test grade " + (index + 1)
    }));
    await page.goto(origin + "/materials");
    await ready();
    await checkPagination(page);
    assert.deepEqual(errors, []);
    console.log("F36 8 routes, translated controls, audit rejection and inventory labels PASS");
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
