(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MatFinderPolymerFamilies = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  const RANGE_NOTICE = {
    en: "No source-reviewed numeric range has been entered. Typical family ranges must not be used as commercial-grade values.",
    zh: "尚未录入经来源复核的数值范围。材料家族典型范围不得作为具体商业牌号数值使用。"
  };

  // General reading only. A DSC example or a source's overview table does
  // not set a numerical range for a whole family.
  const guides = {
    "PF-ABS": [
      { sourceTitle: "NETZSCH · ABS", sourceUrl: "https://analyzing-testing.netzsch.com/en/polymers-netzsch-com/commodity-thermoplastics/abs-acrylonitrile-butadiene-styrene-copolymer/" }
    ],
    "PF-PC": [
      { sourceTitle: "NETZSCH · PC", sourceUrl: "https://analyzing-testing.netzsch.com/en-US/polymers-netzsch-com/engineering-thermoplastics/pc-polycarbonate" }
    ],
    "PF-PA66": [
      { sourceTitle: "NETZSCH · PA66", sourceUrl: "https://analyzing-testing.netzsch.com/en-US/polymers-netzsch-com/engineering-thermoplastics/pa6-6-polyamide-6-6/" }
    ],
    "PF-POM": [
      { sourceTitle: "NETZSCH · POM-H", sourceUrl: "https://analyzing-testing.netzsch.com/en/polymers-netzsch-com/engineering-thermoplastics/pom-homo-polyoxymethylene-homopolymer" },
      { sourceTitle: "NETZSCH · POM-C", sourceUrl: "https://analyzing-testing.netzsch.com/en-US/polymers-netzsch-com/engineering-thermoplastics/pom-copo-polyoxymethylene-copolymer" }
    ],
    "PF-PP": [
      { sourceTitle: "NETZSCH · iPP", sourceUrl: "https://analyzing-testing.netzsch.com/en/polymers-netzsch-com/commodity-thermoplastics/pp-isotactic-polypropylene" }
    ],
    "PF-PEEK": [
      { sourceTitle: "NETZSCH · PEEK", sourceUrl: "https://analyzing-testing.netzsch.com/en/polymers-netzsch-com/high-temperature-resistant-thermoplastics/peek-polyetheretherketone" }
    ],
    "PF-TPU": [
      { sourceTitle: "NETZSCH · TPU", sourceUrl: "https://analyzing-testing.netzsch.com/en-US/polymers-netzsch-com/thermoplastic-elastomers/tpu-thermoplastic-urethane-elastomer" }
    ]
  };

  const typicalPropertyKeys = [
    "density",
    "tensile_strength",
    "glass_transition_temperature",
    "melting_temperature",
    "heat_deflection_temperature",
    "continuous_use_temperature"
  ];

  const families = [
    {
      familyId: "PF-ABS",
      canonicalName: "Acrylonitrile Butadiene Styrene",
      chineseName: "丙烯腈-丁二烯-苯乙烯共聚物",
      abbreviations: ["ABS"],
      polymerType: "Thermoplastic",
      description: {
        en: "A thermoplastic family made from acrylonitrile, butadiene, and styrene components.",
        zh: "由丙烯腈、丁二烯和苯乙烯组分构成的热塑性高分子材料家族。"
      },
      advantages: ["Balanced toughness and processability", "Commonly modified for appearance or impact performance"],
      limitations: ["Performance depends strongly on formulation and grade", "Weathering performance requires grade-specific verification"],
      commonApplications: ["Housings", "Consumer products", "Interior components"],
      processingMethods: ["Injection molding", "Extrusion"],
      modificationMethods: ["Impact modification", "Flame-retardant formulation", "Reinforcement"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-PC",
      canonicalName: "Polycarbonate",
      chineseName: "聚碳酸酯",
      abbreviations: ["PC"],
      polymerType: "Thermoplastic",
      description: {
        en: "A thermoplastic family whose polymer backbone contains carbonate groups.",
        zh: "分子主链含碳酸酯基团的热塑性高分子材料家族。"
      },
      advantages: ["Known for toughness", "Transparent grades are available"],
      limitations: ["Chemical compatibility is grade- and environment-dependent", "Processing and moisture control require grade-specific guidance"],
      commonApplications: ["Protective components", "Optical parts", "Electrical housings"],
      processingMethods: ["Injection molding", "Extrusion", "Thermoforming"],
      modificationMethods: ["UV stabilization", "Flame-retardant formulation", "Glass-fiber reinforcement"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-PA66",
      canonicalName: "Polyamide 66",
      chineseName: "聚酰胺66",
      abbreviations: ["PA66", "Nylon 66"],
      polymerType: "Thermoplastic",
      description: {
        en: "A polyamide family commonly identified by the 66 monomer carbon-number convention.",
        zh: "按单体碳原子数命名的聚酰胺材料家族，通常称为聚酰胺66。"
      },
      advantages: ["Mechanical and wear performance can be useful in engineering parts", "Reinforced grades are widely used"],
      limitations: ["Moisture conditioning can change properties", "All design values require grade-specific conditioning and test evidence"],
      commonApplications: ["Mechanical components", "Electrical parts", "Under-hood components"],
      processingMethods: ["Injection molding", "Extrusion"],
      modificationMethods: ["Glass-fiber reinforcement", "Impact modification", "Heat stabilization"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-POM",
      canonicalName: "Polyoxymethylene",
      chineseName: "聚甲醛",
      abbreviations: ["POM", "Acetal"],
      polymerType: "Thermoplastic",
      description: {
        en: "An acetal thermoplastic family based on repeating oxymethylene units.",
        zh: "以重复氧亚甲基单元为基础的缩醛类热塑性高分子材料家族。"
      },
      advantages: ["Often selected for dimensional and sliding applications", "Good processability for precision parts"],
      limitations: ["Chemical and thermal limits must be checked for the exact grade", "Combustion and processing controls require supplier guidance"],
      commonApplications: ["Gears", "Bearings", "Precision mechanisms"],
      processingMethods: ["Injection molding", "Extrusion"],
      modificationMethods: ["Lubricated formulation", "Impact modification", "Reinforcement"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-PP",
      canonicalName: "Polypropylene",
      chineseName: "聚丙烯",
      abbreviations: ["PP"],
      polymerType: "Thermoplastic",
      description: {
        en: "A polyolefin thermoplastic family produced from propylene.",
        zh: "以丙烯为单体制得的聚烯烃热塑性高分子材料家族。"
      },
      advantages: ["Low-density family", "Broad processing and modification options"],
      limitations: ["Impact, weathering, and heat performance vary substantially by grade", "Compliance claims require independent grade-level evidence"],
      commonApplications: ["Packaging", "Household products", "Automotive components"],
      processingMethods: ["Injection molding", "Extrusion", "Blow molding", "Thermoforming"],
      modificationMethods: ["Mineral filling", "Glass-fiber reinforcement", "Impact modification", "UV stabilization"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-PEEK",
      canonicalName: "Polyether Ether Ketone",
      chineseName: "聚醚醚酮",
      abbreviations: ["PEEK"],
      polymerType: "High-performance thermoplastic",
      description: {
        en: "An aromatic high-performance thermoplastic family containing ether and ketone linkages.",
        zh: "主链含芳香环、醚键和酮键的高性能热塑性高分子材料家族。"
      },
      advantages: ["Designed for demanding thermal and mechanical environments", "Reinforced and unreinforced grades exist"],
      limitations: ["Processing requirements are demanding", "Suitability and compliance must be established from the exact grade evidence"],
      commonApplications: ["Aerospace components", "Electrical components", "Industrial parts"],
      processingMethods: ["Injection molding", "Extrusion", "Compression molding"],
      modificationMethods: ["Carbon-fiber reinforcement", "Glass-fiber reinforcement", "Bearing formulations"],
      verificationStatus: "unverified"
    },
    {
      familyId: "PF-TPU",
      canonicalName: "Thermoplastic Polyurethane",
      chineseName: "热塑性聚氨酯弹性体",
      abbreviations: ["TPU"],
      polymerType: "Thermoplastic elastomer",
      description: {
        en: "A thermoplastic elastomer family based on polyurethane chemistry.",
        zh: "基于聚氨酯化学体系的热塑性弹性体材料家族。"
      },
      advantages: ["Elastic grades with thermoplastic processing are available", "Formulations cover different hardness and application needs"],
      limitations: ["Hydrolysis, weathering, and temperature behavior depend on chemistry and grade", "Hardness alone does not establish full performance"],
      commonApplications: ["Flexible components", "Cable jackets", "Seals", "Footwear"],
      processingMethods: ["Injection molding", "Extrusion"],
      modificationMethods: ["Hardness adjustment", "Hydrolysis stabilization", "UV stabilization", "Reinforcement"],
      verificationStatus: "unverified"
    }
  ].map((family) => ({
    ...family,
    entityType: "polymer_family",
    typicalProperties: typicalPropertyKeys.map(propertyKey => ({
      familyId: family.familyId, propertyKey, range: null, unit: null, source: null, verificationStatus: "unverified",
      note: { ...RANGE_NOTICE }
    })),
    learningSources: guides[family.familyId],
    recommendationEligible: false,
    typicalRangeWarning: RANGE_NOTICE
  }));

  const thermalTerms = {
    tg: {
      label: "Tg",
      en: "Glass transition temperature describes a transition in amorphous regions; it is not a melting temperature or a load-bearing limit.",
      zh: "Tg（玻璃化转变温度）描述非晶区域的转变，不等同于熔点，也不等同于承载条件下的耐热上限。"
    },
    tm: {
      label: "Tm",
      en: "Melting temperature applies to crystalline regions; fully amorphous polymers do not have a crystalline melting point.",
      zh: "Tm（熔融温度）对应结晶区域的熔融；完全非晶聚合物不存在结晶熔点。"
    },
    hdt: {
      label: "HDT",
      en: "Heat deflection temperature is a test result measured under a specified load and method, so the standard and condition are essential.",
      zh: "HDT（热变形温度）是在规定载荷和方法下得到的测试结果，因此测试标准与条件不可缺失。"
    }
  };

  // Display vocabulary only. Keep the catalog payload and its evidence
  // status independent of the language used in the learning library.
  const familyTermsZh = {
    "Thermoplastic": "热塑性塑料",
    "High-performance thermoplastic": "高性能热塑性塑料",
    "Thermoplastic elastomer": "热塑性弹性体",
    "Balanced toughness and processability": "韧性和加工性较均衡",
    "Commonly modified for appearance or impact performance": "常通过改性改善外观或抗冲击性能",
    "Known for toughness": "以韧性见长",
    "Transparent grades are available": "有透明牌号可选",
    "Mechanical and wear performance can be useful in engineering parts": "力学与耐磨性能适用于部分工程零件",
    "Reinforced grades are widely used": "增强牌号应用广泛",
    "Often selected for dimensional and sliding applications": "常用于对尺寸稳定性或滑动性能有要求的场合",
    "Good processability for precision parts": "适合加工精密部件",
    "Low-density family": "密度较低",
    "Broad processing and modification options": "加工和改性方式多样",
    "Designed for demanding thermal and mechanical environments": "面向对耐热和力学性能要求较高的环境",
    "Reinforced and unreinforced grades exist": "有增强和未增强牌号可选",
    "Elastic grades with thermoplastic processing are available": "有可热塑加工的弹性牌号",
    "Formulations cover different hardness and application needs": "可通过配方调整适应不同硬度和用途",
    "Performance depends strongly on formulation and grade": "性能受配方和牌号影响较大",
    "Weathering performance requires grade-specific verification": "耐候性需按具体牌号核实",
    "Chemical compatibility is grade- and environment-dependent": "化学相容性取决于牌号和使用环境",
    "Processing and moisture control require grade-specific guidance": "加工和水分控制须遵循具体牌号的指导要求",
    "Moisture conditioning can change properties": "调湿处理可能改变性能",
    "All design values require grade-specific conditioning and test evidence": "设计取值须有具体牌号的调湿条件和试验依据",
    "Chemical and thermal limits must be checked for the exact grade": "耐化学性和耐热限值须按具体牌号核实",
    "Combustion and processing controls require supplier guidance": "燃烧与加工控制须遵循供应商指导",
    "Impact, weathering, and heat performance vary substantially by grade": "不同牌号的抗冲击、耐候和耐热性能差异较大",
    "Compliance claims require independent grade-level evidence": "合规声明须有具体牌号的独立证据",
    "Processing requirements are demanding": "加工要求较高",
    "Suitability and compliance must be established from the exact grade evidence": "适用性和合规性须根据具体牌号的证据判断",
    "Hydrolysis, weathering, and temperature behavior depend on chemistry and grade": "耐水解、耐候和温度特性取决于化学组成和牌号",
    "Hardness alone does not establish full performance": "仅凭硬度无法判断完整性能",
    "Housings": "外壳", "Consumer products": "消费品", "Interior components": "内饰件",
    "Protective components": "防护部件", "Optical parts": "光学件", "Electrical housings": "电气外壳",
    "Mechanical components": "机械部件", "Electrical parts": "电气零件", "Under-hood components": "发动机舱部件",
    "Gears": "齿轮", "Bearings": "轴承", "Precision mechanisms": "精密机构",
    "Packaging": "包装", "Household products": "家居用品", "Automotive components": "汽车部件",
    "Aerospace components": "航空航天部件", "Electrical components": "电气部件", "Industrial parts": "工业零件",
    "Flexible components": "柔性部件", "Cable jackets": "电缆护套", "Seals": "密封件", "Footwear": "鞋材",
    "Injection molding": "注塑", "Extrusion": "挤出", "Thermoforming": "热成型",
    "Blow molding": "吹塑", "Compression molding": "模压",
    "Impact modification": "抗冲击改性", "Flame-retardant formulation": "阻燃配方", "Reinforcement": "增强改性",
    "UV stabilization": "紫外线稳定处理", "Glass-fiber reinforcement": "玻璃纤维增强", "Heat stabilization": "热稳定处理",
    "Lubricated formulation": "润滑配方", "Mineral filling": "矿物填充", "Carbon-fiber reinforcement": "碳纤维增强",
    "Bearing formulations": "轴承用配方", "Hardness adjustment": "硬度调节", "Hydrolysis stabilization": "耐水解改性"
  };

  const propertyNames = {
    density: ["密度", "Density"],
    tensile_strength: ["拉伸强度", "Tensile strength"],
    glass_transition_temperature: ["玻璃化转变温度", "Glass transition temperature"],
    melting_temperature: ["熔融温度", "Melting temperature"],
    heat_deflection_temperature: ["热变形温度", "Heat deflection temperature"],
    continuous_use_temperature: ["连续使用温度", "Continuous use temperature"]
  };

  function familyTerm(text, language) {
    return language === "zh" && Object.hasOwn(familyTermsZh, text) ? familyTermsZh[text] : text;
  }

  function propertyName(key, language) {
    const names = Object.hasOwn(propertyNames, key) ? propertyNames[key] : ["其他性能", "Other property"];
    return names[language === "zh" ? 0 : 1];
  }

  // Educational comparisons adapted from the cited CC BY 4.0 articles.
  // Keep the reported samples paired with their variables. Do not aggregate
  // these rows into ranges or attach them to catalog/grade evidence objects.
  function familyStudies(id, language) {
    const label = (zh, en) => language === "zh" ? zh : en;
    const sample = label("样品", "Sample");
    const strength = label("拉伸强度 (MPa)", "Tensile strength (MPa)");
    const studies = [];
    function add(authors, doi, location, title, context, columns, rows) {
      studies.push({ authors, doi, location, title, context, columns, rows });
    }
    function injection(material, glass, mold, pressure, rows) {
      const metric = glass ? "Tg" : "Tm";
      const standard = glass ? "ISO 11357-2:2020" : "ISO 11357-3:2018";
      add("T. Takayama & Y. Nagasawa (2024)", "10.3390/polym16141956", glass ? "§2.3 · Tables 1–3" : "§2.3 · Tables 1, 2, 4",
        label("注塑温度与" + (glass ? "玻璃化转变中点" : "熔融峰温度"),
          "Injection temperature and " + (glass ? "glass transition midpoint" : "melting peak")),
        material + " · " + standard + label(
          "。注塑件表层切片，模温 " + mold + " °C，保压 " + pressure + " MPa。DSC 从 −40 升至 230 °C，10 K/min，氮气 50 mL/min。",
          ". Surface slices from molded parts. Mold " + mold + " °C, holding pressure " + pressure + " MPa. DSC from −40 to 230 °C at 10 K/min under nitrogen at 50 mL/min."),
        [label("注塑温度 (°C)", "Injection (°C)"), metric + " (°C)"], rows);
    }
    switch (id) {
      case "PF-ABS": {
        injection("ABS", true, 70, 56, [[250, "105.0"], [270, "104.4"], [290, "102.3"]]);
        const authors = "S. Residori et al. (2022)";
        const doi = "10.3390/nano12122064";
        const filler = label("磨短碳纤维 (wt%)", "Milled carbon fiber (wt%)");
        add(authors, doi, "§2.3.2 · Table 4", label("压塑试片的实测密度", "Measured density of compression moldings"),
          label("CM_ABS 系列，ASTM D792，23 °C 乙醇浸渍。选取实测均值，不使用理论密度。",
            "CM_ABS series. ASTM D792, ethanol immersion at 23 °C. Measured means, excluding calculated densities."),
          [filler, label("密度 (g/cm³)", "Density (g/cm³)")], [[0, "1.040"], [10, "1.081"], [20, "1.130"], [30, "1.177"]]);
        add(authors, doi, "§2.3.9 · Table 8", label("打印件的热变形温度", "Heat deflection of printed parts"),
          label("3D_ABS 系列，ISO 75-2 A 法，1.80 MPa。升温速率 120 ± 10 °C/h，挠度 0.25 mm。每组 3 件，± 依原表。",
            "3D_ABS series. ISO 75-2 method A at 1.80 MPa, 120 ± 10 °C/h to 0.25 mm deflection. Three specimens per group, ± as reported."),
          [filler, "HDT (°C)"], [[0, "90.3 ± 3.6"], [20, "88.7 ± 4.0"]]);
        break;
      }
      case "PF-PC":
        injection("LV-PC", true, 90, 70, [[280, "144.6"], [290, "145.1"], [300, "143.9"]]);
        add("D. Akgümüş (2026)", "10.3390/polym18161998", "§2 · Tables 2, 5",
          label("网格填充率与拉伸应力", "Grid infill and tensile stress"),
          label("FDM 打印，喷嘴 280 °C，热床 120 °C，拉伸速度 5 mm/min。列出文中应力均值与标准差，不作实心注塑件强度。",
            "FDM with a 280 °C nozzle and 120 °C bed. Tensile speed 5 mm/min. Mean stress ± SD for printed specimens only."),
          [label("填充率", "Infill"), label("拉伸应力 (MPa)", "Stress (MPa)")],
          [["30%", "17.49 ± 0.87"], ["60%", "24.86 ± 1.24"]]);
        break;
      case "PF-PA66":
        add("M. Ceviz (2025)", "10.3390/polym17202753", "§2 · Figure 2c",
          label("镍铬粉添加量与拉伸强度", "NiCr loading and tensile strength"),
          label("原料与添加 NiCr 80/20 的热压板，厚 4 mm。ASTM D638-00，室温，1 mm/min。数值为文中约数。",
            "Neat and NiCr 80/20 filled compression moldings, 4 mm thick. ASTM D638-00 at room temperature and 1 mm/min. Approximate results."),
          ["NiCr (wt%)", strength], [[0, "≈60.9"], [2, "≈62.5"], [5, "≈72.4"], [8, "≈77.8"]]);
        break;
      case "PF-POM":
        injection("POM", false, 60, 70, [[210, "165.1"], [220, "165.2"], [230, "166.0"]]);
        break;
      case "PF-PP": {
        injection(label("均聚 PP", "PP homopolymer"), false, 50, 56, [[210, "153.7"], [230, "158.1"], [250, "157.8"]]);
        add("P. J. Freudenthaler et al. (2022)", "10.3390/polym14235232", "§3.2–3.3 · §4.3",
          label("管材用原生嵌段共聚物的密度", "Density of virgin block copolymers for pipes"),
          label("ISO 1183-1 去离子水浸渍。取自注塑试样浇口侧肩部，调节条件为 23 °C、50% RH、3–5 天。该温度是调节温度。",
            "ISO 1183-1 immersion in deionized water. Gate-side shoulders of molded specimens conditioned for 3–5 days at 23 °C and 50% RH. Bath temperature unspecified."),
          [sample, label("密度 (g/cm³)", "Density (g/cm³)")], [["PP-1", "0.9123"], ["PP-2", "0.9109"]]);
        add("M. Gahleitner, T. Pham & D. Machl (2023)", "10.3390/polym15244692", "§2 · Tables 1, 4",
          label("无规共聚物的熔融峰与热变形温度", "Melting peak and heat deflection of random copolymers"),
          label("未添加聚乙烯改性剂的两种基料。Tm 按 ISO 11357-3 C2，用 5 mg 样品以 10 °C/min 二次升温。HDT 按 ISO 75-B，0.45 MPa，注塑试条 80 × 10 × 4 mm。",
            "Two base resins without PE modifiers. Tm by ISO 11357-3 C2, 5 mg, second heating at 10 °C/min. HDT by ISO 75-B at 0.45 MPa on 80 × 10 × 4 mm molded bars."),
          [sample, "Tm (°C)", "HDT (°C)"], [["PPR1", 143, 65], ["PPR2", 139, 60]]);
        break;
      }
      case "PF-PEEK":
        add("S. Rajendran et al. (2026)", "10.3390/polym18141694", "§2.1 · Tables 1, 2",
          label("同一打印工艺下的四次拉伸试验", "Four tensile runs at the same print settings"),
          label("只取试验中心点。FDM 填充率 80%，喷嘴 400 °C，热床 140 °C，150 °C 退火 1 h。ASTM D638 I 型，2 mm/min。每行是 3 件均值。",
            "Center runs only. FDM at 80% infill, 400 °C nozzle and 140 °C bed, annealed for 1 h at 150 °C. ASTM D638 Type I, 2 mm/min. Each row averages three specimens."),
          [label("试验编号", "Run"), strength], [[11, "37.85"], [15, "39.54"], [16, "41.25"], [18, "42.38"]]);
        break;
      case "PF-TPU":
        add("J. Oh et al. (2022)", "10.3390/polym14102033", "§2.4 · Tables 1, 3",
          label("软段与硬段的热转变", "Soft and hard segment transitions"),
          label("生物基聚酯多元醇试样，硬段质量分数依次为 38.8%、22.3%、13.3%。DSC 约 6 mg，−80 至 230 °C，10 °C/min，按第二次扫描读数。未列测试标准。",
            "Read soft segment and hard segment transitions separately. The three bio-based TPU samples contain 38.8%, 22.3% and 13.3% hard segments respectively. DSC, about 6 mg, −80 to 230 °C at 10 °C/min, second scan. No test standard specified."),
          [sample, label("软段 Tg (°C)", "Soft Tg (°C)"), label("硬段 Tg (°C)", "Hard Tg (°C)"), label("硬段 Tm (°C)", "Hard Tm (°C)")],
          [["TPU-1", "-4.86", "93.57", "133.25"], ["TPU-2", "-10.93", "89.33", "131.22"], ["TPU-3", "-18.54", "86.18", "130.80"]]);
        break;
    }
    return studies;
  }

  // A learning range can only be shown alongside its own citation and test
  // context. An empty or unreviewed property never inherits another's source.
  function reviewedRange(property) {
    if (!property || typeof property !== "object") return null;
    const { range, unit, materialState, testStandard, testCondition, source } = property;
    if (property.verificationStatus !== "verified" || !Object.hasOwn(propertyNames, property.propertyKey) ||
        !Array.isArray(range) || range.length !== 2 || !Number.isFinite(range[0]) || !Number.isFinite(range[1]) ||
        range[0] >= range[1] ||
        ![unit, materialState, testStandard, testCondition, source?.sourceTitle, source?.sourceUrl]
          .every(value => typeof value === "string" && value.trim())) return null;
    const density = property.propertyKey === "density";
    const strength = property.propertyKey === "tensile_strength";
    const units = density ? ["g/cm³", "g/cm3", "kg/m³", "kg/m3"] : strength ? ["MPa", "GPa"] : ["°C", "degC"];
    if (!units.includes(unit) || (density || strength ? range[0] <= 0 : range[0] < -273.15)) return null;
    if (!/^https?:\/\/[^/\\\s?#]/i.test(source.sourceUrl) || /[\s\\]/.test(source.sourceUrl)) return null;
    try {
      const url = new URL(source.sourceUrl);
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
      return { value: range.join("–") + " " + unit, context: [materialState, testStandard, testCondition].join(" · "),
        title: source.sourceTitle, url: url.href };
    } catch {
      return null;
    }
  }

  // Project the six expected slots even when the response is incomplete.
  // Never pick the first of conflicting rows or reuse a different family's data.
  function familyRanges(family) {
    const known = families.some(item => item.familyId === family.familyId);
    const rows = known && Array.isArray(family.typicalProperties) ? family.typicalProperties : [];
    return typicalPropertyKeys.map(propertyKey => {
      const matches = rows.filter(row => row?.propertyKey === propertyKey);
      const row = matches.length === 1 ? matches[0] : null;
      const source = row?.source;
      const scoped = row && row.familyId === family.familyId &&
        (source?.familyId === undefined || source.familyId === family.familyId) &&
        (source?.propertyKey === undefined || source.propertyKey === propertyKey);
      return { propertyKey, reviewed: scoped ? reviewedRange(row) : null };
    });
  }

  function familyDisplayName(family, language) {
    const name = language === "zh" ? family.chineseName : family.canonicalName;
    return name + " (" + (family.abbreviations || []).join(" / ") + ")";
  }

  function normalize(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  }

  function normalizeTitle(value) {
    return normalize(value.normalize("NFKC")).replace(/\s*([()/])\s*/g, "$1");
  }

  function matchesFamily(family, rawQuery) {
    const query = normalize(rawQuery);
    if (!query) return true;
    // A copied bilingual card title must match the full identity, aliases included.
    if (/[()（）]/.test(query)) {
      const title = normalizeTitle(query);
      return ["zh", "en"].some(language => normalizeTitle(familyDisplayName(family, language)) === title);
    }
    const identityTokens = new Set([
      family.canonicalName,
      family.chineseName,
      ...(family.abbreviations || [])
    ].flatMap((value) => normalize(value).split(/[^a-z0-9\u3400-\u9fff]+/i)).filter(Boolean));
    if (/^[a-z0-9+.-]{1,6}$/i.test(query)) return identityTokens.has(query);
    const text = normalize([
      family.canonicalName,
      family.chineseName,
      ...(family.abbreviations || []),
      family.polymerType,
      familyTerm(family.polymerType, "zh"),
      family.description?.en,
      family.description?.zh,
      ...(family.commonApplications || []).flatMap(item => [item, familyTerm(item, "zh")])
    ].join(" "));
    return query.split(/\s+/).every((token) => text.includes(token));
  }

  return { families, thermalTerms, matchesFamily, RANGE_NOTICE, familyTerm, familyDisplayName,
    propertyName, reviewedRange, familyRanges, familyStudies };
});
