(function () {
  const requirementParseCache = new Map();
  const unsupportedConstraintDefinitions = [
    {
      code: "certification",
      patterns: [/\bcertification\b/i, /\bregulatory compliance\b/i, /食品接触|认证|合规/],
      label: "certification or regulatory compliance",
      zh: "认证或法规合规"
    },
    {
      code: "specific_chemical",
      patterns: [/浓硫酸|硫酸|盐酸|硝酸|氢氟酸|烧碱|氢氧化钠|溶剂浓度|sulfuric acid|hydrochloric acid|nitric acid|hydrofluoric acid|chemical concentration/i],
      label: "chemical identity and concentration compatibility",
      zh: "具体化学介质及浓度相容性"
    },
    {
      code: "compression_set",
      patterns: [/压缩永久变形|压缩形变|compression set|permanent compression/i],
      label: "compression-set performance",
      zh: "压缩永久变形性能"
    },
    {
      code: "commercial",
      patterns: [/价格|报价|成本|供应商|采购|库存|交期|起订量|牌号|price|quote|supplier|availability|lead time|moq|purchas/i],
      label: "supplier, grade, price, availability, or lead time",
      zh: "供应商、牌号、价格、库存或交期"
    },
    {
      code: "bom",
      patterns: [/\bbom\b/i, /物料清单|完整材料清单|每个部件|用量|生产\s*\d+|制造\s*\d+|需要哪些材料/i],
      label: "product BOM and quantity planning",
      zh: "产品 BOM 与用量计划"
    },
    {
      code: "test_method",
      patterns: [/测试方法|试验方法|检测标准|test method|test standard/i],
      label: "test method and specimen conditions",
      zh: "测试方法与试样条件"
    }
  ];


  // Normalize dimensions explicitly. An absent, unrelated or unfamiliar unit is never
  // treated as an implicit unit on either side of an engineering comparison.
  const engineeringUnits = [
    ["degC", /°\s*c|deg(?:ree)?s?\s*c(?:elsius)?|celsius|c|摄氏度|度/i, value => value],
    ["degC", /°\s*f|deg(?:ree)?s?\s*f(?:ahrenheit)?|fahrenheit|f|华氏度/i, value => (value - 32) * 5 / 9],
    ["degC", /kelvin|k|开尔文/i, value => value - 273.15],
    ["MPa", /mpa|兆帕(?:斯卡)?|n\s*\/\s*mm\^?2/i, value => value],
    ["MPa", /gpa|吉帕(?:斯卡)?/i, value => value * 1000],
    ["MPa", /kpa|千帕/i, value => value / 1000],
    ["MPa", /psi/i, value => value * 0.006894757293168],
    ["g/cm3", /g\s*\/\s*cm\^?3|g\s*\/\s*ml|克每立方厘米/i, value => value],
    ["g/cm3", /kg\s*\/\s*m\^?3|(?:公斤|千克)每立方米/i, value => value / 1000],
    ["kJ/m2", /kj\s*\/\s*m\^?2/i, value => value],
    ["kJ/m2", /j\s*\/\s*m\^?2/i, value => value / 1000],
    ["W/(m·K)", /w\s*\/\s*(?:\(\s*m[\s·*]*k\s*\)|m[\s·*]*k)/i, value => value],
    ["%", /%|percent/i, value => value]
  ];
  const unitPatterns = engineeringUnits.map(([target, pattern, convert]) =>
    [target, new RegExp("^(?:" + pattern.source + ")$", "i"), convert]
  );

  function convertEngineeringValue(value, unit, targetUnit) {
    const text = String(value ?? "").trim();
    if (typeof value !== "number" && (typeof value !== "string" || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text))) return null;
    const normalized = String(unit ?? "").normalize("NFKC").trim();
    const entry = unitPatterns.find(([target, pattern]) => target === targetUnit && pattern.test(normalized));
    if (!entry) return null;
    const [, , convert] = entry;
    const converted = convert(Number(text));
    if (!Number.isFinite(converted) || (targetUnit === "degC" && converted < -273.15)) return null;
    return Number(converted.toPrecision(14));
  }

  // Specific tests precede generic service-temperature words. A pressure is not
  // intrinsically a tensile strength, and a temperature is not intrinsically a CUT.
  const hdtPattern = /热变形(?:温度)?|heat (?:deflection|distortion) temperature|(?<![a-z])hdt(?![a-z])/i;
  const yieldStrengthPattern = /(?:拉伸\s*)?屈服\s*(?:拉伸\s*)?(?:应力|强度)|拉伸\s*屈服(?!\s*(?:应变|伸长|延伸))|拉伸(?:应力|强度)\s*[（(]\s*屈服\s*[)）]|\b(?:tensile[-_\s]+)?yield[-_\s]+(?:stress|strength)(?![a-z])|\btensile[-_\s]+(?:strength|stress)[-_\s]+at[-_\s]+(?:the[-_\s]+)?yield(?![a-z])/i;
  const yieldStrengthTerms = new RegExp(yieldStrengthPattern.source, "gi");
  function removeYieldStrengthTerms(text) {
    return String(text ?? "").replace(yieldStrengthTerms, " ");
  }
  const engineeringProperties = [
    ["hdt", "hdt", "heat deflection temperature", "degC", hdtPattern],
    ["tg", "glass_transition_temperature", "glass transition temperature", "degC", /玻璃化(?:转变)?温度|glass[- ]transition(?: temperature)?|(?<![a-z])tg(?![a-z])/i],
    ["tm", "melting_temperature", "melting temperature", "degC", /熔点|熔融温度|melting (?:point|temperature)|(?<![a-z])tm(?![a-z])/i],
    ["processTemperature", "processing_temperature", "processing temperature", "degC", /(?:注塑|成型|加工|模具|挤出|熔体)(?:加工)?温度|(?:processing|injection(?: molding)?|melt|mould|mold) temperature/i],
    ["flexuralModulus", "flexural_modulus", "flexural modulus", "MPa", /(?:弯曲|抗弯)(?:弹性)?模量|(?:flexural|bending) modulus/i],
    ["flexuralStrength", "flexural_strength", "flexural strength", "MPa", /(?:弯曲|抗弯)强度|(?:flexural|bending) strength/i],
    ["tensileModulus", "tensile_modulus", "tensile modulus", "MPa", /拉伸(?:弹性)?模量|tensile modulus/i],
    ["compressiveStrength", "compressive_strength", "compressive strength", "MPa", /(?:压缩|抗压)强度|compress(?:ive|ion) strength/i],
    ["yieldStrength", "yield_strength", "yield strength", "MPa", yieldStrengthPattern],
    ["strength", "tensile_strength", "tensile strength", "MPa", /(?:拉伸|抗拉)(?:应力|强度)|tensile (?:strength|stress)|(?<![a-z])ts(?![a-z])/i],
    ["impact", "impact_strength", "impact strength", "kJ/m2", /抗?冲击(?:强度|韧性)|impact (?:strength|resistance)/i],
    ["lightweight", "density", "density", "g/cm3", /密度|\bdensity\b/i],
    ["elongation", "elongation", "elongation", "%", /(?:断裂)?伸长率|\belongation(?: at break)?\b/i],
    ["waterAbsorption", "water_absorption", "water absorption", "%", /吸水率|\bwater absorption\b/i],
    ["thermalConductivity", "thermal_conductivity", "thermal conductivity", "W/(m·K)", /(?:热导|导热)率|\bthermal conductivity\b/i],
    ["heat", "continuous_use_temperature", "continuous use temperature", "degC",
      /(?:长期|连续)(?:连续)?(?:使用|工作|服役|耐受|耐)?(?:温度|高温|温)?|(?:使用|工作|服役|运行)温度|耐温|耐热|高温|\b(?:(?:continuous|long[- ]term)(?:[- ](?:service|use|operating|working))?(?: temperature)?|(?:operating|working|service|use) temperature|operating(?= from)|heat[- ]resistant|cut)\b/i]
  ];
  const propertyPattern = new RegExp(engineeringProperties.map(entry => "(" + entry[4].source + ")").join("|"), "gi");
  const standardPattern = /(?<![a-z0-9])(?:ASTM|ISO(?!\s*10993)|IEC|DIN|GB\/T|SAE|JIS|EN|UL(?!\s*94))\s*[a-z]?\s*\d+[a-z0-9]*(?:[-./:+]\w+|\/-\d+)*/gi;
  // ISO 75-2:2013, methods A/B/C. ASTM D648 uses different stresses.
  // https://www.iso.org/standard/55653.html
  const hdtStress = { A: 1.8, B: 0.45, C: 8 };
  function normalizeEngineeringTerms(value) {
    // The comma between ISO parts belongs to the citation, not a new clause.
    return String(value ?? "").replace(/\bISO\s*(?:75|527)-\d+(?:\s*[,，/]\s*-\d+)+/gi,
      citation => citation.replace(/\s*[,，/]\s*(?=-\d)/g, "/"))
      .replace(/热变型温度/g, "热变形温度")
      .replace(/\btemperature of deflection under load\b/gi, "heat deflection temperature");
  }
  function hdtMethod(value) {
    const text = normalizeEngineeringTerms(value).normalize("NFKC").replace(/\ba\s+(?=(?:minimum|maximum|value|temperature|load)\b)/gi, "");
    const methods = [...text.matchAll(/(?:(?<![a-z])hdt|heat (?:deflection|distortion) temperature|热变形(?:温度)?|ISO\s*75(?:-1\/-2|-2)?(?::\d{4})?|\bmethod|方法)\s*[-/(:]?\s*([a-z])(?![a-z0-9])|(?<![a-z])([a-z])\s*法/gi)];
    if (!methods.length) return null;
    const labels = methods.map(m => (m[1] || m[2]).toUpperCase());
    if (!Object.hasOwn(hdtStress, labels[0]) || labels.some(label => label !== labels[0]) ||
        /(?<![a-z])[abc]\s*(?:[\/、和或与及+&]|and|or)\s*[abc](?![a-z])/i.test(text)) return { invalid: true };
    return { method: labels[0], loadMpa: hdtStress[labels[0]] };
  }

  function isoHdtStandard(standard) {
    return /^iso75(?:-1\/-2|-2)?(?::\d{4})?(?:[/-]?(?:method)?[abc])?$/.test(standardKey(standard));
  }

  function matchesHdtMethod(claim, method) {
    if (!isoHdtStandard(claim.testStandard)) return false;
    return [claim.testStandard, claim.testCondition, claim.specimen].every(value => {
      const recorded = hdtMethod(value);
      return !recorded || recorded.method === method;
    });
  }
  const numberToken = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
  const unitToken = "(?:" + engineeringUnits.map(entry => entry[1].source).join("|") + ")(?![a-z0-9/^])";
  const limitSuffix = /以上|以下|以内|(?:设为|作为|为|是)?(?:封顶|上限值?|上界)|(?:as (?:the |an? )?)?(?:cap(?:ped)?|ceiling|upper (?:limit|bound))\b|(?:or (?:more|less|lower|higher)|max(?:imum)?|min(?:imum)?|at (?:most|least))\b/i;
  const separateLimit = new RegExp("^(?:" + limitSuffix.source + ")[.]?$", "i");
  // "50 MPa minimum" is a lower bound. "Minimum values only" additionally
  // restricts which evidence may prove that bound, even in a separate clause.
  const kindName = /\b(?:min(?:imum)?|max(?:imum)?|typical)\b\.?/;
  const kindSuffix = /(?:[-\s]+(?:(?:guaranteed|acceptable|reported|test)[-\s]+)?(?:values?|readings?|measurements?|data)|\s+(?:only|accepted))\b/;
  const valueKindPattern = new RegExp([
    /最[小低大高](?:保证|实测|测试)?值|典型值|(?:只|仅)(?:接受|采用|使用|取|用)?最[小大](?![\d.值])/.source,
    kindName.source + kindSuffix.source,
    /\bonly\s+(?:(?:accepts?|use)\s+)?(?:the\s+)?/.source + kindName.source
  ].join("|"), "gi");
  const measurementPattern = new RegExp(
    "(?<![a-z0-9.])(" + numberToken + ")\\s*(" + unitToken + ")?" +
    "(?:\\s*(?:至|到|[~∼–—-]|\\bto\\b)\\s*(" + numberToken + ")\\s*(" + unitToken + ")?)?" +
    "\\s*(" + limitSuffix.source + ")?", "gi"
  );
  const numericOperators = [
    [">=", /大于(?:或)?等于|不(?:得|能|可以?|应该?|要)?(?:低于|少于|小于)|至少|最低|最小|下[限界]|(?:greater|more) than or equal(?: to)?|\b(?:no|not) (?:less than|lower than|below|under)\b|\bat least\b|\bmin(?:imum)?(?: of)?\b|≥|>=/i],
    ["<=", /小于(?:或)?等于|不(?:得|能|可以?|应该?|要)?(?:超过?|高于|大于)|至多|最多|最高|最大|上[限界]|封顶|less than or equal(?: to)?|\b(?:no|not) (?:more than|greater than|higher than|above|over|exceed(?:ing)?)\b|\b(?:at most|up to|limited to|capped at|(?:cap|ceiling)(?: of|(?=\s*:?\s*$))|upper (?:limit|bound)(?: of)?)\b|\bmax(?:imum)?(?: of)?\b|≤|<=/i],
    [">", /超过|高于|大于|\b(?:above|over|greater than|higher than|more than|exceeds?)\b|>/i],
    ["<", /不到|低于|小于|少于|\b(?:below|under|less than|lower than)\b|</i],
    ["=", /等于|恰为|\b(?:equals?|equal to|exactly)\b|=/i]
  ];
  const comparatorPattern = new RegExp(numericOperators.map(([, re]) => "(" + re.source + ")").join("|"), "gi");
  const inverseOp = { "<": ">", ">": "<", "<=": ">=", ">=": "<=", "≤": "≥", "≥": "≤", "=": "=" };

  // A specimen dimension is not a property threshold. Extract it before
  // tokenizing measurements, and require the same dimension on the evidence.
  const dimensions = [
    ["thicknessMm", "thickness", "厚度", /thickness|thick|厚度?/],
    ["widthMm", "width", "宽度", /width|wide|宽度?/],
    ["gaugeLengthMm", "gauge length", "标距", /(?:gauge|gage)[- ]?length|标距|标线间距/],
    ["lengthMm", "length", "长度", /length|long|长度?/],
    ["spanMm", "span", "跨距", /(?:support[- ]?)?span|跨距|支点间距/],
    ["diameterMm", "diameter", "直径", /diameter|diam?\.?|直径|[øφ]/],
    ["radiusMm", "radius", "半径", /radius|半径/],
    ["depthMm", "depth", "深度", /depth|deep|深度?/],
    ["heightMm", "height", "高度", /height|tall|高度/]
  ];
  const specimenKeys = [...dimensions.map(d => d[0]), "speedMmPerMin", "state", "orientation", "humidityPercent", "loadMpa"];
  const dimensionName = "(?<![a-z])(?:" + dimensions.map(d => d[3].source).join("|") + ")(?![a-z])";
  const specimenMeasurement = new RegExp(
    "(?:(" + dimensionName + ")\\s*(?:(?:of|is|为|是|[:=])\\s*)?)?" +
    "(?<![\\d.])(" + numberToken + ")\\s*-?\\s*(?:mm(?![a-z0-9^])|毫米)" +
    "(\\s*\\/\\s*(?:min(?![a-z0-9])|分钟))?(?!\\s*\\/)" +
    "(?:[ -]*(?:in\\s+)?(?:plate\\s+|specimen\\s+|\\(\\s*)?(" + dimensionName + ")(?!\\s*(?:[:=]|of|is|为|是|[\\d.]+\\s*(?:mm|毫米)))(?:\\s*\\))?)?", "gi");
  const flowDirection = "(?:注塑|熔体|熔融)?流(?:动方向|向)";
  const specimenDirection = new RegExp("横向|纵向|(?:与|沿)?" + flowDirection + "(?:垂直|平行)|" +
    "(?:垂直于?|平行于?|沿|顺)" + flowDirection +
    "|\\b(?:transverse|longitudinal|TD|MD|(?:perpendicular to|normal to|across|parallel to|along) (?:the )?(?:melt )?flow(?: direction)?)\\b", "gi");
  const directionCue = /取向|取样方向|(?:试样|试件|样条|样品)方向|流动方向|流向|\b(?:orientation|(?:specimen|sample|flow) direction)\b/i;
  const sampleState = /调湿(?:态|后)?|湿态|湿润状?态|干态|干燥(?:状态|态|后)?|\b(?:dry|wet|conditioned)(?:[- ](?:state|condition))?\b/gi;
  function canonicalState(token) {
    if (/^dry|^干/i.test(token)) return "dry";
    if (/^wet|^湿/i.test(token)) return "wet";
    return "conditioned";
  }

  function specimenContext(text, assign) {
    if (directionCue.test(text) && !text.match(specimenDirection)) assign("specimenIssue", true);
    return text.replace(specimenMeasurement, (match, before, mm, perMinute, after, offset, source) => {
      const keyFor = name => name && dimensions.find(d => d[3].test(name.toLowerCase()))[0];
      const left = keyFor(before), right = keyFor(after);
      // Preserve the legacy single unlabelled thickness (e.g. "1.8 MPa, 4 mm").
      // Neither a measurement rate nor an unlabelled dimension tuple proves it.
      const prefix = source.slice(0, offset);
      const suffix = source.slice(offset + match.length);
      if ((left && right && left !== right) || (perMinute && (left || right)) ||
          !(Number(mm) > 0 && Number.isFinite(Number(mm))) || inexactLoadPrefix.test(prefix) ||
          /(?:不小于|不大于|不是|非|大于|小于|超过|最[大小]|最多|最少|\b(?:not|non|min(?:imum)?|max(?:imum)?))\s*$/i.test(prefix) ||
          /(?:\d|mm|毫米)\s*(?:[×x*]|\bby)\s*$/i.test(prefix) ||
          /^\s*(?:[×x*]|\bby)\s*[\d.]/i.test(suffix) ||
          /^\s*(?:[·⋅•∕⁄]|per\b|每|(?:s|sec|min|h|hr|秒|分钟)\s*\^?\s*[-−]1)/i.test(suffix) ||
          (!left && !right && !perMinute && (/^\s*\(\s*(?:[wltd]\b|宽|长|厚|直径)/i.test(suffix) ||
            /(?:width|length|diameter|宽度?|长度?|直径)\s*[:=]?\s*\(\s*$/i.test(prefix))) ||
          (!left && !right && !perMinute && /(?:[a-z]|[\u4e00-\u9fff])\s*[:=]?\s*$/i.test(prefix) &&
            !/(?:\b(?:at|sample|specimen|condition|conditions|dry|wet|conditioned|thk)|试样|样品|样条|试片|试件|条件|湿态|干态|调湿态|[°º]c|degc|[mk]?pa)\s*:?\s*$/i.test(prefix))) {
        assign("specimenIssue", true);
      }
      assign(perMinute ? "speedMmPerMin" : left || right || "thicknessMm", Number(mm));
      return " ";
    }).replace(specimenDirection, (token, offset, source) => {
      if (/\b(?:not|no|non|except|without)(?: (?:in|the|a|along|oriented|cut))*[- ]*$|(?:不|非|不是|不得|禁止)(?:沿|按|为|是|在)?\s*$/i.test(source.slice(0, offset))) assign("specimenIssue", true);
      assign("orientation", /横向|垂直|transverse|perpendicular|normal to|across|^TD$/i.test(token) ? "transverse" : "longitudinal");
      return " ";
    }).replace(sampleState, token => {
      assign("state", canonicalState(token));
      return " ";
    });
  }

  // Only an explicitly labelled relative humidity is a test condition.
  // A percentage alone may describe a different property (e.g. strain).
  function yieldHumidityContext(text, assign) {
    return text.replace(/(?<![\d.])([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%\s*RH\b/gi,
      (match, value, index, source) => {
        const exact = !inexactLoadPrefix.test(source.slice(0, index)) &&
          !/^\s*(?:[±~]|以上|以下|以内|\b(?:max|min)\b)/i.test(source.slice(index + match.length));
        const rh = Number(value);
        assign("humidityPercent", exact && rh >= 0 && rh <= 100 ? rh : NaN);
        return " ";
      });
  }

  function ambiguousSpecimen(text) {
    return /(?:[<>≤≥≠~±]=?|不超过|不低于|至少|至多|非|不是|约|\b(?:not|above|below|approximately|about|at least|at most)|\d\s*(?:[-–—~至到]|to))\s*[\d.]+\s*-?\s*(?:mm\b|毫米)/i.test(text) ||
      /[\d.]+\s*(?:mm\b|毫米)\s*(?:以上|以下|以内|[±~]|\b(?:min|max|or more|or less)\b)/i.test(text) ||
      /\b(?:not|non)[- ]+(?:dry|wet|conditioned)\b|(?:非|未在|不在|不是|并非)\s*(?:湿态|湿润|干态|干燥|调湿)/i.test(text);
  }
  const inexactLoadPrefix = /(?:[<>≤≥=≠~±]|不超过|不低于|至少|至多|非|不是|约|\b(?:not|above|below|approximately|about|at least|at most)|\d\s*(?:[-–—~至到]|to))\s*$/i;

  function engineeringNumberZh(text) {
    const digits = "零一二三四五六七八九";
    const places = { 十: 10, 百: 100, 千: 1000 };
    let value = 0, last = 10000, digit = 0;
    for (const ch of text) {
      if (places[ch]) {
        if (places[ch] >= last || (!digit && ch !== "十")) return "?";
        value += (digit || 1) * places[ch];
        last = places[ch];
        digit = 0;
      } else {
        if (digit) return "?";
        digit = digits.indexOf(ch);
      }
    }
    return String(value + digit);
  }

  function parseNumericRequirements(query, sortRequest) {
    const bounds = [];
    const clarify = "Please specify the property, unit, comparator and test conditions.";
    const service = "A continuous-use rating alone cannot establish a service-temperature range or low-temperature suitability.";
    const unbound = ["unbound", null, "unidentified quantity", ""];
    const groups = [];
    let pending = "";
    let current;
    // Directive numbers in a mixed request are not property measurements.
    const input = normalizeRohsReferences(String(query ?? "").trim(), true);
    // Comma-separated groups may continue a prior test with an explicit condition
    // or a second bound. Keep numbers, grade labels and method IDs distinct.
    const conditionPrefix = /(?:test (?:conditions?|temperature)|测试条件|试验条件|试验温度|测试温度)\s*[:：]?/i;
    const contextOnly = /^(?:测试条件|试验条件|测试温度|试验温度|test (?:conditions?|temperature)|干态|干燥|湿态|湿润状态|调湿|(?:dry|wet|conditioned|specimen|thickness)\b|试样|样条|厚度|载荷|负荷|(?:at|under) [+-]?\d|[\d.]+\s*(?:mm\b|毫米)|(?:须|需)?保证|\bguarantee(?:d)?\b)/i;
    for (const raw of input.split(/[，;；。\n]|,(?!\d{3}(?:\D|$)|\s*[+-]?[\d.]+\s*\])/)) {
      const fragment = raw.trim();
      if (!fragment) continue;
      const anchors = [...fragment.matchAll(propertyPattern)];
      if (anchors.length) {
        for (const [i, anchor] of anchors.entries()) {
          const property = engineeringProperties[anchor.slice(1).findIndex(Boolean)];
          const piece = fragment.slice(i ? anchor.index : 0, anchors[i + 1]?.index);
          current = { property, raw: [pending, piece].filter(Boolean).join(" ") };
          groups.push(current);
          pending = "";
        }
        continue;
      }
      const specimenClause = !/阻燃|耐燃|\b(?:flame|ul[- ]?94|v[- ]?[012])\b/i.test(fragment) &&
        (fragment.match(sampleState) || fragment.match(specimenDirection) || directionCue.test(fragment) || fragment.normalize("NFKC").match(specimenMeasurement) ||
          /保证|保底|担保|\bguarantee(?:d|s)?\b/i.test(fragment));
      if (current && separateLimit.test(fragment)) {
        current.raw += " " + fragment;
        continue;
      }
      if (contextOnly.test(fragment) || specimenClause || fragment.match(standardPattern) || fragment.match(valueKindPattern) ||
          (current?.property[0] === "yieldStrength" && /^(?:[+-]?[\d.]+\s*(?:°\s*C|degC|℃|%\s*RH\b))/i.test(fragment)) ||
          (/^(?:(?:test\s+)?method\b|方法|[a-z]\s*法)/i.test(fragment) && hdtMethod(fragment)) ||
          (current?.property[0] === "hdt" && /^[-+.\d]+\s*(?:°|deg|℃|℉|K|C|MPa)/i.test(fragment)) ||
          (current && /^(?:[-+.\d]+\s*(?:°\s*C|degC|℃|C)\s*(?:dry|wet|conditioned|干态|湿态|调湿态)|[-+.\d]+\s*MPa\s*(?:负荷|载荷))/i.test(fragment))) {
        if (current) current.raw += ", " + fragment;
        else pending += " " + fragment;
      } else if (current && /^(?:[≥≤<>=]|[不大小高低]|至少|至多|(?:and )?(?:at|no|less|greater|above|below)\b)/i.test(fragment) && /\d/.test(fragment)) {
        current.raw += ", " + fragment;
      } else {
        // Do not silently infer tensile strength from pressure or CUT from a
        // temperature. Thickness on a flame rating belongs to the UL criterion.
        const normalized = fragment.normalize("NFKC");
        if ([...normalized.matchAll(measurementPattern)].some(m => m[2] || m[4])) {
          groups.push({ property: unbound, raw: fragment });
        }
        current = undefined;
        pending = "";
      }
    }

    for (const { property, raw } of groups) {
      const [id, propertyKey, label, unit, namePattern] = property;
      const context = { id, propertyKey, label, unit, raw: raw.trim() };
      const assign = (key, value) => {
        if (key in context && context[key] !== value) context.issue = clarify;
        context[key] = value;
      };
      let text = raw.normalize("NFKC").replace(/−/g, "-")
        .replace(/\[\s*([+-]?[\d.]+)\s*,\s*([+-]?[\d.]+)\s*\]/g, "$1~$2")
        .replace(/([<>])\s+=/g, "$1=")
        .replace(/([零一二三四五六七八九十百千]+)(?=(?:摄氏)?度)/g, (_, n) => engineeringNumberZh(n))
        .replace(standardPattern, match => {
          assign("testStandard", match.trim());
          return " ";
        })
        .replace(/(?<![a-z0-9])(?:ul\s*94|(?:hb|v[- ]?[012])\b)/gi, " ")
        .replace(/[’]/g, "'").replace(/\s+/g, " ")
        .replace(/\b(?:cannot|can not|can't|mustn't|shouldn't|doesn't|never|not to|not)\s+(?:(?:be|go|fall|drop)\s+)?(?=exceed|above|over|more than|greater than|higher than|lower than|below|under|less than)/gi, "not ");
      // Normalize reversed bounds such as "50 MPa < TS <= 80 MPa".
      const name = namePattern && text.match(namePattern);
      if (name) {
        const before = text.slice(0, name.index);
        const reversed = before.match(/^(.+?)\s*([<>]=?|[≥≤=])\s*$/);
        const left = reversed && /\d/.test(reversed[1])
          ? inverseOp[reversed[2]] + " " + reversed[1] + " and "
          : before;
        text = left + " " + text.slice(name.index + name[0].length);
      }
      if (/\bguarantee(?:d|s)?\b|保证|保底|担保/i.test(text)) context.guaranteed = true;
      text = text.replace(valueKindPattern, (label, offset, source) => {
        const kind = /典型|typical/i.test(label) ? "typical" : /最[小低]|\bmin/i.test(label) ? "minimum" : "maximum";
        if (/(?:非|不接受|不允许|不取|\b(?:not|no|without|reject)(?: a| the)?)\s*$/i.test(source.slice(0, offset))) context.issue = clarify;
        assign("valueType", kind);
        if (kind !== "typical") context.guaranteed = true;
        return " ";
      });
      if (context.guaranteed && context.valueType === "typical") context.issue = clarify;
      if (/限值|\blimit\b/i.test(text) && !text.match(comparatorPattern)) context.issue = clarify;
      if (/(?:不|无法|不能|无需|无须)保证|\b(?:not|no|without)\s+(?:a\s+)?guarantee/i.test(text)) context.issue = clarify;
      if (ambiguousSpecimen(text)) context.issue = clarify;
      text = specimenContext(text, assign);
      if (id === "yieldStrength") {
        text = yieldHumidityContext(text, assign);
        if (Number.isNaN(context.humidityPercent)) context.issue = clarify;
      }
      if (context.specimenIssue) context.issue = clarify;
      const hasSpecimen = dimensions.some(([key]) => context[key] != null) || context.orientation;
      if (hasSpecimen) {
        text = text.replace(/试样|样条|样品|试片|试件|\b(?:sample|specimen)\b/gi, " ");
        if (context.orientation) {
          text = text.replace(/(?:必须|须)?(?:沿|取样|取向|方向)|(?:必须|须)\s*(?=$|[,;])|\b(?:orientation|direction|must be)\b/gi, " ");
        }
      }
      if (!propertyKey || /\d(?:[eE][+-]?\d|\.\d*\.|,\d{1,2}(?!\d))|0x[\da-f]|[±≠]|!=|不等于|(?:不得|不能|不可|不要|禁止|not)\s*[<>≤≥=]|(?:[<>]=?|[≥≤=])\s*[<>≤≥]|约为?|大约|\b(?:about|roughly|approximately)\b/i.test(text)) {
        context.issue = clarify;
      }
      text = text.replace(/(?<![\d.])\d{1,3}(?:,\d{3})+(?!\d)/g, v => v.replaceAll(",", ""))
        .replace(/\bbetween\s+([^,;]{1,32}?)\s+and\s+(?=[-+.\d])/gi, "$1 to ");
      if (/(?:不要|别选|不考虑|禁止|排除|excluded?|except)\s*$/i.test(text)) context.issue = clarify;
      if (/(?:\bor\b|或)/i.test(text.replace(/(?:大于|小于)或等于|or (?:equal|more|less|lower|higher)/gi, ""))) context.issue = clarify;

      // Consume context readings before interpreting the remaining values.
      // A load in HDT is in MPa even if it precedes the temperature.
      if (id === "hdt") {
        const named = hdtMethod(raw);
        if (named) {
          if (named.invalid || (context.testStandard && !isoHdtStandard(context.testStandard))) context.issue = clarify;
          else {
            context.hdtMethod = named.method;
            assign("loadMpa", named.loadMpa);
          }
        }
        text = text.replace(measurementPattern, (match, num, sourceUnit, upper, endUnit, suffix, offset, source) => {
          const load = convertEngineeringValue(num, sourceUnit, "MPa");
          if (load === null) return match;
          if (upper || suffix || load <= 0 || inexactLoadPrefix.test(source.slice(0, offset))) context.issue = clarify;
          assign("loadMpa", load);
          return "#load#";
        }).replace(/(?:\bunder\s+)?#load#/gi, " ");
      }
      const explicitTest = text.match(conditionPrefix);
      if (explicitTest) {
        const before = text.slice(0, explicitTest.index);
        const after = text.slice(explicitTest.index + explicitTest[0].length);
        const [test] = after.split(/[,;]|(?=[<>≤≥=]|不低于|不超过|至少|at least)/i);
        if (test.trim()) assign("testCondition", test.trim());
        else if (!context.loadMpa && !hasSpecimen && !context.speedMmPerMin && !context.state &&
          context.humidityPercent == null) context.issue = clarify;
        text = before + " " + after.slice(test.length);
      }
      if (unit !== "degC" && propertyKey) {
        text = text.replace(measurementPattern, (match, num, sourceUnit, upper, _, suffix, offset, source) => {
          const temp = convertEngineeringValue(num, sourceUnit, "degC");
          if (temp === null || upper || suffix || !/(?:\bat|在|,)\s*$/i.test(source.slice(0, offset)) &&
            !/^\s*(?:下|时|干态|调湿态|dry\b|conditioned\b)/i.test(source.slice(offset + match.length))) return match;
          assign("testCondition", match.trim());
          return " ";
        });
      }
      // Grade and family codes and independent certifications are not bounds.
      text = text.replace(/(?<![a-z0-9/])(?:pa|pc|abs|pbt|pp|pe|pet|pom|ps|tpe|ptfe)[- ]?\d+[a-z0-9-]*\b/gi, " ");
      const quantities = [...text.matchAll(measurementPattern)];
      if (!quantities.length) {
        if (context.loadMpa || /[<>≤≥=≠]|[?]\s*度/.test(text)) bounds.push({ ...context, issue: clarify, value: null, op: null });
        continue;
      }
      const local = [];
      for (const [i, match] of quantities.entries()) {
        const [, num, firstUnit, end, endUnit, suffix] = match;
        const previous = quantities[i - 1];
        const prefix = text.slice(previous ? previous.index + previous[0].length : 0, match.index);
        const operators = [...prefix.matchAll(comparatorPattern)];
        const recognized = operators.length && numericOperators[operators[0].slice(1).findIndex(Boolean)][0];
        const post = suffix && (/以上|more|higher|min|least/i.test(suffix) ? ">=" : "<=");
        const op = end ? "range" : recognized || post || (context.valueType === "maximum" ? "<=" : ">=");
        const originalUnit = firstUnit || endUnit;
        const value = convertEngineeringValue(num, originalUnit, unit);
        const bound = { ...context, op, value, originalValue: Number(num), originalUnit };
        const tail = i === quantities.length - 1 ? text.slice(match.index + match[0].length) : "";
        if (value === null || operators.length > 1 || (recognized && post && recognized !== post) ||
            (i && !recognized && !post) || tail.match(comparatorPattern) ||
            /\bor\s+(?:more|less|higher|lower)\b|\bnot capped\b/i.test(tail)) {
          bound.issue = clarify;
        }
        if (end) {
          bound.upper = convertEngineeringValue(end, endUnit || firstUnit, unit);
          bound.originalUpper = Number(end);
          bound.originalUpperUnit = endUnit || firstUnit;
          if (bound.upper === null || bound.upper < value || recognized || post) bound.issue = clarify;
        }
        if (id === "heat" && (value < 0 || end)) bound.issue = service;
        local.push(bound);
      }
      bounds.push(...local);
    }
    // "HDT ≥ T, sort by HDT A" still names the test. Do not let B-only
    // readings pass by discarding that qualifier with the ordering clause.
    const requested = hdtMethod(sortRequest?.by);
    if (requested) {
      const hdt = bounds.filter(b => b.id === "hdt");
      if (hdt.length === 1 && !hdt[0].hdtMethod) {
        const b = hdt[0];
        if ((b.loadMpa != null && b.loadMpa !== requested.loadMpa) ||
            (b.testStandard && !isoHdtStandard(b.testStandard))) b.issue = clarify;
        else Object.assign(b, { hdtMethod: requested.method, loadMpa: requested.loadMpa });
      } else if (!hdt.some(b => b.hdtMethod === requested.method)) {
        bounds.push({ id: "hdt", propertyKey: "hdt", label: "heat deflection temperature",
          unit: "degC", raw: sortRequest.by, issue: clarify, value: null, op: null });
      }
    }
    return bounds;
  }


  // Each certificate must identify a scheme, an applicable scope and an explicit status.
  // The normalised scheme token is never matched by a substring of the supplied name.
  const certificationSchemes = [
    ["RoHS", /\brohs\b/gi],
    ["REACH", /\breach\b/gi],
    ["FDA", /\bfda\b/gi],
    ["UL 94", /\bul[\s-]*94(?=\b|v|hb|5v)/gi],
    ["ISO 10993", /\biso\s*10993\b/gi]
  ];

  function evidenceText(value) {
    return String(value ?? "").normalize("NFKC").toLowerCase().trim()
      .replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, " ");
  }

  const flameClassPattern = /\b(?:v(?:tm)?[- ]?[012]|hb|5v[ab]|hf[- ]?[12]|hbf)\b/g;
  const thicknessPattern = /(\d*\.?\d+)\s*(?:mm\b|毫米)/g;

  function flameConditions(text) {
    const normalized = evidenceText(text).replace(/\bul[\s-]*94/g, " ");
    const grades = [...new Set(Array.from(normalized.matchAll(flameClassPattern),
      (match) => match[0].replace(/[ -]/g, "").replace(/^(v(?:tm)?|hf)(\d)$/, "$1-$2").toUpperCase()))];
    const specimen = {};
    let ambiguous = ambiguousSpecimen(normalized);
    specimenContext(normalized, (key, value) => {
      if (key === "specimenIssue" || (Object.hasOwn(specimen, key) && specimen[key] !== value)) ambiguous = true;
      specimen[key] = value;
    });
    return {
      grade: grades[0], thickness: specimen.thicknessMm, specimen,
      ambiguous: grades.length > 1 || ambiguous ||
        /\bv(?:tm)?[- ]?(?:[3-9]|\d{2,})\b|\d\s*(?:in(?:ch(?:es)?)?\b|英寸|mil\b|厘米|cm\b)/.test(normalized) ||
        /(?:[<>≤≥~/]|[-\d.]+\s*-\s*)\s*\d*\.?\d+\s*(?:mm\b|毫米)/.test(normalized)
    };
  }

  // Normalise typography on both sides of the comparison. A numbered
  // directive and a marketing version (e.g. RoHS 2) are not interchangeable.
  const directiveNumber = "\\d{4}\\s*/\\s*\\d+";
  const directiveWithRegion = directiveNumber + "\\s*/\\s*eu";
  const rohsDirective = "(?:\\(\\s*eu\\s*\\)|eu)\\s*" + directiveNumber +
    "|\\(\\s*" + directiveWithRegion + "\\s*\\)|" + directiveWithRegion;
  const leadingRohsDirective = new RegExp("(?<![\\w/.])(" + rohsDirective + ")\\s+rohs\\b", "gi");
  const rohsReference = new RegExp(
    "\\brohs\\s*(?:(?:directive|version|指令|版本|合规|认证|标准)\\s*)?(?:[-:,]\\s*)?(" + rohsDirective +
    "|[23](?:\\.0)?)(?!\\w|\\.\\d|\\s*(?:[gmk]?pa|°c|mm|g/cm)\\b)", "gi");
  function normalizeRohsReferences(text, omitEdition = false) {
    const normalized = text.normalize("NFKC");
    if (!/\brohs/i.test(normalized)) return text;
    const citation = normalized.replace(/欧盟(?=\s*(?:\)|\d{4}\s*\/))/g, "EU");
    return citation.replace(leadingRohsDirective, "RoHS $1").replace(rohsReference, (_, reference) => {
      if (omitEdition) return "RoHS";
      const edition = reference.toUpperCase().replace(/\s/g, "")
        .replace(/^\((.+)\)$/, "$1").replace(/^EU(?=\d)/, "(EU)").replace(/^\(EU\)/, "(EU) ")
        .replace(/^([23])\.0$/, "$1");
      return "RoHS " + edition;
    });
  }

  function certificationDetail(code, text) {
    const pattern = {
      FDA: /\b(?:21\s*cfr\s*)?\d{3}\.\d+\b/,
      RoHS: /^rohs\s*([23]\b(?!\.\d|\s*(?:[gmk]?pa|°c|mm|g\/cm))|\d{4}\/\d+\/eu\b|\(eu\) \d{4}\/\d+\b)/,
      "ISO 10993": /10993\s*[-:]\s*(\d+)\b/
    }[code];
    if (code === "RoHS") {
      const title = evidenceText(normalizeRohsReferences(text)).replace(/^(?:eu|us) /, "");
      return title.match(pattern)?.[1].toUpperCase() || null;
    }
    const match = pattern && evidenceText(text).match(pattern);
    return match ? (match[1] || match[0]).replace(/^21\s*cfr\s*/, "").replace(/\.0$/, "") : null;
  }

  function ambiguousRohsEdition(after, detail) {
    // Never downgrade a partial directive, unknown version or a second
    // bare citation to a request for a generic certificate.
    const remainder = after.trimStart().slice(detail?.length || 0).trimStart()
      .replace(/^(?:and\b|or\b|[+&和及])\s*/i, "")
      .replace(/^(?:directive|version|指令|版本)\s*/i, "")
      .replace(/^[-:/]\s*/, "").replace(/^(?:\(\s*eu\s*\)|eu)\s*/i, "");
    return /^\(?\s*v?\d+(?:\.\d+)?\b(?!\.\d|\s*(?:[gmk]?pa|°c|mm|g\/cm))/i.test(remainder);
  }

  function reachIsScheme(before, after, token) {
    // In a list, case is not a reliable signal. A numeric target or a verb
    // phrase such as "must REACH the target" is not a second certificate.
    if (/^\s*(?:[<>=≥≤\d]|(?:at least|up to|over|above|below|more than|(?:a |the )?(?:target|tensile|yield|temperature|strength))\b)/i.test(after)) return false;
    if (/^\s*[- ]?(?:complian[ct]|certif|regulation|svhc|required|standards?|合规|认证|法规|标准|双认证)/i.test(after) ||
        /(?:comply with|conform to|meet|mandatory|符合|满足|遵守|通过)\s*$/i.test(before)) return true;
    if (/\b(?:must|can|will|shall|should|to|may|could)\s*$/i.test(before)) return false;
    const listStart = /(?:^|[+,;、/&和与及且]|以及|\band|\b(?:rohs|fda))\s*$/i.test(normalizeRohsReferences(before, true));
    const listEnd = /^\s*(?:$|[+,;、/&和与及且。.!?]|以及|and\b|(?:rohs|fda)\b)/i.test(after);
    return token === "REACH" || (listStart && (listEnd || /\b(?:rohs|fda)\b/i.test(before)));
  }

  function extractCertificationRequirements(query) {
    const text = normalizeRohsReferences(String(query ?? "").normalize("NFKC"));
    // Never infer that a generic certificate covers an unparsed directive.
    const unboundEdition = /\brohs/i.test(text) && /\d{4}\s*\/\s*\d+/.test(normalizeRohsReferences(text, true));
    const requirements = [];
    for (const [code, pattern] of certificationSchemes) {
      for (const match of text.matchAll(pattern)) {
        const before = text.slice(0, match.index);
        const after = text.slice(match.index + match[0].length);
        if (/(?:无需|不需要|不要求|不用|免除|无须|\bno|\bwithout|\bdo not require)\s*$/i.test(before) ||
            /^\s*(?:认证|合规|certification|compliance)?\s*(?:无需|非必需|不要求|(?:is\s+)?not (?:required|needed|necessary))/i.test(after)) continue;
        if (code === "REACH" && !reachIsScheme(before, after, match[0])) continue;
        const flame = code === "UL 94" ? flameConditions(text) : null;
        const detail = certificationDetail(code, match[0] + after.split(/[,;，；]/, 1)[0]);
        const label = [code, detail, flame?.grade, flame?.thickness && flame.thickness + " mm"].filter(Boolean).join(" ");
        const prior = requirements.find((r) => r.label === label);
        const requirement = prior || { code, label, flame, detail };
        if (code === "RoHS" && (unboundEdition || ambiguousRohsEdition(after, detail))) requirement.ambiguousEdition = true;
        if (!prior) requirements.push(requirement);
      }
    }
    return requirements;
  }

  function qualitativeDecision(status, explanation) {
    return { status, explanation };
  }

  function flameDecision(requested, value, condition = "") {
    const text = evidenceText(value).replace(/\bul[\s-]*94/g, " ");
    const evidence = text + " " + evidenceText(condition);
    const actual = flameConditions(evidence);
    if (requested.ambiguous || actual.ambiguous ||
        Object.entries(requested.specimen).some(([key, value]) => actual.specimen[key] !== value)) {
      return qualitativeDecision("unverifiable", "Confirm the flame class and specimen thickness under matching conditions.");
    }
    if (/\b(?:fail(?:ed|s|ure)?|not (?:rated|flame[- ]retardant|met|achieved|meet|pass)|combustible|unrated|non[- ]?compliant)\b|未(?:达到?|通过|满足|符合|合格)|不(?:阻燃|符合|合格|满足|达标|通过)|非阻燃|易燃|失败/.test(evidence)) {
      return qualitativeDecision("not_satisfied", "Verified evidence does not support the requested flame performance.");
    }
    // A class in a test condition, target or unrecognised prose is not a result.
    const residue = text.replace(flameClassPattern, " ").replace(thicknessPattern, " ")
      .replace(/\b(?:pass(?:ed)?|rated|rating|class|at|thickness)\b|(?:阻燃)?等级|厚度|通过|合格/g, " ")
      .replace(/[\s():;,@]/g, "");
    if (!flameConditions(text).grade || residue ||
        /\b(?:not|no|pending|target|estimated|unverified|unknown)\b|未测|不明|目标|待定|待测/.test(evidence)) {
      return qualitativeDecision("unverifiable", "Confirm the flame class before selection.");
    }
    if (requested.grade && requested.grade !== actual.grade) {
      return qualitativeDecision("not_satisfied", "The reported flame class differs from the requested class.");
    }
    if (!requested.grade && actual.grade === "HB") {
      return qualitativeDecision("unverifiable", "HB alone does not establish the requested flame performance.");
    }
    return qualitativeDecision("satisfied", "The reported flame class matches the request.");
  }

  function gradeListIncludes(list, grade) {
    const names = list.replace(/^(?:grades?(?=[ :=])|牌号)\s*[:=]?\s*/, "")
      .replace(/\s+only$/, "").split(/[,、;&]|\b(?:and|or)\b|以及|和|及|或/).map(name => name.trim());
    // Unparsed restrictions (e.g. "T-100, black only") must never be
    // interpreted as additional grades in a list.
    return names.includes(grade) && names.every(name => name === grade ||
      (/^[a-z][\w./-]*$/.test(name) && /\d/.test(name) && !/\b(?:only|except|excluding)\b/.test(name)));
  }

  function certificateScope(item, value) {
    const scope = evidenceText(value);
    const identity = item.evidence?.identity?.commercialGrade ?? item.commercialGrade;
    if (typeof identity !== "string") return "unknown";
    const grade = evidenceText(identity);
    if (item.commercialGrade != null && grade !== evidenceText(item.commercialGrade)) return "unknown";
    if (!grade || !scope || /^(?:n\/a|none|unspecified|unknown|pending|未定|未知|不明|无)$/.test(grade)) return "unknown";
    if (scope === grade) return "included";
    const exclusion = scope.match(/(?:\b(?:excludes?|excluding|except(?: for)?|not applicable to|not valid for)\b|排除|不适用于?|不包括|不含)\s*[:=]?\s*(.+)$/) ||
      scope.match(/^(.+?)\s+(?:is )?excluded$/);
    if (exclusion) return gradeListIncludes(exclusion[1], grade) ? "excluded" : "unknown";
    // Recognise the complete scope, not the first identifier in free prose.
    const list = scope.replace(/^(?:(?:valid (?:only )?for|applicable (?:only )?to|applies (?:only )?to|only(?: for)?|for)\s+|(?:仅适用于?|仅限于?|适用于?)\s*)/, "");
    return gradeListIncludes(list, grade) ? "included" : "unknown";
  }

  function recognizedCertificateName(code, name) {
    const patterns = {
      RoHS: /^rohs(?: (?:[23]|\d{4}\/\d+\/eu|\(eu\) \d{4}\/\d+))?$/,
      REACH: /^reach(?: svhc)?$/,
      FDA: /^fda(?: (?:21\s*cfr\s*)?\d{3}\.\d+)?$/,
      "ISO 10993": /^iso\s*10993(?:\s*[-:]\s*\d+)?$/
    };
    if (code === "UL 94") return true; // Full grade and outcome checked by flameDecision.
    const title = evidenceText(code === "RoHS" ? normalizeRohsReferences(name) : name).replace(/^(?:eu|us) /, "")
      .replace(/ (?:compliant|compliance|certified|certification|approved|合规|认证)$/, "");
    return patterns[code].test(title);
  }

  function hasDocumentSource(source) {
    const url = String(source?.sourceUrl || "").trim();
    if (typeof source?.sourceTitle !== "string" || !source.sourceTitle.trim() ||
        !/^https?:\/\/[^\s/\\?#%@]+(?:[/?#][^\s\\]*)?$/i.test(url)) return false;
    const linkedPage = url.match(/#page=(\d+)(?:&|$)/i)?.[1];
    if (linkedPage && source.sourcePage != null && String(source.sourcePage) !== linkedPage) return false;
    if (typeof URL === "undefined") return true; // Sandboxed rule evaluators have no browser URL parser.
    try { return Boolean(new URL(url).hostname); } catch { return false; }
  }

  function certificateDecision(item, requirement, proof) {
    const source = proof.source || proof;
    const trusted = proof.verificationStatus === "verified" && ["high", "medium"].includes(proof.confidenceLevel) &&
      ["manufacturer", "official_datasheet"].includes(source.sourceType) &&
      hasDocumentSource(source);
    // A UL record may carry a separate test result after the grade scope.
    // Never let the grade identifier itself supply a class or thickness.
    let binding = typeof proof.scope === "string" ? evidenceText(proof.scope) : "";
    let title = proof.certificationName;
    const separator = binding.lastIndexOf(";");
    if (requirement.flame && separator >= 0) {
      const suffix = binding.slice(separator + 1);
      const test = flameConditions(suffix);
      if (test.grade || test.thickness !== undefined) {
        binding = binding.slice(0, separator).trim();
        title += " " + suffix;
      }
    }
    const scope = certificateScope(item, binding);
    if (!trusted || requirement.ambiguousEdition || typeof proof.certificationName !== "string" ||
        typeof proof.certificationStatus !== "string" || !recognizedCertificateName(requirement.code, proof.certificationName) ||
        (requirement.detail && requirement.detail !== certificationDetail(requirement.code, proof.certificationName))) {
      return qualitativeDecision("unverifiable", "Confirm the certificate source, grade, scope and requested edition.");
    }
    if (scope === "excluded") {
      return qualitativeDecision("not_satisfied", "The certificate explicitly excludes this commercial grade.");
    }
    const status = evidenceText(proof.certificationStatus).replace(/[-_]/g, " ").replace(/\s+/g, " ");
    if (/^(?:non ?compliant|not (?:compliant|certified|approved|listed)|uncertified|expired|withdrawn|revoked|failed|rejected|不合规|不符合|未通过|未认证|已过期|过期|已撤销)$/.test(status)) {
      return qualitativeDecision("not_satisfied", "The verified certification record reports a negative or expired status.");
    }
    // An unclear scope cannot rescue a verified negative record, or establish
    // that an otherwise valid certificate covers the requested grade.
    if (scope !== "included") {
      return qualitativeDecision("unverifiable", "Confirm the certificate source, grade, scope and requested edition.");
    }
    if (!/^(?:certified|compliant|approved|listed|meets|passed|合规|符合|已认证|已批准|已通过|通过)$/.test(status)) {
      return qualitativeDecision("unverifiable", "Certification is pending or its status is inconclusive.");
    }
    if (requirement.flame) return flameDecision(requirement.flame, title);
    return qualitativeDecision("satisfied", "Verified certification evidence supports this requirement.");
  }

  function evaluateCertificationEvidence(item, requirement) {
    const [, pattern] = certificationSchemes.find(([code]) => code === requirement.code);
    const proofs = (item.evidence?.certifications || []).filter((proof) => {
      const supplied = String(proof?.certificationName ?? "");
      const name = evidenceText(requirement.code === "RoHS" ? normalizeRohsReferences(supplied) : supplied);
      const match = name.matchAll(pattern).next().value;
      return match && /^(?:eu |us )?$/.test(name.slice(0, match.index));
    }).map((proof) => ({
      ...certificateDecision(item, requirement, proof),
      value: [proof.certificationName, proof.certificationStatus, proof.scope].filter(Boolean).join(" — "),
      evidenceId: proof.evidenceId, evidenceVersion: proof.evidenceVersion,
      source: evidenceSourceFor({ source: proof.source || proof })
    })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const base = {
      requirement: requirement.label, detectedConstraint: requirement.label + " certification",
      materialValue: proofs.map((p) => p.value).join(" / ") || null,
      evidenceSource: proofs.length === 1 ? proofs[0].source : null,
      evidenceSources: proofs.map((p) => p.source).filter(Boolean),
      evidenceDetails: proofs.map(({ value, source, evidenceId, evidenceVersion }) =>
        ({ value, source, evidenceId, evidenceVersion })),
      critical: true, propertyKey: null
    };
    if (!proofs.length) return { ...base, status: "unknown", explanation: "Independent certification evidence is unavailable." };
    if (proofs.some((p) => p.status !== proofs[0].status) ||
        (requirement.flame && proofs.length > 1 && flameConditions(base.materialValue).ambiguous)) {
      return { ...base, status: "unverifiable", explanation: "Certification evidence conflicts or differs in scope. Review all listed records." };
    }
    return { ...base, status: proofs[0].status, explanation: proofs[0].explanation };
  }

  // A qualitative claim about a medium is useful only for a matching exposure.
  function exposureContext(text) {
    const normalized = evidenceText(text);
    const media = [
      /\bmineral oil\b|矿物油/, /\bwater\b|水/, /\b(?:acid|acids)\b|酸/, /\balkali\b|碱/,
      /\bcoolant\b|冷却液/, /\b(?:solvent|solvents)\b|溶剂/, /\belectrolyte\b|电解液/
    ].flatMap((pattern, index) => pattern.test(normalized) ? [index] : []);
    const values = (pattern) => [...new Set(Array.from(normalized.matchAll(pattern), (m) => Number(m[1])))];
    const temperatures = values(/(-?\d+(?:\.\d+)?)\s*(?:°|deg)\s*c\b/g);
    const hours = values(/(\d+(?:\.\d+)?)\s*(?:h(?:ours?)?\b|小时)/g);
    if (media.length !== 1 || temperatures.length !== 1 || hours.length !== 1 ||
        /[%<>≥≤~]|浓度|concentration|压力|pressure|[kmg]?pa\b/.test(normalized)) return null;
    return [media[0], temperatures[0], hours[0]].join("|");
  }

  function exposureDecision(id, claim, query) {
    const value = evidenceText(claim.value);
    const chemical = id === "chemical";
    const negative = chemical
      ? /\b(?:not resistant|poor|incompatible|limited)\b|不耐|耐受性差|不相容/.test(value)
      : /\b(?:leaks?|leaking|failed|not sealed)\b|泄漏|渗漏|密封失败/.test(value);
    const outcome = value.replace(/ (?:in|against|to) (?:mineral oil|water|coolant|electrolyte)$/, "");
    const positive = chemical
      ? /^(?:good(?: resistance)?|excellent|resistant|耐受|相容|耐矿物油)$/.test(outcome)
      : /^(?:leak test passed|leak[- ]free|sealed|密封试验通过|无泄漏)$/.test(outcome);
    const requested = exposureContext(query);
    const actual = exposureContext(value + " " + claim.testCondition);
    if (requested && requested !== actual) {
      return qualitativeDecision("unverifiable", "No matching exposure test was supplied for this requirement.");
    }
    if (negative && !positive && !/\b(?:good|excellent|passed)\b|良好|通过/.test(value)) {
      return qualitativeDecision("not_satisfied", chemical
        ? "The chemical resistance evidence reports incompatibility."
        : "The sealing evidence reports leakage or a failed test.");
    }
    if (!positive || !requested || !claim.testStandard || !claim.testCondition) {
      return qualitativeDecision("unverifiable", "Specify and match the medium, test temperature, duration and test result.");
    }
    return qualitativeDecision("satisfied", chemical
      ? "Chemical resistance is supported for the specified exposure."
      : "A separate sealing test supports the specified exposure.");
  }

  function evaluateQualitativeClaim(criterionId, claim, parsedRequirement) {
    const text = evidenceText(claim.value);
    const query = parsedRequirement.query;
    if (criterionId === "chemical" || criterionId === "sealing") return exposureDecision(criterionId, claim, query);
    if (criterionId === "flame") {
      return flameDecision(flameConditions(query), text, [claim.testCondition, claim.specimen].filter(Boolean).join(" "));
    }
    if (criterionId === "opaque" || criterionId === "transparent") {
      const terms = propertyIntent(query);
      if ((opaqueTerm.test(terms) && transparentTerm.test(terms)) ||
          /半透明|透光率|不透明度|(?:并非|不是|不能|不得)不透|\b(?:(?:not (?:be )?|non[- ]?)opaque|translucent|light transmittance)\b/i.test(query)) {
        return qualitativeDecision("unverifiable", "Clarify the optical requirement and light transmission threshold.");
      }
    }
    const rules = {
      transparent: [transparentValue, opaqueValue],
      opaque: [opaqueValue, transparentValue],
      flexible: [/^(?:flexible|柔性|柔软|可弯曲)$/, /^(?:not flexible|inflexible|rigid|brittle|不柔软|非柔性|刚性|脆性)$/],
      electrical: [insulatingValue, conductiveValue],
      conductive: [conductiveValue, insulatingValue]
    };
    const rule = rules[criterionId];
    if (rule?.[1].test(text) || (criterionId === "electrical" && /^(?:not insulating|不绝缘)$/.test(text))) {
      return qualitativeDecision("not_satisfied", "The verified property contradicts this requirement.");
    }
    if (rule?.[0].test(text)) {
      if (["electrical", "conductive"].includes(criterionId) &&
          (!claim.testCondition || !claim.testStandard || /\bESD\b|静电|\d\s*(?:[km]?v|Ω|ohm)/i.test(query))) {
        return qualitativeDecision("unverifiable", "Confirm the electrical test conditions and required performance.");
      }
      return qualitativeDecision("satisfied", "The verified property explicitly supports this requirement.");
    }
    return qualitativeDecision("unverifiable", "The requirement has no explicit threshold or decisive verified property value.");
  }


  // Require an explicit property statement. A missing transparency record,
  // a colour or a translucent finish cannot establish opacity.
  const transparentValue = /^(?:transparent|clear|optically clear|透明|全透明|光学透明)$/;
  const opaqueValue = /^(?:opaque|light[- ]?proof|not transparent|non[- ]?transparent|不透明|非透明|不透光|完全不透光)$/;
  const opaqueTerm = /遮光|\b(?:opaque|light[- ]?proof)\b/i;
  const transparentTerm = /透明|透光|\b(?:transparent|transparency|see[- ]through|clear|optical clarity|translucent|light transmittance)\b/i;
  const insulatingValue = /^(?:(?:electrically )?insulating|(?:non[- ]?|not )(?:electrically )?conductive|绝缘|电绝缘|(?:非|不|不具有)导电性?)$/;
  const conductiveValue = /^(?:(?:electrically )?conductive|conducts electricity|导电|具有导电性)$/;

  const negativeProperty = /(?:不\s*(?:可以|允许|能够?|得|可|应该?|许|准)?|禁止|严禁|非)\s*/;
  const negativeOptics = new RegExp(negativeProperty.source + "(?:为|是|呈|有)?\\s*(?:透明|透光)(?!率)", "g");
  const negativeConduction = new RegExp("(?:" + negativeProperty.source +
    "|(?:没有|无)\\s*)(?:具有|具备|产生|进行|有|为|是|能)?\\s*(?:导电性?|传导电流)", "g");

  // Consume the entire phrase before looking for "conductive" or a family
  // prohibition. Keep the original wording for numeric parsing and reporting.
  function propertyIntent(text) {
    return text
      // Consume only the yield phrase. A separate tensile request still counts.
      .replace(yieldStrengthTerms, " yield strength ")
      // Resolve the polarity before the material-ban parser and the positive
      // keyword matcher see the embedded words "transparent" or "导电".
      .replace(negativeOptics, " opaque ")
      .replace(/\b(?:non[-\s‐‑–]?|(?:(?:(?:must|shall|should|can)\s+)?not|cannot|(?:ca|must|should)n['’]t)\s+(?:be\s+)?)(?:transparent|see[- ]through|transmit light|optically clear)\b/gi, " opaque ")
      .replace(/\b(?:thermal(?:ly)?|heat)[- ]+(?:non[- ]?)?(?:conductive|conducting|insulat(?:ion|or|ing))\b|\bconductive heat transfer\b|热绝缘/gi, " thermal ")
      .replace(negativeConduction, " 电绝缘 ")
      .replace(/\b(?:(?:(?:(?:must|shall|should|does|do|can|may)\s+)?not|cannot|(?:ca|do|does|must|should)n['’]t)\s+(?:allowed to\s+)?(?:be\s+)?|non[-\s‐‑–]?|no\s+)(?:(?:electrically[-\s]+)?conduct(?:ive|ing)|conduct (?:electricity|current)|electrical conductivity)\b/gi, " electrical insulation ");
  }

  // An opposite property can disprove a requirement, never prove it.
  // If both properties support incompatible claims, retain both for review.
  function electricalConflict(properties, base, id) {
    const oppositeKey = id === "electrical" ? "electrical_conductivity" : "electrical_insulation";
    const [support, contradiction] = id === "electrical"
      ? [insulatingValue, conductiveValue] : [conductiveValue, insulatingValue];
    function matching(key, pattern) {
      const list = properties?.[key];
      return Array.isArray(list) ? list.filter(c => c && (!c.propertyKey || c.propertyKey === key) &&
        pattern.test(evidenceText(c.value))) : [];
    }
    const contrary = matching(oppositeKey, contradiction);
    if (!contrary.length) return null;
    const positive = matching(base.propertyKey, support);
    const evidence = [...positive, ...contrary].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    const decisive = !positive.length && contrary.every(c => claimIsVerifiable(c, oppositeKey) &&
      c.testStandard && c.testCondition && !["low", "quarantined"].includes(c.confidenceLevel) &&
      (!c.conflictStatus || c.conflictStatus === "none"));
    return {
      ...base, status: decisive ? "not_satisfied" : "unverifiable",
      explanation: decisive ? "The verified property contradicts this requirement."
        : "Review the conflicting or incomplete electrical evidence.",
      materialValue: evidence.map(formatClaimValue).join(" / "),
      evidenceSource: evidence.length === 1 ? evidenceSourceFor(evidence[0]) : null,
      evidenceSources: evidence.map(evidenceSourceFor).filter(Boolean),
      evidenceDetails: evidence.map(propertyEvidenceDetail)
    };
  }

  // Explicit terms only. Product names (battery, bottle, connector, cover) are
  // not evidence that the user specified a particular test or rating.
  const propertyTerms = [
    ["heat", "heat resistant", "continuous_use_temperature", /耐高?温|耐热|高温|长期使用温度|连续使用温度|\b(?:heat[- ]resistant|heat resistance|high temp(?:erature)?|continuous (?:use|service) temperature)\b/i],
    ["hdt", "heat deflection temperature", "hdt", /热变形温度|\b(?:hdt|heat (?:deflection|distortion) temperature)\b/i],
    ["electrical", "electrical insulation", "electrical_insulation", /绝缘|\b(?:insulat(?:ing|ion|or)|dielectric strength)\b/i],
    ["conductive", "electrical conductivity", "electrical_conductivity", /导电|\b(?:electrical conductivity|conductive|conducts? electricity)\b/i],
    ["chemical", "chemical resistant", "chemical_resistance", /耐(?:化学|腐蚀|溶剂|燃油|矿物油|油|酸|碱|介质)|抗腐蚀|\b(?:chemical(?:ly)?|solvent|corrosion|acid|alkali|(?:mineral )?oil)[- ](?:corrosion[- ])?resistan(?:t|ce)\b|\bresistant to (?:chemicals?|oil|acids?|alkali|solvents?|mineral oil)\b/i],
    ["sealing", "sealing", "waterproof_sealing", /密封|胶圈|垫圈|[oO]型圈|\b(?:seals?|sealing|sealed|gaskets?|o[- ]?rings?)\b/i],
    ["flexible", "flexible", "flexibility", /柔性|柔软|弹性|\b(?:flexible|flexibility|elastic|elastomer|soft|rubber)\b/i],
    ["opaque", "opaque", "transparency", opaqueTerm],
    ["transparent", "transparent", "transparency", transparentTerm],
    ["uv", "UV resistant", "uv_resistance", /紫外|防晒|\b(?:uv|ultraviolet|sunlight)\b/i],
    ["impact", "impact resistant", "impact_strength", /冲击|抗跌落|\b(?:impact|toughness|shock[- ]resistant)\b/i],
    ["weather", "weather resistant", "weather_resistance", /耐候|户外|室外|\b(?:weather(?:ing)?|outdoor|outside|ozone)\b/i],
    ["waterproof", "waterproof or low moisture", "water_absorption", /防水|耐水|低吸水|防潮|\b(?:waterproof|water[- ]resistant|low moisture|low water absorption)\b/i],
    ["lightweight", "lightweight", "density", /轻量|低密度|轻质|减重|\b(?:light[- ]?weight|low density|weight saving|lighter)\b/i],
    ["yieldStrength", "yield strength", "yield_strength", yieldStrengthPattern],
    ["strength", "high strength", "tensile_strength", /高强|拉伸强度|抗拉强度|\b(?:high[- ]strength|strong|tensile strength)\b/i],
    ["wear", "wear resistance", "wear_resistance", /耐磨|抗磨|\b(?:wear|abrasion|friction)\b/i],
    ["flame", "flame resistance", "flame_rating", /阻燃|耐燃|防火|自熄|\b(?:flame|fire[- ]resistant|self[- ]extinguishing|flammability|v[- ]?[012])\b/i],
    ["nonSolid", "non-solid or soft form", "physical_form", /非固体|液态|发泡|\b(?:non[- ]solid|liquid|foamable|foam|gel)\b/i],
    ["sustainable", "sustainability", "sustainability", /可持续|可回收|生物基|可堆肥|可再生|\b(?:sustainable|recyclable|recycled|bio[- ]based|compostable|renewable)\b/i],
    ["medical", "medical suitability", "medical_suitability", /医疗|植入|生物相容|灭菌|无菌|\b(?:medical|implant|biocompatible|sterile)\b/i],
    ["food", "food contact", "food_contact", /食品|食品接触|\bfood(?:[- ]contact)?\b/i]
  ].map(([id, label, propertyKey, pattern]) => ({ id, label, propertyKey, pattern }));

  const familyAliases = {
    PC: /聚碳酸酯|\bpolycarbonate\b/gi, ABS: /丙烯腈[- ]?丁二烯[- ]?苯乙烯|\bacrylonitrile[- ]butadiene[- ]styrene\b/gi,
    PA66: /(?:尼龙|聚酰胺|\bpolyamide|\bnylon|\bPA)[- ]?6[,./]?6(?![a-z0-9])|(?:尼龙|聚酰胺)六六/gi, PA6: /(?:尼龙|聚酰胺|\bpolyamide|\bnylon|\bPA)[- ]?6(?![a-z0-9])/gi,
    PA: /聚酰胺|尼龙|\b(?:nylon|polyamide)\b/gi, PP: /聚丙烯|\bpolypropylene\b/gi,
    PE: /聚乙烯|\bpolyethylene\b/gi, PVC: /聚氯乙烯|\bpolyvinyl chloride\b/gi,
    PTFE: /聚四氟乙烯|\bpolytetrafluoroethylene\b/gi
  };
  const familyCode = /(?<![A-Z0-9])(?:PA(?:6(?:6|10|12)?|11|12|46|9T|6T)?|MABS|ABS|PC|PP|PE|PETG?|PBT|PS|PPS|PPO|PPE|PMMA|PVC|PU|TPU|TPE|PEEK|PTFE|POM|HDPE|LDPE|LLDPE|MDPE|UHMWPE|HMWPE|PEX|PVDF|PFA|FEP|EPDM|FKM|NBR|SILICONE)(?![A-Z0-9])/g;
  function familyText(value) {
    let text = String(value || "").normalize("NFKC").toUpperCase()
      .replace(/(?<=[A-Z0-9])(?=(?:GF|CF)\d{1,2}(?![A-Z0-9]))/g, " ");
    for (const [token, alias] of Object.entries(familyAliases)) text = text.replace(alias, " " + token + " ");
    return text;
  }
  function familyTokens(value) {
    return [...new Set(familyText(value).match(familyCode) || [])];
  }
  // Collapse family names plus non-restrictive type suffixes into one marker.
  // Do not strip arbitrary trailing words: they may introduce a new constraint.
  function familyScope(part) {
    return familyText(part).replace(familyCode, "@")
      .replace(/@\s*(?:材料|树脂|塑料|材质|混合料|共混物|类|\b(?:MATERIALS?|GRADES?|RESINS?|PLASTICS?|BLENDS?)\b)/g, "@").trim();
  }
  function familyListOnly(part) {
    const scope = familyScope(part);
    return scope.includes("@") && !scope.replace(/以及|[@\s、/+&和或与及]|\b(?:AND|OR)\b/g, "").replace(/[.。]$/, "");
  }
  function familySubject(scope) {
    // "PC tensile strength ...", "HDT for PC" and "推荐...的PC材料" bind
    // the material separately from the requested property and its threshold.
    const leading = scope.match(/^(?:请\s*)?(?:(?:初筛|筛选|推荐|寻找|找|使用|采用|选用|只在(?:两款)?|(?:SCREEN|SELECT|RECOMMEND|USE|REQUIRE)\b)\s*)?@\s*(?:中|的)?\s*[:：]?\s*(.*)$/);
    const trailing = scope.match(/^(.+?)(?:的|\bFOR\b)\s*@\s*[.?？]?$/);
    const property = leading?.[1] ?? trailing?.[1];
    return property !== undefined && (!property || engineeringProperties.some(([, , , , pattern]) => pattern.test(property)) ||
      propertyTerms.some(term => term.pattern.test(property)) || extractCertificationRequirements(property).length > 0);
  }

  const quantitativeTail = new RegExp(
    /(?:\s|且|并且|且要求|但|和|、|\band\b)*/.source +
    "(?=(?:" + yieldStrengthPattern.source + "|拉伸强度|抗拉强度|热变形温度|连续使用温度|密度|tensile strength|HDT|density)" +
    /\s*(?:必须|至少|不低于|不超过|大于|小于|at least|at most|[<>≤≥=]|\d)/.source + ")", "i"
  );
  // Keep opt-outs and preferences out of every downstream hard parser.
  function requirementIntent(query) {
    const required = [], preferences = [], waived = [], exclusions = [], requiredFamilies = [], unresolved = [];
    const waive = /无需|不需要|不要求|不作要求|无要求|无须|不必|不用考虑|\b(?:no need (?:for|to)|not (?:required|needed|necessary)|optional|does not (?:require|need))\b/i;
    const prefer = /优先|偏好|尽量|最好|\b(?:prefer(?:red|ably)?|prioriti[sz]e|ideally|nice to have)\b/i;
    const banZh = /禁(?:用|止)|严禁|排除|避免|拒绝|勿用|勿使用|除外|不(?:允许|准|许|使用|采用|选|含|用|考虑|接受|透明|柔性|耐化学|阻燃|绝缘)|非绝缘|(?:不要|不得)(?!\s*(?:超过|高于|低于|小于|大于))|不(?:能|可|应)(?:以)?\s*(?:使用|选用|采用|包含|含|用|选|加入|掺入|为|是|接受)/;
    const banEn = /\b(?:ban(?:ned)?|prohibit(?:ed)?|forbid(?:den)?|disallow(?:ed)?|reject(?:ed)?|unacceptable|not (?:allowed|permitted|acceptable|accepted|accepting|to be used)|must exclude|avoid(?:ed)?|excluding|excluded?|without|neither|no(?!\s+(?:more|less|greater|lower|higher|need|above|below|over|under)\b)|not (?=flexible|transparent|flammable|insulating))\b/i;
    // "Must not be above 50 MPa" sets an upper bound, not a prohibition.
    const negativeVerb = /\b(?:cannot|(?:ca|do|must|should)n['’]t|never|(?:do|must|should|shall|may|can) not) (?:use|contain|include|allow|accept|be(?!\s*(?:(?:greater|higher|less|lower|above|over|under|below|more|equal|at|in|outside|between)\b|[<>=≤≥]))|select)\b/i;
    const passiveBan = /(?:\b(?:banned|prohibited|forbidden|disallowed|avoided|excluded|rejected|unacceptable|not (?:allowed|permitted|acceptable|accepted|be used))|禁用|禁止使用|不可用|不得使用|不允许使用|不(?:可|能)?接受|除外)\s*[.]?$/i;
    const banException = /不(?:禁用|禁止|限制|排除|拒绝|避免)|\bnot (?:be )?(?:ban(?:ned)?|prohibit(?:ed)?|forbid(?:den)?|disallow(?:ed)?|excluded?|reject(?:ed)?|avoid(?:ed)?|unacceptable)\b/i;
    const permission = /(?:\b(?:allowed|permitted|acceptable)|可用|可接受)\s*$/i;
    const insist = /必须(?:选|采用|使用|为|是)|(?:只|仅)(?:能|限|允许|可|接受|要|采用|使用|选|用)|指定(?:为|使用)|\b(?:only|must (?:use|be)|restricted to|requires?|required)\b/i;
    const namedBan = /@\s*[- ]FREE\b|\b(?:NOT|FREE OF|EXCEPT(?: FOR)?|OTHER THAN)\s+@|除(?:了)?\s*@.{0,60}以外/;
    // An explicit predicate starts a new scope. Keep coordinated objects
    // together in "PC and PA66 are banned", but separate them in
    // "prefer PC and PA66 is banned" or "PA66 is banned and PC preferred".
    function separateDirectives(part) {
      if (!familyTokens(part).length) return [part];
      const parts = [];
      let start = 0;
      for (const join of part.matchAll(/并且|以及|同时|[并且和或与、&]|\b(?:and|or)\b|(?=不要|不得|不含|不接受|不允许|禁止|禁用|严禁|排除|\b(?:avoid|without|free of)\b)/gi)) {
        const left = part.slice(start, join.index);
        const right = part.slice(join.index + join[0].length).trimStart();
        const independent = prefer.test(left) || waive.test(left) || passiveBan.test(left) || insist.test(left);
        if (!independent || !familyTokens(right).length) continue;
        if (!join[0] && !familyTokens(left).length) continue;
        const tail = right.match(quantitativeTail);
        const subject = tail?.index > 0 ? right.slice(0, tail.index).trim() : right;
        if (!banZh.test(subject) && !banEn.test(subject) && !negativeVerb.test(subject) && !namedBan.test(familyScope(subject)) &&
            !prefer.test(subject) && !waive.test(subject) && !insist.test(subject) && !permission.test(subject)) continue;
        parts.push(left, ";");
        start = join.index + join[0].length;
      }
      parts.push(part.slice(start));
      return parts;
    }
    let previous = "";
    // A trailing ordering instruction is not a second temperature requirement.
    const sort = query.match(/[,，;；]\s*(?:按\s*|(?:sort|order) by\s+)(超出下限的幅度|余量|margin|HDT\s*[-/]?\s*[ABC]?)\s*(升序|降序|ascending|descending)\s*[。.]?$/i);
    const clauses = (sort ? query.slice(0, sort.index) : query)
      .replace(/(?:但是?|然而|\bbut\b)/gi, ";")
      .replace(/([，,、;；。]|并且|并|且|同时|以及|\band\b|和|或|&)\s*(?=(?:不要求|不需要|无需|严禁|禁|避免|排除|不要|不能|不可|不得|不准|不接受|不允许|必须|需要|要求|优先|偏好|avoid|no need|exclude|must|cannot|(?:do|should|shall|may) not|prefer|without))/gi, ";")
      .split(/([，;；。\n]|,(?!\d)|(?<=\S)\s+(?:but|with)\s+(?=(?:tensile|yield|TS|density|hdt|thermal|must)\b))/i)
      .flatMap((part, i) => i % 2 ? [part] : separateDirectives(part));
    for (let i = 0; i < clauses.length; i += 2) {
      let part = clauses[i].trim();
      if (!part) continue;
      if (/[;；。\n]/.test(clauses[i - 1])) previous = "";
      // A trailing prohibition may govern a comma-separated list ("PC, ABS
      // and PP are not permitted"). Do not propagate it across directives.
      if (familyListOnly(part)) {
        const list = [part];
        while (/^[,，]$/.test(clauses[i + 1])) {
          const next = clauses[i + 2].trim();
          const last = passiveBan.test(next);
          if (!last && !familyListOnly(next)) break;
          list.push(next);
          i += 2;
          if (last) break;
        }
        part = list.join("、");
      }
      // In a pressure reading Pa is a unit, not the PA material family.
      const familyPart = part.replace(/(\d)\s*Pa\b/gi, "$1 ");
      const fam = familyTokens(familyPart);
      const terms = propertyIntent(part);
      const noRequirement = waive.test(part) || banException.test(part);
      const optional = prefer.test(part) && !/必须|严禁|\bmust\b/i.test(part);
      let tail = part.match(quantitativeTail);
      const listPart = tail?.index > 0 ? part.slice(0, tail.index) : part;
      // A partly recognized continuation must not silently release a named
      // exclusion. Keep unknown material codes pending for clarification.
      const continuedList = previous === "ban" && (familyListOnly(listPart) ||
        (fam.length && /[、/+和或与及]|\b(?:and|or)\b/i.test(listPart) &&
          !insist.test(listPart) && !permission.test(listPart) &&
          !propertyTerms.some(t => t.pattern.test(listPart)) && !extractCertificationRequirements(listPart).length));
      const isBan = !noRequirement && !optional && (banZh.test(terms) || banEn.test(terms) || negativeVerb.test(terms) ||
        (fam.length && namedBan.test(familyScope(terms))) ||
        continuedList);
      if (!noRequirement && !isBan && !optional) {
        if (fam.length && (familySubject(familyScope(familyPart)) || insist.test(part))) {
          if (fam.length === 1) {
            if (!requiredFamilies.includes(fam[0])) requiredFamilies.push(fam[0]);
          } else unresolved.push(part);
        } else if (fam.length && !permission.test(part) && (fam.length > 1 || hdtPattern.test(query) || /受限|限制使用|\brestricted\b/i.test(part))) {
          // Ambiguous blends and material references need confirmation.
          unresolved.push(part);
        }
        required.push(part);
        previous = "";
        continue;
      }
      // Preserve numeric clauses on either side of a family restriction,
      // including "tensile strength >= 50 MPa without PC".
      const prefix = part.match(/^(.+?(?:[GMK]?Pa|°[CF]|℃|g\/cm[3³]))\s*(?:and\b|且|并且|和|(?=without\b|excluding\b|禁用|不得用))\s*(.+)$/i);
      if (isBan && prefix && !familyTokens(prefix[1]).length && familyTokens(prefix[2]).length) {
        required.push(prefix[1]);
        part = prefix[2];
        tail = part.match(quantitativeTail);
      }
      // A separately named quantitative requirement stays required even if
      // there was no punctuation between it and a rejected material.
      if (tail?.index > 0 && (fam.length || propertyTerms.some(t => t.pattern.test(part.slice(0, tail.index))))) {
        required.push(part.slice(tail.index));
        part = part.slice(0, tail.index).trim();
      }
      previous = isBan ? "ban" : "";
      if (noRequirement) waived.push(part);
      else if (optional) preferences.push(part);
      else if (fam.length) {
        for (const family of fam) if (!exclusions.includes(family)) exclusions.push(family);
        // Resolve aliases such as "nylon 6/6" before splitting a blend on "/".
        const other = familyText(part).split(/以及|[、/+和或与及]|\b(?:and|or|nor)\b/i).filter(t => t.trim() && !familyTokens(t).length);
        if (other.length || /含氟|含卤|重金属|含铅/.test(part)) unresolved.push(part);
      } else unresolved.push(part);
    }
    return { required: required.join(", "), exclusions, requiredFamilies, preferences, waived, unresolved,
      sortRequest: sort && { by: sort[1], ascending: /升序|ascending/i.test(sort[2]) } };
  }

  function unsupportedRequirements(intent, certifications, numericConstraints) {
    const constraints = unsupportedConstraintDefinitions
      .filter(def => def.patterns.some(pattern => pattern.test(intent.required)))
      .filter(def => !(def.code === "certification" && certifications.length && !/食品接触|food contact|其他认证/i.test(intent.required)))
      .map(({ code, label, zh }) => ({ code, label, zh }));
    for (const part of intent.unresolved) {
      constraints.push({ code: "exclusion", label: "Confirm exclusion: " + part, zh: "请明确禁用范围 · " + part });
    }
    for (const part of intent.required.split(/[,，;；]/)) {
      // A known criterion in another clause does not account for a hard
      // requirement here. In particular, digits in IP codes are not limits.
      const explicit = /(?:必须|务必|仅限|须符合|需通过|需要满足|\bmust\b|\brequired\b)/i.test(part);
      const terms = propertyIntent(part);
      const recognized = propertyTerms.some(t => t.pattern.test(terms)) ||
        extractCertificationRequirements(part).length || familyTokens(part).some(f => intent.requiredFamilies.includes(f)) ||
        numericConstraints.some(bound => bound.raw.includes(part.trim()) || part.includes(bound.raw));
      if (/无卤|无氟|无铅|无石棉|(?:halogen|fluorine|lead|asbestos)[- ]free|未知规范|\bIP\s*\d{2}\b/i.test(part) ||
          (explicit && !recognized)) {
        constraints.push({ code: "unresolved", label: "Confirm requirement: " + part.trim(), zh: "请确认未识别的限制 · " + part.trim() });
      }
    }
    return constraints;
  }

  function describeNumeric(bound, language = "en") {
    if (bound.value == null || bound.issue) return bound.raw;
    const op = ({ ">=": "≥", "<=": "≤" })[bound.op] || bound.op;
    const limit = op === "range" ? bound.value + " – " + bound.upper : op + " " + bound.value;
    const kind = language === "zh"
      ? { minimum: "最小保证值", maximum: "最大保证值", typical: "典型值" }[bound.valueType]
      : { minimum: "guaranteed minimum", maximum: "guaranteed maximum", typical: "typical" }[bound.valueType];
    return [limit + " " + (bound.unit === "degC" ? "°C" : bound.unit),
      bound.loadMpa != null ? "@ " + bound.loadMpa + " MPa" : null,
      bound.hdtMethod ? "HDT " + bound.hdtMethod : null,
      bound.testStandard, bound.testCondition,
      bound.humidityPercent != null ? bound.humidityPercent + "% RH" : null,
      bound.speedMmPerMin != null ? bound.speedMmPerMin + " mm/min" : null,
      ...dimensions.filter(([key]) => bound[key] != null).map(([key, en, zh]) =>
        (language === "zh" ? zh : en) + " " + bound[key] + " mm"),
      language === "zh" ? ({ transverse: "横向", longitudinal: "纵向" })[bound.orientation] : bound.orientation,
      language === "zh" ? ({ dry: "干态", wet: "湿态", conditioned: "调湿态" })[bound.state] : bound.state,
      kind || (bound.guaranteed ? (language === "zh" ? "保证值" : "guaranteed") : null)].filter(Boolean).join(" · ");
  }

  function parseRequirement(description) {
    const query = String(description || "").trim();
    if (requirementParseCache.has(query)) return requirementParseCache.get(query);
    const intent = requirementIntent(normalizeEngineeringTerms(query));
    const text = intent.required;
    const numericConstraints = parseNumericRequirements(text, intent.sortRequest);
    const certificationRequirements = extractCertificationRequirements(text);
    const criteria = numericConstraints.map(bound => ({
      id: bound.id, propertyKey: bound.propertyKey, label: bound.label, bound
    }));
    const terms = propertyIntent(text);
    for (const { id, label, propertyKey, pattern } of propertyTerms) {
      if (pattern.test(terms) && !criteria.some(c => c.propertyKey === propertyKey)) {
        criteria.push({ id, label, propertyKey });
      }
    }
    const unsupportedConstraints = unsupportedRequirements(intent, certificationRequirements, numericConstraints);
    // Retain legacy minimum fields for read-only clients. Never use them to
    // compare values, display strict operators or represent upper bounds.
    const minimum = id => numericConstraints.find(c =>
      c.id === id && [">=", ">", "range"].includes(c.op) && c.value >= 0 && !c.issue)?.value ?? null;
    const hardConstraints = {
      minimumTemperatureC: minimum("heat"), minimumHdtC: minimum("hdt"), minimumTensileMpa: minimum("strength"),
      unsupportedLowTemperatureC: numericConstraints.find(c => c.id === "heat" && c.value < 0)?.value ?? null
    };
    const result = {
      query, ...intent, numericConstraints, certificationRequirements, unsupportedConstraints,
      criteria, hardConstraints,
      requirements: [...criteria.map(c => c.label), ...certificationRequirements.map(c => c.label)],
      sources: criteria.map(c => ({ id: c.id, label: c.label, source: c.bound ? "numeric" : "keyword" })),
      evidenceContext: numericConstraints[0] || {}
    };
    if (requirementParseCache.size >= 100) requirementParseCache.delete(requirementParseCache.keys().next().value);
    requirementParseCache.set(query, result);
    return result;
  }

  function extractCriteria(description) { return parseRequirement(description).criteria; }
  function scoreMaterial(description, item) {
    return evaluateEvidenceRecommendation(item, parseRequirement(description));
  }


  function familyRequirement(item, family, prohibited) {
    const identity = [item.family, item.material_family, item.evidence?.identity?.materialFamily, item.abbr,
      item.name, item.name_en, item.name_zh, item.commercialGrade, item.evidence?.identity?.commercialGrade].filter(Boolean);
    const tokens = familyTokens(identity.join(" "));
    const under = (token, parent) => (parent === "PA" && token.startsWith("PA") && token !== "PA") ||
      (parent === "PE" && ["HDPE", "LDPE", "LLDPE", "MDPE", "UHMWPE", "HMWPE", "PEX"].includes(token));
    // An ABS ban also excludes the modified MABS family. Never use a
    // modified grade as proof of a positive request for plain ABS.
    const matches = tokens.some(t => t === family || under(t, family) ||
      (prohibited && family === "ABS" && t === "MABS"));
    const label = (prohibited ? "Exclude " : "Require ") + family;
    // A family name alone ("PA") proves neither presence nor absence of PA66.
    const coarse = !matches && tokens.some(t => under(family, t) && !tokens.some(child => under(child, t)));
    const unconfirmed = !tokens.length || coarse || (!prohibited && tokens.length > 1);
    const fails = prohibited ? matches : !matches;
    return {
      requirement: label, detectedConstraint: label,
      materialValue: tokens.join(" / ") || null, evidenceSource: null, critical: true, propertyKey: "material_family",
      status: unconfirmed ? "unverifiable" : fails ? "not_satisfied" : "satisfied",
      explanation: unconfirmed ? "Confirm the material family before selection." : prohibited
        ? matches ? "This family is explicitly excluded." : "The identified family is outside the exclusion."
        : matches ? "The requested material family is confirmed." : "The required material family does not match."
    };
  }

  function evaluateEvidenceRecommendation(item, parsedRequirement) {
    const requirementResults = [
      ...parsedRequirement.criteria.map(criterion => evaluateRequirementEvidence(item, criterion, parsedRequirement)),
      ...parsedRequirement.certificationRequirements.map(requirement => evaluateCertificationEvidence(item, requirement)),
      ...parsedRequirement.exclusions.map(family => familyRequirement(item, family, true)),
      ...parsedRequirement.requiredFamilies.map(family => familyRequirement(item, family, false)),
      ...parsedRequirement.unsupportedConstraints.map(constraint => ({
        requirement: constraint.label, detectedConstraint: constraint.label, materialValue: null, status: "unverifiable",
        evidenceSource: null, critical: true, propertyKey: null,
        explanation: "Confirm the scope or supply verified evidence before selection."
      }))
    ];
    const confidence = item.data_quality?.confidence_level || item.data_quality?.level || "quarantined";
    const quarantined = confidence === "quarantined" || item.data_quality?.verification_status === "quarantined";
    const score = calculateEvidenceScore(requirementResults, confidence);
    const reasons = requirementResults.filter(r => r.status === "satisfied")
      .map(r => r.requirement + ": " + r.explanation).slice(0, 3);
    const warnings = requirementResults.filter(r => r.status !== "satisfied")
      .map(r => r.requirement + ": " + r.status + " - " + r.explanation).slice(0, 5);
    let bucket = "potential";
    if (quarantined || requirementResults.some(r => r.status === "not_satisfied")) {
      bucket = "rejected";
    } else if (["high", "medium"].includes(confidence) &&
      item.data_quality?.recommendation_eligible !== false && !item.data_quality?.reference_only &&
      (parsedRequirement.criteria.length || parsedRequirement.certificationRequirements.length) &&
      requirementResults.every(r => r.status === "satisfied")) {
      bucket = "verified";
    }
    return {
      material: item, score, evidenceScore: score, confidenceLevel: confidence,
      verificationStatus: item.data_quality?.verification_status || "unverified",
      referenceOnly: confidence === "low" || !!item.data_quality?.reference_only,
      bucket, reasons, warnings, requirementResults, matchedCriteria: parsedRequirement.requirements
    };
  }

  function standardKey(text) {
    // Whitespace is insignificant, but a part number or edition is not.
    return normalizeEngineeringTerms(text).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  }

  function conditionKey(text) {
    return String(text || "").normalize("NFKC").toLowerCase()
      .replace(/(-?\d+(?:\.\d+)?)\s*(?:°\s*|deg\s*)?c\b/g, "$1c")
      .replace(/(\d)\s+(mpa|mm|h|%)\b/g, "$1$2")
      .replace(/[,;，；]+/g, " ").replace(/\s+/g, " ").trim();
  }

  // Only a definite mismatch can remove a reading. Incomplete or conflicting
  // metadata must not hide a lower value behind a better documented one.
  function conditionMatch(claim, bound) {
    if (!bound) return "match";
    if (bound.testStandard && claim.testStandard && standardKey(bound.testStandard) !== standardKey(claim.testStandard)) return "other";
    if (bound.hdtMethod && claim.testStandard && !isoHdtStandard(claim.testStandard)) return "other";
    const supplied = [claim.testCondition, claim.specimen, claim.state, claim.orientation]
      .filter(Boolean).join("; ").normalize("NFKC");
    const readings = {};
    let uncertain = false;
    const collect = (key, value) => {
      if (Object.hasOwn(readings, key) && readings[key] !== value) uncertain = true;
      readings[key] = value;
    };
    let actual = specimenContext(supplied, collect);
    if (bound.propertyKey === "yield_strength") {
      actual = yieldHumidityContext(actual, collect);
      if (Number.isNaN(readings.humidityPercent)) uncertain = true;
    }
    if (bound.propertyKey === "hdt") {
      const loads = [];
      actual = actual.replace(measurementPattern, (match, num, unit, end, endUnit, suffix, offset, source) => {
        const load = convertEngineeringValue(num, unit || endUnit, "MPa");
        if (load === null) return match;
        loads.push(end || suffix || inexactLoadPrefix.test(source.slice(0, offset)) ? null : load);
        return " ";
      });
      if (loads.length > 1 || loads.includes(null)) uncertain = true;
      else if (loads.length) readings.loadMpa = loads[0];
    }
    const recorded = conditionKey(actual);
    const temperatures = new Set(recorded.match(/(?<![\d.])[+-]?[\d.]+c\b/g) || []);
    if (uncertain || readings.specimenIssue || ambiguousSpecimen(supplied) || temperatures.size > 1) return "uncertain";
    for (const key of specimenKeys) {
      if (bound[key] == null) continue;
      if (readings[key] == null) uncertain = true;
      else if (bound[key] !== readings[key]) return "other";
    }
    if (bound.hdtMethod && !matchesHdtMethod(claim, bound.hdtMethod)) uncertain = true;
    if (bound.testCondition) {
      const requested = conditionKey(bound.testCondition);
      if (!requested || !(" " + recorded + " ").includes(" " + requested + " ")) {
        if (temperatures.size && /^[+-]?[\d.]+c$/.test(requested)) return "other";
        uncertain = true;
      }
    }
    return uncertain ? "uncertain" : "match";
  }

  function validYieldMeasurement(claim) {
    const mpa = convertEngineeringValue(claim?.value, claim?.unit, "MPa");
    return Number.isFinite(mpa) && mpa > 0;
  }

  function compareMeasurement(claim, bound) {
    const actual = convertEngineeringValue(claim.value, claim.unit, bound.unit);
    const kind = claim.valueType;
    if (!Number.isFinite(actual) || !Number.isFinite(bound.value)) {
      return { status: "unverifiable", explanation: "Check the value, unit and physical dimension." };
    }
    const detail = { comparisonValue: actual, comparisonUnit: bound.unit, valueType: kind };
    if (!["typical", "minimum", "maximum"].includes(kind) ||
        (bound.guaranteed && kind === "typical") || (bound.valueType && kind !== bound.valueType) ||
        (kind === "minimum" && ![">", ">="].includes(bound.op)) ||
        (kind === "maximum" && !["<", "<="].includes(bound.op))) {
      return { ...detail, status: "unverifiable", explanation: "The value type cannot prove the requested bound." };
    }
    const comparisons = {
      ">": actual > bound.value, ">=": actual >= bound.value, "=": actual === bound.value,
      "<": actual < bound.value, "<=": actual <= bound.value,
      range: actual >= bound.value && actual <= bound.upper
    };
    const pass = comparisons[bound.op];
    if (typeof pass !== "boolean") return { status: "unverifiable", explanation: "Confirm the comparison operator." };
    return { ...detail, status: pass ? "satisfied" : "not_satisfied",
      explanation: kind + " " + actual + " " + bound.unit + (pass ? " meets " : " does not meet ") + describeNumeric(bound) + "." };
  }

  function evaluateRequirementEvidence(item, criterion, parsed) {
    const { id, label, propertyKey, bound } = criterion;
    const base = {
      requirement: label, detectedConstraint: bound ? label + " " + describeNumeric(bound) : label,
      materialValue: null, evidenceSource: null, critical: true, propertyKey, bound
    };
    const gap = (explanation, status = "unverifiable") => ({ ...base, status, explanation });
    if (bound?.issue) return gap(bound.issue);
    if (!bound && ["heat", "hdt", "strength", "yieldStrength", "lightweight", "impact", "waterproof"].includes(id)) {
      return gap("The requirement has no explicit threshold. Specify a measurable limit and test conditions.");
    }
    if (id === "electrical" || id === "conductive") {
      const conflict = electricalConflict(item.evidence?.properties, base, id);
      if (conflict) return conflict;
    }
    const claims = item.evidence?.properties?.[propertyKey];
    if (!Array.isArray(claims) || !claims.length) return gap("Property data unavailable.", "unknown");
    let uncertain = false;
    const applicable = claims.filter(c => {
      if (!c || (c.propertyKey && c.propertyKey !== propertyKey)) return false;
      const match = conditionMatch(c, bound);
      if (match === "uncertain") uncertain = true;
      return match !== "other";
    }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    if (!applicable.length) return gap("No evidence matches the requested standard, load and test conditions.");
    base.evidenceSources = applicable.map(evidenceSourceFor).filter(Boolean);
    base.materialValue = applicable.map(formatClaimValue).filter(Boolean).join(" / ") || null;
    base.evidenceDetails = applicable.map(propertyEvidenceDetail);
    if (applicable.length === 1) base.evidenceSource = evidenceSourceFor(applicable[0]);
    if (applicable.some(c => c.conflictStatus && c.conflictStatus !== "none")) return gap("Source evidence is marked conflicting.");
    if (uncertain) return gap("Incomplete or ambiguous test conditions. Check the specimen dimensions, orientation and test conditions.");
    if (applicable.some(c => c.value == null || String(c.value).trim() === "")) return gap("Property data unavailable.", "unknown");
    const incomplete = applicable.find(c => !claimIsVerifiable(c, propertyKey) ||
      ["low", "quarantined"].includes(c.confidenceLevel) || (bound && !(standardKey(c.testStandard) && conditionKey(c.testCondition))));
    if (incomplete) return gap(evidenceGapExplanation(incomplete, propertyKey));
    // A requested standard alone cannot select among different temperatures,
    // specimens or states. Normalise units before comparing like-for-like data.
    const contexts = new Set(applicable.map(c => JSON.stringify([
      standardKey(c.testStandard), conditionKey(c.testCondition), conditionKey(c.specimen),
      conditionKey(c.state), conditionKey(c.orientation), bound ? null : conditionKey(c.valueType)
    ])));
    if (contexts.size > 1) return gap("Specify the test standard, temperature, specimen, state and value type.");
    let decisions = applicable.map(c => bound ? compareMeasurement(c, bound) :
      evaluateQualitativeClaim(id, c, { query: parsed.required }));
    decisions.forEach(({ comparisonValue, comparisonUnit }, index) => {
      if (comparisonValue != null) Object.assign(base.evidenceDetails[index], { comparisonValue, comparisonUnit });
    });
    if (bound && new Set(applicable.map(c => c.valueType)).size > 1) {
      // An interval is not two votes on the same comparison. Validate all
      // readings first and retain both endpoints in the displayed evidence.
      const values = { minimum: [], maximum: [], typical: [] };
      for (const d of decisions) {
        if (!Object.hasOwn(values, d.valueType) || !Number.isFinite(d.comparisonValue)) {
          return gap("The value type or unit cannot prove the requested bound.");
        }
        values[d.valueType].push(d.comparisonValue);
      }
      const lower = Math.max(...values.minimum), upper = Math.min(...values.maximum);
      if (lower > upper || values.typical.some(v => v < lower || v > upper)) {
        return gap("Conflicting evidence for this condition. Review all listed values and sources.");
      }
      const kind = bound.valueType || ([">", ">="].includes(bound.op) ? "minimum" : ["<", "<="].includes(bound.op) ? "maximum" : null);
      if (!kind || !values[kind].length) return gap("The value type cannot prove the requested bound.");
      decisions = decisions.filter(d => d.valueType === kind);
    }
    if (decisions.some(d => d.status !== decisions[0].status)) {
      return gap("Conflicting evidence for this condition. Review all listed values and sources.");
    }
    if (decisions.length > 1 && decisions[0].status !== "unverifiable") {
      return { ...base, status: decisions[0].status, explanation: [...new Set(decisions.map(d => d.explanation))].join(" ") };
    }
    return { ...base, ...decisions[0] };
  }

  function claimIsVerifiable(claim, propertyKey) {
    const numericEngineeringProperties = new Set([
      "density",
      "tensile_strength",
      "yield_strength",
      "hdt",
      "continuous_use_temperature",
      "glass_transition_temperature",
      "melting_temperature",
      "flexural_strength",
      "impact_strength",
      "elongation",
      "thermal_conductivity",
      "dielectric_constant",
      "water_absorption"
    ]);
    const source = claim.source || {};
    const sourceVerified =
      ["verified", "partially_verified"].includes(claim.verificationStatus) &&
      ["manufacturer", "official_datasheet", "academic", "distributor"].includes(source.sourceType) &&
      hasDocumentSource(source);
    if (!sourceVerified) return false;
    if (propertyKey === "yield_strength" && !validYieldMeasurement(claim)) return false;
    if (numericEngineeringProperties.has(propertyKey)) {
      return Boolean(claim.testStandard && claim.testCondition);
    }
    return true;
  }

  function evidenceGapExplanation(claim, propertyKey) {
    if (!hasDocumentSource(claim.source)) return "Source not verified.";
    if (!["verified", "partially_verified"].includes(claim.verificationStatus)) return "Property evidence is not verified.";
    if (!claim.testStandard) return "Test standard unavailable.";
    if (!claim.testCondition && propertyKey) return "Test condition unavailable.";
    return "Property evidence is unverifiable.";
  }

  function propertyEvidenceDetail(claim) {
    return {
      value: formatClaimValue(claim), standard: claim.testStandard, condition: claim.testCondition,
      valueType: claim.valueType, source: evidenceSourceFor(claim),
      evidenceId: claim.evidenceId, evidenceVersion: claim.evidenceVersion,
      originalValue: claim.originalValue, originalUnit: claim.originalUnit,
      originalTestStandard: claim.originalTestStandard,
      specimen: claim.specimen, state: claim.state, orientation: claim.orientation
    };
  }

  function evidenceSourceFor(claim) {
    if (!claim?.source?.sourceTitle && !claim?.source?.sourceUrl) return null;
    return {
      sourceType: claim.source.sourceType || "unknown",
      sourceTitle: claim.source.sourceTitle || null,
      sourceUrl: claim.source.sourceUrl || null,
      sourceDate: claim.source.sourceDate || null,
      sourceVersion: claim.source.sourceVersion || null,
      sourcePage: claim.source.sourcePage ?? null
    };
  }

  function formatClaimValue(claim) {
    if (!claim || claim.value === null || claim.value === undefined || claim.value === "") return null;
    return `${claim.value}${claim.unit ? ` ${claim.unit}` : ""}`;
  }


  function calculateEvidenceScore(results, confidence) {
    if (!results.length || confidence === "quarantined") return 0;
    const statusWeights = {
      satisfied: 1,
      unknown: 0,
      unverifiable: 0,
      not_satisfied: 0
    };
    const qualityWeights = { high: 1, medium: 0.72, low: 0.3, quarantined: 0 };
    const conditionScore = results.reduce((sum, result) => sum + statusWeights[result.status], 0) / results.length;
    const sourceCoverage = results.filter((result) => result.evidenceSource?.sourceUrl).length / results.length;
    const knownCoverage = results.filter((result) => !["unknown", "unverifiable"].includes(result.status)).length / results.length;
    return Math.round((conditionScore * 0.55 + sourceCoverage * 0.2 + knownCoverage * 0.1 + (qualityWeights[confidence] || 0) * 0.15) * 100);
  }

  function createEmptyGroups() {
    return {
      verifiedMatches: [],
      potentialMatches: [],
      rejectedMaterials: []
    };
  }

  // IDs are a stable display order, not a proxy for better performance.
  function compareIds(left, right) {
    const a = String(left.material.id), b = String(right.material.id);
    return a < b ? -1 : a > b ? 1 : 0;
  }

  // A margin is meaningful only for a shared, directed bound, with comparable
  // evidence across the entire verified group. Use the closest measured limit
  // when the same test has multiple supporting sources.
  function comparableMargins(entries, index) {
    let context;
    const margins = new Map();
    for (const entry of entries) {
      const row = entry.requirementResults[index];
      const bound = row?.bound;
      if (entry.bucket !== "verified" || row?.status !== "satisfied" ||
          ![">", ">=", "<", "<=", "range"].includes(bound?.op) ||
          !row.evidenceDetails?.length) return null;
      let margin = Infinity;
      for (const point of row.evidenceDetails) {
        const key = JSON.stringify([row.propertyKey, bound.op, bound.value, bound.upper, bound.unit,
          standardKey(point.standard), conditionKey(point.condition), conditionKey(point.specimen),
          conditionKey(point.state), conditionKey(point.orientation), point.valueType]);
        if (context == null) context = key;
        const value = point.comparisonValue;
        if (context !== key || point.comparisonUnit !== bound.unit || !Number.isFinite(value)) return null;
        const difference = bound.op === "range" ? Math.min(value - bound.value, bound.upper - value)
          : bound.op.startsWith("<") ? bound.value - value : value - bound.value;
        if (!Number.isFinite(difference) || difference < 0) return null;
        margin = Math.min(margin, difference);
      }
      margins.set(entry, margin);
    }
    return margins;
  }

  function requestedTieOrder(parsed) {
    const sort = parsed.sortRequest;
    if (!sort) return "id";
    const byHdt = /^HDT/i.test(sort.by);
    const method = byHdt && hdtMethod(sort.by);
    const bounds = parsed.numericConstraints;
    const eligible = bounds.filter(bound => !bound.issue && (byHdt ?
      bound.id === "hdt" && (!method || method.method === bound.hdtMethod) :
      sort.by !== "超出下限的幅度" || bound.op.startsWith(">")));
    if (eligible.length !== 1 || (byHdt && eligible[0].op === "range")) return "id";
    // For an upper bound the smallest measurement has the largest margin.
    const ascending = byHdt && eligible[0].op.startsWith("<") ? !sort.ascending : sort.ascending;
    return (ascending ? "margin-small-" : "margin-") + bounds.indexOf(eligible[0]);
  }

  function orderVerified(entries, requested = "id") {
    const options = [];
    let order = "id", margins;
    if (entries.length > 1) {
      entries[0].requirementResults.forEach((row, index) => {
        if (!row.bound) return;
        const values = comparableMargins(entries, index);
        if (!values) return;
        options.push(index);
        if (requested === "margin-" + index || requested === "margin-small-" + index) {
          order = requested;
          margins = values;
        }
      });
    }
    const direction = order.startsWith("margin-small-") ? -1 : 1;
    const sorted = [...entries].sort((a, b) => b.score - a.score ||
      (margins && direction * (margins.get(b) - margins.get(a))) || compareIds(a, b));
    return { sorted, order, options };
  }

  function createLocalRecommendationProvider() {
    return {
      id: "evidence-rules-v3",
      async recommend({ description, materials, limit = 5 }) {
        const gradeMaterials = materials.filter((item) =>
          item?.entityType !== "polymer_family" && item?.record_type !== "polymer_family" &&
          item?.record_origin !== "generated" && !/^(?:comm|gen)-/i.test(item?.id || "") &&
          (item?.catalog_visibility == null || item.catalog_visibility === "public")
        );
        const trimmed = description.trim();
        const parsedRequirement = parseRequirement(trimmed);
        const emptyGroups = createEmptyGroups();
        if (!trimmed) {
          return {
            provider: this.id,
            query: "",
            criteria: parsedRequirement.requirements,
            parsedRequirement,
            recommendations: [],
            groups: emptyGroups,
            status: "empty",
            eligibleMaterialCount: 0
          };
        }

        if (
          !parsedRequirement.criteria.length &&
          !parsedRequirement.certificationRequirements?.length
        ) {
          return {
            provider: this.id,
            query: trimmed,
            criteria: parsedRequirement.requirements,
            parsedRequirement,
            recommendations: [],
            groups: emptyGroups,
            status: "needs_clarification",
            eligibleMaterialCount: gradeMaterials.filter((item) => item.data_quality?.recommendation_eligible).length
          };
        }

        const evaluated = gradeMaterials
          .map((item) => evaluateEvidenceRecommendation(item, parsedRequirement))
          .sort((left, right) => right.score - left.score || compareIds(left, right));
        const tieOrder = requestedTieOrder(parsedRequirement);
        const group = bucket => {
          let entries = evaluated.filter(entry => entry.bucket === bucket);
          // Compare the entire verified group before applying any display limit.
          if (bucket === "verified" && tieOrder !== "id") entries = orderVerified(entries, tieOrder).sorted;
          let rank;
          return entries.slice(0, limit).map((entry, index) => {
            if (entry.score !== entries[index - 1]?.score) rank = index + 1;
            const tied = rank !== index + 1 || entry.score === entries[index + 1]?.score;
            return { ...entry, evidenceRank: rank, tied };
          });
        };
        const groups = {
          verifiedMatches: group("verified"),
          potentialMatches: group("potential"),
          rejectedMaterials: group("rejected")
        };
        const recommendations = [...groups.verifiedMatches, ...groups.potentialMatches];
        const verifiedTotal = evaluated.filter(entry => entry.bucket === "verified").length;

        return {
          provider: this.id,
          query: trimmed,
          criteria: parsedRequirement.requirements,
          parsedRequirement,
          requestedTieOrder: tieOrder,
          recommendations,
          groups,
          verifiedTotal,
          totals: {
            verified: verifiedTotal,
            potential: evaluated.filter(entry => entry.bucket === "potential").length,
            rejected: evaluated.filter(entry => entry.bucket === "rejected").length
          },
          // AI eligibility follows the full result, including undisclosed cards.
          rejectedMaterialIds: evaluated.filter((entry) => entry.bucket === "rejected").map((entry) => entry.material.id),
          status: groups.verifiedMatches.length
            ? "verified_matches"
            : groups.potentialMatches.length
              ? "potential_matches"
              : "no_safe_match",
          eligibleMaterialCount: gradeMaterials.filter((item) => item.data_quality?.recommendation_eligible).length,
          referenceMaterialCount: gradeMaterials.filter((item) => item.data_quality?.reference_only).length,
          quarantinedMaterialCount: gradeMaterials.filter((item) => item.data_quality?.level === "quarantined").length
        };
      }
    };
  }

  function createRecommendationService({ provider = createLocalRecommendationProvider(), materials = [] } = {}) {
    return {
      provider,
      async recommend(description, options = {}) {
        return provider.recommend({
          description,
          materials,
          limit: options.limit || 5
        });
      }
    };
  }

  window.MatFinderAI = {
    createLocalRecommendationProvider,
    createRecommendationService,
    orderVerified,
    hdtMethod,
    matchesHdtMethod,
    removeYieldStrengthTerms,
    validYieldMeasurement,
    parseRequirement,
    describeNumeric,
    scoreMaterial,
    extractCriteria,
    hasDocumentSource,
    claimIsVerifiable,
    evaluateEvidenceRecommendation
  };


})();
