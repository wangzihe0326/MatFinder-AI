"use strict";
// Local empty-demo gate only. Never pull or publish an image, bind a host
// port, mount a checkout, inherit API credentials or contact a running site.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

function preflight(image, context) {
  assert.match(image || "", /^sha256:[a-f0-9]{64}$/, "Expected a full local Docker image ID");
  assert.match(context, /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/, "Expected a local Docker context name");
  const root = path.resolve(__dirname, "..");
  function docker(args, input) {
    const result = spawnSync("docker", ["--context", context, ...args], {
      input, encoding: "utf8", cwd: root, windowsHide: true, timeout: 60000,
      maxBuffer: 2 * 1024 * 1024
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || "Docker preflight failed");
    return result.stdout.trim();
  }
  const endpoint = docker(["context", "inspect", context, "--format", "{{.Endpoints.docker.Host}}"]);
  assert.match(endpoint, /^(?:unix:\/\/\/[^/]|npipe:\/+\.\/pipe\/docker)/, "Only local Docker sockets are supported");
  const config = JSON.parse(docker(["image", "inspect", image, "--format", "{{json .Config}}"]));
  assert.equal(config.WorkingDir, "/app");
  assert.deepEqual(config.Cmd, ["node", "server.js"]);
  assert.ok(!config.Env.some(v => /^(?:OPENAI_API_KEY|MATFINDER_ADMIN_TOKEN)=./.test(v)), "Unexpected image credentials");
  const script = `(${isolatedChecks})(${verifyDemoDatabase}, ${verifyDemoContent})
    .catch(error => { console.error(error); process.exitCode = 1; });`;
  // Exercise the image's actual entrypoint and CMD. No published ports.
  const id = docker(["run", "--pull=never", "--rm", "-d", "--init", "--network", "none",
    "--read-only", "--security-opt", "no-new-privileges", "--cap-drop=ALL", image]);
  assert.match(id, /^[a-f0-9]{64}$/);
  let proof;
  try {
    proof = JSON.parse(docker(["exec", "-i", id, "node", "-"], script));
  } finally {
    // Only the container created by this invocation may be stopped.
    if (docker(["ps", "-q", "--no-trunc", "--filter", "id=" + id]) === id) {
      docker(["stop", "--time", "4", id]);
    }
  }
  const { files, ...report } = proof;

  // The build contract separately checks that the allowlist contains exactly
  // the reviewed inputs. Only text assets are compared with line endings normalized.
  const expected = {};
  const rules = fs.readFileSync(path.join(root, ".dockerignore"), "utf8").split(/\r?\n/);
  for (const rule of rules) {
    if (!rule.startsWith("!")) continue;
    const name = rule.slice(1);
    if (name === "matfinder.db" || name.startsWith("scripts/")) continue;
    assert.match(name, /^[a-zA-Z0-9][a-zA-Z0-9_.\/-]*$/);
    assert.ok(!name.split("/").includes(".."));
    const location = path.join(root, name);
    const stat = fs.lstatSync(location);
    if (stat.isDirectory()) continue;
    assert.ok(stat.isFile());
    expected[name] = crypto.createHash("sha256")
      .update(fs.readFileSync(location, "utf8").replace(/\r\n/g, "\n")).digest("hex");
  }
  assert.deepEqual(files, expected, "Local image does not match this checkout");
  assert.ok(report.revalidated, "Candidate validator was not exercised");
  console.log(JSON.stringify({ image, fileCount: Object.keys(files).length + 2,
    releaseMode: "isolated-empty-demo", engineeringReady: false, ...report }, null, 2));
}

// Keep these functions self-contained for both the host fixtures and docker exec.
function verifyDemoDatabase(file, inspectConnection) {
  const assert = require("node:assert/strict");
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec("BEGIN");
    assert.equal(inspectConnection(db, file).classification, "current", "Invalid demo schema");
    // Zero public grades cannot rule out a private source or a rollback receipt.
    // Include internal tables such as sqlite_sequence in the empty runtime check.
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all();
    for (const { name } of tables) {
      const table = '"' + name.replaceAll('"', '""') + '"';
      assert.ok(!db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get(), "Nonempty demo table: " + name);
    }
    assert.equal(db.prepare("PRAGMA freelist_count").get().freelist_count, 0, "Unexpected free pages in demo DB");
    return tables.length;
  } finally { db.close(); }
}

function verifyDemoContent(families, examples, familyAsset, explorerAsset) {
  const assert = require("node:assert/strict");
  const { isDeepStrictEqual } = require("node:util");
  assert.equal(families.length, 7);
  assert.equal(new Set(families.map(f => f.familyId)).size, 7);
  const properties = families.flatMap(f => {
    assert.equal(f.recommendationEligible, false, "Learning family entered engineering selection");
    assert.equal(f.typicalProperties.length, 6);
    assert.equal(new Set(f.typicalProperties.map(p => p.propertyKey)).size, 6);
    assert.ok(f.typicalProperties.every(p => p.familyId === f.familyId), "Incorrect family binding");
    return f.typicalProperties;
  });
  assert.ok(properties.every(p => p.verificationStatus === "unverified" && p.range === null && p.source === null),
    "Unexpected family range in the unreviewed demo");
  assert.ok(isDeepStrictEqual(families, familyAsset), "Family API differs from the bundled learning data");
  assert.equal(examples.length, 1197);
  assert.equal(new Set(examples.map(row => row.id)).size, 1197, "Duplicate explorer IDs");
  assert.ok(examples.every(row => [row.id, row.code, row.zh, row.en, row.cat]
    .every(value => typeof value === "string" && value.trim()) &&
    typeof row.gen === "boolean" && Array.isArray(row.t) && Array.isArray(row.u)), "Malformed explorer item");
  assert.ok(isDeepStrictEqual(examples, explorerAsset), "Explorer response differs from the bundled examples");
  return { families: families.length, unverifiedProperties: properties.length, explorerExamples: examples.length };
}

// This body executes only inside the temporary networkless container.
async function isolatedChecks(verifyDemoDatabase, verifyDemoContent) {
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const crypto = require("node:crypto");
  const { setTimeout: delay } = require("node:timers/promises");
  assert.equal(process.cwd(), "/app");
  const file = "/app/matfinder.db";
  const checksum = f => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
  const before = checksum(file);
  const sidecar = checksum(file + ".catalog-stats.json");
  const emptyTables = verifyDemoDatabase(file, require("./schema-contract").inspectConnection);
  assert.equal(process.env.MATFINDER_DB_PATH, file);
  assert.equal(process.env.NODE_ENV, "production");
  assert.ok(!process.env.OPENAI_API_KEY && !process.env.MATFINDER_ADMIN_TOKEN);
  const inventory = fs.readdirSync(".", { recursive: true }).sort().filter(name => {
    const stat = fs.lstatSync(name);
    assert.ok(stat.isDirectory() || stat.isFile(), "Unexpected non-file in the runtime");
    return stat.isFile();
  });
  const files = Object.create(null);
  for (const name of inventory) {
    if (name === "matfinder.db" || name === "matfinder.db.catalog-stats.json") continue;
    assert.ok(!/(^|\/)\.env(\.|$)|^scripts\/|^\.git\/|^outputs\//i.test(name), "Unexpected runtime input");
    files[name] = crypto.createHash("sha256").update(fs.readFileSync(name, "utf8").replace(/\r\n/g, "\n")).digest("hex");
  }
  const get = (pathname, options = {}) => fetch("http://127.0.0.1:3000" + pathname,
    { signal: AbortSignal.timeout(4000), ...options });
  let available;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await get("/api/live")).ok) { available = true; break; }
    } catch (error) {
      if (error.cause?.code !== "ECONNREFUSED") throw error;
    }
    await delay(100);
  }
  assert.ok(available, "Runtime did not start");
  const health = await get("/api/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ok");
  const ready = await get("/api/ready");
  const readiness = await ready.json();
  assert.equal(ready.status, 503);
  assert.equal(readiness.status, "not_ready");
  assert.equal(readiness.reason, "no_verified_public_grades");
  const stats = await get("/api/catalog-stats");
  assert.equal(stats.status, 200);
  const statsJson = await stats.json();
  assert.equal(statsJson.verifiedCommercialGrades, 0);
  assert.equal(statsJson.materialsAwaitingVerification, 0);
  const listing = await get("/api/materials?limit=2");
  assert.equal(listing.status, 200);
  const catalog = await listing.json();
  assert.equal(catalog.total, 0);
  assert.ok(catalog.facets && catalog.items.length === 0);
  assert.equal(catalog.generation.datasetDigest, before);
  assert.deepEqual(statsJson.generation, catalog.generation);
  const artifact = JSON.parse(fs.readFileSync(file + ".catalog-stats.json", "utf8"));
  assert.equal(artifact.datasetDigest, before);
  assert.equal(artifact.policyDigest, statsJson.generation.policyDigest);
  assert.equal(artifact.publicMaterialTotal, 0);
  assert.equal(statsJson.verifiedPropertyDataPoints, 0);
  const resource = await get("/api/recommendation-candidates");
  assert.equal(resource.headers.get("cache-control"), "no-store");
  assert.equal(resource.status, 200);
  const candidates = await resource.json();
  assert.equal(candidates.total, 0);
  assert.deepEqual(candidates.items, []);
  assert.equal(candidates.complete, true);
  assert.equal(candidates.bounded, false);
  assert.deepEqual(candidates.generation, catalog.generation);
  const tag = resource.headers.get("etag");
  if (tag) {
    const recheck = await get("/api/recommendation-candidates", { headers: { "If-None-Match": tag } });
    assert.equal(recheck.status, 304);
    assert.equal(await recheck.text(), "");
  }
  const families = await get("/api/polymer-families");
  assert.equal(families.status, 200);
  const familyData = await families.json();
  const admin = await get("/api/admin/audit-summary");
  assert.equal(admin.status, 401);
  assert.equal(admin.headers.get("cache-control"), "no-store");
  const pages = ["/", "/index.html", "/materials", "/families?family=PF-PEEK",
    "/compare", "/copilot", "/pilot", "/about", "/audit"];
  for (const route of pages) {
    const response = await get(route);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, route === "/" ? /explorer\/explorer.js/ : /app\.js\?v=/);
    assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    const second = await get(route, { headers: { "If-None-Match": response.headers.get("etag") } });
    assert.equal(second.status, 304);
    assert.equal((await get(route, { method: "HEAD" })).status, 200);
  }
  const missing = await get("/example-missing-page", { headers: { Accept: "text/html" } });
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /href="\/materials"/);
  const materials = await get("/assets/explorer/materials.json");
  assert.equal(materials.headers.get("content-encoding"), "gzip");
  assert.equal(materials.status, 200);
  const learning = verifyDemoContent(familyData, await materials.json(),
    require("./public/polymer-families").families, require("./public/assets/explorer/materials.json"));
  let limited;
  for (let i = 0; i < 12; i++) {
    const res = await get("/api/catalog-stats");
    if (res.status === 429) { limited = res; break; }
    assert.equal(res.status, 200);
  }
  assert.ok(limited && Number(limited.headers.get("retry-after")) > 0);
  assert.equal((await get("/api/health")).status, 200);
  assert.equal(checksum(file), before);
  assert.equal(checksum(file + ".catalog-stats.json"), sidecar);
  console.log(JSON.stringify({ node: process.version, generation: catalog.generation, sidecar, health: health.status, files, revalidated: Boolean(tag),
    readiness, status: ready.status, pages, limited: limited.status, emptyTables, learning, unchanged: true }));
}

module.exports = { verifyDemoDatabase, verifyDemoContent };

if (require.main === module) {
  preflight(process.argv[2], process.argv[3] || (process.platform === "win32" ? "desktop-linux" : "default"));
}
