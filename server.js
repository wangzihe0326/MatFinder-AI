const http = require("node:http");
const { randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
require("./catalog-policy").loadCanonicalPolicy();
const {
  AdminCapacityContext,
  AdminCapacityError,
  AdminRequestCancelledError,
  jsonEncodedByteLength,
  DEFAULT_PAGE_SIZE,
  DOMAIN_IDS,
  MAX_PAGE_SIZE,
  MaterialRepository,
  PERFORMANCE_ALIASES,
  PERFORMANCE_IDS
} = require("./material-repository");
const { readPilotStatus } = require("./pilot-status");
const { resolveAiModel, prepareAnalysis, prepareComparison } = require("./openai-responses");
const {
  ApiError,
  AiCoordinator,
  createApiProtection,
  readJsonBody,
  validateAiBody
} = require("./api-protection");

const rootDir = __dirname;
const publicDir = path.join(rootDir, "public");
const realPublicDir = fs.realpathSync(publicDir);
// Deployed and test processes receive settings only from their environment.
// In development an explicit setting (even an empty one) wins over local defaults.
if (!process.env.NODE_ENV || process.env.NODE_ENV === "development") {
  loadEnvFile(path.join(rootDir, ".env.local"));
  loadEnvFile(path.join(rootDir, ".env"));
}

const nodeEnv = process.env.NODE_ENV || "development";
const port = Number(process.env.PORT || 3000);
const model = resolveAiModel(process.env.OPENAI_MODEL);
const databasePath = path.resolve(rootDir, process.env.MATFINDER_DB_PATH || "matfinder.db");
const allowedOrigins = parseList(process.env.MATFINDER_ALLOWED_ORIGINS);

const startupMemorySamples = [];
logMemory("before_sqlite_connection");
let repository;
try { repository = new MaterialRepository(databasePath); }
catch (error) {
  console.error(error.message);
  process.exit(1);
}
logMemory("after_sqlite_connection");
const schemaInfo = repository.checkSchema();
logMemory("after_schema_version_check", {
  migrationExecuted: false,
  schemaVersion: schemaInfo.version
});
const apiProtection = createApiProtection({
  adminToken: process.env.MATFINDER_ADMIN_TOKEN,
  trustProxy: process.env.MATFINDER_TRUST_PROXY
});
const aiCoordinator = new AiCoordinator({ protection: apiProtection });

const { families: polymerFamilies } = require("./public/polymer-families");
const polymerFamilyCount = repository.getPolymerFamilyCount();
logMemory("after_polymer_family_initialization", { polymerFamilyCount });
const searchIndexInfo = repository.checkSearchIndexes();
logMemory("after_search_index_check", {
  indexBuildExecuted: false,
  verifiedIndexCount: searchIndexInfo.verified.length
});
const pilotStatus = readPilotStatus();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8"
};

const appRoutes = new Set([
  "/materials",
  "/families",
  "/pilot",
  "/audit",
  "/compare",
  "/copilot",
  "/about"
]);

const publicFiles = new Set([
  "/index.html",
  "/styles.css",
  "/config.js",
  "/catalog-search.js",
  "/polymer-families.js",
  "/catalog-layer.js",
  "/recommendation-engine.js",
  "/app.js"
]);

const publicCatalogParameters = [
  "q", "category", "performance", "domain", "minTempC", "minTensileMpa",
  "recyclable", "sort", "limit", "offset"
];
const catalogSorts = new Set(["match", "temperature", "strength", "density", "name"]);
const catalogPerformanceIds = new Set(PERFORMANCE_IDS);
const catalogDomainIds = new Set(DOMAIN_IDS);

class CatalogQueryError extends Error {
  constructor(parameter) {
    super("Invalid catalog query parameter");
    this.parameter = parameter;
  }
}

function parsePublicCatalogQuery(searchParams) {
  for (const parameter of publicCatalogParameters) {
    if (searchParams.getAll(parameter).length > 1) throw new CatalogQueryError(parameter);
  }
  const has = (parameter) => searchParams.has(parameter);
  const read = (parameter) => searchParams.get(parameter);
  const hasControl = (value) => /[\u0000-\u001f\u007f-\u009f]/u.test(value);

  let query = "";
  if (has("q")) {
    const raw = read("q");
    if (hasControl(raw)) throw new CatalogQueryError("q");
    query = raw.trim().toLowerCase().replace(/\s+/gu, " ");
    if ([...query].length > 256 || (query && query.split(" ").length > 16)) {
      throw new CatalogQueryError("q");
    }
  }

  let category;
  if (has("category")) {
    const raw = read("category");
    if (hasControl(raw) || !raw.trim() || [...raw].length > 256) {
      throw new CatalogQueryError("category");
    }
    category = raw;
    if (category === "all") category = undefined;
  }

  let performance;
  if (has("performance")) {
    const raw = read("performance");
    performance = PERFORMANCE_ALIASES[raw] || raw;
    if (performance === "all") performance = undefined;
    else if (!catalogPerformanceIds.has(performance)) throw new CatalogQueryError("performance");
  }

  let domain;
  if (has("domain")) {
    domain = read("domain");
    if (domain === "all") domain = undefined;
    else if (!catalogDomainIds.has(domain)) throw new CatalogQueryError("domain");
  }

  const plainDecimal = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/u;
  const threshold = (parameter, minimum, maximum) => {
    if (!has(parameter)) return undefined;
    const raw = read(parameter);
    if (!plainDecimal.test(raw)) throw new CatalogQueryError(parameter);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < minimum || value > maximum) {
      throw new CatalogQueryError(parameter);
    }
    return value;
  };

  let recyclable = false;
  if (has("recyclable")) {
    const raw = read("recyclable");
    if (raw !== "true" && raw !== "false") throw new CatalogQueryError("recyclable");
    recyclable = raw === "true";
  }

  const sort = has("sort") ? read("sort") : "match";
  if (!catalogSorts.has(sort)) throw new CatalogQueryError("sort");
  const integer = (parameter, defaultValue, minimum, maximum) => {
    if (!has(parameter)) return defaultValue;
    const raw = read(parameter);
    if (!/^\d+$/u.test(raw)) throw new CatalogQueryError(parameter);
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
      throw new CatalogQueryError(parameter);
    }
    return value;
  };

  return {
    query,
    category,
    performance,
    domain,
    minTempC: threshold("minTempC", -200, 260),
    minTensileMpa: threshold("minTensileMpa", 0, 180),
    recyclable,
    sort,
    limit: integer("limit", DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE),
    offset: integer("offset", 0, 0, Number.MAX_SAFE_INTEGER - MAX_PAGE_SIZE)
  };
}

function parseMaterialId(encoded) {
  if (!encoded || encoded.includes("/")) return null;
  let id;
  try {
    id = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (id.length > 128 || id.trim() !== id || /[\u0000-\u001f\u007f-\u009f]/u.test(id)) return null;
  return id;
}

function recordServerFailure(response, scope) {
  const requestId = randomUUID();
  response.setHeader("X-Request-Id", requestId);
  response.setHeader("Cache-Control", "no-store");
  response.removeHeader("X-Total-Count");
  // Log only server-generated fields. Exception text, URLs and request data may be sensitive.
  console.error(JSON.stringify({ type: "request_failed", scope, requestId }));
  return requestId;
}

let activeAdminTicket = null;

const server = http.createServer(async (request, response) => {
  let adminTicket;
  let isAdminRoute = false;
  try {
    const requestUrl = new URL(request.url, `http://localhost:${port}`);
    const requestPath = requestUrl.pathname;
    response.acceptsGzip = /\bgzip\b/i.test(String(request.headers["accept-encoding"] || ""));
    attachCorsHeaders(request, response, requestPath);

    if (request.method === "OPTIONS" && requestPath.startsWith("/api/")) {
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.method === "GET" && requestPath === "/api/live") {
      response.setHeader("Cache-Control", "no-store");
      sendJson(response, 200, { status: "alive" });
      return;
    }

    if (request.method === "GET" &&
        (requestPath === "/api/health" || requestPath === "/api/ready")) {
      response.setHeader("Cache-Control", "no-store");
      try {
        repository.checkTechnicalHealth();
        if (requestPath === "/api/health") {
          sendJson(response, 200, { status: "ok" });
        } else if (!repository.getCatalogGeneration()) {
          sendJson(response, 503, { status: "not_ready", reason: "catalog_stats_unavailable" });
        } else {
          const ready = repository.hasReadyPublicCommercialGrade();
          if (!repository.getCatalogGeneration()) {
            sendJson(response, 503, { status: "not_ready", reason: "catalog_stats_unavailable" });
          } else if (ready) sendJson(response, 200, { status: "ready" });
          else sendJson(response, 503, {
            status: "not_ready",
            reason: "no_verified_public_grades"
          });
        }
      } catch {
        sendJson(response, 503, requestPath === "/api/health"
          ? { status: "unhealthy", reason: "database_unavailable" }
          : { status: "not_ready", reason: "database_unavailable" });
      }
      return;
    }

    const auditMode = requestUrl.searchParams.get("audit") === "1";
    const auditRoute = request.method === "GET" && (
      requestPath === "/api/admin/audit-summary" ||
      (auditMode && (requestPath === "/api/materials" || requestPath.startsWith("/api/materials/")))
    );
    isAdminRoute = auditRoute;
    const identity = apiProtection.identity(request);
    if (auditRoute) {
      response.setHeader("Cache-Control", "no-store");
      const access = apiProtection.admin(identity, request.headers.authorization);
      if (access.status === 401) {
        response.setHeader("WWW-Authenticate", "Bearer");
        response.setHeader("Cache-Control", "no-store");
        sendJson(response, 401, { error: "Administrator authentication required" });
        return;
      }
      if (access.status === 429) {
        sendRateLimit(response, access.retryAfterSeconds);
        return;
      }
      adminTicket = acquireAdminTicket(request, response);
    } else if (request.method === "GET" && requestPath.startsWith("/api/")) {
      const retryAfterSeconds = apiProtection.publicGet(identity, publicApiWeight(requestPath));
      if (retryAfterSeconds) {
        sendRateLimit(response, retryAfterSeconds);
        return;
      }
    }

    if (request.method === "GET" && requestPath === "/api/materials") {
      response.setHeader("Cache-Control", "no-store");
      const result = repository.listMaterials(auditMode ? {
        audit: true,
        adminCapacity: adminTicket.context,
        query: String(requestUrl.searchParams.get("q") || "").trim(),
        limit: requestUrl.searchParams.get("limit"),
        offset: requestUrl.searchParams.get("offset")
      } : parsePublicCatalogQuery(requestUrl.searchParams));
      response.setHeader("X-Total-Count", String(result.total));
      if (auditMode) {
        const context = adminTicket.context;
        context.checkpoint();
        const payload = { ...result, items: result.items.map((material) => {
          context.checkpoint();
          return toAuditMaterial(material, true);
        }) };
        context.checkpoint();
        sendAdminJson(response, 200, payload, adminTicket);
      } else sendJson(response, 200, {
        ...result, items: result.items.map((material) => toCompactMaterial(material))
      });
      return;
    }

    if (request.method === "GET" && requestPath === "/api/polymer-families") {
      sendJson(response, 200, polymerFamilies);
      return;
    }

    if (request.method === "GET" && requestPath === "/api/catalog-stats") {
      response.setHeader("Cache-Control", "no-store");
      const stats = repository.getCatalogStats();
      sendJson(response, stats ? 200 : 503, stats || { status: "unavailable", reason: "catalog_stats_unavailable" });
      return;
    }

    if (request.method === "GET" && requestPath === "/api/pilot-status") {
      sendJson(response, 200, pilotStatus);
      return;
    }

    if (request.method === "GET" && requestPath === "/api/admin/audit-summary") {
      adminTicket.context.checkpoint();
      const stats = repository.getAuditStats({ adminCapacity: adminTicket.context });
      adminTicket.context.checkpoint();
      sendAdminJson(response, 200, stats, adminTicket);
      return;
    }

    if (request.method === "GET" && requestPath === "/api/recommendation-candidates") {
      response.setHeader("Cache-Control", "no-store");
      if (requestUrl.searchParams.size > 0) {
        sendJson(response, 400, { error: "Invalid recommendation candidate query" });
        return;
      }
      try {
        const generation = repository.getCatalogGeneration();
        const candidates = repository.getRecommendationCandidates();
        sendJson(response, 200, {
          generation: generation && repository.getCatalogGeneration() ? generation : null,
          items: candidates,
          total: candidates.length,
          eligibleTotal: candidates.filter((item) => item.data_quality.recommendation_eligible).length,
          referenceTotal: candidates.filter((item) => item.data_quality.reference_only).length,
          complete: true,
          bounded: false
        });
      } catch {
        recordServerFailure(response, "candidate_recall");
        sendJson(response, 500, { error: "Recommendation candidate recall failed" });
      }
      return;
    }

    if (request.method === "GET" && requestPath.startsWith("/api/materials/")) {
      const materialId = parseMaterialId(requestPath.slice("/api/materials/".length));
      if (!materialId) {
        response.setHeader("Cache-Control", "no-store");
        sendJson(response, 400, { error: "Invalid materialId", code: "invalid_material_id" }, adminTicket);
        return;
      }
      const material = repository.getMaterialById(materialId, {
        audit: auditMode,
        ...(auditMode ? { adminCapacity: adminTicket.context } : {})
      });
      if (!material) {
        sendJson(response, 404, { error: "Material not found", code: "material_not_found" }, adminTicket);
        return;
      }
      if (auditMode) {
        adminTicket.context.checkpoint();
        const payload = toAuditMaterial(material);
        adminTicket.context.checkpoint();
        sendAdminJson(response, 200, payload, adminTicket);
      } else sendJson(response, 200, { ...material, generation: repository.getCatalogGeneration() });
      return;
    }

    if (request.method === "POST" && requestPath === "/api/material-analysis") {
      await handleMaterialAnalysis(request, response, identity);
      return;
    }

    if (request.method === "POST" && requestPath === "/api/material-comparison") {
      await handleMaterialComparison(request, response, identity);
      return;
    }

    if (request.method !== "GET") {
      sendJson(response, 405, { error: "Method not allowed" });
      return;
    }

    serveStatic(request, response);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      adminTicket?.release();
      return;
    }
    if (response.destroyed || response.writableEnded) {
      adminTicket?.release();
      return;
    }
    if (isAdminRoute && error instanceof AdminRequestCancelledError) {
      response.destroy();
      return;
    }
    if (isAdminRoute && error instanceof AdminCapacityError) {
      response.removeHeader("X-Total-Count");
      response.setHeader("Cache-Control", "no-store");
      sendAdminFailure(response, 503, {
        error: "Admin request exceeds capacity", code: "admin_capacity_exceeded"
      }, adminTicket);
      return;
    }
    if (error instanceof CatalogQueryError) {
      response.setHeader("Cache-Control", "no-store");
      sendJson(response, 400, {
        error: "Invalid catalog query parameter", parameter: error.parameter
      });
      return;
    }
    if (error instanceof ApiError && error.status !== 500) {
      if (error.status === 499) return;
      if (error.status === 429) {
        sendRateLimit(response, error.retryAfterSeconds || 5);
        return;
      }
      if (error.status === 413) response.setHeader("Connection", "close");
      response.setHeader("Cache-Control", "no-store");
      sendJson(response, error.status, { error: error.message });
      return;
    }
    const requestId = recordServerFailure(response, isAdminRoute ? "admin" : "public");
    const failure = { error: "Server error", code: "internal_error", requestId };
    if (isAdminRoute) sendAdminFailure(response, 500, failure, adminTicket);
    else sendJson(response, 500, failure);
  }
});

// Admin-only admission. Queue zero means no application waiter; it cannot
// prevent sockets/proxies from queuing before this synchronous callback runs.
function acquireAdminTicket(request, response) {
  if (activeAdminTicket) throw new AdminCapacityError("activeAdminRequest");
  const context = new AdminCapacityContext({
    isCancelled: () => request.aborted || response.destroyed
  });
  const ticket = { context, accountedBytes: 0, released: false, outputCleanup: null };
  const release = () => {
    if (ticket.released) return;
    ticket.released = true;
    ticket.accountedBytes = 0;
    ticket.outputCleanup?.();
    ticket.outputCleanup = null;
    if (activeAdminTicket === ticket) activeAdminTicket = null;
    response.removeListener("finish", release);
    response.removeListener("close", release);
    response.removeListener("error", fail);
    request.removeListener("aborted", cancel);
  };
  const fail = () => { response.destroy(); release(); };
  ticket.release = release;
  const cancel = () => {
    // An aborted request cannot interrupt an executing synchronous SQL step.
    // destroy schedules response close; no next request may enter before cleanup.
    response.destroy();
  };
  activeAdminTicket = ticket;
  response.once("finish", release);
  response.once("close", release);
  response.once("error", fail);
  request.once("aborted", cancel);
  try { context.checkpoint(); } catch (error) { release(); throw error; }
  return ticket;
}

function sendAdminJson(response, status, payload, ticket) {
  const context = ticket.context;
  context.checkpoint();
  // Count before allocating the complete JSON string or response Buffer. This
  // is encoded payload accounting, not an assertion about V8/native heap size.
  const responseBytes = jsonEncodedByteLength(payload);
  context.setResponseBytes(responseBytes);
  const pageBytes = context.metrics.pageObjectBytes || 0;
  // Conservative payload reservation: canonical UTF-16 proxy (2x), DTO proxy
  // (2x), JSON UTF-16 (2x), and selected body/compression workspace (2x).
  // Object headers, SQLite/native allocation and kernel socket memory are not
  // proved by this accounting; process acceptance is measured independently.
  const accountedBytes = pageBytes * 2 + responseBytes * 6;
  context.check("inflightAccountedBytes", accountedBytes);
  ticket.accountedBytes = accountedBytes;
  context.metrics.inflightAccountedBytes = accountedBytes;
  context.checkpoint();
  const json = JSON.stringify(payload);
  if (Buffer.byteLength(json) !== responseBytes) throw new Error("Admin JSON byte count mismatch");
  context.checkpoint();
  const useGzip = response.acceptsGzip && responseBytes > 1024;
  const body = useGzip ? zlib.gzipSync(json, { level: zlib.constants.Z_BEST_SPEED }) : Buffer.from(json);
  // gzip cannot reduce the admitted uncompressed response size. Recheck actual
  // body bytes against its conservative reservation before success headers.
  context.check("inflightAccountedBytes", pageBytes * 2 + responseBytes * 4 + body.length * 2);
  context.checkpoint();
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const vary = String(response.getHeader("Vary") || "");
  response.setHeader("Vary", vary ? `${vary}, Accept-Encoding` : "Accept-Encoding");
  if (useGzip) response.setHeader("Content-Encoding", "gzip");
  response.setHeader("Content-Length", String(body.length));
  response.writeHead(status);
  writeAdminBody(response, body, ticket);
  // finish/close owns the ticket and its reservation, including blocked writers.
}

// Separate provisional Admin write-idle contract: 4s without a successful
// transport write callback. It starts only after headers/body preparation.
// A callback observes Node handing bytes to its transport, NOT remote receipt.
// This timer cannot preempt synchronous JS/SQL or eliminate kernel/proxy queues.
function writeAdminBody(response, body, ticket) {
  const idleMs = 4000;
  const chunkBytes = 64 * 1024;
  let retainedBody = body;
  let offset = 0;
  let timer;
  let next;
  const cleanup = () => {
    clearTimeout(timer);
    clearImmediate(next);
    retainedBody = null;
  };
  ticket.outputCleanup = cleanup;
  const resetIdle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      response.destroy();
      ticket.release();
    }, idleMs);
    timer.unref();
  };
  const writeNext = () => {
    if (ticket.released || response.destroyed || !retainedBody) return;
    try {
      if (offset === retainedBody.length) {
        response.end();
        return;
      }
      const chunk = retainedBody.subarray(offset, Math.min(offset + chunkBytes, retainedBody.length));
      offset += chunk.length;
      response.write(chunk, error => {
        if (error) { response.destroy(); ticket.release(); return; }
        if (ticket.released || response.destroyed) return;
        resetIdle(); // never reset merely because write() accepted an enqueue
        if (offset === retainedBody.length) writeNext();
        else next = setImmediate(writeNext);
      });
    } catch {
      response.destroy();
      ticket.release();
    }
  };
  resetIdle();
  writeNext();
}

function sendAdminFailure(response, status, payload, ticket) {
  // Error serialization/transport can itself fail. An Admin failure must never
  // strand its ticket or try to replace a response after headers were sent.
  try { sendJson(response, status, payload, ticket); }
  catch { response.destroy(); ticket?.release(); }
}

function publicApiWeight(requestPath) {
  if (requestPath === "/api/catalog-stats" || requestPath === "/api/recommendation-candidates") return 5;
  if (requestPath === "/api/materials" || requestPath.startsWith("/api/materials/")) return 2;
  return 1;
}

function sendRateLimit(response, retryAfterSeconds) {
  const seconds = Math.max(1, Math.ceil(retryAfterSeconds));
  response.setHeader("Retry-After", String(seconds));
  response.setHeader("Cache-Control", "no-store");
  sendJson(response, 429, { error: "Rate limit exceeded", retryAfterSeconds: seconds });
}

repository.initializeCatalogStats().then(() => {
  logMemory("after_catalog_generation_verification", { catalogStatsAvailable: Boolean(repository.getCatalogGeneration()) });
  server.listen(port, () => {
    logMemory("after_http_listen");
    console.log(`MatFinder AI running in ${nodeEnv} mode at http://localhost:${port}`);
  });
}).catch(() => {
  console.error("Catalog generation initialization failed");
  process.exitCode = 1;
});

// Test-process IPC keeps memory/query assertions available without a public diagnostics API.
if (nodeEnv === "test" && typeof process.send === "function") {
  process.on("message", (message) => {
    if (message?.type !== "test-diagnostics-request") return;
    process.send({
      type: "test-diagnostics-response",
      memory: memoryUsageInMegabytes(),
      startupPeak: startupPeakInMegabytes(),
      repository: repository.getMetrics()
    });
  });
}

function logMemory(phase, metadata = {}) {
  const usage = process.memoryUsage();
  startupMemorySamples.push({ phase, ...usage });
  console.log(JSON.stringify({
    type: "startup_memory",
    phase,
    bytes: usage,
    megabytes: memoryUsageInMegabytes(usage),
    ...metadata
  }));
}

function memoryUsageInMegabytes(usage = process.memoryUsage()) {
  return Object.fromEntries(
    ["rss", "heapTotal", "heapUsed", "external", "arrayBuffers"].map((field) => [
      field,
      Number((usage[field] / 1024 / 1024).toFixed(2))
    ])
  );
}

function startupPeakInMegabytes() {
  return Object.fromEntries(
    ["rss", "heapTotal", "heapUsed", "external", "arrayBuffers"].map((field) => [
      field,
      Number((
        Math.max(0, ...startupMemorySamples.map((sample) => sample[field] || 0)) /
        1024 /
        1024
      ).toFixed(2))
    ])
  );
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  lines.forEach((line) => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) return;
    process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  });
}

// Only authenticated audit routes call this serializer. State is repository-derived.
function toAuditMaterial(material, compact = false) {
  const result = compact ? toCompactMaterial(material) : { ...material };
  if (material.audit_state) {
    const { access, hold, reasons } = material.audit_state;
    result.audit_state = { access, hold, reasons: [...reasons] };
  }
  return result;
}

function toCompactMaterial(material) {
  const fields = [
    "id",
    "name",
    "name_zh",
    "abbr",
    "category",
    "category_zh",
    "subcategory",
    "family",
    "grade_name",
    "supplier_or_brand",
    "manufacturer",
    "trade_name",
    "density",
    "tensile",
    "flexural_strength",
    "impact_strength",
    "hardness",
    "tg",
    "tm",
    "maxTemp",
    "continuous_use_temperature",
    "elongation",
    "thermal_conductivity",
    "dielectric",
    "flame_rating",
    "electrical_insulation",
    "chemical_resistance",
    "transparency",
    "flexibility",
    "waterproof_sealing",
    "water_absorption",
    "flammability",
    "recyclability",
    "recyclable",
    "cost_level",
    "processing_methods",
    "tags",
    "uses",
    "summary",
    "record_type",
    "record_origin",
    "scope_status",
    "catalog_visibility",
    "entityType",
    "externalAiAllowed",
    "propertyProjections"
  ];
  const compact = {};
  fields.forEach((field) => {
    if (material[field] !== undefined) compact[field] = material[field];
  });
  compact.data_quality = Object.fromEntries(
    Object.entries(material.data_quality || {}).filter(([key]) => key !== "issues")
  );
  compact.evidence = toCompactEvidence(material);
  return compact;
}

function toCompactEvidence(material) {
  const identity = material.evidence?.identity || {};
  const compact = {
    identity: {
      manufacturer: identity.manufacturer ?? null,
      brand: identity.brand ?? null,
      commercialGrade: identity.commercialGrade ?? null,
      materialFamily: identity.materialFamily ?? null,
      verificationStatus: identity.verificationStatus || "unverified",
      confidenceLevel: identity.confidenceLevel || "low",
      lastVerifiedAt: identity.lastVerifiedAt ?? null,
      sources: (identity.sources || []).map(compactSource)
    },
    properties: {},
    certifications: []
  };

  // Quarantined records are never recommendable or comparable. Keeping only
  // their identity evidence prevents the compact catalog from carrying a large
  // block of unusable legacy property claims.
  if (material.data_quality?.level === "quarantined") return compact;

  for (const [propertyKey, claims] of Object.entries(material.evidence?.properties || {})) {
    compact.properties[propertyKey] = claims.map((claim) => ({
      value: claim.value ?? null,
      unit: claim.unit ?? null,
      testStandard: claim.testStandard ?? null,
      testCondition: claim.testCondition ?? null,
      valueType: claim.valueType || "unknown",
      verificationStatus: claim.verificationStatus || "unverified",
      confidenceLevel: claim.confidenceLevel || "low",
      lastVerifiedAt: claim.lastVerifiedAt ?? null,
      evidenceVersion: claim.evidenceVersion || 1,
      conflictGroupId: claim.conflictGroupId ?? null,
      conflictStatus: claim.conflictStatus || "none",
      source: compactSource(claim.source || claim)
    }));
  }
  compact.certifications = (material.evidence?.certifications || []).map((certification) => ({
    certificationName: certification.certificationName ?? null,
    certificationStatus: certification.certificationStatus || "unknown",
    scope: certification.scope ?? null,
    verificationStatus: certification.verificationStatus || "unverified",
    confidenceLevel: certification.confidenceLevel || "low",
    lastVerifiedAt: certification.lastVerifiedAt ?? null,
    evidenceVersion: certification.evidenceVersion || 1,
    source: compactSource(certification.source || certification)
  }));
  return compact;
}

function compactSource(source) {
  return {
    sourceType: source.sourceType || "unknown",
    sourceTitle: source.sourceTitle ?? null,
    sourceUrl: source.sourceUrl ?? null,
    sourceDate: source.sourceDate ?? null
  };
}

function passesAiQuality(material) {
  const quality = material.data_quality;
  return quality?.recommendation_eligible === true && quality.reference_only !== true &&
    (quality.level === "high" || quality.level === "medium");
}

// Recheck the server-side grant before touching the provider or its cache.
function canUseExternalAi(material) {
  return material.externalAiAllowed === true && passesAiQuality(material);
}

function denyExternalAi(response) {
  sendJson(response, 403, { error: "external_ai_not_authorized" });
}

async function handleMaterialAnalysis(request, response, identity) {
  const retryAfterSeconds = apiProtection.aiClient(identity);
  if (retryAfterSeconds) return sendRateLimit(response, retryAfterSeconds);
  const { materialIds, language } = validateAiBody("analysis", await readJsonBody(request));
  const material = repository.getMaterialById(materialIds[0]);

  if (!material) {
    sendJson(response, 404, { error: "Material not found" });
    return;
  }
  if (!canUseExternalAi(material)) {
    if (passesAiQuality(material)) return denyExternalAi(response);
    sendJson(response, 422, {
      error: "Material data failed quality checks",
      issues: material.data_quality?.issues || []
    });
    return;
  }
  if (!process.env.OPENAI_API_KEY) {
    sendJson(response, 503, { error: "OPENAI_API_KEY is not configured" });
    return;
  }

  const key = JSON.stringify(["analysis", model, language, material.id]);
  const analysis = await aiCoordinator.run({
    key,
    identity,
    response,
    task: prepareAnalysis(model, material, language)
  });
  if (response.destroyed) return;
  sendJson(response, 200, { materialId: material.id, materialName: material.name, analysis });
}

async function handleMaterialComparison(request, response, identity) {
  const retryAfterSeconds = apiProtection.aiClient(identity);
  if (retryAfterSeconds) return sendRateLimit(response, retryAfterSeconds);
  const { materialIds, language } = validateAiBody("comparison", await readJsonBody(request));
  const pair = materialIds.map((id) => repository.getMaterialById(id));

  if (pair.length !== 2 || pair.some((item) => !item)) {
    sendJson(response, 400, { error: "Exactly two valid materialIds are required" });
    return;
  }

  if (pair[0].id === pair[1].id) {
    sendJson(response, 400, { error: "Choose two different materials" });
    return;
  }
  const blocked = pair.filter((item) => !canUseExternalAi(item));
  if (blocked.length) {
    const failedQuality = blocked.filter((item) => !passesAiQuality(item));
    if (!failedQuality.length) return denyExternalAi(response);
    sendJson(response, 422, {
      error: "One or more material records failed quality checks",
      materialIds: failedQuality.map((item) => item.id)
    });
    return;
  }
  if (!process.env.OPENAI_API_KEY) {
    sendJson(response, 503, { error: "OPENAI_API_KEY is not configured" });
    return;
  }

  const key = JSON.stringify(["comparison", model, language, ...pair.map((item) => item.id)]);
  const comparison = await aiCoordinator.run({
    key,
    identity,
    response,
    task: prepareComparison(model, pair, language)
  });
  if (response.destroyed) return;
  sendJson(response, 200, {
    materialIds: pair.map((item) => item.id),
    materialNames: pair.map((item) => item.name),
    comparison
  });
}

function parseList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function attachCorsHeaders(request, response, requestPath) {
  if (!requestPath.startsWith("/api/")) return;

  const origin = request.headers.origin;
  if (!origin) return;

  if (allowedOrigins.includes("*")) {
    response.setHeader("Access-Control-Allow-Origin", "*");
  } else if (allowedOrigins.includes(origin)) {
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
  } else {
    return;
  }

  response.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function serveStatic(request, response) {
  const url = new URL(request.url, `http://localhost:${port}`);
  // Keep the general explorer separate from the grade-qualified API and workspace.
  if (url.pathname === "/") {
    servePublicFile(path.join(publicDir, "assets", "explorer", "index.html"), response);
    return;
  }
  if (appRoutes.has(url.pathname)) {
    servePublicFile(path.join(publicDir, "index.html"), response);
    return;
  }

  const filePath = resolvePublicFile(url.pathname);
  if (!filePath) {
    sendNotFound(response);
    return;
  }

  servePublicFile(filePath, response);
}

function resolvePublicFile(requestPath) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(requestPath).replace(/\\/g, "/");
  } catch {
    return null;
  }

  if (!decodedPath.startsWith("/") || decodedPath.includes("\0")) return null;
  if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
    return null;
  }

  if (publicFiles.has(decodedPath)) {
    return path.join(publicDir, decodedPath.slice(1));
  }

  if (!decodedPath.startsWith("/assets/")) return null;
  const filePath = path.resolve(publicDir, `.${decodedPath}`);
  const relativePath = path.relative(publicDir, filePath);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) return null;
  return filePath;
}

function servePublicFile(filePath, response) {
  try {
    if (!fs.statSync(filePath).isFile()) {
      sendNotFound(response);
      return;
    }

    const realFilePath = fs.realpathSync(filePath);
    const relativePath = path.relative(realPublicDir, realFilePath);
    if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
      sendNotFound(response);
      return;
    }

    serveFile(realFilePath, response);
  } catch {
    sendNotFound(response);
  }
}

function sendNotFound(response) {
  response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  response.end("Not found");
}

function serveFile(filePath, response) {
  const ext = path.extname(filePath);
  response.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(response);
}

function sendJson(response, status, payload, adminTicket) {
  const json = JSON.stringify(payload);
  const body = response.acceptsGzip && Buffer.byteLength(json) > 1024
    ? zlib.gzipSync(json, { level: zlib.constants.Z_BEST_SPEED })
    : Buffer.from(json);
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  const vary = String(response.getHeader("Vary") || "");
  response.setHeader("Vary", vary ? `${vary}, Accept-Encoding` : "Accept-Encoding");
  if (response.acceptsGzip && Buffer.byteLength(json) > 1024) {
    response.setHeader("Content-Encoding", "gzip");
  }
  response.setHeader("Content-Length", String(body.length));
  response.writeHead(status);
  if (adminTicket) writeAdminBody(response, body, adminTicket);
  else response.end(body);
}
