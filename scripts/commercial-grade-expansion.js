const { syntheticFixture } = require("./bilingual-material-rules");

// The legacy comm-* key format embeds historical slot strings. Keep them
// only in the primary key. No vendor, product or performance claims are made.
const groups = [
  {
    category: "Plastics", profile: "commodityPlastic",
    slots: ["dow", "lyondellbasell", "sabic", "braskem"],
    codes: ["ldpe", "lldpe", "hdpe", "mdpe", "pp-h", "pp-icp", "pp-r", "gpps", "hips", "pvc-u", "pvc-p", "abs", "san", "asa", "pet-b"]
  },
  {
    category: "Plastics", profile: "engineeringPlastic",
    slots: ["sabic", "basf", "celanese", "dupont"],
    codes: ["pc", "pbt", "pet-e", "pa6", "pa66", "pa12", "pa46", "pa6t", "pom-c", "pom-h", "mppe", "ppo", "tpu", "tpee", "pc-abs", "pc-pbt", "petg", "pctg", "coc", "cop"]
  },
  {
    category: "Plastics", profile: "highPerformancePlastic",
    slots: ["solvay", "victrex", "sabic", "arkema"],
    codes: ["peek", "pekk", "pps", "pei", "ppsu", "pesu", "psu", "lcp", "pai", "tpi", "pbi", "ptfe", "pfa", "fep", "pvdf", "etfe", "ppss", "paek"]
  },
  {
    category: "Elastomers", profile: "elastomer",
    slots: ["dow", "dupont", "kuraray", "teknor-apex"],
    codes: ["nr", "sbr", "nbr", "hnbr", "epdm", "cr", "iir", "vmq", "lsr", "fkm", "ffkm", "fvmq", "tpv", "sbc", "sebs", "tpo", "acm", "eco", "pur-e", "peba", "cope", "aem", "mpu", "csm"]
  },
  {
    category: "Thermosets", profile: "thermoset",
    slots: ["huntsman", "hexcel", "hexion", "olin"],
    codes: ["dgeba", "epn", "cae", "pf", "mf", "uf", "upr", "ve", "bmi", "ce", "bz", "dap", "pur-ts", "si-enc", "emc", "bmc", "smc", "fur"]
  },
  {
    category: "Composites", profile: "composite",
    slots: ["hexcel", "toray", "solvay", "sgl-carbon"],
    codes: ["cf-ep", "gf-ep", "cf-bmi", "cf-peek", "gmt", "lgf-pp", "scf-pa", "bf-ep", "af-pf", "qf-ce", "c-c", "sic-sic", "gf-upr", "nf-pp", "cf-pps", "gf-pps", "cg-hyb", "flax-ep"]
  },
  {
    category: "Foams", profile: "foam",
    slots: ["evonik", "diab", "3m", "armacell"],
    codes: ["pur-f", "fpuf", "eps", "xps", "epp", "epe", "pvc-f", "pet-f", "pmi-f", "pf-f", "si-f", "mf-f", "al-f", "syn-f", "aer-f"]
  },
  {
    category: "Ceramics", profile: "ceramic",
    slots: ["coorstek", "kyocera", "ceramtec", "morgan-advanced-materials"],
    codes: ["al2o3-96", "al2o3-995", "ytzp", "psz", "ssic", "rbsic", "si3n4", "aln", "bn", "b4c", "tib2", "mul", "cord", "ste", "mac", "fs", "slg", "bsg", "ha", "sialon"]
  },
  {
    category: "Metals", profile: "metal",
    slots: ["ryerson", "thyssenkrupp-materials", "kloeckner-metals", "astm-uns"],
    codes: ["1018", "1045", "4140", "4340", "a2", "d2", "h13", "ss304", "ss316l", "17-4ph", "dss2205", "sdss2507", "aa6061", "aa7075", "aa2024", "aa5052", "aa5083", "aa6082", "ti-g2", "ti64", "c110", "c360", "c932", "c172", "az31b", "az91d", "in625", "in718", "c276", "m400", "800h", "cocr", "wha", "tzm", "ta", "zamak3", "gi", "di", "ms300", "invar36", "kov", "es", "sac305", "agc", "niti"]
  },
  {
    category: "Coatings", profile: "coating",
    slots: ["ppg", "akzonobel", "sherwin-williams", "axalta"],
    codes: ["ep-pc", "pe-pc", "pu-tc", "pvdf-c", "ac-c", "alk-c", "zre", "tbc", "ptfe-c", "par-c", "si-c", "pua-c", "ep-ph", "wb-pu", "uv-a", "int-c", "anod", "en"]
  },
  {
    category: "Adhesives", profile: "adhesive",
    slots: ["3m", "henkel", "sika", "h-b-fuller"],
    codes: ["2k-ep", "tgh-ep", "acr-sa", "mma", "ca", "an-tl", "an-rc", "pu-ad", "si-ad", "hm-pa", "hm-eva", "psa-ac", "ag-ep", "tc-ep", "uv-med", "flex-ep", "pf-ad", "cr-ad"]
  },
  {
    category: "Sealants", profile: "sealant",
    slots: ["dow", "sika", "henkel", "bostik"],
    codes: ["ncs", "acs", "pu-cs", "ms-s", "ps-s", "iir-t", "al-s", "fs-s", "fvmq-s", "ep-ss", "an-fs", "tgf-s", "mar-s", "bat-s"]
  },
  {
    category: "Fibers", profile: "fiber",
    slots: ["toray", "dupont", "owens-corning", "teijin"],
    codes: ["cf-sm", "cf-im", "cf-hm", "e-gf", "s-gf", "bf", "p-aramid", "m-aramid", "uhmwpe-f", "pbo-f", "pet-fib", "pa66-fib", "pp-fib", "alfib", "sio2-fib", "ssf", "cuf", "ptfe-f", "pps-f", "lcp-f"]
  }
];

const profiles = {
  commodityPlastic: {density: 1.02, tensile: 28, elongation: 220, tg: -20, tm: 155, maxTemp: 95, dielectric: 2.4, thermal: 0.22, waterAbsorption: 0.3},
  engineeringPlastic: {density: 1.25, tensile: 70, elongation: 80, tg: 100, tm: 240, maxTemp: 135, dielectric: 3.2, thermal: 0.26, waterAbsorption: 0.45},
  highPerformancePlastic: {density: 1.38, tensile: 105, elongation: 35, tg: 185, tm: 335, maxTemp: 230, dielectric: 3.5, thermal: 0.31, waterAbsorption: 0.25},
  elastomer: {density: 1.12, tensile: 16, elongation: 450, tg: -45, tm: null, maxTemp: 130, dielectric: 5, thermal: 0.2, waterAbsorption: 0.7},
  thermoset: {density: 1.25, tensile: 65, elongation: 6, tg: 145, tm: null, maxTemp: 160, dielectric: 4.2, thermal: 0.24, waterAbsorption: 0.5},
  composite: {density: 1.55, tensile: 480, elongation: 2, tg: 130, tm: null, maxTemp: 160, dielectric: 4.5, thermal: 0.55, waterAbsorption: 0.25},
  foam: {density: 0.08, tensile: 1.4, elongation: 20, tg: null, tm: null, maxTemp: 95, dielectric: 2.3, thermal: 0.04, waterAbsorption: 1},
  ceramic: {density: 3.6, tensile: 260, elongation: 1, tg: null, tm: 1700, maxTemp: 1000, dielectric: 8, thermal: 14, waterAbsorption: 0.02},
  metal: {density: 7.8, tensile: 520, elongation: 18, tg: null, tm: 1450, maxTemp: 450, dielectric: null, thermal: 35, waterAbsorption: 0},
  coating: {density: 1.35, tensile: 24, elongation: 35, tg: 70, tm: null, maxTemp: 150, dielectric: 4, thermal: 0.3, waterAbsorption: 0.2},
  adhesive: {density: 1.18, tensile: 28, elongation: 8, tg: 80, tm: null, maxTemp: 120, dielectric: 4.2, thermal: 0.25, waterAbsorption: 0.4},
  sealant: {density: 1.22, tensile: 4, elongation: 350, tg: -45, tm: null, maxTemp: 120, dielectric: 4.5, thermal: 0.22, waterAbsorption: 0.35},
  fiber: {density: 1.44, tensile: 1800, elongation: 3, tg: null, tm: null, maxTemp: 180, dielectric: 4, thermal: 1.2, waterAbsorption: 0.1}
};

const variants = [
  {code: "STD", tensileMult: 1, elongationMult: 1, densityMult: 1, temperatureAdd: 0},
  {code: "HS", tensileMult: 1.28, elongationMult: 0.55, densityMult: 1.08, temperatureAdd: 10},
  {code: "FR", tensileMult: 0.95, elongationMult: 0.8, densityMult: 1.02, temperatureAdd: 5},
  {code: "CR", tensileMult: 0.9, elongationMult: 0.9, densityMult: 1.04, temperatureAdd: 8},
  {code: "UV", tensileMult: 0.92, elongationMult: 1.05, densityMult: 1.01, temperatureAdd: 3},
  {code: "MED", tensileMult: 0.88, elongationMult: 1.1, densityMult: 1, temperatureAdd: 0}
];

module.exports = groups.flatMap((group) => group.codes.flatMap((code) =>
  group.slots.flatMap((slot, index) => variants.map((variant) => {
    const id = ["comm", group.category.toLowerCase(), code, slot, variant.code, index].join("-");
    return makeEntry(id, group.category, profiles[group.profile], variant);
  }))
));

function makeEntry(id, category, profile, variant) {
  const density = round((profile.density + densityAdjustment(category, variant.code)) * variant.densityMult, 2);
  const tensile = round(profile.tensile * variant.tensileMult * categoryStrengthFactor(category, variant.code), 1);
  const elongation = round(clamp(profile.elongation * variant.elongationMult, 0.5, 850), 1);
  const maxTemp = round(profile.maxTemp + variant.temperatureAdd + categoryTemperatureBonus(category, variant.code), 0);
  return syntheticFixture({
    id, category,
    density,
    tensile_strength: tensile,
    flexural_strength: round(tensile * flexuralFactor(category), 1),
    elongation,
    glass_transition_temperature: profile.tg,
    melting_temperature: profile.tm,
    max_temperature: maxTemp,
    continuous_use_temperature: maxTemp,
    thermal_conductivity: round(profile.thermal * thermalFactor(category, variant.code), 2),
    dielectric_constant: profile.dielectric === null ? null : round(profile.dielectric + dielectricAdjustment(category, variant.code), 2),
    water_absorption: round(clamp(profile.waterAbsorption * waterFactor(category, variant.code), 0, 8), 2)
  });
}

function round(value, digits = 2) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function categoryStrengthFactor(category, code) {
  if (category === "Foams" && code === "HS") return 1.8;
  if (category === "Fibers" && code === "HS") return 1.35;
  if (category === "Adhesives" && code === "MED") return 0.8;
  return 1;
}

function densityAdjustment(category, code) {
  if (code === "HS" && ["Plastics", "Composites"].includes(category)) return 0.12;
  if (code === "FR") return 0.08;
  if (code === "CR" && category === "Metals") return 0.2;
  return 0;
}

function categoryTemperatureBonus(category, code) {
  if (code === "FR") return 5;
  if (code === "CR" && ["Metals", "Ceramics", "Coatings"].includes(category)) return 20;
  return 0;
}

function flexuralFactor(category) {
  if (category === "Metals") return 1.05;
  if (category === "Ceramics") return 1.25;
  if (category === "Fibers") return 0.9;
  if (category === "Foams") return 1.2;
  return 1.45;
}

function thermalFactor(category, code) {
  if (category === "Metals") return code === "CR" ? 0.85 : 1;
  if (category === "Ceramics") return code === "HS" ? 1.15 : 1;
  if (category === "Fibers") return code === "HS" ? 1.8 : 1;
  if (category === "Foams") return code === "FR" ? 0.9 : 1;
  return code === "HS" ? 1.25 : 1;
}

function dielectricAdjustment(category, code) {
  if (category === "Metals") return 0;
  if (code === "FR") return 0.2;
  if (code === "HS" && category === "Fibers") return 0.4;
  return 0;
}

function waterFactor(category, code) {
  if (code === "CR") return 0.65;
  if (["Sealants", "Coatings"].includes(category)) return 0.55;
  if (category === "Foams") return code === "UV" ? 0.45 : 1.2;
  return 1;
}
