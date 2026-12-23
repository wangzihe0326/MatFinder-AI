"use strict";

const { ApiError, MAX_PROMPT_BYTES } = require("./api-protection");

const MODEL = "gpt-6-luna";
// Accept only the previous deployment settings as aliases, never as upstream targets.
function resolveAiModel(configured) {
  if (!configured || configured === MODEL ||
      configured === "gpt-4.1-mini" || configured === "gpt-4.1-mini-2025-04-14") {
    return MODEL;
  }
  return null;
}

const paragraph = { type: "string" };
const bullets = { type: "array", items: { type: "string" } };
const analysisFormat = materialFormat("material_analysis", {
  overview: paragraph,
  advantages: bullets,
  limitations: bullets,
  recommendedApplications: bullets
});
const comparisonFormat = materialFormat("material_comparison", {
  keyDifferences: bullets,
  strengthsAndWeaknesses: bullets,
  recommendedUseCases: bullets,
  selectionAdvice: paragraph
});

function materialFormat(name, properties) {
  return {
    type: "json_schema",
    name,
    strict: true,
    schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false }
  };
}

function prepareAnalysis(model, material, language) {
  return prepareResponse(model, analysisFormat, 700, {
    targetLanguage: language === "zh" ? "Simplified Chinese" : "English",
    task: "Explain this polymer material using only the supplied local database fields. Do not invent properties, standards, certifications, numeric values, grades, or applications that are not supported by the provided object. If something is not specified, say so plainly.",
    requiredJsonShape: {
      overview: "one concise paragraph",
      advantages: ["3 to 5 bullets grounded in provided fields"],
      limitations: ["2 to 4 bullets grounded in provided fields or notes"],
      recommendedApplications: ["3 to 5 applications supported by uses, tags, and properties"]
    },
    material
  });
}

function prepareComparison(model, materials, language) {
  return prepareResponse(model, comparisonFormat, 900, {
    targetLanguage: language === "zh" ? "Simplified Chinese" : "English",
    task: "Compare these two polymer materials using only the supplied local database profiles. Do not invent properties, standards, certifications, numeric values, grades, or applications that are not supported by the provided objects. If a difference is not supported by the fields, say it is not specified.",
    requiredJsonShape: {
      keyDifferences: ["3 to 5 bullets comparing provided properties or tags"],
      strengthsAndWeaknesses: ["4 to 6 bullets covering both materials"],
      recommendedUseCases: ["3 to 5 bullets mapping each material to supported uses"],
      selectionAdvice: "one concise paragraph explaining when to choose each material"
    },
    materials
  });
}

// Check the serialized request before admission. Defer I/O until the task runs.
function prepareResponse(model, format, maxOutputTokens, prompt) {
  if (model !== MODEL) throw new ApiError(503, "AI model is unavailable");
  const body = JSON.stringify({
    model,
    store: false,
    reasoning: { effort: "none" },
    temperature: 0.2,
    max_output_tokens: maxOutputTokens,
    instructions: "You are a cautious polymer materials assistant. Explain only from provided source data. Return strict JSON in the requested targetLanguage and do not include markdown.",
    input: JSON.stringify(prompt),
    text: { format, verbosity: "low" }
  });
  if (Buffer.byteLength(body) > MAX_PROMPT_BYTES) {
    throw new ApiError(422, "AI input exceeds size limit");
  }

  return async (signal) => {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
      },
      body
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("OpenAI request failed");
    }
    return parseMaterialResponse(await response.json(), format.schema);
  };
}

function parseMaterialResponse(payload, schema) {
  if (payload?.status !== "completed" || payload.error || payload.incomplete_details ||
      !Array.isArray(payload.output)) {
    throw new Error("Incomplete AI response");
  }

  // Raw HTTP responses can contain reasoning before the final assistant message.
  let text;
  for (const item of payload.output) {
    if (item?.type === "reasoning") continue;
    if (item?.type !== "message" || item.role !== "assistant" || item.status !== "completed" ||
        !Array.isArray(item.content) || !item.content.length ||
        item.content.some(part => part?.type !== "output_text" || typeof part.text !== "string")) {
      throw new Error("Invalid AI output");
    }
    if (item.phase === "commentary") continue;
    if (text !== undefined) throw new Error("Multiple AI answers");
    text = item.content.map(part => part.text).join("");
  }
  if (!text) throw new Error("Missing AI answer");
  const result = JSON.parse(text);
  if (!result || typeof result !== "object" || Array.isArray(result) ||
      Object.keys(result).length !== schema.required.length) {
    throw new Error("Malformed AI response");
  }
  for (const field of schema.required) {
    const value = result[field];
    if (schema.properties[field].type === "string") {
      if (typeof value !== "string" || !value.trim()) throw new Error("Invalid AI paragraph");
    } else {
      if (!Array.isArray(value) || value.some(item => typeof item !== "string")) {
        throw new Error("Invalid AI list");
      }
      result[field] = value.filter(Boolean).slice(0, 6);
    }
  }
  return result;
}

module.exports = { resolveAiModel, prepareAnalysis, prepareComparison };
