const { syntheticFixture } = require("./bilingual-material-rules");

// The historical base and variant slugs are needed to reproduce gen-* IDs.
// Keep descriptive claims out of both the formulas and the fixture labels.
const groups = [
  {
    // polymer
    bases: [
      ["polycarbonate", "Engineering plastic", 1.2, 147, null, 125, 65, 110, 3, 0.25, 0.4],
      ["polybutylene-terephthalate", "Engineering plastic", 1.31, 50, 225, 130, 58, 80, 3.2, 0.25, 0.4],
      ["polyamide-6", "Engineering plastic", 1.14, 50, 220, 120, 75, 90, 3.8, 0.25, 0.4],
      ["polyamide-66", "Engineering plastic", 1.14, 55, 260, 140, 82, 70, 3.9, 0.25, 0.4],
      ["polyoxymethylene", "Engineering plastic", 1.41, -60, 175, 105, 70, 40, 3.7, 0.25, 0.4],
      ["polyphenylene-sulfide", "High-performance plastic", 1.35, 90, 285, 220, 80, 3, 3.2, 0.25, 0.4],
      ["polyether-ether-ketone", "High-performance plastic", 1.3, 143, 343, 250, 100, 35, 3.3, 0.25, 0.4],
      ["polyetherimide", "High-performance plastic", 1.27, 217, null, 170, 105, 60, 3.15, 0.25, 0.4],
      ["polysulfone", "High-performance plastic", 1.24, 185, null, 160, 75, 50, 3.1, 0.25, 0.4],
      ["polyphenylsulfone", "High-performance plastic", 1.29, 220, null, 180, 75, 70, 3.4, 0.25, 0.4],
      ["polyethersulfone", "High-performance plastic", 1.37, 225, null, 180, 85, 40, 3.5, 0.25, 0.4],
      ["liquid-crystal-polymer", "High-performance plastic", 1.4, 120, 280, 240, 150, 3, 3.4, 0.25, 0.4],
      ["polyamide-imide", "High-performance plastic", 1.42, 280, null, 250, 150, 8, 4.2, 0.25, 0.4],
      ["thermoplastic-polyimide", "High-performance plastic", 1.34, 250, 388, 240, 100, 40, 3.2, 0.25, 0.4],
      ["polybenzimidazole", "High-performance plastic", 1.3, 425, null, 300, 160, 3, 3.9, 0.25, 0.4],
      ["polyethylene-terephthalate", "Thermoplastics", 1.38, 76, 255, 120, 60, 130, 3.2, 0.25, 0.4],
      ["polypropylene", "Thermoplastics", 0.9, -10, 165, 105, 35, 500, 2.2, 0.25, 0.4],
      ["high-density-polyethylene", "Thermoplastics", 0.95, -120, 130, 90, 31, 700, 2.3, 0.25, 0.4],
      ["acrylonitrile-butadiene-styrene", "Engineering plastic", 1.05, 105, null, 90, 43, 25, 2.8, 0.25, 0.4],
      ["acrylonitrile-styrene-acrylate", "Engineering plastic", 1.07, 105, null, 95, 45, 25, 2.8, 0.25, 0.4],
      ["polymethyl-methacrylate", "Engineering plastic", 1.18, 105, null, 90, 70, 5, 3.2, 0.25, 0.4],
      ["cyclo-olefin-polymer", "Engineering plastic", 1.02, 138, null, 125, 60, 30, 2.35, 0.25, 0.4],
      ["thermoplastic-polyurethane", "Elastomers", 1.18, -40, 165, 90, 35, 500, 6, 0.25, 0.4],
      ["ethylene-tetrafluoroethylene", "Fluoropolymer", 1.7, 110, 270, 150, 45, 300, 2.6, 0.25, 0.4],
      ["perfluoroalkoxy-alkane", "Fluoropolymer", 2.15, 90, 305, 260, 25, 300, 2.1, 0.25, 0.4]
    ],
    variants: [
      {slug: "unfilled-molding-grade", tensileMult: 1, elongationMult: 1},
      {slug: "glass-fiber-10-reinforced-grade", densityAdd: 0.08, tensileMult: 1.45, flexuralMult: 1.6, elongationMult: 0.45, tempAdd: 5},
      {slug: "glass-fiber-20-reinforced-grade", densityAdd: 0.16, tensileMult: 1.85, flexuralMult: 2.1, elongationMult: 0.28, tempAdd: 10},
      {slug: "glass-fiber-30-reinforced-grade", densityAdd: 0.24, tensileMult: 2.25, flexuralMult: 2.6, elongationMult: 0.18, tempAdd: 15},
      {slug: "carbon-fiber-20-reinforced-grade", densityAdd: 0.12, tensileMult: 2.05, flexuralMult: 2.35, elongationMult: 0.2, tempAdd: 15, thermalMult: 1.8},
      {slug: "mineral-filled-dimensional-stability-grade", densityAdd: 0.22, tensileMult: 1.25, flexuralMult: 1.55, elongationMult: 0.35, tempAdd: 8},
      {slug: "flame-retardant-electrical-grade", tempAdd: 5, dielectricAdd: 0.15},
      {slug: "impact-modified-tough-grade", tensileMult: 0.9, elongationMult: 1.8},
      {slug: "uv-stabilized-outdoor-grade", tempAdd: 3},
      {slug: "conductive-antistatic-grade", densityAdd: 0.05, tensileMult: 1.05, dielectricAdd: 1.8}
    ]
  },
  {
    // thermoset
    bases: [
      ["epoxy-resin", "Thermosets", 1.2, 110, null, 130, 70, 4, 3.8, 0.22, 0.5],
      ["phenolic-resin", "Thermosets", 1.35, 160, null, 180, 55, 2, 3.8, 0.22, 0.5],
      ["melamine-formaldehyde", "Thermosets", 1.5, 120, null, 140, 60, 2, 3.8, 0.22, 0.5],
      ["urea-formaldehyde", "Thermosets", 1.45, 80, null, 100, 45, 2, 3.8, 0.22, 0.5],
      ["unsaturated-polyester-resin", "Thermosets", 1.25, 100, null, 120, 65, 3, 3.8, 0.22, 0.5],
      ["vinyl-ester-resin", "Thermosets", 1.12, 120, null, 140, 75, 4, 3.8, 0.22, 0.5],
      ["bismaleimide-resin", "Thermosets", 1.28, 210, null, 230, 95, 2, 3.8, 0.22, 0.5],
      ["cyanate-ester-resin", "Thermosets", 1.22, 200, null, 220, 85, 2, 3.8, 0.22, 0.5],
      ["polyurethane-thermoset", "Thermosets", 1.15, 80, null, 100, 45, 80, 3.8, 0.22, 0.5],
      ["silicone-thermoset", "Thermosets", 1.1, 160, null, 180, 7, 250, 3.8, 0.22, 0.5]
    ],
    variants: [
      {slug: "general-casting-grade", tensileMult: 1},
      {slug: "glass-filled-molding-grade", densityAdd: 0.18, tensileMult: 1.6, flexuralMult: 1.8, elongationMult: 0.45, tempAdd: 10},
      {slug: "mineral-filled-low-shrink-grade", densityAdd: 0.25, tensileMult: 1.25, elongationMult: 0.55},
      {slug: "flame-retardant-electrical-grade", tempAdd: 8},
      {slug: "high-temperature-post-cured-grade", tensileMult: 1.1, tempAdd: 35},
      {slug: "toughened-adhesive-grade", tensileMult: 0.95, elongationMult: 2},
      {slug: "low-viscosity-infusion-grade", tensileMult: 0.92},
      {slug: "thermally-conductive-potting-grade", densityAdd: 0.35, dielectricAdd: 0.5, thermalMult: 5}
    ]
  },
  {
    // elastomer
    bases: [
      ["natural-rubber", "Rubber", 0.93, -45, null, 70, 25, 650, 4.5, 0.18, 0.5],
      ["styrene-butadiene-rubber", "Rubber", 0.94, -45, null, 80, 18, 550, 4.5, 0.18, 0.5],
      ["nitrile-rubber", "Rubber", 1, -45, null, 110, 18, 400, 4.5, 0.18, 0.5],
      ["hydrogenated-nitrile-rubber", "Rubber", 1, -45, null, 150, 24, 350, 4.5, 0.18, 0.5],
      ["ethylene-propylene-diene-rubber", "Rubber", 0.86, -45, null, 150, 12, 500, 4.5, 0.18, 0.5],
      ["fluoroelastomer", "Elastomers", 1.85, -45, null, 200, 14, 250, 4.5, 0.18, 0.5],
      ["perfluoroelastomer", "Elastomers", 1.95, -45, null, 300, 12, 160, 4.5, 0.18, 0.5],
      ["silicone-rubber", "Rubber", 1.12, -45, null, 200, 9, 450, 4.5, 0.18, 0.5],
      ["fluorosilicone-rubber", "Rubber", 1.45, -45, null, 175, 9, 220, 4.5, 0.18, 0.5],
      ["chloroprene-rubber", "Rubber", 1.23, -45, null, 120, 18, 400, 4.5, 0.18, 0.5],
      ["butyl-rubber", "Rubber", 0.92, -45, null, 120, 12, 650, 4.5, 0.18, 0.5],
      ["thermoplastic-vulcanizate", "Elastomers", 0.97, -45, null, 125, 8, 450, 4.5, 0.18, 0.5],
      ["thermoplastic-elastomer-styrenic", "Elastomers", 0.93, -45, null, 80, 6, 700, 4.5, 0.18, 0.5],
      ["polyether-block-amide", "Elastomers", 1.02, -45, null, 100, 35, 400, 4.5, 0.18, 0.5]
    ],
    variants: [
      {slug: "standard-hardness-grade"},
      {slug: "soft-40-shore-a-grade", tensileMult: 0.8, elongationMult: 1.25},
      {slug: "hard-80-shore-a-grade", tensileMult: 1.15, elongationMult: 0.65},
      {slug: "fabric-reinforced-diaphragm-grade", tensileMult: 1.5, elongationMult: 0.45},
      {slug: "conductive-esd-grade", densityAdd: 0.08, elongationMult: 0.8, dielectricAdd: 8},
      {slug: "food-contact-sealing-grade", tensileMult: 0.95},
      {slug: "low-temperature-flexible-grade", elongationMult: 1.15, tempAdd: -5},
      {slug: "high-temperature-post-cured-grade", elongationMult: 0.85, tempAdd: 25}
    ]
  },
  {
    // metal
    bases: [
      ["aluminum-1050", "Metals", 2.71, null, 660, 120, 90, 35, null, 80, 0],
      ["aluminum-2024", "Metals", 2.78, null, 500, 150, 470, 18, null, 80, 0],
      ["aluminum-5052", "Metals", 2.68, null, 607, 150, 230, 12, null, 80, 0],
      ["aluminum-6061", "Metals", 2.7, null, 582, 150, 310, 12, null, 80, 0],
      ["aluminum-7075", "Metals", 2.81, null, 477, 120, 570, 11, null, 80, 0],
      ["magnesium-az31b", "Metals", 1.78, null, 630, 120, 260, 15, null, 80, 0],
      ["titanium-grade-2", "Metals", 4.51, null, 1668, 315, 345, 20, null, 80, 0],
      ["titanium-grade-5-ti-6al-4v", "Metals", 4.43, null, 1604, 350, 950, 14, null, 80, 0],
      ["stainless-steel-304", "Metals", 8, null, 1400, 425, 515, 40, null, 80, 0],
      ["stainless-steel-316l", "Metals", 8, null, 1375, 425, 485, 40, null, 80, 0],
      ["stainless-steel-17-4ph", "Metals", 7.75, null, 1400, 315, 1100, 10, null, 80, 0],
      ["carbon-steel-a36", "Metals", 7.85, null, 1450, 400, 400, 20, null, 80, 0],
      ["alloy-steel-4140", "Metals", 7.85, null, 1415, 425, 900, 18, null, 80, 0],
      ["tool-steel-d2", "Metals", 7.7, null, 1420, 450, 1900, 2, null, 80, 0],
      ["copper-c110", "Metals", 8.94, null, 1085, 200, 220, 35, null, 200, 0],
      ["brass-c360", "Metals", 8.5, null, 900, 200, 360, 25, null, 80, 0],
      ["bronze-c932", "Metals", 8.8, null, 950, 250, 240, 10, null, 200, 0],
      ["nickel-alloy-625", "Metals", 8.44, null, 1290, 650, 930, 30, null, 80, 0],
      ["nickel-alloy-718", "Metals", 8.19, null, 1260, 650, 1240, 12, null, 80, 0],
      ["zinc-alloy-za-8", "Metals", 6.3, null, 390, 100, 280, 8, null, 80, 0]
    ],
    variants: [
      {slug: "annealed-sheet-grade", tensileMult: 0.8, elongationMult: 1.6},
      {slug: "cold-worked-high-strength-grade", tensileMult: 1.25, elongationMult: 0.55},
      {slug: "precision-machined-bar-grade", tensileMult: 1},
      {slug: "welded-fabrication-grade", tensileMult: 0.95},
      {slug: "additive-manufacturing-powder-grade", tensileMult: 1.05, elongationMult: 0.85},
      {slug: "corrosion-resistant-passivated-grade", tensileMult: 0.98}
    ]
  },
  {
    // ceramic
    bases: [
      ["alumina-96", "Ceramics", 3.75, null, 2000, 1500, 300, 1, 8.8, 20, 0.02],
      ["alumina-99-5", "Ceramics", 3.9, null, 2100, 1600, 330, 1, 9.4, 20, 0.02],
      ["zirconia-y-tzp", "Ceramics", 6.05, null, 1500, 1000, 900, 1, 28, 20, 0.02],
      ["silicon-nitride", "Ceramics", 3.25, null, 1700, 1200, 750, 1, 7.8, 20, 0.02],
      ["silicon-carbide", "Ceramics", 3.15, null, 1900, 1400, 450, 1, 9.7, 120, 0.02],
      ["boron-carbide", "Ceramics", 2.52, null, 1500, 1000, 350, 1, 10, 20, 0.02],
      ["aluminum-nitride", "Ceramics", 3.3, null, 1500, 1000, 300, 1, 8.9, 120, 0.02],
      ["mullite-ceramic", "Ceramics", 2.8, null, 1900, 1400, 180, 1, 6.5, 20, 0.02],
      ["cordierite-ceramic", "Ceramics", 2.5, null, 1700, 1200, 120, 1, 5, 20, 0.02],
      ["macor-machinable-glass-ceramic", "Ceramics", 2.52, null, 1300, 800, 94, 1, 6, 20, 0.02],
      ["fused-silica", "Ceramics", 2.2, null, 1500, 1000, 50, 1, 3.8, 20, 0.02],
      ["porcelain-electrical-ceramic", "Ceramics", 2.4, null, 1500, 1000, 80, 1, 6, 20, 0.02]
    ],
    variants: [
      {slug: "dense-sintered-grade", tensileMult: 1},
      {slug: "porous-thermal-insulation-grade", densityMult: 0.55, tensileMult: 0.25, thermalMult: 0.15},
      {slug: "precision-ground-wear-grade", tensileMult: 1.1},
      {slug: "metallized-electrical-grade", tensileMult: 0.95},
      {slug: "thermal-shock-resistant-grade", tensileMult: 0.9}
    ]
  },
  {
    // composite
    bases: [
      ["carbon-fiber-epoxy-laminate", "Composites", 1.55, null, null, 150, 900, 1.5, 8, 0.5, 0.3],
      ["glass-fiber-epoxy-laminate", "Composites", 1.9, null, null, 140, 450, 2, 4.5, 0.5, 0.3],
      ["aramid-fiber-epoxy-laminate", "Composites", 1.38, null, null, 130, 650, 2.5, 8, 0.5, 0.3],
      ["carbon-fiber-peek-composite", "Composites", 1.45, null, null, 250, 1000, 1.2, 8, 0.5, 0.3],
      ["glass-mat-thermoplastic-composite", "Composites", 1.25, null, null, 120, 180, 3, 8, 0.5, 0.3],
      ["sheet-molding-compound", "Composites", 1.85, null, null, 160, 150, 1.5, 8, 0.5, 0.3],
      ["bulk-molding-compound", "Composites", 1.9, null, null, 160, 100, 1, 4.5, 0.5, 0.3],
      ["basalt-fiber-composite", "Composites", 1.95, null, null, 180, 550, 2, 8, 0.5, 0.3],
      ["wood-plastic-composite", "Composites", 1.15, null, null, 90, 35, 2, 8, 0.5, 0.3],
      ["ceramic-matrix-composite", "Composites", 2.6, null, null, 1000, 250, 0.5, 8, 0.5, 0.3]
    ],
    variants: [
      {slug: "quasi-isotropic-laminate", tensileMult: 0.9},
      {slug: "unidirectional-high-stiffness-grade", tensileMult: 1.35, elongationMult: 0.8},
      {slug: "woven-fabric-impact-grade", tensileMult: 0.85, elongationMult: 1.2},
      {slug: "fire-retardant-rail-grade", tensileMult: 0.82},
      {slug: "marine-corrosion-resistant-grade", tensileMult: 0.88},
      {slug: "high-temperature-tooling-grade", tempAdd: 50}
    ]
  },
  {
    // foam
    bases: [
      ["rigid-polyurethane-foam", "Foams", 0.06, null, null, 110, 1.2, 5, 2.5, 0.04, 2],
      ["flexible-polyurethane-foam", "Foams", 0.04, null, null, 90, 0.5, 120, 2.5, 0.04, 2],
      ["expanded-polystyrene-foam", "Foams", 0.03, null, null, 75, 0.7, 5, 2.5, 0.04, 2],
      ["extruded-polystyrene-foam", "Foams", 0.04, null, null, 75, 1, 5, 2.5, 0.04, 0.2],
      ["pvc-structural-foam", "Foams", 0.12, null, null, 80, 3, 15, 2.5, 0.04, 0.2],
      ["pmi-structural-foam", "Foams", 0.08, null, null, 180, 2.5, 10, 2.5, 0.04, 2],
      ["silicone-foam", "Foams", 0.25, null, null, 200, 1, 80, 2.5, 0.04, 2],
      ["aluminum-foam", "Foams", 0.45, null, null, 300, 6, 5, 2.5, 0.04, 2]
    ],
    variants: [
      {slug: "low-density-grade", densityMult: 0.65, tensileMult: 0.55},
      {slug: "medium-density-grade", densityMult: 1},
      {slug: "high-density-load-bearing-grade", densityMult: 1.8, tensileMult: 2.2},
      {slug: "flame-retardant-grade", tempAdd: 5},
      {slug: "closed-cell-waterproof-grade", waterMult: 0.2},
      {slug: "thermally-insulating-grade", thermalMult: 0.75}
    ]
  },
  {
    // adhesiveSealantCoating
    bases: [
      ["two-part-epoxy-adhesive", "Adhesives", 1.18, null, null, 120, 35, 4, 4, 0.25, 0.4],
      ["toughened-acrylic-adhesive", "Adhesives", 1.05, null, null, 100, 25, 30, 4, 0.25, 0.4],
      ["cyanoacrylate-adhesive", "Adhesives", 1.1, null, null, 80, 20, 3, 4, 0.25, 0.4],
      ["anaerobic-threadlocker", "Adhesives", 1.08, null, null, 150, 12, 5, 4, 0.25, 0.4],
      ["silicone-sealant", "Sealants", 1.15, null, null, 200, 3, 250, 4, 0.25, 0.4],
      ["polyurethane-sealant", "Sealants", 1.2, null, null, 90, 5, 400, 4, 0.25, 0.4],
      ["polysulfide-sealant", "Sealants", 1.45, null, null, 120, 3, 250, 4, 0.25, 0.4],
      ["butyl-sealant-tape", "Sealants", 1.35, null, null, 90, 2, 500, 4, 0.25, 0.4],
      ["epoxy-powder-coating", "Coatings", 1.45, 80, null, 120, 25, 5, 4, 0.25, 0.4],
      ["polyurethane-coating", "Coatings", 1.2, 70, null, 110, 20, 80, 4, 0.25, 0.4],
      ["fluoropolymer-coating", "Coatings", 1.6, 160, null, 200, 18, 50, 4, 0.25, 0.4],
      ["ceramic-thermal-barrier-coating", "Coatings", 3.2, 960, null, 1000, 30, 1, 4, 1.5, 0.4]
    ],
    variants: [
      {slug: "general-purpose-grade", tensileMult: 1},
      {slug: "fast-cure-production-grade", tensileMult: 0.95},
      {slug: "high-temperature-grade", tempAdd: 45},
      {slug: "flexible-movement-grade", tensileMult: 0.75, elongationMult: 2.5},
      {slug: "chemical-resistant-grade"},
      {slug: "electrically-insulating-grade", dielectricAdd: 1},
      {slug: "thermally-conductive-grade", densityAdd: 0.5, thermalMult: 8},
      {slug: "flame-retardant-grade"}
    ]
  },
  {
    // specialty
    bases: [
      ["aerogel-blanket", "Specialty materials", 0.16, null, null, 650, 0.5, 5, null, 5, 0.5],
      ["graphite-sheet-thermal-spreader", "Specialty materials", 1.8, null, null, 400, 20, 2, null, 5, 0.5],
      ["mica-electrical-insulation-sheet", "Specialty materials", 2.8, null, null, 600, 150, 1, 5, 0.3, 0.5],
      ["ptc-ceramic-heater-material", "Specialty materials", 5, null, null, 250, 60, 1, 5, 5, 0.5],
      ["phase-change-thermal-pad", "Specialty materials", 1.6, null, null, 120, 2, 80, null, 5, 0.5],
      ["emi-shielding-fabric", "Specialty materials", 0.35, null, null, 120, 40, 15, null, 0.3, 0.5],
      ["syntactic-epoxy-buoyancy-material", "Specialty materials", 0.65, null, null, 100, 35, 3, null, 0.3, 0.5],
      ["intumescent-fire-protection-material", "Specialty materials", 1.25, null, null, 300, 5, 20, null, 0.3, 0.5],
      ["shape-memory-polymer", "Specialty materials", 1.1, null, null, 90, 35, 100, null, 0.3, 0.5],
      ["magnetorheological-elastomer", "Specialty materials", 2.2, null, null, 120, 4, 80, null, 0.3, 0.5]
    ],
    variants: [
      {slug: "standard-grade", tensileMult: 1},
      {slug: "thin-film-grade", densityMult: 0.9, tensileMult: 0.8},
      {slug: "high-temperature-grade", tempAdd: 80},
      {slug: "flexible-sheet-grade", elongationMult: 2},
      {slug: "electrical-insulation-grade", dielectricAdd: 2},
      {slug: "water-resistant-encapsulated-grade", waterMult: 0.25}
    ]
  }
];

module.exports = groups.flatMap(({ bases, variants }) => bases.flatMap((base) =>
  variants.map((variant) => makeEntry(base, variant))
));

function makeEntry(base, variant) {
  const [key, type, densityBase, tg, tm, temperature, strength, strain, permittivity, thermal, water] = base;
  const id = ["gen", slug(type), key, variant.slug].join("-");
  const category = {
    "Engineering plastic": "Plastics", "High-performance plastic": "Plastics",
    Thermoplastics: "Plastics", Fluoropolymer: "Plastics", Rubber: "Elastomers"
  }[type] || type;
  const density = round((densityBase + (variant.densityAdd || 0)) * (variant.densityMult || 1), 2);
  const tensile = round(strength * (variant.tensileMult || 1) + (variant.tensileAdd || 0), 1);
  const flexural = round(strength * 1.45 * (variant.flexuralMult || variant.tensileMult || 1), 1);
  const elongation = round(clamp(strain * (variant.elongationMult || 1), 1, 900), 1);
  const maxTemp = round(temperature + (variant.tempAdd || 0), 0);
  const dielectric = round(permittivity === null ? null : permittivity + (variant.dielectricAdd || 0), 2);
  return syntheticFixture({
    id, category,
    density,
    tensile_strength: tensile,
    flexural_strength: flexural,
    elongation,
    glass_transition_temperature: tg,
    melting_temperature: tm,
    continuous_use_temperature: maxTemp,
    max_temperature: maxTemp,
    thermal_conductivity: round((thermal || 0.22) * (variant.thermalMult || 1), 2),
    dielectric_constant: dielectric,
    water_absorption: round(clamp((water ?? 0.4) * (variant.waterMult || 1), 0.01, 8), 2)
  });
}

function slug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 2) {
  if (value === null || value === undefined) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
