// Exercise the real HTTP handler and API protection with an in-memory repository
// and provider. No database, local environment file or upstream transport is used.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const { once } = require("node:events");

const root = path.resolve(__dirname, "..");
const source = new vm.Script(fs.readFileSync(path.join(root, "server.js"), "utf8"), { filename: "server.js" });
const high = { level: "high", recommendation_eligible: true, reference_only: false };
const qualities = new Map([
  ["HIGH", high],
  ["MEDIUM", { ...high, level: "medium" }],
  ["LOW", { level: "low", recommendation_eligible: false, reference_only: true }],
  ["HELD", { ...high, level: "quarantined" }],
  ["REFERENCE", { ...high, reference_only: true }],
  ["INELIGIBLE", { ...high, recommendation_eligible: false }],
  ["UNKNOWN", { level: "high" }],
  ["MISSING-QUALITY", undefined]
]);

function runtime(env) {
  const errors = [], envReads = [], lookups = [], providerCalls = [];
  let handler;
  class Repository {
    checkSchema() { return { version: 1 }; }
    checkSearchIndexes() { return { verified: [] }; }
    getPolymerFamilyCount() { return 0; }
    async initializeCatalogStats() {}
    getCatalogGeneration() { return null; }
    getRecommendationCandidates() { throw new Error("internal-only-fixture"); }
    getMaterialById(id) {
      lookups.push(id);
      if (id === "FAIL") throw new Error("internal-only-fixture");
      const base = { id, name: id, record_type: "commercial_grade", record_origin: "imported",
        scope_status: "in_scope", catalog_visibility: "public" };
      if (id === "NO-GRANT") return { ...base, data_quality: high };
      if (id === "STRING-GRANT") return { ...base, data_quality: high, externalAiAllowed: "true" };
      return qualities.has(id) ? { ...base, data_quality: qualities.get(id), externalAiAllowed: true } : null;
    }
  }
  const modules = {
    "node:http": { createServer(fn) { handler = fn; return { listen() {} }; } },
    "node:path": path,
    "node:crypto": require("node:crypto"),
    "node:zlib": require("node:zlib"),
    "node:fs": {
      realpathSync: file => file,
      existsSync(file) { envReads.push(path.basename(file)); return true; },
      readFileSync(file) {
        const port = path.basename(file) === ".env.local" ? "1155" : "2233";
        return "OPENAI_API_KEY=file-fixture\nMATFINDER_ADMIN_TOKEN=file-fixture\nPORT=" + port;
      }
    },
    "./catalog-policy": { loadCanonicalPolicy() {} },
    "./material-repository": { ...require("../material-repository"), MaterialRepository: Repository },
    "./api-protection": require("../api-protection"),
    "./pilot-status": { readPilotStatus: () => ({}) },
    "./public/polymer-families": { families: [] },
    "./openai-responses": {
      resolveAiModel: () => "fixture",
      prepareAnalysis: (_model, item) => Object.assign(async () => {
        providerCalls.push(item.id); return {};
      }, { cacheKey: item.id }),
      prepareComparison: (_model, pair) => Object.assign(async () => {
        providerCalls.push(pair.map(item => item.id).join("+")); return {};
      }, { cacheKey: pair.map(item => item.id).join("+") })
    }
  };
  source.runInNewContext({
    __dirname: root, Buffer, URL, setTimeout, clearTimeout, setImmediate, clearImmediate,
    process: { env, memoryUsage: process.memoryUsage },
    console: { log() {}, error: message => errors.push(message) },
    require(name) {
      assert.ok(Object.hasOwn(modules, name), "Unmocked dependency " + name);
      return modules[name];
    }
  });
  return { handler, errors, envReads, lookups, providerCalls };
}

function checkEnvironment() {
  const excluded = [".env", ".env.local", ".env.production", ".env.production.local", "config/production.env",
    "nested/.env", "nested/.env.staging", "nested/config/service.env.local"];
  const names = [...excluded, ".env.example", "config/production.env.example"];
  const ignored = execFileSync("git", ["check-ignore", "--no-index", "--stdin"], {
    cwd: root, input: names.join("\n") + "\n", encoding: "utf8", windowsHide: true
  });
  assert.deepEqual(ignored.trim().split(/\r?\n/), excluded);
  for (const NODE_ENV of ["test", "production"]) {
    const env = { NODE_ENV, OPENAI_API_KEY: "" };
    assert.deepEqual(runtime(env).envReads, []);
    assert.equal(env.OPENAI_API_KEY, "");
    assert.equal(env.MATFINDER_ADMIN_TOKEN, undefined);
  }
  const dev = { NODE_ENV: "development", OPENAI_API_KEY: "", MATFINDER_ADMIN_TOKEN: "" };
  assert.deepEqual(runtime(dev).envReads, [".env.local", ".env"]);
  assert.equal(dev.PORT, "1155");
  assert.equal(dev.OPENAI_API_KEY, "");
  assert.equal(dev.MATFINDER_ADMIN_TOKEN, "");
}

async function checkRoutes() {
  const { handler, errors, envReads, lookups, providerCalls } = runtime({
    NODE_ENV: "production", MATFINDER_ADMIN_TOKEN: "test-only", OPENAI_API_KEY: "test-only", MATFINDER_TRUST_PROXY: "render"
  });
  assert.deepEqual(envReads, []);
  const server = http.createServer(handler).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const detail = (id, admin = false) => fetch(base + "/api/materials/" + id, {
    headers: admin ? { authorization: "Bearer test-only" } : {}, redirect: "error"
  });
  let client = 0;
  const ai = (route, body) => fetch(base + "/api/material-" + route, {
    method: "POST", redirect: "error",
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2." + ++client },
    body: JSON.stringify({ ...body, language: "zh" })
  });
  try {
    for (const id of ["", "%E0", "%00", "%20", "X".repeat(129), "A/B"]) {
      const response = await detail(id);
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "invalid_material_id");
    }
    assert.equal((await detail("%E0?audit=1")).status, 401, "Admin auth precedes ID validation");
    assert.equal((await detail("%E0?audit=1", true)).status, 400);
    assert.deepEqual(lookups, []);
    const missing = await detail("NO-RECORD");
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).code, "material_not_found");
    for (const admin of [false, true]) {
      const response = await detail("FAIL?private=test-only" + (admin ? "&audit=1" : ""), admin);
      assert.equal(response.status, 500);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const requestId = response.headers.get("x-request-id");
      assert.ok(requestId);
      assert.deepEqual(await response.json(), { error: "Server error", code: "internal_error", requestId });
      assert.deepEqual(JSON.parse(errors.at(-1)), { type: "request_failed", scope: admin ? "admin" : "public", requestId });
    }
    const candidates = await fetch(base + "/api/recommendation-candidates", { redirect: "error" });
    assert.equal(candidates.status, 500);
    assert.deepEqual(await candidates.json(), { error: "Recommendation candidate recall failed" });
    assert.equal(candidates.headers.get("x-request-id"), JSON.parse(errors.at(-1)).requestId);
    assert.equal(errors.length, 3);
    assert.equal(new Set(errors.map(message => JSON.parse(message).requestId)).size, 3);
    assert.doesNotMatch(errors.join(" "), /internal-only-fixture|test-only|private/);
    assert.equal((await detail("LOW")).status, 200, "Reference-only detail remains available");
    assert.equal((await detail("H%49GH")).status, 200);
    for (const id of ["LOW", "HELD", "REFERENCE", "INELIGIBLE", "UNKNOWN", "MISSING-QUALITY"]) {
      assert.equal((await ai("analysis", { materialId: id })).status, 422, id);
      const comparison = await ai("comparison", { materialIds: ["HIGH", id] });
      assert.equal(comparison.status, 422, id);
      assert.deepEqual((await comparison.json()).materialIds, [id]);
    }
    for (const id of ["NO-GRANT", "STRING-GRANT"]) {
      assert.equal((await ai("analysis", { materialId: id })).status, 403, id);
      const denied = await ai("comparison", { materialIds: ["HIGH", id] });
      assert.equal(denied.status, 403, id);
      assert.deepEqual((await denied.json()).materialIds, [id]);
    }
    const both = await ai("comparison", { materialIds: ["NO-GRANT", "LOW"] });
    assert.equal(both.status, 422);
    assert.deepEqual((await both.json()).materialIds, ["NO-GRANT", "LOW"]);
    assert.deepEqual(providerCalls, []);
    assert.equal((await ai("analysis", { materialId: "HIGH" })).status, 200);
    assert.equal((await ai("comparison", { materialIds: ["HIGH", "MEDIUM"] })).status, 200);
    assert.deepEqual(providerCalls, ["HIGH", "HIGH+MEDIUM"]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

checkEnvironment();
checkRoutes().then(() => console.log("Phase A environment, safe HTTP errors and AI eligibility PASS (local fixtures only)"))
  .catch(error => { console.error(error); process.exitCode = 1; });
