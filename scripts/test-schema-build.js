"use strict";
// HOST/STATIC gates only. Execute Docker's orchestration on OS Temp fixtures;
// all schema and AD-08 decisions remain in the existing canonical APIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn, spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const { digestFile, artifactPath, loadArtifact } = require("../catalog-stats-artifact");
const { bootstrapFixture } = require("./schema-test-fixtures");
const guard = require("./schema-authority-guard");
const root = path.resolve(__dirname, "..");
const quarantinedDigest = "7b880358c6d36eb07365ba6323770cef27f8b9a5c1cc2f6292cc92c36c56cb46";
const runtimeInputs = [
  "matfinder.db", "database-schema-contract.json",
  "api-protection.js", "catalog-policy.js", "catalog-stats-artifact.js", "evidence-model.js",
  "material-quality.js", "material-repository.js", "openai-responses.js", "pilot-status.js",
  "property-projection-policy.js", "schema-contract.js", "server.js", "data/pilot/pilot-plan.json",
  "public/app.js", "public/catalog-layer.js", "public/catalog-search.js", "public/config.js",
  "public/index.html", "public/polymer-families.js", "public/recommendation-engine.js", "public/styles.css",
  "public/assets/polymer-network.svg", "public/assets/explorer/explorer.js", "public/assets/explorer/index.html",
  "public/assets/explorer/materials.json", "public/assets/explorer/samples.js", "public/assets/explorer/styles.css"
];
const buildInputs = [...runtimeInputs, "scripts/migrate.py", "scripts/build-catalog-stats.js"].sort();

if (process.argv.includes("--runtime-probe")) {
  // These hooks run before server imports: any subprocess/provider or mutation
  // attempt is an immediate host-runtime failure, including Python execution.
  const processes = require("node:child_process");
  for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"])
    processes[name] = () => { throw Error("P3 runtime attempted an offline subprocess"); };
  global.fetch = () => { throw Error("P3 runtime attempted a provider request"); };
  const exists = fs.existsSync;
  fs.existsSync = function (file) {
    if ([".env", ".env.local"].includes(path.basename(String(file)))) return false;
    return exists.apply(this, arguments);
  };
  const execute = DatabaseSync.prototype.exec;
  DatabaseSync.prototype.exec = function (sql) {
    for (const statement of sql.split(";").map(value => value.trim()).filter(Boolean))
      assert.match(statement, /^(PRAGMA (?:busy_timeout|query_only|foreign_keys)\s*=|BEGIN|COMMIT|ROLLBACK)/i,
        "P3 runtime attempted schema/data mutation");
    return execute.call(this, sql);
  };
  const policy = require(path.join(process.cwd(), "catalog-policy")).loadCanonicalPolicy();
  const prototype = policy.repository.MaterialRepository.prototype;
  const initialize = prototype.initializeCatalogStats;
  prototype.initializeCatalogStats = async function (...args) {
    const generation = await initialize.apply(this, args);
    assert.ok(generation, "Host runtime requires the prepared matching artifact");
    assert.equal(this.checkSchema().version, 1);
    assert.equal(this.database.prepare("PRAGMA query_only").get().query_only, 1);
    console.log(JSON.stringify({ status: "host-runtime-verified", ...generation }));
    return generation;
  };
  require(path.join(process.cwd(), "server"));
} else main().catch(error => { console.error(error); process.exitCode = 1; });

function contract(condition, message) {
  if (!condition) throw Error("P3A invocation contract: " + message);
}
function words(text) {
  // Literal shell words only: no expansions, operators, escapes or exec-form RUN.
  const result = [], token = /"([^"\\]*)"|'([^'\\]*)'|([^\s"'\\]+)/y;
  let offset = 0;
  while (offset < text.length) {
    if (/\s/.test(text[offset])) { offset++; continue; }
    token.lastIndex = offset;
    const match = token.exec(text);
    contract(match, "unsupported command token near " + text.slice(offset));
    const value = match[1] ?? match[2] ?? match[3];
    contract(!/[\0$`;|&<>]/.test(value), "unsupported shell expansion/operator: " + value);
    result.push(value); offset = token.lastIndex;
  }
  return result;
}
function dockerPath(value, cwd) {
  contract(value && !/[\\\0$]/.test(value) && !value.split("/").includes(".."), "unsupported path: " + value);
  contract(value.startsWith("/") || cwd, "relative path requires an established WORKDIR: " + value);
  return path.posix.resolve(cwd || "/", value);
}
function dockerInstructions(text) {
  const lines = text.split(/\r?\n/), instructions = [], stages = new Map();
  let stage = null;
  for (let i = 0; i < lines.length; i++) {
    const startLine = i;
    let line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    while (line.endsWith("\\")) {
      contract(i + 1 < lines.length, "unterminated instruction continuation");
      line = line.slice(0, -1) + " " + lines[++i].trim();
    }
    const headerEndLine = i, match = /^(\w+)\s+(.*)$/.exec(line);
    contract(match, "unsupported instruction: " + line);
    const op = match[1].toUpperCase();
    contract(["FROM", "WORKDIR", "ENV", "COPY", "RUN", "EXPOSE", "HEALTHCHECK", "CMD"].includes(op), "unsupported instruction " + op);
    let args = match[2], body = null, suffix = "";
    const heredoc = /\s+<<(['"]?)([A-Za-z_][\w]*)\1\s*$/.exec(args);
    if (heredoc) {
      contract(op === "RUN", "heredoc supported only for RUN");
      suffix = args.slice(heredoc.index); args = args.slice(0, heredoc.index);
      const contents = [];
      while (++i < lines.length && lines[i] !== heredoc[2]) contents.push(lines[i]);
      contract(i < lines.length, "unterminated Docker heredoc");
      body = contents.join("\n");
    }
    if (op === "FROM") {
      const parts = words(args);
      contract(parts.length === 3 && parts[1].toUpperCase() === "AS", "FROM requires one explicit stage alias");
      contract(/^[A-Za-z][\w-]*$/.test(parts[2]) && !stages.has(parts[2]), "invalid/duplicate stage alias");
      const parent = stages.get(parts[0]);
      stage = { name: parts[2], base: parts[0], cwd: parent?.cwd || null,
        env: { ...parent?.env }, instructions: [] };
      stages.set(stage.name, stage);
    }
    contract(stage, "instruction precedes FROM");
    if (op === "WORKDIR") {
      const values = words(args);
      contract(values.length === 1, "WORKDIR requires one literal path");
      stage.cwd = dockerPath(values[0], stage.cwd);
    }
    if (op === "ENV") for (const value of words(args)) {
      const assignment = /^([A-Z_][A-Z_0-9]*)=(.+)$/.exec(value);
      contract(assignment, "ENV requires literal KEY=value assignments");
      stage.env[assignment[1]] = assignment[2];
    }
    const instruction = { op, args, body, suffix, stage, cwd: stage.cwd, env: { ...stage.env },
      index: instructions.length, startLine, headerEndLine };
    if (op === "RUN") instruction.argv = words(args);
    stage.instructions.push(instruction); instructions.push(instruction);
  }
  return instructions;
}
function copy(instruction) {
  const tokens = words(instruction.args);
  const from = tokens[0]?.startsWith("--from=") ? tokens.shift().slice(7) : undefined;
  const exclude = [];
  while (tokens[0]?.startsWith("--exclude=")) exclude.push(tokens.shift().slice(10));
  if (exclude.length) contract(!from && tokens[0] === "." &&
    exclude.join("|") === "matfinder.db|scripts/migrate.py", "unsupported build input exclusions");
  contract(tokens.length === 2 && !tokens.some(value => value.startsWith("--") || value.startsWith("[")),
    "COPY supports one literal source/destination with reviewed options only");
  const [source, destination] = tokens;
  contract(!/[?*[\]]/.test(source), "unsupported COPY glob");
  const directory = source === "." || destination === "." || destination.endsWith("/");
  const destinationRoot = dockerPath(destination, instruction.cwd);
  const resolvedSource = from ? dockerPath(source, "/") : path.posix.normalize(source);
  contract(from || (!resolvedSource.startsWith("/") && !resolvedSource.split("/").includes("..")), "context COPY escapes its root");
  return { from, exclude, source: resolvedSource, destination: destinationRoot,
    target: directory && source !== "."
      ? path.posix.join(destinationRoot, path.posix.basename(resolvedSource)) : destinationRoot, directory };
}
function inlinePaths(instruction, language, count) {
  const prefix = language === "python" ? ["python", "-B", "-"] : ["node", "-"];
  contract(instruction.body && instruction.cwd && instruction.argv.length === prefix.length + count &&
    prefix.every((value, i) => instruction.argv[i] === value), "unsupported " + language + " heredoc invocation");
  instruction.pathArguments = instruction.argv.map((_, i) => i).slice(prefix.length);
  return instruction.pathArguments.map(i => dockerPath(instruction.argv[i], instruction.cwd));
}
function bodyPaths(instruction, modules) {
  const imports = [...instruction.body.matchAll(/\brequire\s*\(\s*["']([^"']+)["']\s*\)/g)].map(match => match[1]);
  contract(imports.filter(value => !value.startsWith("node:")).sort().join("|") === modules.slice().sort().join("|"),
    "unexpected relative module/import path in " + instruction.stage.name);
}
function databaseCalls(instruction, name) {
  const calls = [...instruction.body.matchAll(new RegExp("\\b" + name + "\\s*\\(([^()]*)\\)", "g"))];
  contract(calls.length && calls.every(match => match[1].trim() === "databasePath"), name + " must consume the RUN database argument");
}
function dockerPlan(text) {
  const instructions = dockerInstructions(text), stages = [...new Set(instructions.map(item => item.stage))];
  contract(stages.length === 4, "unsupported stage graph");
  const python = stages.find(stage => /^python:3\.12(?:\.\d+)?-slim-bookworm(?:@sha256:[a-f0-9]+)?$/.test(stage.base));
  contract(python, "approved Python preparation stage required");
  const preparation = python.instructions.filter(item => item.op === "RUN");
  const copying = preparation.find(item => item.body?.includes("shutil.copyfileobj"));
  const prepare = preparation.find(item => item.argv.includes("prepare"));
  const validate = preparation.find(item => item.body?.includes("validate_target("));
  contract(preparation.length === 3 && copying && prepare && validate && copying.index < prepare.index && prepare.index < validate.index,
    "exact copy/prepare/full-validation order required");
  const [sourceDB, outputDB, outputProof] = inlinePaths(copying, "python", 3);
  const validationPaths = inlinePaths(validate, "python", 3);
  contract(validationPaths.join("|") === [sourceDB, outputDB, outputProof].join("|"), "post-validation paths differ from copy producer");
  contract(new Set([sourceDB, outputDB, outputProof]).size === 3, "source/output/proof paths must be distinct");
  for (const instruction of [copying, validate]) {
    contract(/source\s*,\s*output\s*,\s*proof_path\s*=\s*map\(\s*Path\s*,\s*sys\.argv\[1:4\]\s*\)/.test(instruction.body), "unsupported Python argv binding");
    contract(!/CREATE\s+TABLE|PRAGMA\s+user_version\s*=/i.test(instruction.body), "parallel schema mutation in heredoc");
  }
  for (const expression of [/inspect_database\(/, /legacy_current/, /current/, /\.open\(["']xb["']\)/, /samefile\(/, /st_dev/, /st_ino/])
    contract(expression.test(copying.body), "missing independent-copy/canonical source gate");
  contract(/readonly_connection\(/.test(validate.body) && /classify_connection\(/.test(validate.body), "missing canonical read-only validation");
  contract(validate.body.includes(quarantinedDigest) && /bootstrap_database\(blank, contract\)/.test(validate.body) &&
    /count = verify_release\(conn\)/.test(validate.body), "missing release isolation gate");
  const inputCopies = python.instructions.filter(item => item.op === "COPY"), inputs = inputCopies.map(copy);
  contract(inputs.length === 3 && inputs.every(item => !item.from) &&
    inputs.map(item => item.source).sort().join("|") === ["database-schema-contract.json", "matfinder.db", "scripts/migrate.py"].sort().join("|"), "preparation COPY inputs changed");
  contract(inputCopies.every(item => item.index < copying.index), "preparation COPY after execution");
  const sourceCopy = inputs.find(item => item.source === "matfinder.db");
  const runnerCopy = inputs.find(item => item.source === "scripts/migrate.py");
  const contractCopy = inputs.find(item => item.source === "database-schema-contract.json");
  contract(sourceCopy.target === sourceDB, "source DB COPY destination differs from copy RUN argument");
  contract(prepare.argv.length === 6 && prepare.argv[0] === "python" && prepare.argv[1] === "-B" &&
    prepare.argv[3] === "prepare" && prepare.argv[4] === "--database", "unsupported canonical prepare invocation");
  prepare.pathArguments = [2, 5];
  contract(dockerPath(prepare.argv[2], prepare.cwd) === runnerCopy.target, "prepare RUN cannot resolve copied migrate runner");
  contract(dockerPath(prepare.argv[5], prepare.cwd) === outputDB, "prepare database differs from independent output");
  contract(contractCopy.target === path.posix.join(path.posix.dirname(path.posix.dirname(runnerCopy.target)), "database-schema-contract.json"),
    "contract COPY destination differs from canonical runner CONTRACT_PATH");
  for (const instruction of [copying, validate]) {
    const scriptDirectory = /sys\.path\.insert\(\s*0\s*,\s*str\(\s*Path\(["']([^"']+)["']\)\.resolve\(\)\s*\)\s*\)/.exec(instruction.body);
    contract(scriptDirectory && dockerPath(scriptDirectory[1], instruction.cwd) === path.posix.dirname(runnerCopy.target),
      "Python WORKDIR/import path cannot resolve copied migrate runner");
  }
  const finalize = instructions.find(item => item.op === "RUN" && item.body?.includes("await buildCatalogStats("));
  contract(finalize, "existing stats finalizer required");
  const node = finalize.stage, [finalDB, finalProof] = inlinePaths(finalize, "node", 2);
  const nodeCopies = node.instructions.filter(item => item.op === "COPY");
  const applicationCopy = nodeCopies.find(item => !copy(item).from && copy(item).source === ".");
  const preparedCopy = nodeCopies.find(item => copy(item).from === python.name && copy(item).source === outputDB);
  const proofCopy = nodeCopies.find(item => copy(item).from === python.name && copy(item).source === outputProof);
  contract(nodeCopies.length === 3 && applicationCopy && preparedCopy && proofCopy, "missing/ambiguous application, prepared DB or proof COPY source");
  contract(copy(applicationCopy).exclude.length === 2, "Node must exclude the raw DB and migration script");
  contract(node.instructions.filter(item => item.op === "RUN").length === 1, "only the offline Node finalizer may run");
  const app = copy(applicationCopy).target;
  contract(finalize.cwd === app, "Node WORKDIR differs from application COPY destination");
  contract(copy(preparedCopy).target === finalDB, "prepared DB COPY destination differs from finalizer DB argument");
  contract(copy(proofCopy).target === finalProof, "proof COPY destination differs from finalizer proof argument");
  contract(finalize.env.MATFINDER_DB_PATH && dockerPath(finalize.env.MATFINDER_DB_PATH, finalize.cwd) === finalDB, "finalizer DB argument differs from runtime DB environment");
  contract(applicationCopy.index < preparedCopy.index &&
    applicationCopy.index < proofCopy.index && preparedCopy.index < finalize.index && proofCopy.index < finalize.index, "application/DB/proof placement order changed");
  contract(!node.instructions.some(item => item.index > finalize.index && ["COPY", "RUN"].includes(item.op)), "mutation after finalization");
  contract(/const\s*\[\s*databasePath\s*,\s*proofPath\s*\]\s*=\s*process\.argv\.slice\(\s*2\s*\)/.test(finalize.body), "unsupported finalizer argv binding");
  databaseCalls(finalize, "digestFile"); databaseCalls(finalize, "buildCatalogStats"); databaseCalls(finalize, "MaterialRepository");
  contract(/assert\.equal\(artifact\.publicMaterialTotal, proof\.materialCount,/.test(finalize.body), "missing public record parity gate");
  contract(/assert\.equal\(artifact\.aggregates\.verifiedCommercialGrades, proof\.materialCount,/.test(finalize.body) &&
    /assert\.equal\(artifact\.aggregates\.materialsAwaitingVerification, 0,/.test(finalize.body) &&
    /assert\.equal\(artifact\.aggregates\.verifiedPropertyDataPoints, proof\.propertyCount,/.test(finalize.body),
    "missing verified grade or property parity gate");
  contract(/readFileSync\(\s*proofPath\s*,/.test(finalize.body), "proof reader must consume the RUN proof argument");
  bodyPaths(finalize, ["./catalog-policy", "./catalog-stats-artifact", "./scripts/build-catalog-stats"]);
  const runtime = stages.at(-1), runtimeCopies = runtime.instructions.filter(item => item.op === "COPY");
  const runtimeRuns = runtime.instructions.filter(item => item.op === "RUN"), verify = runtimeRuns[0];
  contract(runtimeCopies.length === 1 && runtimeRuns.length === 1 && verify, "runtime requires one artifact COPY and one verification RUN");
  const runtimeCopy = runtimeCopies[0], finalSet = copy(runtimeCopy);
  contract(finalSet.from === node.name && finalSet.source === app, "runtime COPY must consume the actual finalized application stage/path");
  const runtimeApp = finalSet.target, [runtimeDB] = inlinePaths(verify, "node", 1);
  const relativeDB = path.posix.relative(app, finalDB);
  contract(relativeDB && !relativeDB.startsWith("../") && !path.posix.isAbsolute(relativeDB), "final DB is outside finalized artifact set");
  contract(verify.cwd === runtimeApp, "runtime WORKDIR differs from copied application root");
  contract(runtimeDB === path.posix.join(runtimeApp, relativeDB), "runtime verification DB argument differs from copied final DB");
  contract(verify.env.MATFINDER_DB_PATH && dockerPath(verify.env.MATFINDER_DB_PATH, verify.cwd) === runtimeDB, "runtime DB environment differs from verification argument");
  contract(verify.index > runtimeCopy.index && /const\s+databasePath\s*=\s*process\.argv\[2\]/.test(verify.body), "runtime copy/argv order changed");
  databaseCalls(verify, "digestFile"); databaseCalls(verify, "MaterialRepository");
  bodyPaths(verify, ["./catalog-policy", "./catalog-stats-artifact"]);
  for (const instruction of [finalize, verify]) contract(/initializeCatalogStats\(/.test(instruction.body) &&
    /assert\.ok\(generation/.test(instruction.body) && /process\.exitCode\s*=\s*1/.test(instruction.body), "missing hard artifact/failure gate");
  contract(!/buildCatalogStats|migrate\.py|child_process|PRAGMA\s+user_version\s*=/i.test(verify.body), "runtime verification must remain read-only");
  const commands = runtime.instructions.filter(item => item.op === "CMD");
  contract(commands.length === 1 && commands[0].cwd === runtimeApp && JSON.stringify(JSON.parse(commands[0].args)) === '["node","server.js"]', "runtime startup command/WORKDIR changed");
  contract(node.base === runtime.base, "finalizer/runtime must share Node base");
  const base = stages.find(stage => stage.name === runtime.base);
  contract(base && /^node:22(?:\.\d+)*-bookworm-slim(?:@sha256:[a-f0-9]+)?$/.test(base.base) &&
    !base.instructions.some(item => ["RUN", "COPY"].includes(item.op)), "unsupported Node base/inheritance");
  contract(base.env.NODE_ENV === "production" && base.env.PORT === "3000", "required runtime environment changed");
  return { copying, prepare, validate, finalize, verify, python, node, runtime, inputCopies,
    applicationCopy, preparedCopy, proofCopy, runtimeCopy, sourceDB, outputDB, outputProof,
    finalDB, finalProof, runtimeDB, app, runtimeApp, stages: stages.map(stage => stage.name) };
}
function changeHeader(text, instruction, args) {
  const lines = text.split(/\r?\n/);
  lines.splice(instruction.startLine, instruction.headerEndLine - instruction.startLine + 1,
    instruction.op + " " + args + instruction.suffix);
  return lines.join("\n");
}
function contractCases(text, plan) {
  const different = file => path.posix.join(path.posix.dirname(file), "missing-" + path.posix.basename(file));
  const argument = (instruction, index, value) => {
    const tokens = words(instruction.args); tokens[index] = value;
    return changeHeader(text, instruction, tokens.join(" "));
  };
  const insertBefore = (instruction, line) => {
    const lines = text.split(/\r?\n/); lines.splice(instruction.startLine, 0, line); return lines.join("\n");
  };
  const input = source => plan.inputCopies.find(item => copy(item).source === source);
  const cases = [
    ["G1-raw-input-in-Node", changeHeader(text, plan.applicationCopy, ". .")],
    ["G2-unexpected-install", insertBefore(plan.finalize, "RUN npm install --omit=dev")],
    ["G3-unreviewed-exclusion", changeHeader(text, plan.applicationCopy, "--exclude=server.js --exclude=scripts/migrate.py . .")],
    ["M1-wrong-final-DB-argument", argument(plan.finalize, 2, path.posix.join(path.posix.dirname(plan.finalDB), "missing-final-db.db"))],
    ["M2-wrong-prepared-COPY-destination", argument(plan.preparedCopy, 2, different(plan.finalDB))],
    ["M3-wrong-prepared-COPY-source", argument(plan.preparedCopy, 1, different(plan.outputDB))],
    ["M4-wrong-finalizer-proof-argument", argument(plan.finalize, 3, different(plan.finalProof))],
    ["M5-wrong-proof-COPY-destination", argument(plan.proofCopy, 2, different(plan.finalProof))],
    ["M6-wrong-Python-WORKDIR", insertBefore(plan.copying, "WORKDIR /missing-python-import-root")],
    ["M7-wrong-contract-COPY-destination", argument(input("database-schema-contract.json"), 1, "/unusable/")],
    ["M8-wrong-runner-COPY-destination", argument(input("scripts/migrate.py"), 1, "/unusable/migrate.py")],
    ["M9-wrong-stats-builder-DB-argument", text.replace(/await\s+buildCatalogStats\(databasePath\)/, 'await buildCatalogStats("/missing-stats-db.db")')],
    ["M10-wrong-runtime-artifact-source", argument(plan.runtimeCopy, 1, different(plan.app))],
    ["A1-wrong-source-RUN-argument", argument(plan.copying, 3, different(plan.sourceDB))],
    ["A2-wrong-post-validation-DB-argument", argument(plan.validate, 4, different(plan.outputDB))],
    ["A3-wrong-produced-proof-path", argument(plan.copying, 5, different(plan.outputProof))],
    ["A4-wrong-runtime-verify-DB-argument", argument(plan.verify, 2, different(plan.runtimeDB))],
    ["A5-unsupported-shell-chain", changeHeader(text, plan.prepare, plan.prepare.args + " && echo ignored")],
    ["A6-unsupported-COPY-option", changeHeader(text, plan.preparedCopy, "--link " + plan.preparedCopy.args)],
    ["A7-wrong-Node-WORKDIR", insertBefore(plan.finalize, "WORKDIR /missing-node-import-root")],
    ["A8-wrong-runtime-WORKDIR", insertBefore(plan.verify, "WORKDIR /missing-runtime-import-root")],
    ["A9-prepared-COPY-removed", changeHeader(text, plan.preparedCopy, plan.preparedCopy.args).split(/\r?\n/).filter((_, i) => i !== plan.preparedCopy.startLine).join("\n")],
    ["A10-late-application-overwrite", insertBefore(plan.runtime.instructions[0], "COPY . .")],
    ["A11-Python-startup", text.replace(/CMD\s+\["node",\s*"server\.js"\]/, 'CMD ["python","scripts/migrate.py"]')],
    ["A12-prepare-source-path", argument(plan.prepare, 5, plan.sourceDB)],
    ["A13-runtime-context-COPY", changeHeader(text, plan.runtimeCopy, ". .")],
    ["A14-lifecycle-COPY-removed", changeHeader(text, input("scripts/migrate.py"), "missing-migrate.py ./scripts/migrate.py")],
    ["D1-unpinned-quarantine", text.replace(quarantinedDigest, "0".repeat(64))],
    ["D2-skip-release-validation", text.replace("count = verify_release(conn)", "count = 0")],
    ["D3-skip-public-parity", text.replace("artifact.publicMaterialTotal, proof.materialCount", "0, 0")],
    ["D4-skip-grade-parity", text.replace("artifact.aggregates.verifiedCommercialGrades, proof.materialCount", "0, 0")],
    ["D5-skip-pending-check", text.replace("artifact.aggregates.materialsAwaitingVerification, 0", "0, 0")],
    ["D6-skip-property-parity", text.replace("artifact.aggregates.verifiedPropertyDataPoints, proof.propertyCount", "0, 0")]
  ];
  let renamed = text;
  plan.stages.forEach((name, index) => {
    renamed = renamed.replace(new RegExp("(\\bAS\\s+|--from=|\\bFROM\\s+)" + name + "(?=\\s|$)", "g"), "$1renamed-stage-" + index);
  });
  const positives = [text, text.replace(/\r?\n/g, "\r\n"), "# Harmless comment\n" + text.replace(/^COPY /gm, "  COPY   "),
    changeHeader(text, plan.finalize, words(plan.finalize.args).join(" \\\n  ")), renamed];
  positives.forEach(value => dockerPlan(value));
  for (const [name, variant] of cases) {
    assert.notEqual(variant, text, "Mutation did not alter Dockerfile: " + name);
    assert.throws(() => dockerPlan(variant), /P3A invocation contract:/, "Mutation escaped contract gate: " + name);
    console.log("P3A-BR-01 " + name + ": REJECT");
  }
  console.log(`P3A-BR-01 contract: ${positives.length}/${positives.length} positive controls PASS; ${cases.length}/${cases.length} mutations REJECT; no skips`);
}

// Focused Dockerignore evaluator: repository rules use glob stars, character
// classes, directory ancestry and last-match negation. No Docker dependency.
function glob(pattern) {
  let result = "";
  for (let i = 0; i < pattern.length; i++) {
    const character = pattern[i];
    if (character === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") { i++; result += "(?:.*/)?"; } else result += ".*";
    } else if (character === "*") result += "[^/]*";
    else if (character === "?") result += "[^/]";
    else if (character === "[") {
      const end = pattern.indexOf("]", i + 1);
      assert.ok(end > i, "Unsupported Dockerignore character class");
      result += pattern.slice(i, end + 1); i = end;
    } else result += character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + result + "$");
}
function ignored(file, text) {
  const normalized = file.replaceAll("\\", "/");
  const pieces = normalized.split("/"), ancestors = pieces.map((_, index) => pieces.slice(0, index + 1).join("/"));
  let excluded = false;
  for (let rule of text.split(/\r?\n/).map(line => line.trim())) {
    if (!rule || rule.startsWith("#")) continue;
    const negate = rule.startsWith("!");
    if (negate) rule = rule.slice(1);
    const matches = glob(rule.replace(/^\/+|\/+$/g, ""));
    if (ancestors.some(name => matches.test(name))) excluded = !negate;
  }
  return excluded;
}
function contextGate(text) {
  for (const file of ["PROJECT_STATE.md", "scripts/__pycache__/write-materials-sqlite.cpython-312.pyc",
    ".env", ".env.local", ".env.production", ".env.production.local", ".env.example",
    "config/production.env", "nested/.env", "nested/config/.env.staging", "nested/config/service.env.local",
    "nested/new.pyc", "nested/NEW.PYC", "runtime/unknown.pyo", "nested/archive.pyz",
    "matfinder.db-wal", "nested/copy.db-shm", "nested/copy.db-journal", "nested/output.db",
    "matfinder.db.catalog-stats.json", "nested/copy.db.catalog-stats.json",
    "nested/copy.db.catalog-stats.json.tmp-1", "server.log", ".codex/local.json",
    ".agents/local.json", "worktrees/copy/Dockerfile", "review-output/results.json",
    "TEMP-openai-migration-ledger.md", "local-review.pdf", "private-ledger.json", "docs/audit.md",
    "outputs/review/report.json", "data/audits/private.csv", "data/materials-bilingual.json",
    "package.json", "package-lock.json", "node_modules/.package-lock.json",
    "data/materials.js", "data/pilot/private.xlsx", "public/private.zip", "scripts/private.json"])
    assert.equal(ignored(file, text), true, "Context leaked: " + file);
  const policy = JSON.parse(fs.readFileSync(path.join(root, "scripts/schema-authority-policy.json"), "utf8"));
  for (const file of buildInputs)
    assert.equal(ignored(file, text), false, "Required context input excluded: " + file);
  // Production inventory includes offline import tooling and quarantined data.
  // Audit all of it on the host; only the explicit build inputs may cross over.
  for (const file of [...policy.productionFiles, ...policy.excluded])
    if (!buildInputs.includes(file)) assert.equal(ignored(file, text), true, "Context leaked: " + file);
  assert.deepEqual(contextFiles(text), buildInputs, "Unexpected Docker build context");
}
function execute(command, args, input, cwd = root, env = {}) {
  return spawnSync(command, args, { cwd, input, encoding: "utf8", windowsHide: true,
    timeout: 120000, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, ...env, PYTHONDONTWRITEBYTECODE: "1" } });
}
function successful(result, label) {
  assert.equal(result.status, 0, label + " failed: " + (result.stderr || result.stdout || result.error));
  return result;
}
function lastJSON(output) {
  return JSON.parse(output.trim().split(/\r?\n/).at(-1));
}
function mutation(file, sql) {
  const database = new DatabaseSync(file);
  try { database.exec(sql); } finally { database.close(); }
}
function reviewedFixture(file, python) {
  // Synthetic receipt in OS Temp only. Use the actual importer + snapshot
  // writer so a change in the normalized table/link layout cannot go unnoticed.
  tempBoundary(file);
  bootstrapFixture(file);
  const proof = { sourceType: "official_datasheet", sourceTitle: "TEST ONLY - no real data",
    sourceUrl: "https://example.invalid/schema-test", sourceDate: "2026-01-01",
    verificationStatus: "verified", confidenceLevel: "high", lastVerifiedAt: "2026-01-01" };
  const property = (propertyKey, value, unit, testStandard) => ({ propertyKey, measurements: [
    { ...proof, value, unit, valueType: "typical", testStandard, testCondition: "23 degC" }
  ] });
  const sample = { manufacturer: "TEST ONLY", brand: null, commercialGrade: "TEST-ONLY-GRADE",
    materialFamily: "PC", officialTdsLinks: [proof.sourceUrl], identitySources: [proof],
    properties: [property("density", 1.2, "g/cm3", "ASTM D792"),
      property("tensile_strength", 65, "MPa", "ASTM D638"),
      property("yield_strength", 40, "MPa", "ASTM D638")],
    certifications: [] };
  fs.writeFileSync(path.join(path.dirname(file), "input.json"), JSON.stringify({ materials: [sample] }), { flag: "wx" });
  successful(execute(python, ["-B", "-", file], `
import sys
from pathlib import Path
sys.path.insert(0, str(Path("scripts").resolve()))
from catalog_release import activate_snapshot, RECEIPT
from real_material_importer import execute_import, deterministic_material_id, load_input
db = Path(sys.argv[1])
source = db.with_name("input.json")
batch = execute_import(db, source, allow_test_fixtures=True, import_source=RECEIPT)
records = load_input(source)[1]
key = deterministic_material_id(records[0])
proof = {k: dict(v, sourceVersion="TEST ONLY", sourcePage=str(i))
         for i, (k, v) in enumerate(batch["claimProvenance"].items(), 1)}
activate_snapshot(db, batch, {"format": 2, "inputSha256": batch["inputFileHash"], "claimProvenance": proof,
                             "reviewSha256": "a" * 64, "approvedIds": [key], "externalAiIds": []}, records)
`), "reviewed export fixture");
}
function tempBoundary(directory) {
  const relative = path.relative(path.resolve(os.tmpdir()), path.resolve(directory));
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), "OS Temp descendant required");
}
async function repositoryArtifacts() {
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if ([".git", ".codex", ".agents", "node_modules", "PROJECT_STATE.md"].includes(entry.name)) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile() && (/\.(db|sqlite|sqlite3|pyc|pyo|pyz)$/i.test(entry.name) ||
        /-wal$|-shm$|-journal$|\.catalog-stats\.json/.test(entry.name))) files.push(file);
    }
  }
  visit(root);
  const result = {};
  for (const file of files.sort()) result[path.relative(root, file).replaceAll("\\", "/")] = await digestFile(file);
  return result;
}
async function hostRuntime(file, expectedDigest, cwd) {
  const listener = net.createServer();
  await new Promise(resolve => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const beforeStats = await digestFile(artifactPath(file));
  const child = spawn(process.execPath, [__filename, "--runtime-probe"], {
    cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "test", PORT: String(port), MATFINDER_DB_PATH: file,
      OPENAI_API_KEY: "", MATFINDER_ADMIN_TOKEN: "" }
  });
  let stdout = "", stderr = "";
  child.stdout.on("data", value => { stdout += value; });
  child.stderr.on("data", value => { stderr += value; });
  const ended = new Promise((resolve, reject) => { child.once("exit", resolve); child.once("error", reject); });
  try {
    const deadline = Date.now() + 15000;
    while (!stdout.includes("after_http_listen")) {
      if (child.exitCode !== null || Date.now() > deadline) throw Error(stderr || stdout || "Host startup timeout");
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    const proof = stdout.split(/\r?\n/).filter(line => line.startsWith('{"status":"host-runtime-verified"')).map(JSON.parse)[0];
    assert.equal(proof?.datasetDigest, expectedDigest);
    for (const endpoint of ["live", "health", "catalog-stats"])
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/${endpoint}`)).status, 200);
    const ready = await fetch(`http://127.0.0.1:${port}/api/ready`);
    if (loadArtifact(artifactPath(file)).publicMaterialTotal === 0) {
      assert.equal(ready.status, 503);
      assert.equal((await ready.json()).reason, "no_verified_public_grades");
    } else {
      assert.equal(ready.status, 200);
      assert.deepEqual(await ready.json(), { status: "ready" });
    }
  } finally {
    if (child.exitCode === null) child.kill();
    await ended;
    assert.equal(await digestFile(file), expectedDigest, "Host runtime changed DB");
    assert.equal(await digestFile(artifactPath(file)), beforeStats, "Host runtime changed stats");
    for (const suffix of ["-wal", "-shm", "-journal"]) assert.equal(fs.existsSync(file + suffix), false);
  }
}

function mappedPath(stageRoot, dockerFile) {
  tempBoundary(stageRoot);
  contract(path.posix.isAbsolute(dockerFile) && dockerPath(dockerFile, "/") === dockerFile, "mapping requires a resolved Docker path");
  const mapped = path.resolve(stageRoot, ...path.posix.relative("/", dockerFile).split("/"));
  const relative = path.relative(stageRoot, mapped);
  contract(relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative)), "mapped path escaped stage root");
  tempBoundary(mapped);
  return mapped;
}
function contextFiles(ignore) {
  const files = [];
  function visit(relative) {
    for (const entry of fs.readdirSync(path.join(root, relative), { withFileTypes: true })) {
      const file = path.posix.join(relative.replaceAll("\\", "/"), entry.name);
      // Never read the carrier, even through a caller-supplied Dockerfile variant.
      if (entry.name === "PROJECT_STATE.md" || ignored(file, ignore)) continue;
      contract(!entry.isSymbolicLink(), "host context mapping does not support symlinks: " + file);
      if (entry.isDirectory()) visit(file);
      else { contract(entry.isFile(), "context requires ordinary files"); files.push(file); }
    }
  }
  visit("");
  return files.sort();
}
function makeHarness(plan, directory, ignore, python, steps) {
  const contexts = contextFiles(ignore), cases = new Map();
  function paths(name) {
    contract(/^[a-z0-9-]+$/.test(name), "invalid fixture name");
    if (!cases.has(name)) {
      const roots = new Map(plan.stages.map((stage, index) => [stage, path.join(directory, name, "stage-" + index)]));
      const at = (stage, file) => mappedPath(roots.get(stage.name), file);
      cases.set(name, { roots, at, output: at(plan.python, plan.outputDB), proof: at(plan.python, plan.outputProof),
        sourceCopy: at(plan.python, plan.sourceDB), finalDB: at(plan.node, plan.finalDB),
        finalProof: at(plan.node, plan.finalProof), runtimeDB: at(plan.runtime, plan.runtimeDB),
        runtimeCwd: at(plan.runtime, plan.verify.cwd) });
    }
    return cases.get(name);
  }
  function copyFile(source, destination) {
    tempBoundary(destination); fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
  }
  function contextCopy(instruction, target) {
    const item = copy(instruction), selected = item.source === "."
      ? contexts.filter(file => !item.exclude.includes(file)) : [item.source];
    contract(selected.length && selected.every(file => contexts.includes(file)), "mapped COPY input absent/excluded");
    for (const file of selected) {
      const destination = item.source === "." ? path.posix.join(item.target, file) : item.target;
      copyFile(file === "matfinder.db" ? target.input : path.join(root, file), target.at(instruction.stage, destination));
    }
  }
  function stageCopy(instruction, target) {
    const item = copy(instruction), sourceRoot = target.roots.get(item.from);
    contract(sourceRoot, "mapped COPY source stage missing");
    const source = mappedPath(sourceRoot, item.source), destination = target.at(instruction.stage, item.target);
    if (instruction === plan.runtimeCopy) {
      contract(fs.statSync(source).isDirectory(), "finalized application root absent");
      fs.mkdirSync(destination, { recursive: true }); fs.cpSync(source, destination, { recursive: true });
    } else copyFile(source, destination);
  }
  function run(instruction, target, label, requireSuccess = true) {
    if (label) steps.push(label);
    // Translate only path positions proven by dockerPlan; all other literal argv
    // and the exact heredoc body come from this actual Docker RUN instruction.
    const argv = instruction.argv.map((value, index) => instruction.pathArguments.includes(index)
      ? target.at(instruction.stage, dockerPath(value, instruction.cwd)) : value);
    const command = argv[0] === "python" ? python : process.execPath;
    const env = { ...instruction.env };
    if (env.MATFINDER_DB_PATH) env.MATFINDER_DB_PATH = target.at(instruction.stage, dockerPath(env.MATFINDER_DB_PATH, instruction.cwd));
    const result = execute(command, argv.slice(1), instruction.body ?? undefined, target.at(instruction.stage, instruction.cwd), env);
    return requireSuccess ? successful(result, label || "mapped RUN") : result;
  }
  function prepare(input, name) {
    const target = paths(name);
    if (!target.input) {
      target.input = input;
      plan.inputCopies.forEach(instruction => contextCopy(instruction, target));
    } else assert.equal(target.input, input);
    run(plan.copying, target, "copy");
    const prepared = run(plan.prepare, target, "prepare");
    run(plan.validate, target, "validate");
    target.evidence = JSON.parse(fs.readFileSync(target.proof, "utf8"));
    target.runner = lastJSON(prepared.stdout);
    return target;
  }
  function placeFinal(target) {
    if (target.placed) return;
    for (const instruction of plan.node.instructions.filter(item => item.op === "COPY")) {
      if (copy(instruction).from) stageCopy(instruction, target); else contextCopy(instruction, target);
    }
    target.placed = true;
  }
  function finalize(target) {
    placeFinal(target);
    const finalized = lastJSON(run(plan.finalize, target, "finalize").stdout);
    stageCopy(plan.runtimeCopy, target);
    const files = fs.readdirSync(target.runtimeCwd, { recursive: true })
      .filter(file => fs.statSync(path.join(target.runtimeCwd, file)).isFile())
      .map(file => file.replaceAll("\\", "/")).sort();
    assert.deepEqual(files, [...runtimeInputs, "matfinder.db.catalog-stats.json"].sort(), "Unexpected runtime package");
    const verified = lastJSON(run(plan.verify, target, "verify").stdout);
    return { finalized, verified };
  }
  return { paths, prepare, placeFinal, finalize, run };
}
function requestedDockerfile() {
  const args = process.argv.slice(2), known = new Set(["--contract-only", "--dockerfile"]);
  let file = path.join(root, "Dockerfile");
  for (let i = 0; i < args.length; i++) {
    contract(known.has(args[i]), "unsupported test argument: " + args[i]);
    if (args[i] === "--dockerfile") {
      contract(args[i + 1], "--dockerfile requires a Temp fixture");
      file = path.resolve(args[++i]); tempBoundary(file);
      const stat = fs.lstatSync(file);
      contract(stat.isFile() && !stat.isSymbolicLink(), "Dockerfile override must be an ordinary Temp file");
    }
  }
  return fs.readFileSync(file, "utf8");
}

function emptyDemoCases(formal, directory) {
  const { verifyDemoDatabase, verifyDemoContent } = require("./test-release-preflight");
  const { inspectConnection, loadContract } = require("../schema-contract");
  assert.ok(verifyDemoDatabase(formal, inspectConnection) >= loadContract().structure.tables.length);
  for (const [name, sql, expected] of [
    ["private-source", "INSERT INTO evidence_sources(source_fingerprint,source_type,created_at) VALUES('test','unknown','2026-01-01')", /Nonempty demo table: evidence_sources/],
    ["receipt", `INSERT INTO import_batches(import_batch_id,imported_at,input_file_hash,input_file_name,
      imported_record_count,rejected_record_count,status,report_json)
      VALUES('test','2026-01-01','test','test',0,0,'rolled_back','{}')`, /Nonempty demo table: import_batches/],
    ["extra-table", "CREATE TABLE private_notes(message TEXT)", /Invalid demo schema/]
  ]) {
    const file = path.join(directory, "demo-" + name + ".db");
    fs.copyFileSync(formal, file);
    mutation(file, sql);
    assert.throws(() => verifyDemoDatabase(file, inspectConnection), expected);
  }
  const { families } = require("../public/polymer-families");
  const examples = require("../public/assets/explorer/materials.json");
  const check = (f, e) => verifyDemoContent(f, e, families, examples);
  assert.deepEqual(check(structuredClone(families), structuredClone(examples)),
    { families: 7, unverifiedProperties: 42, explorerExamples: 1197 });
  const changed = structuredClone(families);
  changed[0].typicalProperties[0].range = [1, 2];
  assert.throws(() => check(changed, examples), /Unexpected family range/);
  changed[0].typicalProperties[0].familyId = changed[1].familyId;
  assert.throws(() => check(changed, examples), /Incorrect family binding/);
  assert.throws(() => check(families, [examples[1], ...examples.slice(1)]), /Duplicate explorer IDs/);
  assert.throws(() => check(families, examples.slice().reverse()), /Explorer response differs/);
  console.log("Empty demo HOST: physical tables, private source, rollback receipt, schema and learning content PASS");
}

async function main() {
  const docker = requestedDockerfile();
  const ignore = fs.readFileSync(path.join(root, ".dockerignore"), "utf8");
  const plan = dockerPlan(docker);
  contractCases(docker, plan);
  contextGate(ignore);
  assert.throws(() => contextGate(ignore + "\n!matfinder.db.catalog-stats.json\n"), /Context leaked/);
  assert.throws(() => contextGate(ignore + "\n!data/audits/private.csv\n"), /Context leaked/);
  assert.throws(() => contextGate(ignore + "\n!scripts/test-schema-build.js\n"), /Context leaked/);
  assert.throws(() => contextGate(ignore + "\n!package-lock.json\n"), /Context leaked/);
  assert.throws(() => contextGate(ignore + "\nmatfinder.db\n"), /Required context input excluded/);
  if (process.argv.includes("--contract-only")) return;
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  assert.equal(pkg.scripts["test:schema-build"], "node scripts/test-schema-build.js");
  assert.match(pkg.scripts["test:acceptance"], /test:schema-integration\s*&&\s*npm run test:schema-build\s*&&/);
  // No host npm installation: the current application uses only built-ins.
  // A future runtime dependency requires a reviewed host mapping, rather than bypassing it.
  assert.deepEqual(pkg.dependencies || {}, {});
  // SEC-01 browser tests use this pinned dev dependency; Docker omits it.
  assert.deepEqual(pkg.devDependencies || {}, { playwright: "1.63.0" });
  const policy = JSON.parse(fs.readFileSync(path.join(root, "scripts/schema-authority-policy.json"), "utf8"));
  assert.equal(policy.excluded.filter(file => file === "scripts/test-schema-build.js").length, 1);
  assert.ok(!policy.productionFiles.includes("scripts/test-schema-build.js"));
  const authority = guard.audit(root);
  console.log("P3-05/10/13 STATIC: PASS; context/acceptance/authority: PASS " + JSON.stringify(authority));

  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "matfinder-p3-build-"));
  tempBoundary(directory);
  const originalArtifacts = await repositoryArtifacts();
  const python = guard.python(), source = path.join(root, "matfinder.db");
  const sourceDigest = await digestFile(source);
  const steps = [];
  const { paths, prepare, placeFinal, finalize, run } = makeHarness(plan, directory, ignore, python, steps);
  const failureCases = [];
  async function rejectSource(name, input, expected, expectedSteps) {
    const before = await digestFile(input), start = steps.length;
    assert.throws(() => { const target = prepare(input, name); finalize(target); }, expected);
    assert.deepEqual(steps.slice(start), expectedSteps);
    assert.equal(fs.existsSync(artifactPath(paths(name).output)), false);
    assert.equal(await digestFile(input), before);
    failureCases.push(name);
  }
  try {
    const current = prepare(source, "tracked-source");
    assert.equal(current.evidence.sourceDigest, sourceDigest);
    assert.equal(current.evidence.userVersion, 1);
    assert.equal(current.evidence.classification, "current");
    assert.equal(current.evidence.compatible, true);
    const sourceStat = fs.statSync(source), outputStat = fs.statSync(current.output);
    if (sourceStat.ino && outputStat.ino) assert.notDeepEqual([sourceStat.dev, sourceStat.ino], [outputStat.dev, outputStat.ino]);
    if (current.evidence.sourceVersion === 0) assert.notEqual(current.evidence.preparedDigest, sourceDigest);
    const before = await digestFile(current.output), identity = finalize(current);
    assert.equal(await digestFile(current.output), before);
    assert.equal(identity.finalized.datasetDigest, before);
    assert.deepEqual({ ...identity.finalized, status: "runtime-artifact-verified" }, identity.verified);
    await hostRuntime(current.runtimeDB, before, current.runtimeCwd);
    console.log("P3-01/02/03/04/06/09 HOST: PASS " + JSON.stringify({ ...current.evidence,
      policyDigest: identity.verified.policyDigest, formatVersion: identity.verified.formatVersion }));

    const formal = path.join(directory, "formal-source.db");
    bootstrapFixture(formal);
    emptyDemoCases(formal, directory);
    assert.equal(current.evidence.quarantinedSource, sourceDigest === quarantinedDigest);
    if (sourceDigest === quarantinedDigest) {
      assert.equal(current.evidence.materialCount, 0);
      assert.equal(await digestFile(current.runtimeDB), await digestFile(formal),
        "Quarantined source must be replaced by a freshly bootstrapped database");
      assert.equal(loadArtifact(artifactPath(current.runtimeDB)).publicMaterialTotal, 0);
    }
    const already = prepare(formal, "already-v1");
    assert.equal(already.runner.result, "already_current");
    assert.equal(already.evidence.sourceDigest, already.evidence.preparedDigest);
    finalize(already);
    console.log("Already-v1 independent copy / full validation / fresh stats: PASS");

    const release = path.join(directory, "reviewed.db");
    reviewedFixture(release, python);
    const approved = prepare(release, "reviewed");
    assert.equal(approved.evidence.quarantinedSource, false);
    assert.equal(approved.evidence.materialCount, 1);
    assert.equal(approved.evidence.propertyCount, 3);
    finalize(approved);
    assert.equal(await digestFile(approved.runtimeDB), await digestFile(release));
    const reviewedStats = loadArtifact(artifactPath(approved.runtimeDB));
    assert.equal(reviewedStats.publicMaterialTotal, 1);
    assert.equal(reviewedStats.aggregates.verifiedCommercialGrades, 1);
    assert.equal(reviewedStats.aggregates.materialsAwaitingVerification, 0);
    assert.equal(reviewedStats.aggregates.verifiedPropertyDataPoints, 3);
    await hostRuntime(approved.runtimeDB, approved.evidence.preparedDigest, approved.runtimeCwd);
    // Change all references together, so the prefix check is the only failure.
    function renameGrade(id) {
      return "PRAGMA foreign_keys=OFF;" +
        ["materials", "real_material_identities", "material_evidence", "material_property_evidence", "material_certifications"]
          .map(table => `UPDATE ${table} SET material_id='${id}';`).join("") +
        `UPDATE import_entity_links SET entity_id='${id}' WHERE entity_type IN ('material','material_identity');
         UPDATE import_batches SET report_json=json_set(report_json,'$.approvedIds',json_array('${id}'));`;
    }
    for (const [name, sql] of [
      ["gen-prefix", renameGrade("GEN-TEST")],
      ["comm-prefix", renameGrade("comm-test")],
      ["review-only", "UPDATE materials SET catalog_visibility='review'"],
      ["not-imported", "UPDATE materials SET record_origin='generated'"],
      ["legacy-type", "UPDATE materials SET record_type='legacy'"],
      ["outside-scope", "UPDATE materials SET scope_status='out_of_scope'"],
      ["inactive", "UPDATE real_material_identities SET active=0"],
      ["wrong-owner", "UPDATE real_material_identities SET created_by_batch_id='different'"],
      ["wrong-import", "UPDATE import_batches SET import_source='working-copy'"],
      ["rolled-back", "UPDATE import_batches SET status='rolled_back'"],
      ["invalid-report", "UPDATE import_batches SET report_json='not-json'"],
      ["boolean-format", "UPDATE import_batches SET report_json=json_set(report_json,'$.format',json('true'))"],
      ["float-format", "UPDATE import_batches SET report_json=json_set(report_json,'$.format',2.0)"],
      ["missing-location", "UPDATE import_batches SET report_json=json_remove(report_json,'$.claimProvenance')"],
      ["page-drift", "UPDATE import_batches SET report_json=replace(report_json,'\"sourcePage\": \"2\"','\"sourcePage\": \"9\"')"],
      ["value-drift", "UPDATE material_property_evidence SET value_numeric=68 WHERE property_key='tensile_strength'"],
      ["url-drift", "UPDATE evidence_sources SET source_url='https://example.invalid/other.pdf'"],
      ["duplicate-ai-id", "UPDATE import_batches SET report_json=json_set(report_json,'$.externalAiIds'," +
        "json_array(json_extract(report_json,'$.approvedIds[0]'),json_extract(report_json,'$.approvedIds[0]')))"],
      ["wrong-ids", "UPDATE import_batches SET report_json=json_set(report_json,'$.approvedIds',json_array('wrong'))"],
      ["string-ids", "UPDATE import_batches SET report_json=json_set(report_json,'$.approvedIds',json_extract(report_json,'$.approvedIds[0]'))"],
      ["orphan-source", "INSERT INTO evidence_sources(source_fingerprint,source_type,created_at) VALUES('extra','unknown','2026-01-01')"],
      ["orphan-link", "UPDATE import_entity_links SET entity_id='orphan' WHERE entity_type='material'"],
      ["extra-batch", "INSERT INTO import_batches(import_batch_id,imported_at,input_file_hash,input_file_name,imported_record_count,rejected_record_count,status,report_json) VALUES('extra','2026-01-01','test','extra',0,0,'committed','{}')"]
    ]) {
      const input = path.join(directory, name + ".db");
      fs.copyFileSync(release, input);
      mutation(input, sql);
      await rejectSource(name, input, /not a reviewed release/, ["copy", "prepare", "validate"]);
    }
    // Keep all ownership links and the release receipt valid. Public row count
    // alone cannot detect a low-quality grade or a wrongly scoped measurement.
    for (const [name, sql, expected] of [
      ["density-only", "DELETE FROM import_entity_links WHERE entity_type='property_evidence' AND entity_id IN " +
        "(SELECT CAST(id AS TEXT) FROM material_property_evidence WHERE property_key <> 'density');" +
        "DELETE FROM material_property_evidence WHERE property_key <> 'density'", /Unqualified release grade/],
      ["conflicting-strength", "UPDATE material_property_evidence SET property_key='tensile_strength', " +
        "position=1, value_numeric=0.11, unit='GPa' WHERE property_key='yield_strength'", /Unqualified release grade/],
      ["wrong-property-grade", "UPDATE material_property_evidence SET commercial_grade='TEST-ONLY-OTHER' " +
        "WHERE property_key='yield_strength'", /Unqualified release property/]
    ]) {
      const input = path.join(directory, name + ".db");
      fs.copyFileSync(release, input);
      mutation(input, sql);
      // Deliberately rebind only this synthetic fixture so the independent
      // runtime quality check is exercised *after* evidence integrity passes.
      successful(execute(python, ["-B", "-", input], `
import sys, json, sqlite3
sys.path.insert(0, 'scripts')
from catalog_release import evidence_digest
with sqlite3.connect(sys.argv[1]) as db:
    report = json.loads(db.execute("select report_json from import_batches").fetchone()[0])
    ids = {r[0] for t in ("material_evidence","material_property_evidence","material_certifications")
           for r in db.execute("select evidence_fingerprint from " + t)}
    report["claimProvenance"] = {k: v for k, v in report["claimProvenance"].items() if k in ids}
    report["evidenceSha256"] = evidence_digest(db, report)
    db.execute("update import_batches set report_json=?", (json.dumps(report),))
`), "synthetic finalizer evidence");
      await rejectSource(name, input, expected, ["copy", "prepare", "validate", "finalize"]);
      assert.equal(fs.existsSync(paths(name).runtimeDB), false);
    }
    const detached = path.join(directory, "detached.db");
    fs.copyFileSync(formal, detached);
    mutation(detached, "INSERT INTO evidence_sources(source_fingerprint,source_type,created_at) VALUES('extra','unknown','2026-01-01')");
    await rejectSource("empty-with-private-data", detached, /nonempty table/, ["copy", "prepare", "validate"]);
    console.log("Release isolation HOST: fresh empty / single reviewed batch / non-release rejections / exact file set PASS");

    const legacy = path.join(directory, "legacy-source.db");
    fs.copyFileSync(formal, legacy); mutation(legacy, "PRAGMA user_version=0");
    const negative = prepare(legacy, "old-stats");
    finalize(negative);
    const sidecar = artifactPath(negative.runtimeDB), valid = fs.readFileSync(sidecar);
    const artifact = loadArtifact(sidecar);
    for (const [name, change] of [
      ["source-v0-digest", value => { value.datasetDigest = negative.evidence.sourceDigest; }],
      ["wrong-policy", value => { value.policyDigest = "0".repeat(64); }],
      ["wrong-format", value => { value.formatVersion += 1; }]
    ]) {
      const wrong = structuredClone(artifact); change(wrong);
      fs.writeFileSync(sidecar, JSON.stringify(wrong));
      if (name !== "wrong-format") loadArtifact(sidecar); // Prove valid-format negative fixture.
      const result = run(plan.verify, negative, null, false);
      assert.equal(result.status, 1, name);
      assert.ok(!result.stdout.includes('"status":"runtime-artifact-verified"'));
      failureCases.push(name);
    }
    fs.unlinkSync(sidecar);
    assert.equal(run(plan.verify, negative, null, false).status, 1);
    failureCases.push("missing-stats");
    fs.writeFileSync(sidecar, valid);
    run(plan.verify, negative, "verify");
    console.log("P3-07 HOST: valid-format source-v0 identity REJECT; policy/format/missing artifact REJECT");

    for (const [name, sql, expected] of [
      ["drift-source", "ALTER TABLE materials ADD COLUMN p3_rogue TEXT", /structural_drift/],
      ["future-source", "PRAGMA user_version=999", /future_version/],
      ["unsupported-source", "PRAGMA user_version=-1", /version_mismatch/],
      ["prepare-fk-failure", "PRAGMA foreign_keys=OFF; PRAGMA user_version=0; INSERT INTO material_evidence(material_id,source_type,verification_status,confidence_level) VALUES('p3-orphan','unknown','unverified','low')", /integrity\/FK check failed/],
      ["already-v1-fk-failure", "PRAGMA foreign_keys=OFF; INSERT INTO material_evidence(material_id,source_type,verification_status,confidence_level) VALUES('p3-orphan','unknown','unverified','low')", /integrity\/FK check failed/]
    ]) {
      const input = path.join(directory, name + ".db"); fs.copyFileSync(formal, input); mutation(input, sql);
      await rejectSource(name, input, expected,
        name === "prepare-fk-failure" ? ["copy", "prepare"] : name === "already-v1-fk-failure" ? ["copy", "prepare", "validate"] : ["copy"]);
    }
    for (const [name, contents] of [["blank-source", ""], ["corrupt-source", "not SQLite"]]) {
      const input = path.join(directory, name + ".db"); fs.writeFileSync(input, contents);
      await rejectSource(name, input, /unsupported build source|unsupported database header/, ["copy"]);
    }
    const alias = paths("hardlink-output"); fs.mkdirSync(path.dirname(alias.output), { recursive: true });
    fs.linkSync(formal, alias.output);
    const formalDigest = await digestFile(formal);
    assert.throws(() => prepare(formal, "hardlink-output"), /FileExistsError/);
    assert.equal(await digestFile(formal), formalDigest);
    assert.equal(fs.existsSync(alias.proof), false);
    failureCases.push("preexisting-hardlink-output");

    const statsFailure = prepare(formal, "stats-failure");
    placeFinal(statsFailure);
    fs.writeFileSync(statsFailure.finalDB + "-journal", "");
    assert.throws(() => finalize(statsFailure), /side|journal/i);
    assert.equal(fs.existsSync(artifactPath(statsFailure.finalDB)), false);
    fs.unlinkSync(statsFailure.finalDB + "-journal");
    assert.equal(await digestFile(statsFailure.finalDB), statsFailure.evidence.preparedDigest);
    assert.equal(await digestFile(statsFailure.output), statsFailure.evidence.preparedDigest);
    failureCases.push("stats-generation-failure");
    const placementFailure = prepare(formal, "placement-failure");
    const wrongProof = { ...placementFailure.evidence, preparedDigest: "0".repeat(64) };
    fs.writeFileSync(placementFailure.proof, JSON.stringify(wrongProof));
    assert.throws(() => finalize(placementFailure), /Prepared bytes changed during placement/);
    assert.equal(fs.existsSync(artifactPath(placementFailure.finalDB)), false);
    failureCases.push("prepared-placement-mismatch");
    console.log("P3-11/12 HOST failure paths: PASS " + JSON.stringify(failureCases));
    const versions = successful(execute(python, ["-B", "-c", 'import json,sqlite3,sys; print(json.dumps({"python":sys.version.split()[0],"sqlite":sqlite3.sqlite_version}))']), "host versions");
    console.log("HOST versions only: " + versions.stdout.trim() + "; Node " + process.version);
  } finally {
    assert.equal(await digestFile(source), sourceDigest, "P3-01: tracked source modified");
    assert.deepEqual(await repositoryArtifacts(), originalArtifacts, "P3-14: repository DB/stats/bytecode inventory changed");
    tempBoundary(directory); // Validate the resolved target before recursive removal.
    fs.rmSync(directory, { recursive: true, force: true });
  }
  console.log("P3A-BR-01 mapped stage filesystem / actual RUN argv+cwd / downstream COPY: PASS");
  console.log("P3-14 HOST: PASS; P3A HOST/STATIC REGRESSIONS: PASS");
  console.log("P3B IMAGE GATES: NOT EXECUTED — HOST/STATIC SUITE DOES NOT RUN DOCKER");
}
