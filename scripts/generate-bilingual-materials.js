const fs = require("node:fs");
const path = require("node:path");

const { generateBilingualMaterials } = require("./bilingual-material-rules");
const { readMaterials } = require("./read-materials-sqlite");

// This offline snapshot may contain quarantined fixtures. Use only for
// isolated review and testing. Deployment must use the reviewed catalogue.

if (process.argv.length !== 4) {
  throw new Error("Usage: npm run bilingual:materials -- <input-db> <new-snapshot.json>");
}
const inputPath = path.resolve(process.argv[2]);
const outputPath = path.resolve(process.argv[3]);
if (fs.existsSync(outputPath)) throw new Error("Snapshot target must be new.");

const materials = readMaterials(inputPath);
const bilingualMaterials = generateBilingualMaterials(materials);
const fixtures = bilingualMaterials.filter((row) => row.record_origin === "generated");
if (fixtures.some((row) => row.catalog_visibility !== "admin_only" ||
    row.evidence?.identity?.verificationStatus !== "quarantined")) {
  throw new Error("Refusing to write unquarantined synthetic data.");
}

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(bilingualMaterials, null, 2)}\n`, { encoding: "utf8", flag: "wx" });

const qualityCounts = bilingualMaterials.reduce((counts, item) => {
  const quality = item.translation_quality || item.translation_status || "partial";
  counts[quality] = (counts[quality] || 0) + 1;
  return counts;
}, {});

console.log(`Generated bilingual material snapshot: ${outputPath}`);
console.log(`Materials: ${bilingualMaterials.length}`);
console.log("Synthetic fixtures (isolated tests only):", fixtures.length);
console.log(`Translation quality: ${JSON.stringify(qualityCounts)}`);
