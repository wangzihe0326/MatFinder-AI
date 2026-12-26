const fs = require("node:fs");
const { OPENAI_TIMEOUT_MS } = require("../api-protection");
const { resolveAiModel, prepareSmokeCheck } = require("../openai-responses");

async function smokeOpenAI() {
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not configured");
  const task = prepareSmokeCheck(resolveAiModel(process.env.OPENAI_MODEL));
  const result = await task(AbortSignal.timeout(OPENAI_TIMEOUT_MS));
  return { ok: true, selectedGroups: result.groups.length };
}

if (require.main === module) {
  loadEnvFile(".env.local");
  smokeOpenAI().then(result => console.log(JSON.stringify(result))).catch(error => {
    console.error(error instanceof SyntaxError ? "Invalid OpenAI response" : error.message);
    process.exitCode = 1;
  });
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  fs.readFileSync(filePath, "utf8")
    .split(/\r?\n/)
    .forEach((line) => {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) return;
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    });
}

module.exports = { smokeOpenAI };
