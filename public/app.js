let materials = [];
let polymerFamilies = [];
let catalogLayerStats = null;
// Undefined belongs to older APIs. An explicit null means the server could
// not attest the version, so IDs cannot carry evidence across requests.
let catalogPageGeneration;
let evidenceResetNotice = false;
let pilotStatus = { target: 0, families: [], counts: {}, slots: [] };
let auditSummary = {};
let auditMaterials = [];
let auditMaterialTotal = 0;
let adminToken = null;
let auditSearchTimer;
let materialCatalogTotal = 0;
const emptyCatalogFacets = () => ({
  categories: { all: 0, options: [] },
  performance: { all: 0, groups: [], options: [] },
  domains: { all: 0, options: [] }
});
let catalogFacets = emptyCatalogFacets();
let catalogRequestId = 0;
let catalogLoadError = false;
let catalogQueryResetPending = false;
let catalogInitializing = false;
let pendingCatalogStats = null;
const optionalLoads = {
  stats: { path: "/api/catalog-stats", status: "idle" },
  families: { path: "/api/polymer-families", status: "idle" },
  pilot: { path: "/api/pilot-status", status: "idle" }
};
const retryDeadlines = Object.create(null);
let recommendationRequestId = 0;
let candidatePool = null;
let candidateFlight = null;
const candidateRetentionMs = 30_000;
const materialDetailCache = new Map();
const MATERIAL_DETAIL_CACHE_LIMIT = 30;
const materialDetailRequests = new Map();
const selectedMaterialEntities = new Map();
const compareSelectionIntents = new Map();
let compareIntentId = 0;
let detailRequestId = 0;
const pendingAnalyses = new Map();
let aiCooldownUntil = 0;
let aiCooldownTimer = null;
const aiComparisonInteraction = { key: null, generation: 0, pending: null, error: null };
let materialSearchTimer = null;
const apiBaseUrl = String(window.MatFinderConfig?.apiBaseUrl || "").replace(/\/$/, "");
const DEFAULT_MIN_TEMP = -200;
const DEFAULT_MIN_STRENGTH = 0;

const i18n = {
  zh: {
    brandEyebrow: "高分子为核心的工程材料数据库 + AI",
    languageLabel: "语言",
    filtersToggle: "筛选",
    comparedUnit: "个对比",
    requirementLabel: "需求描述",
    requirementPlaceholder: "需要一种轻量、耐热、并且电绝缘的材料。",
    recommendButton: "推荐材料",
    clearButton: "清空",
    analysisPanelLabel: "AI 材料分析",
    selectMaterial: "选择一种材料",
    gptExplanation: "GPT 解释",
    analysisEmpty: "打开材料详情后，可手动选择 AI 分析。",
    analyzeWithAi: "AI 分析",
    aiDisclosure: "点击后会把获准的物性数值、单位和测试条件发给 OpenAI 筛选，可能产生费用。",
    aiCachedNotice: "已有本次会话的分析结果，点击只会读取缓存。",
    aiCooldown: (seconds) => `AI 请求已限流，请在 ${seconds} 秒后手动重试。`,
    aiRejected: "该材料不符合当前需求，仅供查看证据，已停用 AI 分析与对比。",
    aiNotAuthorized: "该牌号未获向外部 AI 发送数据的授权，仍可在本站查看证据和对比。",
    aiPairNotAuthorized: "前两项中有牌号未获向外部 AI 发送数据的授权，仍可查看本地对比表。",
    aiPairBlocked: "前两项含仅供参考或已拒绝的记录。可查看本地表格，不能发送给 AI。",
    keywordSearch: "关键词搜索",
    searchPlaceholder: "名称、缩写、用途、性能",
    materialCategory: "材料类别",
    allCategories: "全部类别",
    performanceFocus: "性能重点",
    continuousTemp: "连续使用温度",
    minimumStrength: "最低拉伸强度",
    recyclableOnly: "仅可回收",
    resetButton: "重置",
    databaseLabel: "材料数据库",
    sortLabel: "排序",
    allMaterials: "全部记录",
    noMatches: "没有匹配的材料。",
    comparisonLabel: "材料对比",
    performanceSnapshot: "性能速览",
    aiComparisonLabel: "AI 材料对比",
    selectTwoMaterials: "选择两种材料",
    compareWithAi: "AI 对比",
    gptComparison: "GPT 对比",
    aiCompareEmpty: "添加两种材料可查看本地对比表。只有手动点击 AI 对比才会发起外部请求。",
    matchingMaterials: "个匹配材料",
    recommendedMaterials: "推荐材料",
    matchedRequirements: "匹配需求",
    localDatasetMatch: "本地数据匹配",
    noRecommendations: "暂无推荐结果。",
    matchScore: "证据评分",
    detailsAi: "详情 + AI",
    aiScore: "AI 分数",
    added: "已加入",
    compare: "对比",
    keyword: "关键词",
    category: "类别",
    focus: "重点",
    temp: "温度",
    strength: "强度",
    recyclable: "可回收",
    none: "无",
    continuousUse: "连续使用",
    tensileStrength: "拉伸强度",
    flexuralStrength: "弯曲强度",
    impactStrength: "冲击强度",
    hardness: "硬度",
    density: "密度",
    glassTransition: "玻璃化温度",
    meltingPoint: "熔点",
    elongation: "断裂伸长率",
    thermalConductivity: "导热系数",
    dielectricConstant: "介电常数",
    chemicalResistance: "耐化学性",
    waterAbsorption: "吸水率",
    flammability: "阻燃/燃烧等级",
    costLevel: "成本等级",
    processingMethods: "加工方式",
    typicalUses: "典型用途",
    selectionNotes: "选材提示",
    metric: "指标",
    yes: "是",
    specialtyStream: "需专项回收体系",
    ready: "就绪",
    usingFirstTwo: "使用前两项",
    generating: "生成中...",
    unavailable: "不可用",
    cachedAnalysis: "已缓存的证据",
    generatedByGpt: "AI 筛选 · 本地核对",
    cachedComparison: "已缓存的对比证据",
    materialOverview: "材料概览",
    materialProfile: "材料档案",
    basicProperties: "基础性能",
    advantages: "优势",
    disadvantages: "劣势",
    limitations: "限制",
    recommendedApplications: "推荐应用",
    similarMaterials: "相似材料",
    materialSources: "材料来源信息",
    sourceType: "来源类型",
    sourceNotes: "来源说明",
    viewSource: "查看来源",
    noSources: "当前材料暂无来源记录。",
    sourceOfTruth: "数据来源",
    selectReady: (a, b) => `已准备对比 ${a} 和 ${b}。上方现有对比表保持不变。`,
    sendingAnalysis: (name) => `正在为 ${name} 筛选已授权的物性证据。`,
    sendingComparison: (a, b) => `正在为 ${a} 和 ${b} 筛选同条件证据。`,
    analysisFailed: "AI 分析无法生成",
    comparisonFailed: "AI 对比无法生成",
    serverHint: " 请运行 npm.cmd start 并打开 http://localhost:3000。",
    notSpecified: "给定材料数据中未说明。",
    selectionAdvice: "选择建议",
    keyDifferences: "关键差异",
    strengthsWeaknesses: "强项与弱项",
    recommendedUseCases: "推荐使用场景",
    examples: ["柔性与耐温初筛", "透明抗冲击件", "矿物油密封试验"],
    propertyOptions: {
      all: "综合",
      "high-temp": "耐热",
      strength: "高强度",
      chemical: "耐化学",
      transparent: "透明",
      elastomer: "弹性体",
      sustainable: "可持续",
      electrical: "电绝缘"
    },
    sortOptions: {
      match: "相关度",
      temperature: "使用温度",
      strength: "拉伸强度",
      density: "密度",
      name: "名称"
    }
  },
  en: {
    brandEyebrow: "Polymer-Centered Engineering Materials Database + AI",
    navHome: "Home",
    navPrimary: "Primary navigation",
    navExplore: "Explore",
    workspaceTitle: "Material selection workspace · MatFinder AI",
    workspaceDescription: "Filter engineering materials, review grade evidence, compare properties and export a selection report.",
    workflowLabel: "Material selection workflow",
    exampleLabel: "Example requirements",
    databaseStats: "Database statistics",
    catalogPagination: "Materials pagination",
    materialPage: "Material page",
    closeDetails: "Close details",
    auditToken: "Administrator token",
    auditOpen: "Open audit",
    auditPlaceholder: "Exact family, grade, or record identity",
    auditUnavailable: "Audit service unavailable.",
    auditDataUnavailable: "Audit records unavailable.",
    auditRejected: "Administrator token was rejected. Please enter it again.",
    auditLimit: "Too many attempts. Please wait and try again.",
    auditChecking: "Checking administrator access…",
    auditOrigin: "Open the application on its own server to access the administrator audit.",
    sourceUnverified: "Source not verified",
    navMaterials: "Materials",
    navFamilies: "Learn",
    navPilot: "Pilot",
    navCompare: "Compare",
    navCopilot: "Rule-based Q&A",
    navAudit: "Audit",
    navAbout: "About",
    languageLabel: "Language",
    filtersToggle: "Filters",
    catalogGradesUnit: "catalog grades",
    comparedUnit: "compared",
    statPolymerFamilies: "Polymer families",
    statVerifiedGrades: "Verified across catalog (including partial)",
    statVerifiedProperties: "Verified property data points",
    statAwaitingVerification: "Pending across catalog (including quarantined)",
    catalogMatches: "Matching grades",
    catalogLoading: "Loading…",
    catalogPage: "This page",
    catalogVerified: "Verified",
    catalogPending: "Pending review",
    catalogWithPartial: "Verified (including partial)",
    catalogWithQuarantine: "Pending review (including quarantined)",
    polymerFamiliesLabel: "Polymer Families",
    polymerFamiliesSearchTitle: "Learning-first family results",
    openLearningPages: "Open learning pages",
    familyLearningTitle: "Polymer family learning library",
    familyLearningIntro: "Family-level knowledge is educational context. It is never a commercial grade and never enters recommendation values.",
    familyTypicalWarning: "Typical ranges cannot replace a commercial-grade TDS.",
    familySourcesPending: "Learning sources awaiting review",
    verifiedGradesTitle: "Verified grades",
    partialGradesTitle: "Partially verified grades",
    noCatalogGrades: "No commercial grades are visible in the catalog.",
    pilotLabel: "Pilot Data",
    pilotTitle: "First reviewed commercial-grade pilot",
    pilotIntro: "Twelve neutral planning slots across ABS, PC, PA66, POM, and PP. No manufacturer or grade is prefilled.",
    auditLabel: "Administrator audit mode",
    auditTitle: "Reference and legacy records",
    auditIntro: "These records are isolated from default search, recommendation, comparison, AI analysis, and trusted statistics.",
    auditBoundaryTitle: "Audit boundary",
    auditBoundaryBody: "Audit counts are operational inventory only. They are not trusted material or property claims.",
    auditSearchLabel: "Search isolated records",
    pendingGradesTitle: "Grades pending review",
    homeHeroLabel: "MatFinder AI",
    homeHeroTitle: "AI-powered material selection assistant",
    homeHeroBody: "Learn polymer families separately, then screen only evidence-backed commercial grades for engineering recommendations.",
    startSelection: "Start Material Selection",
    homeStatMaterials: "materials",
    homeStatScoringValue: "Live",
    homeStatScoring: "Dynamic scoring",
    homeStatCompareValue: "3-way",
    homeStatCompare: "Material comparison",
    homeStatReportValue: "PDF",
    homeStatReport: "Report export",
    workflowRequirement: "Requirement",
    workflowRecommendation: "Recommendation",
    workflowExplanation: "Explanation",
    workflowReport: "Report",
    workflowRequirementHint: "Describe the application",
    workflowRecommendationHint: "Rank suitable materials",
    workflowExplanationHint: "Review reasons and risks",
    workflowReportHint: "Share the selection brief",
    requirementLabel: "Requirement description",
    requirementPlaceholder: "Need a lightweight, heat-resistant, electrically insulating material.",
    recommendButton: "Recommend",
    clearButton: "Clear",
    analysisPanelLabel: "Contextual AI Analysis",
    copilotLabel: "Rule-based Q&A · Local evidence",
    copilotTitle: "Ask about the selected material",
    copilotContextEmpty: "No material selected",
    copilotSend: "Ask",
    copilotPlaceholder: "Ask about temperature, HDT load, Tg, Tm or applications",
    copilotEmpty: "Choose a question above or ask about this grade. Answers use local rules and the selected record only.",
    copilotNoContext: "Open a material detail from Home or the polymer-centered library first so I can answer from a real material record.",
    copilotDefaultQuestion: "How should I evaluate this material?",
    copilotContextPrefix: "Using",
    copilotWhyTitle: "Recommendation rationale",
    copilotAdvantagesTitle: "Advantages",
    copilotLimitationsTitle: "Limitations",
    copilotAlternativesTitle: "Alternatives",
    copilotOverviewTitle: "Material snapshot",
    copilotScore: "Score",
    copilotNoRecommendation: "There is no current recommendation for this grade.",
    copilotSourceNote: "Rule-based answer from the current record. Check the original grade documentation before selection.",
    selectMaterial: "Select a material",
    gptExplanation: "GPT explanation",
    analysisEmpty: "Open a material detail to request AI analysis manually.",
    analyzeWithAi: "Analyze with AI",
    aiDisclosure: "Clicking sends approved values, units and test conditions to OpenAI for selection and may incur charges.",
    aiCachedNotice: "This result is cached for this session. Clicking reuses it without a new request.",
    aiCooldown: (seconds) => `AI rate limit reached. Retry manually in ${seconds} s.`,
    aiRejected: "This material does not meet the current requirements. You can review its evidence but AI analysis and comparison are blocked.",
    aiNotAuthorized: "This grade is not authorized for external AI processing. You can still review evidence and compare locally.",
    aiPairNotAuthorized: "One or both grades lack permission for external AI processing. You can still view the local comparison.",
    aiPairBlocked: "The first two items include a reference-only or rejected record. You can view the local table, but cannot send this pair to AI.",
    keywordSearch: "Keyword search",
    searchPlaceholder: "Name, abbreviation, use, property",
    materialsPageLabel: "Polymer-centered database",
    materialsPageTitle: "Browse the polymer-centered engineering library",
    materialsPageBody: "Search polymer families for learning and keep verified or potential commercial grades in a separate engineering catalog.",
    catalogTotalMaterials: "All catalog grades",
    catalogCategories: "Categories",
    catalogTopCategory: "Largest category",
    materialCategory: "Material category",
    allCategories: "All categories",
    polymerCategoryGroup: "Polymer materials",
    otherCategoryGroup: "Other engineering materials",
    performanceFocus: "Performance focus",
    applicationDomain: "Application domain",
    allDomains: "All domains",
    continuousTemp: "Continuous use temperature",
    minimumStrength: "Minimum tensile strength",
    recyclableOnly: "Recyclable only",
    resetButton: "Reset",
    databaseLabel: "Polymer-centered material database",
    sortLabel: "Sort",
    allMaterials: "All records",
    noMatches: "No matching materials.",
    comparisonLabel: "Material Comparison",
    performanceSnapshot: "Performance snapshot",
    comparePageLabel: "Material comparison",
    comparePageTitle: "Build a side-by-side shortlist",
    comparePageBody: "Compare selected materials in one focused table without the database browser in the way.",
    compareGuidance: "Select materials from Home or the polymer-centered library to compare.",
    selectedMaterials: "Selected materials",
    compareEmptyTitle: "No materials selected yet",
    compareEmptyBody: "Select materials from Home recommendation results or the polymer-centered library to build a comparison.",
    openHome: "Open Home",
    browseMaterials: "Browse Library",
    remove: "Remove",
    aiComparisonLabel: "Contextual AI Comparison",
    selectTwoMaterials: "Select two materials",
    compareWithAi: "Compare with AI",
    gptComparison: "GPT comparison",
    aiCompareEmpty: "Add two materials to view the local table. Only clicking Compare with AI sends a request to OpenAI.",
    matchingMaterials: "matching materials",
    recommendedMaterials: "Recommended Materials",
    matchedRequirements: "Matched requirements",
    localDatasetMatch: "Local dataset match",
    noRecommendations: "Describe your application to generate recommendations.",
    emptyStateTitle: "Start with a real material challenge",
    emptyStateBody: "Try one of these use cases or write your own requirement in natural language.",

    matchScore: "Evidence score",
    matchStatusTitle: "Match status",
    matchStatusPendingValue: "Waiting for requirement",
    matchStatusPendingHelper: "Enter selection needs to generate a match score",
    detailsAi: "View explanation",
    askCopilot: "Rule-based Q&A",
    exportReport: "Export PDF report",
    reportTitle: "Material Selection Report",
    reportRequirementText: "User requirement",
    reportDetectedRequirements: "Detected requirements",
    reportTopMaterials: "Top 5 recommended materials",
    reportWarnings: "Warnings and limitations",
    reportAlternatives: "Alternative materials",
    reportDate: "Date",
    reportProject: "Project",
    reportNoWarnings: "No major unmatched requirement warnings were flagged by the scoring engine.",
    aboutLabel: "About MatFinder AI",
    aboutTitle: "A polymer-centered workflow for early material selection",
    aboutIntro: "MatFinder AI turns polymer-centered engineering requirements into ranked material candidates, explains the match, and produces a report you can review with engineering, sourcing, or suppliers.",
    aboutCategoriesUnit: "categories",
    aboutDatasetTitle: "Dataset",
    aboutProblemTitle: "Problem",
    aboutProblemBody: "Early polymer and engineering material selection is slow because requirements are written in natural language while grade data lives in tables, datasheets, and supplier notes.",
    aboutSolutionTitle: "Solution",
    aboutSolutionBody: "MatFinder AI turns a plain-language requirement into a ranked shortlist for plastics, elastomers, composites, thermosets, adhesives, coatings, and foams, then keeps selected metals and other materials available as comparison references.",
    aboutEngineTitle: "Recommendation Logic",
    aboutEngineBody: "The engine parses Chinese and English requirements, detects performance needs, scores each material, and explains matched reasons and limitations.",
    aboutScoringOne: "Parse the requirement for material, performance, application, and constraint signals.",
    aboutScoringTwo: "Match those signals against polymer-centered tags, properties, uses, and numeric thresholds in the local dataset.",
    aboutScoringThree: "Rank candidates with explainable reasons, warnings, and similar alternatives.",
    aboutFeaturesTitle: "Key features",
    aboutFeatureOne: "Requirement-to-shortlist recommendation workflow.",
    aboutFeatureTwo: "Searchable, filterable polymer-centered material catalog.",
    aboutFeatureThree: "Side-by-side comparison for up to three materials.",
    aboutFeatureFour: "PDF-style report export for selection reviews.",
    aboutTrustTitle: "Current Limitations",
    aboutTrustBody: "MatFinder AI is not trying to be a complete all-materials database. It is a screening aid for polymer-centered engineering materials; selected metal and ceramic records are retained as useful comparison references, and all final choices should be checked against supplier datasheets.",
    aboutValidationTitle: "Before final selection",
    aboutValidationOne: "Confirm grade-level datasheets and supplier availability.",
    aboutValidationTwo: "Validate processing method, environment, and long-term load.",
    aboutValidationThree: "Use the exported report as a selection brief, not a final certification.",
    aboutRoadmapTitle: "Future Roadmap",
    aboutRoadmapOne: "Grade-level datasheet links and supplier records.",
    aboutRoadmapTwo: "More domain presets for automotive, electronics, medical, packaging, and sustainability use cases.",
    aboutRoadmapThree: "Richer export templates for engineering reviews and sourcing conversations.",
    recommendationExplanation: "Recommendation explanation",
    materialSummaryHeading: "Material summary",
    recommendationSummary: "Recommendation summary",
    aiRecommendationSummary: "AI recommendation summary",
    matchReasons: "Match reasons",
    riskLimitations: "Limitations / risk notes",
    scoringReasons: "Scoring engine reasons",
    unmatchedWarnings: "Unmatched warnings / limitations",
    keyProperties: "Key properties",
    alternativeMaterials: "Similar alternatives",
    chineseExplanation: "Chinese explanation",
    englishExplanation: "English explanation",
    similarityScore: "Similarity",
    noAlternativeMaterials: "No ranked similar materials are available in the local dataset.",
    propertyTransparency: "Transparency",
    propertyFlexibility: "Flexibility",
    propertyElectricalInsulation: "Electrical insulation",
    propertyWaterproof: "Waterproof / low moisture",
    propertyFlameRetardant: "Flame retardant",
    aiScore: "AI score",
    added: "Added",
    compare: "Compare",
    keyword: "Keyword",
    category: "Category",
    focus: "Focus",
    temp: "Temp",
    strength: "Strength",
    recyclable: "Recyclable",
    none: "none",
    continuousUse: "Continuous use",
    tensileStrength: "Tensile strength",
    flexuralStrength: "Flexural strength",
    impactStrength: "Impact strength",
    hardness: "Hardness",
    density: "Density",
    glassTransition: "Glass transition",
    meltingPoint: "Melting point",
    elongation: "Elongation",
    thermalConductivity: "Thermal conductivity",
    dielectricConstant: "Dielectric constant",
    chemicalResistance: "Chemical resistance",
    waterAbsorption: "Water absorption",
    flammability: "Flammability",
    costLevel: "Cost level",
    processingMethods: "Processing methods",
    typicalUses: "Typical uses",
    selectionNotes: "Selection notes",
    metric: "Metric",
    yes: "Yes",
    specialtyStream: "Specialty stream",
    ready: "Ready",
    usingFirstTwo: "Using first two",
    generating: "Generating...",
    unavailable: "Unavailable",
    cachedAnalysis: "Cached evidence",
    generatedByGpt: "AI selection · locally verified",
    cachedComparison: "Cached comparison evidence",
    materialOverview: "Material overview",
    materialProfile: "Material profile",
    basicProperties: "Basic properties",
    advantages: "Advantages",
    disadvantages: "Disadvantages",
    limitations: "Limitations",
    recommendedApplications: "Recommended applications",
    similarMaterials: "Similar materials",
    materialSources: "Material source information",
    sourceType: "Source type",
    sourceNotes: "Source notes",
    viewSource: "View source",
    noSources: "No source records are available for this material.",
    sourceOfTruth: "Source of truth",
    selectReady: (a, b) => `Ready to compare ${a} and ${b}. The existing comparison table above remains unchanged.`,
    sendingAnalysis: (name) => `Selecting authorized evidence for ${name}.`,
    sendingComparison: (a, b) => `Selecting comparable evidence for ${a} and ${b}.`,
    analysisFailed: "AI analysis could not be generated",
    comparisonFailed: "AI comparison could not be generated",
    serverHint: " Start the local server with npm.cmd start and open http://localhost:3000.",
    notSpecified: "Not specified in the provided material data.",
    selectionAdvice: "Selection advice",
    keyDifferences: "Key differences",
    strengthsWeaknesses: "Strengths and weaknesses",
    recommendedUseCases: "Recommended use cases",
    examples: ["Flexibility and service temperature", "Transparent impact cover", "Mineral oil seal test"],
    propertyOptions: {
      all: "Balanced",
      "high-temp": "Heat resistant",
      strength: "High strength",
      chemical: "Chemical resistant",
      transparent: "Transparent",
      elastomer: "Elastomer",
      sustainable: "Sustainable",
      electrical: "Electrical insulation"
    },
    sortOptions: {
      match: "Relevance",
      temperature: "Use temperature",
      strength: "Tensile strength",
      density: "Density",
      name: "Name"
    }
  }
};

const zhDetailLabels = {
  navPrimary: "主导航",
  navExplore: "通用选材",
  workspaceTitle: "工程选材工作台 · MatFinder AI",
  workspaceDescription: "按需求筛选工程材料，核查牌号证据、对比物性并导出选材报告。",
  workflowLabel: "选材步骤",
  exampleLabel: "示例需求",
  databaseStats: "数据库统计",
  catalogPagination: "材料目录翻页",
  materialPage: "材料页码",
  closeDetails: "关闭详情",
  auditToken: "管理员令牌",
  auditOpen: "进入审计",
  auditPlaceholder: "输入准确的材料家族、牌号或记录编号",
  auditUnavailable: "审计服务暂时不可用。",
  auditDataUnavailable: "暂时无法读取审计记录。",
  auditRejected: "管理员令牌无效，请重新输入。",
  auditLimit: "尝试次数过多，请稍后重试。",
  auditChecking: "正在验证管理员权限…",
  auditOrigin: "请从提供审计服务的同一站点打开工作台。",
  sourceUnverified: "来源未核实",
  navHome: "\u9996\u9875",
  navMaterials: "\u6750\u6599\u5e93",
  navFamilies: "\u5b66\u4e60",
  navPilot: "\u8bd5\u70b9",
  navCompare: "\u6750\u6599\u5bf9\u6bd4",
  navCopilot: "规则问答",
  navAudit: "\u5ba1\u8ba1",
  navAbout: "\u5173\u4e8e",
  brandEyebrow: "\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u5de5\u7a0b\u6750\u6599\u6570\u636e\u5e93 + AI",
  languageLabel: "\u8bed\u8a00",
  filtersToggle: "\u7b5b\u9009",
  catalogGradesUnit: "个目录牌号",
  comparedUnit: "\u4e2a\u5bf9\u6bd4",
  statPolymerFamilies: "\u9ad8\u5206\u5b50\u6750\u6599\u5bb6\u65cf",
  statVerifiedGrades: "全目录已验证（含部分验证）",
  statVerifiedProperties: "\u5df2\u9a8c\u8bc1\u7269\u6027\u6570\u636e\u70b9",
  statAwaitingVerification: "全目录待核（含隔离）",
  catalogMatches: "匹配牌号",
  catalogLoading: "加载中…",
  catalogPage: "本页",
  catalogVerified: "已验证",
  catalogPending: "待核",
  catalogWithPartial: "已验证（含部分验证）",
  catalogWithQuarantine: "待核（含隔离）",
  polymerFamiliesLabel: "\u9ad8\u5206\u5b50\u6750\u6599\u5bb6\u65cf",
  polymerFamiliesSearchTitle: "\u5b66\u4e60\u4f18\u5148\u7684\u5bb6\u65cf\u641c\u7d22\u7ed3\u679c",
  openLearningPages: "\u6253\u5f00\u5b66\u4e60\u9875",
  familyLearningTitle: "\u9ad8\u5206\u5b50\u6750\u6599\u5bb6\u65cf\u5b66\u4e60\u5e93",
  familyLearningIntro: "\u5bb6\u65cf\u7ea7\u77e5\u8bc6\u53ea\u7528\u4e8e\u5b66\u4e60\uff0c\u4e0d\u662f\u5546\u4e1a\u724c\u53f7\uff0c\u4e5f\u4e0d\u4f1a\u8fdb\u5165\u63a8\u8350\u6570\u503c\u3002",
  familyTypicalWarning: "\u5178\u578b\u8303\u56f4\u4e0d\u80fd\u66ff\u4ee3\u5177\u4f53\u5546\u4e1a\u724c\u53f7 TDS\u3002",
  familySourcesPending: "\u5b66\u4e60\u6765\u6e90\u5f85\u590d\u6838",
  verifiedGradesTitle: "\u5df2\u9a8c\u8bc1\u5546\u4e1a\u724c\u53f7",
  partialGradesTitle: "部分验证的商业牌号",
  noCatalogGrades: "目录中暂无可见的商业牌号。",
  pilotLabel: "\u8bd5\u70b9\u6570\u636e",
  pilotTitle: "\u9996\u6279\u771f\u5b9e\u5546\u4e1a\u724c\u53f7\u5ba1\u6838\u8bd5\u70b9",
  pilotIntro: "\u5728 ABS\u3001PC\u3001PA66\u3001POM \u548c PP \u4e2d\u8bbe\u7f6e 12 \u4e2a\u4e2d\u6027\u8ba1\u5212\u4f4d\uff0c\u4e0d\u9884\u586b\u5236\u9020\u5546\u6216\u724c\u53f7\u3002",
  auditLabel: "\u7ba1\u7406\u5458\u5ba1\u8ba1\u6a21\u5f0f",
  auditTitle: "\u53c2\u8003\u4e0e\u65e7\u6570\u636e\u8bb0\u5f55",
  auditIntro: "\u8fd9\u4e9b\u8bb0\u5f55\u5df2\u4e0e\u9ed8\u8ba4\u641c\u7d22\u3001\u63a8\u8350\u3001\u6bd4\u8f83\u3001AI \u5206\u6790\u548c\u53ef\u4fe1\u7edf\u8ba1\u9694\u79bb\u3002",
  auditBoundaryTitle: "\u5ba1\u8ba1\u8fb9\u754c",
  auditBoundaryBody: "\u5ba1\u8ba1\u6570\u5b57\u53ea\u662f\u8fd0\u8425\u5e93\u5b58\uff0c\u4e0d\u662f\u53ef\u4fe1\u6750\u6599\u6216\u7269\u6027\u58f0\u660e\u3002",
  auditSearchLabel: "\u641c\u7d22\u5df2\u9694\u79bb\u8bb0\u5f55",
  pendingGradesTitle: "待核商业牌号",
  homeHeroLabel: "MatFinder AI",
  homeHeroTitle: "AI \u6750\u6599\u9009\u578b\u52a9\u624b",
  homeHeroBody: "\u5148\u5206\u5f00\u5b66\u4e60\u9ad8\u5206\u5b50\u6750\u6599\u5bb6\u65cf\uff0c\u518d\u4ec5\u7528\u5177\u6709\u8bc1\u636e\u7684\u771f\u5b9e\u5546\u4e1a\u724c\u53f7\u8fdb\u884c\u5de5\u7a0b\u63a8\u8350\u3002",
  startSelection: "\u5f00\u59cb\u6750\u6599\u9009\u578b",
  homeStatMaterials: "\u6750\u6599\u6570\u636e",
  homeStatScoringValue: "\u52a8\u6001",
  homeStatScoring: "\u5b9e\u65f6\u8bc4\u5206",
  homeStatCompareValue: "3 \u79cd",
  homeStatCompare: "\u6750\u6599\u5bf9\u6bd4",
  homeStatReportValue: "PDF",
  homeStatReport: "\u62a5\u544a\u5bfc\u51fa",
  workflowRequirement: "\u8f93\u5165\u9700\u6c42",
  workflowRecommendation: "\u83b7\u5f97\u63a8\u8350",
  workflowExplanation: "\u67e5\u770b\u89e3\u91ca",
  workflowReport: "\u5bfc\u51fa\u62a5\u544a",
  workflowRequirementHint: "\u63cf\u8ff0\u5e94\u7528\u573a\u666f",
  workflowRecommendationHint: "\u751f\u6210\u6750\u6599\u6392\u540d",
  workflowExplanationHint: "\u67e5\u770b\u7406\u7531\u4e0e\u98ce\u9669",
  workflowReportHint: "\u5bfc\u51fa\u9009\u578b\u7b80\u62a5",
  requirementLabel: "\u9700\u6c42\u63cf\u8ff0",
  requirementPlaceholder: "\u4f8b\u5982\uff1a\u6211\u8981\u505a\u65b0\u80fd\u6e90\u6c7d\u8f66\u7535\u6c60\u5bc6\u5c01\u5708\u3002",
  recommendButton: "\u63a8\u8350\u6750\u6599",
  clearButton: "\u6e05\u7a7a",
  analysisPanelLabel: "\u4e0a\u4e0b\u6587 AI \u5206\u6790",
  selectMaterial: "\u9009\u62e9\u4e00\u79cd\u6750\u6599",
  gptExplanation: "GPT \u89e3\u91ca",
  keywordSearch: "\u5173\u952e\u8bcd\u641c\u7d22",
  searchPlaceholder: "\u540d\u79f0\u3001\u7f29\u5199\u3001\u7528\u9014\u3001\u6027\u80fd",
  materialsPageLabel: "\u9ad8\u5206\u5b50\u6750\u6599\u6570\u636e\u5e93",
  materialsPageTitle: "\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u5de5\u7a0b\u6750\u6599\u5e93",
  materialsPageBody: "\u5b66\u4e60\u7528\u7684\u9ad8\u5206\u5b50\u6750\u6599\u5bb6\u65cf\u4e0e\u5de5\u7a0b\u7b5b\u9009\u7528\u7684\u5df2\u9a8c\u8bc1\u6216\u5f85\u8865\u8bc1\u5546\u4e1a\u724c\u53f7\u5206\u5f00\u5c55\u793a\u3002",
  catalogTotalMaterials: "全目录牌号总数",
  catalogCategories: "\u6750\u6599\u7c7b\u522b",
  catalogTopCategory: "\u6700\u5927\u7c7b\u522b",
  materialCategory: "\u6750\u6599\u7c7b\u522b",
  allCategories: "\u5168\u90e8\u7c7b\u522b",
  polymerCategoryGroup: "\u9ad8\u5206\u5b50\u6750\u6599",
  otherCategoryGroup: "\u5176\u4ed6\u5de5\u7a0b\u6750\u6599",
  performanceFocus: "\u6027\u80fd\u91cd\u70b9",
  applicationDomain: "\u5e94\u7528\u9886\u57df",
  allDomains: "\u5168\u90e8\u9886\u57df",
  continuousTemp: "\u8fde\u7eed\u4f7f\u7528\u6e29\u5ea6",
  minimumStrength: "\u6700\u4f4e\u62c9\u4f38\u5f3a\u5ea6",
  recyclableOnly: "\u4ec5\u53ef\u56de\u6536",
  resetButton: "\u91cd\u7f6e",
  databaseLabel: "\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u5de5\u7a0b\u6750\u6599\u5e93",
  sortLabel: "\u6392\u5e8f",
  allMaterials: "\u5168\u90e8\u8bb0\u5f55",
  noMatches: "\u6ca1\u6709\u5339\u914d\u7684\u6750\u6599\u3002",
  comparisonLabel: "\u6750\u6599\u5bf9\u6bd4",
  performanceSnapshot: "\u6027\u80fd\u901f\u89c8",
  selectTwoMaterials: "\u9009\u62e9\u4e24\u79cd\u6750\u6599",
  compareWithAi: "AI \u5bf9\u6bd4",
  gptComparison: "GPT \u5bf9\u6bd4",
  matchingMaterials: "\u4e2a\u5339\u914d\u6750\u6599",
  recommendedMaterials: "\u63a8\u8350\u6750\u6599",
  matchedRequirements: "\u5339\u914d\u9700\u6c42",
  localDatasetMatch: "\u672c\u5730\u6570\u636e\u5339\u914d",
  noRecommendations: "\u8f93\u5165\u5e94\u7528\u9700\u6c42\u540e\u751f\u6210\u63a8\u8350\u6750\u6599\u3002",
  emptyStateTitle: "\u4ece\u4e00\u4e2a\u771f\u5b9e\u9009\u6750\u95ee\u9898\u5f00\u59cb",
  emptyStateBody: "\u9009\u62e9\u4e0b\u65b9\u7528\u4f8b\uff0c\u6216\u76f4\u63a5\u7528\u81ea\u7136\u8bed\u8a00\u5199\u4e0b\u4f60\u7684\u9700\u6c42\u3002",

  matchScore: "证据评分",
  matchStatusTitle: "\u5339\u914d\u72b6\u6001",
  matchStatusPendingValue: "\u5f85\u8f93\u5165\u9700\u6c42",
  matchStatusPendingHelper: "\u8f93\u5165\u9009\u578b\u9700\u6c42\u540e\u751f\u6210\u5339\u914d\u8bc4\u5206",
  detailsAi: "\u67e5\u770b\u89e3\u91ca",
  aiScore: "AI \u5206\u6570",
  added: "\u5df2\u52a0\u5165",
  compare: "\u5bf9\u6bd4",
  keyword: "\u5173\u952e\u8bcd",
  category: "\u7c7b\u522b",
  focus: "\u91cd\u70b9",
  temp: "\u6e29\u5ea6",
  strength: "\u5f3a\u5ea6",
  recyclable: "\u53ef\u56de\u6536",
  none: "\u65e0",
  continuousUse: "\u8fde\u7eed\u4f7f\u7528",
  tensileStrength: "\u62c9\u4f38\u5f3a\u5ea6",
  flexuralStrength: "\u5f2f\u66f2\u5f3a\u5ea6",
  impactStrength: "\u51b2\u51fb\u5f3a\u5ea6",
  hardness: "\u786c\u5ea6",
  density: "\u5bc6\u5ea6",
  glassTransition: "\u73bb\u7483\u5316\u6e29\u5ea6",
  meltingPoint: "\u7194\u70b9",
  elongation: "\u65ad\u88c2\u4f38\u957f\u7387",
  thermalConductivity: "\u5bfc\u70ed\u7cfb\u6570",
  dielectricConstant: "\u4ecb\u7535\u5e38\u6570",
  chemicalResistance: "\u8010\u5316\u5b66\u6027",
  waterAbsorption: "\u5438\u6c34\u7387",
  flammability: "\u963b\u71c3 / \u71c3\u70e7\u7b49\u7ea7",
  costLevel: "\u6210\u672c\u7b49\u7ea7",
  processingMethods: "\u52a0\u5de5\u65b9\u5f0f",
  typicalUses: "\u5178\u578b\u7528\u9014",
  selectionNotes: "\u9009\u6750\u63d0\u793a",
  metric: "\u6307\u6807",
  yes: "\u662f",
  specialtyStream: "\u9700\u4e13\u9879\u56de\u6536\u4f53\u7cfb",
  ready: "\u5c31\u7eea",
  usingFirstTwo: "\u4f7f\u7528\u524d\u4e24\u9879",
  generating: "\u751f\u6210\u4e2d...",
  unavailable: "\u4e0d\u53ef\u7528",
  cachedAnalysis: "已缓存的证据",
  generatedByGpt: "AI 筛选 · 本地核对",
  cachedComparison: "已缓存的对比证据",
  materialOverview: "\u6750\u6599\u6982\u89c8",
  materialProfile: "\u6750\u6599\u6863\u6848",
  basicProperties: "\u57fa\u7840\u6027\u80fd",
  advantages: "\u4f18\u52bf",
  disadvantages: "\u52a3\u52bf",
  limitations: "\u9650\u5236",
  recommendedApplications: "\u63a8\u8350\u5e94\u7528",
  similarMaterials: "\u76f8\u4f3c\u6750\u6599",
  materialSources: "\u6750\u6599\u6765\u6e90\u4fe1\u606f",
  sourceType: "\u6765\u6e90\u7c7b\u578b",
  sourceNotes: "\u6765\u6e90\u8bf4\u660e",
  viewSource: "\u67e5\u770b\u6765\u6e90",
  noSources: "\u5f53\u524d\u6750\u6599\u6682\u65e0\u6765\u6e90\u8bb0\u5f55\u3002",
  sourceOfTruth: "\u6570\u636e\u6765\u6e90",
  selectReady: (a, b) => `\u5df2\u51c6\u5907\u5bf9\u6bd4 ${a} \u548c ${b}\u3002\u4e0a\u65b9\u73b0\u6709\u5bf9\u6bd4\u8868\u4fdd\u6301\u4e0d\u53d8\u3002`,
  sendingAnalysis: (name) => `正在为 ${name} 筛选已授权的物性证据。`,
  sendingComparison: (a, b) => `正在为 ${a} 和 ${b} 筛选同条件证据。`,
  analysisFailed: "AI \u5206\u6790\u65e0\u6cd5\u751f\u6210",
  comparisonFailed: "AI \u5bf9\u6bd4\u65e0\u6cd5\u751f\u6210",
  serverHint: " \u8bf7\u8fd0\u884c npm.cmd start \u5e76\u6253\u5f00 http://localhost:3000\u3002",
  notSpecified: "\u7ed9\u5b9a\u6750\u6599\u6570\u636e\u4e2d\u672a\u8bf4\u660e\u3002",
  selectionAdvice: "\u9009\u62e9\u5efa\u8bae",
  keyDifferences: "\u5173\u952e\u5dee\u5f02",
  strengthsWeaknesses: "\u5f3a\u9879\u4e0e\u5f31\u9879",
  recommendedUseCases: "\u63a8\u8350\u4f7f\u7528\u573a\u666f",
  propertyOptions: {
    all: "\u7efc\u5408",
    "high-temp": "\u8010\u70ed",
    strength: "\u9ad8\u5f3a\u5ea6",
    chemical: "\u8010\u5316\u5b66",
    transparent: "\u900f\u660e",
    elastomer: "\u5f39\u6027\u4f53",
    sustainable: "\u53ef\u6301\u7eed",
    electrical: "\u7535\u7edd\u7f18"
  },
  sortOptions: {
    match: "\u76f8\u5173\u5ea6",
    temperature: "\u4f7f\u7528\u6e29\u5ea6",
    strength: "\u62c9\u4f38\u5f3a\u5ea6",
    density: "\u5bc6\u5ea6",
    name: "\u540d\u79f0"
  },
  recommendationExplanation: "\u63a8\u8350\u89e3\u91ca",
  materialSummaryHeading: "\u6750\u6599\u6458\u8981",
  recommendationSummary: "\u63a8\u8350\u6458\u8981",
  aiRecommendationSummary: "AI \u63a8\u8350\u6458\u8981",
  matchReasons: "\u5339\u914d\u539f\u56e0",
  riskLimitations: "\u9650\u5236 / \u98ce\u9669\u63d0\u793a",
  scoringReasons: "\u8bc4\u5206\u5f15\u64ce\u5339\u914d\u539f\u56e0",
  unmatchedWarnings: "\u672a\u5339\u914d\u8b66\u544a / \u9650\u5236",
  keyProperties: "\u5173\u952e\u5c5e\u6027",
  alternativeMaterials: "\u76f8\u4f3c\u66ff\u4ee3\u6750\u6599",
  chineseExplanation: "\u4e2d\u6587\u89e3\u91ca",
  englishExplanation: "\u82f1\u6587\u89e3\u91ca",
  similarityScore: "\u76f8\u4f3c\u5ea6",
  noAlternativeMaterials: "\u672c\u5730\u6570\u636e\u4e2d\u6682\u65e0\u53ef\u6392\u5e8f\u7684\u76f8\u4f3c\u6750\u6599\u3002",
  propertyTransparency: "\u900f\u660e\u6027",
  propertyFlexibility: "\u67d4\u97e7\u6027",
  propertyElectricalInsulation: "\u7535\u7edd\u7f18",
  propertyWaterproof: "\u9632\u6c34 / \u4f4e\u5438\u6c34",
  propertyFlameRetardant: "\u963b\u71c3",
  copilotLabel: "规则问答 · 本地证据",
  copilotTitle: "\u8be2\u95ee\u5f53\u524d\u6750\u6599",
  copilotContextEmpty: "\u5c1a\u672a\u9009\u62e9\u6750\u6599",
  copilotSend: "\u63d0\u95ee",
  copilotPlaceholder: "询问温度、HDT 载荷、Tg、熔点或用途",
  copilotEmpty: "可选择上方问题或直接提问。回答仅依据本地规则和当前牌号记录。",
  copilotNoContext: "\u8bf7\u5148\u4ece\u9996\u9875\u6216\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u6750\u6599\u5e93\u6253\u5f00\u4e00\u4e2a\u6750\u6599\u8be6\u60c5\uff0c\u6211\u624d\u80fd\u57fa\u4e8e\u771f\u5b9e\u6750\u6599\u6570\u636e\u56de\u7b54\u3002",
  copilotDefaultQuestion: "\u5e94\u8be5\u5982\u4f55\u8bc4\u4f30\u8fd9\u79cd\u6750\u6599\uff1f",
  copilotContextPrefix: "\u5f53\u524d\u6750\u6599",
  copilotWhyTitle: "\u63a8\u8350\u7406\u7531",
  copilotAdvantagesTitle: "\u4f18\u52bf",
  copilotLimitationsTitle: "\u9650\u5236",
  copilotAlternativesTitle: "\u66ff\u4ee3\u6750\u6599",
  copilotOverviewTitle: "\u6750\u6599\u5feb\u7167",
  copilotScore: "\u5206\u6570",
  copilotNoRecommendation: "当前没有该牌号的推荐结论。",
  copilotSourceNote: "规则问答仅依据当前记录，选材前请核对牌号原始资料。",
  exportReport: "\u5bfc\u51fa PDF \u62a5\u544a",
  askCopilot: "规则问答",
  reportTitle: "\u6750\u6599\u9009\u578b\u62a5\u544a",
  reportRequirementText: "\u7528\u6237\u9700\u6c42",
  reportDetectedRequirements: "\u8bc6\u522b\u9700\u6c42",
  reportTopMaterials: "Top 5 \u63a8\u8350\u6750\u6599",
  reportWarnings: "\u8b66\u544a\u548c\u9650\u5236",
  reportAlternatives: "\u66ff\u4ee3\u6750\u6599",
  reportDate: "\u65e5\u671f",
  reportProject: "\u9879\u76ee",
  reportNoWarnings: "\u8bc4\u5206\u5f15\u64ce\u672a\u6807\u51fa\u4e3b\u8981\u672a\u5339\u914d\u8b66\u544a\u3002",
  comparePageLabel: "\u6750\u6599\u5bf9\u6bd4",
  comparePageTitle: "\u5efa\u7acb\u5e76\u6392\u7684\u6750\u6599\u5019\u9009\u6e05\u5355",
  comparePageBody: "\u5728\u4e13\u95e8\u7684\u8868\u683c\u4e2d\u5bf9\u6bd4\u5df2\u9009\u6750\u6599\uff0c\u4e0d\u518d\u6df7\u5165\u6750\u6599\u5e93\u6d4f\u89c8\u5668\u3002",
  compareGuidance: "\u8bf7\u4ece\u9996\u9875\u6216\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u6750\u6599\u5e93\u9009\u62e9\u6750\u6599\u8fdb\u884c\u5bf9\u6bd4\u3002",
  selectedMaterials: "\u5df2\u9009\u6750\u6599",
  compareEmptyTitle: "\u5c1a\u672a\u9009\u62e9\u6750\u6599",
  compareEmptyBody: "\u4ece\u9996\u9875\u63a8\u8350\u7ed3\u679c\u6216\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u7684\u6750\u6599\u5e93\u9009\u62e9\u6750\u6599\uff0c\u5373\u53ef\u751f\u6210\u5bf9\u6bd4\u8868\u3002",
  openHome: "\u6253\u5f00\u9996\u9875",
  browseMaterials: "\u6d4f\u89c8\u9ad8\u5206\u5b50\u6750\u6599\u5e93",
  remove: "\u79fb\u9664",
  aiComparisonLabel: "\u4e0a\u4e0b\u6587 AI \u5bf9\u6bd4",
  aboutLabel: "\u5173\u4e8e MatFinder AI",
  aboutTitle: "\u4ee5\u9ad8\u5206\u5b50\u6750\u6599\u4e3a\u6838\u5fc3\u7684\u65e9\u671f\u9009\u578b\u5de5\u4f5c\u6d41",
  aboutIntro: "MatFinder AI \u9762\u5411\u9ad8\u5206\u5b50\u5de5\u7a0b\u6750\u6599\u9009\u578b\uff0c\u628a\u4ea7\u54c1\u9700\u6c42\u8f6c\u6210\u5019\u9009\u6750\u6599\u3001\u89e3\u91ca\u5339\u914d\u7406\u7531\uff0c\u5e76\u751f\u6210\u53ef\u4e0e\u5de5\u7a0b\u3001\u91c7\u8d2d\u6216\u4f9b\u5e94\u5546\u8ba8\u8bba\u7684\u9009\u578b\u62a5\u544a\u3002",
  aboutCategoriesUnit: "\u4e2a\u7c7b\u522b",
  aboutDatasetTitle: "\u6570\u636e\u96c6",
  aboutProblemTitle: "\u95ee\u9898",
  aboutProblemBody: "\u65e9\u671f\u9ad8\u5206\u5b50\u6750\u6599\u9009\u578b\u5f80\u5f80\u5f88\u6162\uff1a\u9700\u6c42\u662f\u81ea\u7136\u8bed\u8a00\uff0c\u800c\u5851\u6599\u3001\u5f39\u6027\u4f53\u3001\u590d\u5408\u6750\u6599\u7b49\u6570\u636e\u5206\u6563\u5728\u8868\u683c\u3001\u6570\u636e\u8868\u548c\u4f9b\u5e94\u5546\u8bf4\u660e\u4e2d\u3002",
  aboutSolutionTitle: "\u89e3\u51b3\u65b9\u6848",
  aboutSolutionBody: "MatFinder AI \u805a\u7126\u5851\u6599\u3001\u5f39\u6027\u4f53\u3001\u70ed\u56fa\u6027\u6750\u6599\u3001\u590d\u5408\u6750\u6599\u3001\u80f6\u7c98\u5242\u3001\u6d82\u5c42\u548c\u6ce1\u6cab\u6750\u6599\u7684\u65e9\u671f\u7b5b\u9009\uff0c\u540c\u65f6\u4fdd\u7559\u90e8\u5206\u91d1\u5c5e\u3001\u9676\u74f7\u7b49\u5de5\u7a0b\u6750\u6599\u4f5c\u4e3a\u6a2a\u5411\u5bf9\u6bd4\u53c2\u8003\u3002",
  aboutEngineTitle: "\u63a8\u8350\u903b\u8f91",
  aboutEngineBody: "\u5f15\u64ce\u652f\u6301\u4e2d\u82f1\u6587\u9700\u6c42\u89e3\u6790\uff0c\u8bc6\u522b\u6027\u80fd\u9700\u6c42\uff0c\u4e3a\u6750\u6599\u6253\u5206\uff0c\u5e76\u89e3\u91ca\u5339\u914d\u539f\u56e0\u548c\u9650\u5236\u3002",
  aboutScoringOne: "\u89e3\u6790\u9700\u6c42\u4e2d\u7684\u6750\u6599\u3001\u6027\u80fd\u3001\u5e94\u7528\u548c\u9650\u5236\u4fe1\u53f7\u3002",
  aboutScoringTwo: "\u5c06\u8fd9\u4e9b\u4fe1\u53f7\u4e0e\u672c\u5730\u9ad8\u5206\u5b50\u6750\u6599\u4e3a\u6838\u5fc3\u7684\u6570\u636e\u96c6\u4e2d\u7684\u6807\u7b7e\u3001\u5c5e\u6027\u3001\u7528\u9014\u548c\u6570\u503c\u9608\u503c\u5339\u914d\u3002",
  aboutScoringThree: "\u4f7f\u7528\u53ef\u89e3\u91ca\u7684\u539f\u56e0\u3001\u8b66\u544a\u548c\u76f8\u4f3c\u66ff\u4ee3\u6750\u6599\u5bf9\u5019\u9009\u8fdb\u884c\u6392\u540d\u3002",
  aboutFeaturesTitle: "\u6838\u5fc3\u529f\u80fd",
  aboutFeatureOne: "\u4ece\u9700\u6c42\u5230\u5019\u9009\u6e05\u5355\u7684\u63a8\u8350\u5de5\u4f5c\u6d41\u3002",
  aboutFeatureTwo: "\u53ef\u641c\u7d22\u3001\u53ef\u7b5b\u9009\u7684\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u6750\u6599\u76ee\u5f55\u3002",
  aboutFeatureThree: "\u6700\u591a\u4e09\u79cd\u6750\u6599\u7684\u5e76\u6392\u5bf9\u6bd4\u3002",
  aboutFeatureFour: "\u9762\u5411\u9009\u578b\u8bc4\u5ba1\u7684 PDF \u5f0f\u62a5\u544a\u5bfc\u51fa\u3002",
  aboutTrustTitle: "\u5f53\u524d\u5c40\u9650",
  aboutTrustBody: "MatFinder AI \u4e0d\u662f\u5b8c\u6574\u5168\u6750\u6599\u6570\u636e\u5e93\uff0c\u800c\u662f\u9762\u5411\u9ad8\u5206\u5b50\u4e3a\u6838\u5fc3\u5de5\u7a0b\u6750\u6599\u7684\u7b5b\u9009\u8f85\u52a9\u5de5\u5177\u3002\u73b0\u6709\u91d1\u5c5e\u548c\u9676\u74f7\u7b49\u8bb0\u5f55\u4f1a\u4fdd\u7559\uff0c\u7528\u4f5c\u8de8\u6750\u6599\u5bf9\u6bd4\u53c2\u8003\uff1b\u6700\u7ec8\u9009\u578b\u4ecd\u9700\u6838\u5bf9\u4f9b\u5e94\u5546\u6570\u636e\u8868\u3002",
  aboutValidationTitle: "\u6700\u7ec8\u9009\u578b\u524d",
  aboutValidationOne: "\u786e\u8ba4\u724c\u53f7\u7ea7\u6570\u636e\u8868\u548c\u4f9b\u5e94\u53ef\u5f97\u6027\u3002",
  aboutValidationTwo: "\u9a8c\u8bc1\u52a0\u5de5\u65b9\u5f0f\u3001\u4f7f\u7528\u73af\u5883\u548c\u957f\u671f\u8f7d\u8377\u3002",
  aboutValidationThree: "\u5c06\u5bfc\u51fa\u62a5\u544a\u4f5c\u4e3a\u9009\u6750\u7b80\u62a5\uff0c\u800c\u4e0d\u662f\u6700\u7ec8\u8ba4\u8bc1\u3002",
  aboutRoadmapTitle: "\u672a\u6765\u8def\u7ebf\u56fe",
  aboutRoadmapOne: "\u724c\u53f7\u7ea7\u6570\u636e\u8868\u94fe\u63a5\u548c\u4f9b\u5e94\u5546\u8bb0\u5f55\u3002",
  aboutRoadmapTwo: "\u9762\u5411\u6c7d\u8f66\u3001\u7535\u5b50\u3001\u533b\u7597\u3001\u5305\u88c5\u548c\u53ef\u6301\u7eed\u573a\u666f\u7684\u66f4\u591a\u9886\u57df\u9884\u8bbe\u3002",
  aboutRoadmapThree: "\u9762\u5411\u5de5\u7a0b\u8bc4\u5ba1\u548c\u91c7\u8d2d\u6c9f\u901a\u7684\u66f4\u5b8c\u6574\u5bfc\u51fa\u6a21\u677f\u3002"
};

const zhNames = {
  hdpe: "高密度聚乙烯",
  ldpe: "低密度聚乙烯",
  pp: "聚丙烯",
  pvc: "聚氯乙烯",
  ps: "聚苯乙烯",
  abs: "ABS 树脂",
  pet: "聚对苯二甲酸乙二醇酯",
  pbt: "聚对苯二甲酸丁二醇酯",
  pc: "聚碳酸酯",
  pmma: "聚甲基丙烯酸甲酯",
  pa6: "聚酰胺 6",
  pa66: "聚酰胺 66",
  pom: "聚甲醛",
  ptfe: "聚四氟乙烯",
  pvdf: "聚偏二氟乙烯",
  peek: "聚醚醚酮",
  pps: "聚苯硫醚",
  pi: "聚酰亚胺",
  psu: "聚砜",
  pla: "聚乳酸",
  tpu: "热塑性聚氨酯",
  eva: "乙烯-醋酸乙烯酯共聚物",
  epdm: "三元乙丙橡胶",
  vmq: "硅橡胶"
};

const zhTerms = {
  "electrical conductivity": "导电性", "tensile strength": "拉伸强度", "heat deflection temperature": "热变形温度",
  "continuous use temperature": "连续使用温度", "glass transition temperature": "玻璃化转变温度",
  "melting temperature": "熔点", "processing temperature": "加工温度", "impact strength": "冲击强度",
  "flexural modulus": "弯曲模量", "flexural strength": "弯曲强度", "tensile modulus": "拉伸模量",
  "compressive strength": "压缩强度", "yield strength": "屈服强度", "water absorption": "吸水率",
  "thermal conductivity": "导热率", "density": "密度", "elongation": "伸长率", "unidentified quantity": "待确认数值",
  "heat resistant": "耐热", "impact resistant": "抗冲击", "chemical resistant": "耐化学性",
  "flexible": "柔性", "transparent": "透明", "lightweight": "轻量化",
  "Commodity plastic": "通用塑料",
  "Engineering plastic": "工程塑料",
  Fluoropolymer: "氟塑料",
  "High-performance plastic": "高性能塑料",
  "Bio-based material": "生物基材料",
  Elastomer: "弹性体",
  Thermoplastics: "热塑性塑料",
  "Engineering plastics": "工程塑料",
  "High-performance polymers": "高性能聚合物",
  Thermosets: "热固性材料",
  Elastomers: "弹性体",
  Composites: "复合材料",
  Metals: "金属",
  Ceramics: "陶瓷",
  Rubber: "橡胶",
  Foams: "泡沫材料",
  Adhesives: "胶粘剂",
  Sealants: "密封剂",
  Coatings: "涂层",
  "Specialty materials": "特种材料",
  "chemical resistant": "耐化学",
  "low moisture": "低吸水",
  lightweight: "轻量",
  "easy processing": "易加工",
  flexible: "柔韧",
  transparent: "透明",
  opaque: "不透明",
  "low temperature": "耐低温",
  "fatigue resistant": "耐疲劳",
  "food contact": "食品接触",
  "flame retardant": "阻燃",
  "weather resistant": "耐候",
  "rigid or flexible": "可软可硬",
  "electrical insulation": "电绝缘",
  rigid: "刚性",
  "impact resistant": "抗冲击",
  "surface finish": "外观表面",
  platable: "可电镀",
  tough: "韧性",
  barrier: "阻隔",
  recyclable: "可回收",
  "dimensional stability": "尺寸稳定",
  "fast crystallization": "快速结晶",
  "heat resistant": "耐热",
  optical: "光学",
  "wear resistant": "耐磨",
  "high strength": "高强度",
  "low friction": "低摩擦",
  "transparent amber": "琥珀透明",
  "hydrolysis resistant": "耐水解",
  "bio-based": "生物基",
  compostable: "可堆肥",
  "3D printing": "3D 打印",
  elastomer: "弹性体",
  foamable: "可发泡",
  "heat seal": "热封",
  "ozone resistant": "耐臭氧",
  biocompatible: "生物相容",
  film: "薄膜",
  "heat resistance": "耐热",
  "electrical insulation": "电绝缘",
  "high strength": "高强度",
  "chemical resistance": "耐化学",
  transparency: "透明",
  "impact resistance": "抗冲击",
  flexibility: "柔韧性",
  "wear resistance": "耐磨",
  "weather resistance": "耐候",
  "UV resistant": "抗紫外",
  "flame resistance": "阻燃",
  "non-solid or soft form": "非固体或软质形态",
  "waterproof or sealing": "防水或密封",
  "waterproof or low moisture": "防水或低吸水",
  sealing: "密封",
  sustainability: "可持续",
  "medical suitability": "医疗适配",
  "food contact": "食品接触"
};

const zhDisplayTermMap = {
  plastics: "\u5851\u6599",
  plastic: "\u5851\u6599",
  metals: "\u91d1\u5c5e",
  metal: "\u91d1\u5c5e",
  elastomers: "\u5f39\u6027\u4f53",
  elastomer: "\u5f39\u6027\u4f53",
  fibers: "\u7ea4\u7ef4",
  fiber: "\u7ea4\u7ef4",
  thermosets: "\u70ed\u56fa\u6027\u6750\u6599",
  thermoset: "\u70ed\u56fa\u6027\u6750\u6599",
  ceramics: "\u9676\u74f7",
  ceramic: "\u9676\u74f7",
  composites: "\u590d\u5408\u6750\u6599",
  composite: "\u590d\u5408\u6750\u6599",
  adhesives: "\u80f6\u7c98\u5242",
  adhesive: "\u80f6\u7c98\u5242",
  coatings: "\u6d82\u5c42",
  coating: "\u6d82\u5c42",
  sealants: "\u5bc6\u5c01\u80f6",
  sealant: "\u5bc6\u5c01\u80f6",
  foams: "\u6ce1\u6cab\u6750\u6599",
  foam: "\u6ce1\u6cab\u6750\u6599",
  glasses: "\u73bb\u7483",
  glass: "\u73bb\u7483",
  gears: "\u9f7f\u8f6e",
  bearings: "\u8f74\u627f",
  valves: "\u9600\u95e8",
  springs: "\u5f39\u7c27",
  rollers: "\u6eda\u8f6e",
  "automotive seals": "\u6c7d\u8f66\u5bc6\u5c01\u4ef6",
  "transmission seals": "\u4f20\u52a8\u5bc6\u5c01\u4ef6",
  hoses: "\u8f6f\u7ba1",
  "electronic housings": "\u7535\u5b50\u5916\u58f3",
  "electronic housing": "\u7535\u5b50\u5916\u58f3",
  "consumer products": "\u6d88\u8d39\u54c1",
  electronics: "\u7535\u5b50\u4ea7\u54c1",
  "automotive trim": "\u6c7d\u8f66\u5185\u9970\u4ef6",
  "low friction": "\u4f4e\u6469\u64e6",
  "wear resistant": "\u8010\u78e8",
  "dimensional stability": "\u5c3a\u5bf8\u7a33\u5b9a",
  machinable: "\u6613\u52a0\u5de5",
  "high stiffness": "\u9ad8\u521a\u6027",
  "fatigue resistant": "\u8010\u75b2\u52b3",
  "oil resistant": "\u8010\u6cb9",
  "heat resistant": "\u8010\u70ed",
  "weather resistant": "\u8010\u5019",
  conductive: "\u5bfc\u7535",
  antistatic: "\u6297\u9759\u7535",
  "flame retardant": "\u963b\u71c3",
  "impact resistant": "\u6297\u51b2\u51fb"
};

const zhMaterialNameMap = {
  "acetal copolymer": "\u5171\u805a\u7532\u919b",
  "acetal homopolymer": "\u5747\u805a\u7532\u919b",
  "acrylic rubber": "\u4e19\u70ef\u9178\u916f\u6a61\u80f6",
  "abs resin": "ABS \u6811\u8102",
  "acrylonitrile butadiene styrene": "\u4e19\u70ef\u8148-\u4e01\u4e8c\u70ef-\u82ef\u4e59\u70ef"
};

const performanceFilterGroups = [
  {
    id: "thermal",
    labels: { en: "Thermal", zh: "热性能" },
    options: [
      { id: "heat-resistant", legacyIds: ["high-temp"], labels: { en: "Heat Resistant", zh: "耐热" }, match: (item) => numberValue(item.maxTemp) >= 150 || hasMaterialSignal(item, ["heat resistant", "high temperature", "thermal", "耐热", "高温"]) },
      { id: "flame-retardant", labels: { en: "Flame Retardant", zh: "阻燃" }, match: (item) => hasMaterialSignal(item, ["flame retardant", "fire resistant", "ul 94", "v-0", "noncombustible", "阻燃", "防火"]) },
      { id: "low-temperature-resistant", labels: { en: "Low Temperature Resistant", zh: "耐低温" }, match: (item) => numberValue(item.tg) <= -30 || hasMaterialSignal(item, ["low temperature", "cryogenic", "cold resistant", "耐低温", "低温"]) }
    ]
  },
  {
    id: "mechanical",
    labels: { en: "Mechanical", zh: "机械性能" },
    options: [
      { id: "high-strength", legacyIds: ["strength"], labels: { en: "High Strength", zh: "高强度" }, match: (item) => numberValue(item.tensile) >= 70 || numberValue(item.tensile_strength) >= 70 || numberValue(item.flexural_strength) >= 100 || hasMaterialSignal(item, ["high strength", "reinforced", "structural", "高强度", "增强"]) },
      { id: "high-toughness", labels: { en: "High Toughness", zh: "高韧性" }, match: (item) => numberValue(item.elongation) >= 80 || hasMaterialSignal(item, ["tough", "toughened", "high toughness", "韧性", "增韧"]) },
      { id: "wear-resistant", labels: { en: "Wear Resistant", zh: "耐磨" }, match: (item) => hasMaterialSignal(item, ["wear resistant", "abrasion resistant", "low friction", "bearing", "耐磨", "低摩擦"]) },
      { id: "impact-resistant", labels: { en: "Impact Resistant", zh: "抗冲击" }, match: (item) => hasMaterialSignal(item, ["impact resistant", "impact modified", "energy absorption", "抗冲击", "抗冲"]) }
    ]
  },
  {
    id: "chemical",
    labels: { en: "Chemical", zh: "化学性能" },
    options: [
      { id: "chemical-resistant", legacyIds: ["chemical"], labels: { en: "Chemical Resistant", zh: "耐化学" }, match: (item) => hasMaterialSignal(item, ["chemical resistant", "chemical resistance", "good to excellent", "耐化学", "化工"]) },
      { id: "acid-resistant", labels: { en: "Acid Resistant", zh: "耐酸" }, match: (item) => hasMaterialSignal(item, ["acid resistant", "acid", "硫酸", "盐酸", "耐酸"]) || hasStrongChemicalResistance(item) },
      { id: "alkali-resistant", labels: { en: "Alkali Resistant", zh: "耐碱" }, match: (item) => hasMaterialSignal(item, ["alkali resistant", "alkaline", "caustic", "耐碱", "碱"]) || hasStrongChemicalResistance(item) },
      { id: "oil-resistant", labels: { en: "Oil Resistant", zh: "耐油" }, match: (item) => hasMaterialSignal(item, ["oil resistant", "fuel resistant", "hydrocarbon", "耐油", "燃油"]) }
    ]
  },
  {
    id: "electrical",
    labels: { en: "Electrical", zh: "电气性能" },
    options: [
      { id: "electrical-insulation", legacyIds: ["electrical"], labels: { en: "Electrical Insulation", zh: "电绝缘" }, match: (item) => hasMaterialSignal(item, ["electrical insulation", "dielectric", "insulator", "connector", "电绝缘", "绝缘"]) },
      { id: "high-dielectric", labels: { en: "High Dielectric", zh: "高介电" }, match: (item) => numberValue(item.dielectric) >= 4 || hasMaterialSignal(item, ["high dielectric", "dielectric constant", "高介电"]) },
      { id: "low-dielectric", labels: { en: "Low Dielectric", zh: "低介电" }, match: (item) => numberValue(item.dielectric) > 0 && numberValue(item.dielectric) <= 2.8 || hasMaterialSignal(item, ["low dielectric", "rf", "radome", "低介电"]) },
      { id: "conductive-antistatic", labels: { en: "Conductive / Antistatic", zh: "导电 / 防静电" }, match: (item) => hasMaterialSignal(item, ["conductive", "antistatic", "esd", "emi shielding", "导电", "防静电", "电磁屏蔽"]) }
    ]
  },
  {
    id: "optical",
    labels: { en: "Optical", zh: "光学性能" },
    options: [
      { id: "transparent", legacyIds: ["transparent"], labels: { en: "Transparent", zh: "透明" }, match: (item) => hasMaterialSignal(item, ["transparent", "clear", "透明"]) },
      { id: "optical-clarity", labels: { en: "Optical Clarity", zh: "光学级" }, match: (item) => hasMaterialSignal(item, ["optical", "lens", "light guide", "clarity", "光学", "透镜"]) },
      { id: "uv-resistant", labels: { en: "UV Resistant", zh: "抗紫外" }, match: (item) => hasMaterialSignal(item, ["uv resistant", "uv stabilized", "weather resistant", "抗紫外", "耐候"]) }
    ]
  },
  {
    id: "sealing-elastomer",
    labels: { en: "Sealing & Elastomer", zh: "密封与弹性体" },
    options: [
      { id: "elastomer", legacyIds: ["elastomer"], labels: { en: "Elastomer", zh: "弹性体" }, match: (item) => ["Elastomer", "Elastomers", "Rubber", "Sealants"].includes(item.category) || hasMaterialSignal(item, ["elastomer", "rubber", "弹性体", "橡胶"]) },
      { id: "flexible", labels: { en: "Flexible", zh: "柔性" }, match: (item) => numberValue(item.elongation) >= 150 || hasMaterialSignal(item, ["flexible", "soft", "flexibility", "柔性", "柔韧"]) },
      { id: "waterproof-sealing", labels: { en: "Waterproof Sealing", zh: "防水密封" }, match: (item) => hasMaterialSignal(item, ["waterproof", "sealing", "sealant", "gasket", "low moisture", "防水", "密封"]) || numberValue(item.water_absorption) <= 0.2 },
      { id: "gasket-seal", labels: { en: "Gasket / O-ring", zh: "垫片 / O 形圈" }, match: (item) => hasMaterialSignal(item, ["gasket", "o-ring", "seal", "flange", "垫片", "密封圈"]) }
    ]
  },
  {
    id: "sustainability",
    labels: { en: "Sustainability", zh: "可持续" },
    options: [
      { id: "recyclable", legacyIds: ["sustainable"], labels: { en: "Recyclable", zh: "可回收" }, match: (item) => Boolean(item.recyclable) || hasMaterialSignal(item, ["recyclable", "recycling", "可回收"]) },
      { id: "bio-based", labels: { en: "Bio-based", zh: "生物基" }, match: (item) => hasMaterialSignal(item, ["bio-based", "biobased", "renewable", "生物基"]) },
      { id: "compostable", labels: { en: "Compostable", zh: "可堆肥" }, match: (item) => hasMaterialSignal(item, ["compostable", "biodegradable", "可堆肥", "可降解"]) },
      { id: "low-density-lightweight", labels: { en: "Lightweight", zh: "轻量" }, match: (item) => numberValue(item.density) > 0 && numberValue(item.density) <= 1.2 || hasMaterialSignal(item, ["lightweight", "low density", "轻量", "低密度"]) }
    ]
  }
];

const performanceFilterOptions = performanceFilterGroups.flatMap((group) => group.options.map((option) => ({ ...option, groupId: group.id })));
const applicationDomainFilters = [
  {
    id: "automotive",
    labels: { en: "Automotive", zh: "汽车" },
    keywords: ["automotive", "vehicle", "under-hood", "bumper", "interior trim", "fuel system", "mirror housings", "汽车", "车身", "内饰"]
  },
  {
    id: "ev-battery",
    labels: { en: "EV Battery", zh: "动力电池" },
    keywords: ["ev battery", "battery", "battery pack", "battery packs", "cell", "thermal gap", "thermal interface", "fire barrier", "power electronics", "电池", "动力电池", "电池包"]
  },
  {
    id: "electronics",
    labels: { en: "Electronics", zh: "电子电气" },
    keywords: ["electronics", "electronic", "electrical", "connector", "connectors", "circuit", "pcb", "semiconductor", "potting", "wire", "cable", "relay", "switch", "电气", "电子", "连接器", "半导体"]
  },
  {
    id: "aerospace",
    labels: { en: "Aerospace", zh: "航空航天" },
    keywords: ["aerospace", "aircraft", "radome", "satellite", "turbine", "rocket", "aircraft interiors", "flight", "航空", "航天", "飞机"]
  },
  {
    id: "medical",
    labels: { en: "Medical", zh: "医疗" },
    keywords: ["medical", "healthcare", "biocompatible", "sterilizable", "surgical", "diagnostic", "implant", "medical devices", "医疗", "医用", "植入"]
  },
  {
    id: "construction",
    labels: { en: "Construction", zh: "建筑施工" },
    keywords: ["construction", "building", "architectural", "roofing", "flooring", "window", "profiles", "pipe", "plumbing", "concrete", "建筑", "施工", "屋面", "管道"]
  },
  {
    id: "industrial-sealing",
    labels: { en: "Industrial Sealing", zh: "工业密封" },
    keywords: ["seal", "seals", "sealing", "gasket", "gaskets", "o-ring", "o-rings", "valve", "flange", "pump", "chemical seal", "weather seals", "密封", "垫片", "阀门", "泵"]
  },
  {
    id: "consumer-electronics",
    labels: { en: "Consumer Electronics", zh: "消费电子" },
    keywords: ["consumer electronics", "phone", "laptop", "tablet", "wearable", "display", "clear cover", "housings", "keyboard", "speaker", "消费电子", "手机", "显示"]
  }
];

const state = {
  route: "home",
  language: "zh",
  query: "",
  category: "all",
  property: "all",
  domain: "all",
  minTemp: DEFAULT_MIN_TEMP,
  minStrength: DEFAULT_MIN_STRENGTH,
  recyclableOnly: false,
  sort: "match",
  materialsPage: 1,
  materialsPageSize: 48,
  materialsGridRendered: false,
  recommendationCache: new Map(),
  selected: new Set(),
  compareErrors: new Map(),
  recommendations: [],
  recommendationCriteria: [],
  recommendationQuery: "",
  recommendationResult: null,
  recommendationLoading: false,
  recommendationLoadError: false,
  selectedMaterialId: null,
  activeMaterial: null,
  activeMaterialError: null,
  copilotMessages: [],
  analysisCache: new Map(),
  aiCompareCache: new Map()
};

const elements = {
  loadNotices: document.querySelector("#loadNotices"),
  totalCount: document.querySelector("#totalCount"),
  selectedCount: document.querySelector("#selectedCount"),
  languageSelect: document.querySelector("#languageSelect"),
  routePanels: document.querySelectorAll("[data-route-pages]"),
  routeLinks: document.querySelectorAll("[data-route-link]"),
  startSelectionButton: document.querySelector("#startSelectionButton"),
  homeFamilyCount: document.querySelector("#homeFamilyCount"),
  homeVerifiedGradeCount: document.querySelector("#homeVerifiedGradeCount"),
  homeVerifiedPropertyCount: document.querySelector("#homeVerifiedPropertyCount"),
  homeAwaitingCount: document.querySelector("#homeAwaitingCount"),
  catalogStats: document.querySelector("#catalogStats"),
  familySearchResults: document.querySelector("#familySearchResults"),
  familyLearningGrid: document.querySelector("#familyLearningGrid"),
  pilotStatusGrid: document.querySelector("#pilotStatusGrid"),
  pilotPlanGrid: document.querySelector("#pilotPlanGrid"),
  auditStatsGrid: document.querySelector("#auditStatsGrid"),
  auditAuthForm: document.querySelector("#auditAuthForm"),
  auditAdminToken: document.querySelector("#auditAdminToken"),
  auditAuthStatus: document.querySelector("#auditAuthStatus"),
  auditContent: document.querySelectorAll("[data-admin-content]"),
  auditSearchInput: document.querySelector("#auditSearchInput"),
  auditResultTitle: document.querySelector("#auditResultTitle"),
  auditRecordsGrid: document.querySelector("#auditRecordsGrid"),
  aboutMaterialCount: document.querySelector("#aboutMaterialCount"),
  aboutCategoryCount: document.querySelector("#aboutCategoryCount"),
  requirementInput: document.querySelector("#requirementInput"),
  recommendButton: document.querySelector("#recommendButton"),
  clearRecommendationButton: document.querySelector("#clearRecommendationButton"),
  recommendationResults: document.querySelector("#recommendationResults"),
  analysisTitle: document.querySelector("#analysisTitle"),
  analysisSlot: document.querySelector("#analysisSlot"),
  analysisPanel: document.querySelector("#analysisPanel"),
  aiAnalysisNotice: document.querySelector("#aiAnalysisNotice"),
  runAiAnalysisButton: document.querySelector("#runAiAnalysisButton"),
  analysisStatus: document.querySelector("#analysisStatus"),
  analysisContent: document.querySelector("#analysisContent"),
  copilotContext: document.querySelector("#copilotContext"),
  copilotMessages: document.querySelector("#copilotMessages"),
  copilotForm: document.querySelector("#copilotForm"),
  copilotInput: document.querySelector("#copilotInput"),
  copilotPromptButtons: document.querySelectorAll("[data-copilot-prompt-en]"),
  exampleButtons: document.querySelectorAll("[data-example]"),
  searchInput: document.querySelector("#searchInput"),
  filterToggleButton: document.querySelector("#filterToggleButton"),
  categoryFilter: document.querySelector("#categoryFilter"),
  propertyFilter: document.querySelector("#propertyFilter"),
  propertyFacetFilter: document.querySelector("#propertyFacetFilter"),
  domainFacetFilter: document.querySelector("#domainFacetFilter"),
  tempRange: document.querySelector("#tempRange"),
  tempOutput: document.querySelector("#tempOutput"),
  strengthRange: document.querySelector("#strengthRange"),
  strengthOutput: document.querySelector("#strengthOutput"),
  recyclableOnly: document.querySelector("#recyclableOnly"),
  resetButton: document.querySelector("#resetButton"),
  sortSelect: document.querySelector("#sortSelect"),
  resultTitle: document.querySelector("#resultTitle"),
  catalogPageSummary: document.querySelector("#catalogPageSummary"),
  activeFilters: document.querySelector("#activeFilters"),
  materialsGrid: document.querySelector("#materialsGrid"),
  materialsPagination: document.querySelector("#materialsPagination"),
  emptyState: document.querySelector("#emptyState"),
  compareSelection: document.querySelector("#compareSelection"),
  comparePanel: document.querySelector("#comparePanel"),
  compareTableWrap: document.querySelector("#compareTableWrap"),
  clearCompareButton: document.querySelector("#clearCompareButton"),
  aiCompareTitle: document.querySelector("#aiCompareTitle"),
  aiCompareStatus: document.querySelector("#aiCompareStatus"),
  aiCompareContent: document.querySelector("#aiCompareContent"),
  aiCompareNotice: document.querySelector("#aiCompareNotice"),
  runAiCompareButton: document.querySelector("#runAiCompareButton"),
  detailDialog: document.querySelector("#detailDialog"),
  detailContent: document.querySelector("#detailContent"),
  closeDialogButton: document.querySelector("#closeDialogButton")
};

let categories = [];

const polymerCategoryOrder = [
  "Plastics",
  "Elastomers",
  "Thermosets",
  "Composites",
  "Fibers",
  "Adhesives",
  "Coatings",
  "Foams",
  "Sealants"
];
const comparisonCategoryOrder = ["Metals", "Ceramics", "Glasses"];

function t(key, ...args) {
  if (state.language === "zh" && Object.hasOwn(zhDetailLabels, key)) {
    return zhDetailLabels[key];
  }
  const value = i18n[state.language][key] ?? i18n.en[key] ?? key;
  return typeof value === "function" ? value(...args) : value;
}

function normalizeDisplayKey(value) {
  return String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function localizeTerm(value) {
  return localizeTermFor(value, state.language);
}

function localizeTermFor(value, language) {
  if (language !== "zh") return value;
  if (!value) return value;
  const text = String(value).trim();
  return zhDisplayTermMap[normalizeDisplayKey(text)] || zhTerms[text] || value;
}

function numberValue(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function getMaterialSignalText(item) {
  if (item.__signalText) return item.__signalText;
  item.__signalText = [
    item.name,
    item.name_en,
    item.name_zh,
    item.abbr,
    item.abbreviation,
    item.category,
    item.category_en,
    item.category_zh,
    item.subcategory,
    item.family,
    item.material_family,
    item.grade_name,
    item.supplier_or_brand,
    item.summary,
    item.description,
    item.description_en,
    item.description_zh,
    item.notes,
    item.flame_rating,
    item.electrical_insulation,
    item.chemical_resistance,
    item.transparency,
    item.flexibility,
    item.waterproof_sealing,
    item.recyclability,
    ...(item.tags || []),
    ...(item.tags_en || []),
    ...(item.tags_zh || []),
    ...(item.uses || []),
    ...(item.applications || []),
    ...(item.applications_en || []),
    ...(item.applications_zh || []),
    ...(item.typical_applications || []),
    ...(item.processing_methods || []),
    ...(item.advantages || []),
    ...(item.disadvantages || []),
    ...(item.limitations || [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return item.__signalText;
}

function hasMaterialSignal(item, signals) {
  const text = getMaterialSignalText(item);
  return signals.some((signal) => text.includes(String(signal).toLowerCase()));
}

function hasStrongChemicalResistance(item) {
  const value = String(item.chemical_resistance || "").toLowerCase();
  return value.includes("excellent") || value.includes("good") || value.includes("resistant");
}

function getApplicationDomain(id) {
  return applicationDomainFilters.find((domain) => domain.id === id);
}

function domainLabel(id) {
  const domain = getApplicationDomain(id);
  return domain ? domain.labels[state.language] || domain.labels.en : id;
}

function getApplicationSignalText(item) {
  if (item.__applicationSignalText) return item.__applicationSignalText;
  item.__applicationSignalText = [
    ...(item.applications || []),
    ...(item.applications_en || []),
    ...(item.applications_zh || []),
    ...(item.uses || []),
    ...(item.typical_applications || []),
    item.summary,
    item.description,
    item.description_en,
    item.description_zh,
    item.source_note
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return item.__applicationSignalText;
}

function matchesApplicationDomain(item, domain) {
  const text = getApplicationSignalText(item);
  return domain.keywords.some((keyword) => text.includes(String(keyword).toLowerCase()));
}

function getPerformanceOption(id) {
  return performanceFilterOptions.find((option) => option.id === id || option.legacyIds?.includes(id));
}

function getPerformanceGroup(id) {
  return performanceFilterGroups.find((group) => group.id === id);
}

function performanceLabel(id) {
  const option = getPerformanceOption(id);
  return option ? option.labels[state.language] || option.labels.en : t("propertyOptions")[id] || id;
}

function materialName(item) {
  return materialNameFor(item, state.language);
}

function materialNameFor(item, language) {
  if (language !== "zh") return item.name_en || item.name;
  return item.name_zh || zhMaterialNameMap[normalizeDisplayKey(item.name)] || item.name;
}

function materialCategory(item) {
  return materialCategoryFor(item, state.language);
}

function materialCategoryFor(item, language) {
  if (language !== "zh") return item.category_en || item.category;
  return item.category_zh || localizeTermFor(item.category, language);
}

function materialTags(item) {
  const translatedTags = state.language === "zh" ? item.tags_zh : item.tags_en;
  if (Array.isArray(translatedTags) && translatedTags.length) return translatedTags;
  return item.tags.map(localizeTerm);
}

function materialUses(item) {
  return materialUsesFor(item, state.language);
}

function materialUsesFor(item, language) {
  const localizedApplications = language === "zh" ? item.applications_zh : item.applications_en;
  if (Array.isArray(localizedApplications) && localizedApplications.length) return localizedApplications;
  return language === "zh" ? item.uses.map((use) => localizeTermFor(use, language)) : item.uses;
}

function legacyMaterialSummary(item) {
  if (state.language !== "zh") return item.summary;
  const uses = materialUses(item).slice(0, 3).join("、");
  return `${materialName(item)}属于${materialCategory(item)}，典型用途包括${uses || t("notSpecified")}，连续使用温度约 ${formatValue(item.maxTemp, " deg C")}。`;
}

function materialSummary(item) {
  if (item.data_quality?.level === "quarantined") {
    return state.language === "zh"
      ? "该记录的材料身份、来源或物性证据未通过验证，已隔离，不能作为推荐、比较或 AI 分析依据。"
      : "This record has unverified identity, source, or property evidence and is quarantined from recommendation, comparison, and AI analysis.";
  }
  if (state.language !== "zh") return item.description_en || item.summary;
  if (item.description_zh) return item.description_zh;
  const uses = materialUses(item).slice(0, 3).join("\u3001");
  return `${materialName(item)}\u5c5e\u4e8e${materialCategory(item)}\uff0c\u5178\u578b\u7528\u9014\u5305\u62ec${uses || t("notSpecified")}\uff0c\u8fde\u7eed\u4f7f\u7528\u6e29\u5ea6\u7ea6 ${formatValue(item.continuous_use_temperature, " deg C")}\u3002`;
}

function localizeRecommendationReasonFor(reason, language) {
  if (language !== "zh") return reason;
  const verificationMatch = String(reason).match(/^requires external verification: (.+)$/);
  if (verificationMatch) {
    const labels = {
      "certification or regulatory compliance": "\u8ba4\u8bc1\u6216\u6cd5\u89c4\u5408\u89c4",
      "chemical identity and concentration compatibility": "\u5177\u4f53\u5316\u5b66\u4ecb\u8d28\u53ca\u6d53\u5ea6\u76f8\u5bb9\u6027",
      "compression-set performance": "\u538b\u7f29\u6c38\u4e45\u53d8\u5f62\u6027\u80fd",
      "supplier, grade, price, availability, or lead time": "\u4f9b\u5e94\u5546\u3001\u724c\u53f7\u3001\u4ef7\u683c\u3001\u5e93\u5b58\u6216\u4ea4\u671f",
      "product BOM and quantity planning": "\u4ea7\u54c1 BOM \u4e0e\u7528\u91cf\u8ba1\u5212",
      "test method and specimen conditions": "\u6d4b\u8bd5\u65b9\u6cd5\u4e0e\u8bd5\u6837\u6761\u4ef6"
    };
    return `\u9700\u5916\u90e8\u6838\u9a8c\uff1a${labels[verificationMatch[1]] || verificationMatch[1]}`;
  }
  if (reason === "no recognized engineering requirement; recommendation withheld") {
    return "\u672a\u8bc6\u522b\u5230\u53ef\u5b89\u5168\u8bc4\u4f30\u7684\u5de5\u7a0b\u9700\u6c42\uff0c\u5df2\u505c\u6b62\u63a8\u8350\u3002";
  }
  if (reason === "no major unmatched requirement warnings within the supported screening fields") {
    return "\u5728\u5f53\u524d\u53ef\u652f\u6301\u7684\u7b5b\u9009\u5b57\u6bb5\u5185\u672a\u53d1\u73b0\u4e3b\u8981\u672a\u5339\u914d\u9879\u3002";
  }
  return reason
    .replace(/^low density \((.+)\)$/, "低密度（$1）")
    .replace(/^continuous use up to (.+)$/, "连续使用温度可达 $1")
    .replace(/^electrical insulation fit with dielectric constant (.+)$/, "电绝缘匹配，介电常数 $1")
    .replace("electrical insulation fit is indicated by tags or uses", "标签或用途体现了电绝缘适配")
    .replace(/^tensile strength of (.+)$/, "拉伸强度 $1")
    .replace("strong chemical resistance profile", "具有较强耐化学特征")
    .replace("transparent or optical-use material", "适合透明或光学用途")
    .replace("good toughness or impact resistance", "具有较好韧性或抗冲击特征")
    .replace(/^flexible behavior with (.+) elongation$/, "柔性表现突出，断裂伸长率 $1")
    .replace("wear or low-friction use profile", "具有耐磨或低摩擦应用特征")
    .replace("weathering resistance is represented in the dataset", "本地数据集中体现了耐候性")
    .replace("UV or sunlight resistance is represented in the dataset", "本地数据集中体现了抗紫外或耐日照特征")
    .replace("flame-retardant profile", "具有阻燃特征")
    .replace("recyclable material family", "属于可回收材料体系")
    .replace("bio-based or specialty sustainability fit", "具有生物基或可持续适配特征")
    .replace("medical-related uses are present in the local dataset", "本地数据集中包含医疗相关用途")
    .replace("common food or packaging applications", "常见于食品或包装应用")
    .replace("closest local text match", "最接近的本地文本匹配")
    .replace("balanced fallback from local dataset", "来自本地数据集的综合推荐")
    .replace("soft or non-rigid behavior is indicated by category, tags, or applications", "类别、标签或应用体现出软质或非刚性特征")
    .replace(/^soft or non-rigid fit with (.+) elongation$/, "软质或非刚性适配，断裂伸长率 $1")
    .replace("waterproof or sealing fit is indicated by tags, uses, or description", "标签、用途或描述体现出防水或密封适配")
    .replace("waterproof fit is indicated by tags, uses, or description", "标签、用途或描述体现出防水适配")
    .replace(/^low water absorption \((.+)\) supports waterproof or sealing use$/, "低吸水率（$1）支持防水或密封用途")
    .replace(/^low water absorption \((.+)\) supports waterproof use$/, "低吸水率（$1）支持防水用途")
    .replace("sealing fit is indicated by elastomer, gasket, or seal applications", "弹性体、垫圈或密封应用体现出密封适配")
    .replace("non-solid or soft-form requirement is weakly supported by the local fields", "本地字段对非固体或软质形态需求支持较弱")
    .replace("waterproof or sealing requirement is weakly supported by the local fields", "本地字段对防水或密封需求支持较弱")
    .replace("waterproof requirement is weakly supported by the local fields", "本地字段对防水需求支持较弱")
    .replace("sealing requirement is weakly supported by the local fields", "本地字段对密封需求支持较弱")
    .replace("no recognized requirement terms; ranked by local text similarity", "未识别到明确需求词，按本地文本相似度排序")
    .replace("no major unmatched requirement warnings", "未发现明显未匹配需求警告")
    .replace("requirement is weakly supported by the local fields", "需求在本地字段中支持较弱")
    .replace("partial match against stated requirements", "与需求部分匹配");
}

// The explorer and the workbench share only the language preference.
function preferredLanguage(fallback) {
  try {
    const value = window.localStorage.getItem("matfinder.v1.en");
    if (value === "true" || value === "false") return value === "true" ? "en" : "zh";
  } catch { /* Storage may be disabled. Keep the in-page preference. */ }
  return fallback;
}

function changeLanguage(language) {
  state.language = language;
  syncAiComparisonContext();
  applyLanguage();
  renderRecommendations();
  render();
  rerenderActiveAnalysis();
  if (state.route === "copilot") renderCopilotMessages();
}

function applyLanguage() {
  document.documentElement.lang = state.language === "zh" ? "zh-CN" : "en";
  document.querySelector('meta[name="description"]').content = t("workspaceDescription");
  document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
    node.setAttribute("aria-label", t(node.dataset.i18nAria));
  });
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = t(node.dataset.i18n);
  });

  elements.requirementInput.placeholder = t("requirementPlaceholder");
  elements.searchInput.placeholder = t("searchPlaceholder");
  elements.copilotInput.placeholder = t("copilotPlaceholder");
  elements.auditSearchInput.placeholder = t("auditPlaceholder");
  if (elements.auditAuthStatus.dataset.statusKey) {
    elements.auditAuthStatus.textContent = t(elements.auditAuthStatus.dataset.statusKey);
  }
  elements.languageSelect.value = state.language;
  elements.emptyState.textContent = t("noMatches");
  elements.runAiCompareButton.textContent = t("compareWithAi");
  elements.runAiAnalysisButton.textContent = t("analyzeWithAi");

  renderCategoryOptions();

  renderLegacyPropertyOptions();
  renderPropertyFacets();
  renderDomainFacets();

  elements.sortSelect.querySelectorAll("option").forEach((option) => {
    option.textContent = t("sortOptions")[option.value];
  });

  elements.exampleButtons.forEach((button, index) => {
    button.textContent = t("examples")[index];
  });

  elements.copilotPromptButtons.forEach((button) => {
    button.textContent = state.language === "zh" ? button.dataset.copilotPromptZh : button.dataset.copilotPromptEn;
  });

  if (elements.aboutCategoryCount.nextElementSibling) {
    elements.aboutCategoryCount.nextElementSibling.textContent = t("statPolymerFamilies");
  }
  renderFamilySearchResults();
  renderFamilyLearningPages();
  renderPilotStatus();
  renderAuditSummary();
  renderAuditRecords();
  updateCopilotContext();
}

function rerenderActiveAnalysis() {
  updateAiControls();
  if (state.selectedMaterialId) {
    const item = state.activeMaterial;
    if (item && !canSendToAi(item)) {
      elements.analysisTitle.textContent = `${materialName(item)} (${item.abbr})`;
      renderAnalysisQualityBlocked(item);
      return;
    }
    const key = getLanguageCacheKey(item?.id);
    const analysis = state.analysisCache.get(key);
    if (item && analysis) {
      elements.analysisTitle.textContent = `${materialName(item)} (${item.abbr})`;
      renderAnalysis(item, analysis, t("cachedAnalysis"));
    } else if (item) {
      elements.analysisTitle.textContent = `${materialName(item)} (${item.abbr})`;
      if (pendingAnalyses.has(key)) renderAnalysisLoading(item);
      else {
        elements.analysisStatus.textContent = t("ready");
        elements.analysisContent.replaceChildren();
      }
    } else {
      elements.analysisTitle.textContent = t("selectMaterial");
      elements.analysisStatus.textContent = state.activeMaterialError ? t("unavailable") : t("generating");
      elements.analysisContent.innerHTML = `<p class="recommendation-empty">${escapeHtml(state.activeMaterialError || t("generating"))}</p>`;
    }
  } else {
    elements.analysisTitle.textContent = t("selectMaterial");
    elements.analysisStatus.textContent = t("gptExplanation");
    elements.analysisContent.innerHTML = `<p class="recommendation-empty">${t("analysisEmpty")}</p>`;
  }
}

function getLanguageCacheKey(id) {
  return `${state.language}:${id}`;
}

function renderCategoryOptions() {
  if (!elements.categoryFilter) return;
  const selectedValue = state.category;
  const fragment = document.createDocumentFragment();
  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = t("allCategories");
  allOption.selected = selectedValue === "all";
  fragment.append(allOption);

  const remaining = new Set(categories);
  if (selectedValue !== "all") remaining.add(selectedValue);
  const appendGroup = (label, orderedCategories) => {
    const groupCategories = orderedCategories.filter((category) => remaining.has(category));
    if (!groupCategories.length) return;
    const group = document.createElement("optgroup");
    group.label = label;
    groupCategories.forEach((category) => {
      remaining.delete(category);
      group.append(createCategoryOption(category, selectedValue));
    });
    fragment.append(group);
  };

  appendGroup(t("polymerCategoryGroup"), polymerCategoryOrder);
  appendGroup(t("otherCategoryGroup"), comparisonCategoryOrder);

  if (remaining.size) {
    const group = document.createElement("optgroup");
    group.label = t("otherCategoryGroup");
    [...remaining].sort((a, b) => a.localeCompare(b)).forEach((category) => {
      group.append(createCategoryOption(category, selectedValue));
    });
    fragment.append(group);
  }

  elements.categoryFilter.replaceChildren(fragment);
}

function createCategoryOption(category, selectedValue) {
  const option = document.createElement("option");
  option.value = category;
  option.textContent = localizeTerm(category);
  option.selected = selectedValue === category;
  return option;
}

function renderLegacyPropertyOptions() {
  if (!elements.propertyFilter) return;
  const options = [
    { id: "all", label: t("propertyOptions").all },
    ...performanceFilterOptions.map((option) => ({ id: option.id, label: option.labels[state.language] || option.labels.en })),
    ...performanceFilterOptions.flatMap((option) => (option.legacyIds || []).map((id) => ({ id, label: option.labels[state.language] || option.labels.en })))
  ];
  const seen = new Set();
  elements.propertyFilter.replaceChildren(
    ...options
      .filter((option) => {
        if (seen.has(option.id)) return false;
        seen.add(option.id);
        return true;
      })
      .map((option) => {
        const node = document.createElement("option");
        node.value = option.id;
        node.textContent = option.label;
        node.selected = state.property === option.id;
        return node;
      })
  );
}

function renderPropertyFacets() {
  if (!elements.propertyFacetFilter) return;
  const counts = getPerformanceFilterCounts();
  const selectedGroupId = getPerformanceOption(state.property)?.groupId;
  const fragment = document.createDocumentFragment();
  const allButton = createPropertyFacetButton({
    id: "all",
    label: t("propertyOptions").all,
    count: counts.get("all") || 0,
    selected: state.property === "all",
    className: "property-facet-all"
  });
  fragment.append(allButton);

  performanceFilterGroups.forEach((group) => {
    const details = document.createElement("details");
    details.className = "property-group";
    details.open = selectedGroupId === group.id || window.matchMedia("(min-width: 901px)").matches;

    const summary = document.createElement("summary");
    const groupCount = countGroupMatches(group, counts);
    summary.innerHTML = `<span>${escapeHtml(group.labels[state.language] || group.labels.en)}</span><strong>${groupCount}</strong>`;
    details.append(summary);

    const options = document.createElement("div");
    options.className = "property-options";
    group.options.forEach((option) => {
      options.append(
        createPropertyFacetButton({
          id: option.id,
          label: option.labels[state.language] || option.labels.en,
          count: counts.get(option.id) || 0,
          selected: option.id === state.property || option.legacyIds?.includes(state.property)
        })
      );
    });
    details.append(options);
    fragment.append(details);
  });

  elements.propertyFacetFilter.replaceChildren(fragment);
}

function createPropertyFacetButton({ id, label, count, selected, className = "" }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `property-facet ${className}`.trim();
  button.dataset.property = id;
  button.setAttribute("aria-pressed", String(selected));
  button.innerHTML = `<span>${escapeHtml(label)}</span><strong>${count}</strong>`;
  return button;
}

function getPerformanceFilterCounts() {
  const facet = catalogFacets.performance;
  return new Map([
    ["all", facet.all],
    ...facet.options.map(({ id, count }) => [id, count]),
    ...facet.groups.map(({ id, count }) => [`group:${id}`, count])
  ]);
}

function countGroupMatches(group, counts) {
  return counts.get(`group:${group.id}`) || 0;
}

function renderDomainFacets() {
  if (!elements.domainFacetFilter) return;
  const counts = getApplicationDomainCounts();
  const fragment = document.createDocumentFragment();
  fragment.append(
    createFacetButton({
      id: "all",
      label: t("allDomains"),
      count: counts.get("all") || 0,
      selected: state.domain === "all",
      className: "property-facet-all",
      dataName: "domain"
    })
  );

  applicationDomainFilters.forEach((domain) => {
    fragment.append(
      createFacetButton({
        id: domain.id,
        label: domain.labels[state.language] || domain.labels.en,
        count: counts.get(domain.id) || 0,
        selected: state.domain === domain.id,
        dataName: "domain"
      })
    );
  });

  elements.domainFacetFilter.replaceChildren(fragment);
}

function createFacetButton({ id, label, count, selected, className = "", dataName }) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `property-facet ${className}`.trim();
  button.dataset[dataName] = id;
  button.setAttribute("aria-pressed", String(selected));
  button.innerHTML = `<span>${escapeHtml(label)}</span><strong>${count}</strong>`;
  return button;
}

function getApplicationDomainCounts() {
  const facet = catalogFacets.domains;
  return new Map([
    ["all", facet.all],
    ...facet.options.map(({ id, count }) => [id, count])
  ]);
}

const gradeSelectionKey = "matfinder.v1.workbench.grades";
let pendingGradeSelection;

function safeGradeId(id) {
  return typeof id === "string" && /^[A-Za-z0-9_][A-Za-z0-9._:-]{0,127}$/.test(id) && !/^(comm|gen)-/i.test(id);
}

function restorableGrade(item) {
  return item.record_type === "commercial_grade" && item.catalog_visibility === "public" &&
    item.record_origin === "imported" && item.scope_status === "in_scope" &&
    safeGradeId(item.id) && !rejectedForCurrentRequest(item) &&
    sameCatalogGeneration(item.generation, catalogPageGeneration);
}

// No evidence, search terms, requirement, credentials or generic explorer examples.
// Keep a single live shortlist in this tab, including when older routes are revisited.
function gradeSelection() {
  const ids = getSelectedMaterials().filter(restorableGrade).map(item => item.id);
  if (!ids.length) return null;
  const { formatVersion, datasetDigest, policyDigest } = catalogPageGeneration;
  return { ids, generation: { formatVersion, datasetDigest, policyDigest } };
}

function rememberGradeSelection() {
  const grades = gradeSelection();
  try {
    if (grades) window.sessionStorage.setItem(gradeSelectionKey, JSON.stringify(grades));
    else window.sessionStorage.removeItem(gradeSelectionKey);
  } catch { /* Private browsing can disable the session store. */ }
  window.history.replaceState({ route: state.route, grades, familySearch: previousFamilySearch() }, "");
}

function previousFamilySearch() {
  const entry = window.history.state;
  const value = entry?.familySearch;
  if (state.route === "materials" && entry?.route === "materials" &&
      typeof value === "string" && value.length <= 120 && !/[\r\n]/.test(value)) return value;
}

function restoreFamilySearch(value) {
  if (value === undefined) return false;
  elements.searchInput.value = value;
  const query = value.trim().toLowerCase();
  if (query === state.query) return false;
  state.query = query;
  return true;
}

function forgetFamilySearch() {
  // Once edited, the old family lookup must not reappear on refresh. Keep
  // new, arbitrary catalog input out of history until a family is opened.
  if (previousFamilySearch() !== undefined) {
    window.history.replaceState({ route: state.route, grades: window.history.state.grades }, "");
  }
}

function restoreGradeSelection() {
  const saved = pendingGradeSelection;
  pendingGradeSelection = null;
  if (!saved || compareSelectionIntents.size) return;
  if (!sameCatalogGeneration(saved.generation, catalogPageGeneration) ||
      !Array.isArray(saved.ids) || saved.ids.length > 3 || !saved.ids.every(safeGradeId)) {
    rememberGradeSelection();
    return;
  }
  // Always refetch public details. Stored IDs are hints, never authorization.
  for (const id of new Set(saved.ids)) toggleCompare(id, null, true);
}

async function init() {
  catalogInitializing = true;
  state.language = preferredLanguage(state.language);
  try { pendingGradeSelection = JSON.parse(window.sessionStorage.getItem(gradeSelectionKey)); }
  catch { pendingGradeSelection = window.history.state?.grades; }
  bindEvents();
  setRoute(routeFromPath(window.location.pathname), {
    replace: true, family: new URLSearchParams(window.location.search).get("family")
  });
  applyLanguage();
  renderRecommendations();
  render();
  await loadMaterials();
}

function routeFromPath(pathname) {
  const cleanPath = String(pathname || "/").replace(/\/+$/, "") || "/";
  const routes = {
    "/index.html": "home",
    "/materials": "materials",
    "/families": "families",
    "/pilot": "pilot",
    "/audit": "audit",
    "/compare": "compare",
    "/copilot": "copilot",
    "/about": "about"
  };
  return routes[cleanPath] || "home";
}

function pathFromRoute(route) {
  return {
    home: "/index.html",
    materials: "/materials",
    families: "/families",
    pilot: "/pilot",
    audit: "/audit",
    compare: "/compare",
    copilot: "/copilot",
    about: "/about"
  }[route] || "/";
}

function setRoute(route, options = {}) {
  if (state.route === "materials" && route === "families" && options.family) {
    // A family lookup belongs to the catalog history entry only, not its URL.
    const familySearch = elements.searchInput.value.slice(0, 120);
    window.history.replaceState({ route: state.route, grades: gradeSelection(), familySearch }, "");
  }
  state.route = routeFromPath(pathFromRoute(route));
  const family = state.route === "families" && /^PF-[A-Za-z0-9-]{1,48}$/.test(options.family)
    ? options.family : null;
  const path = pathFromRoute(state.route) + (family ? `?family=${family}` : "");
  if (options.replace) {
    // Restore before replacing the entry and before the first catalog fetch.
    const familySearch = previousFamilySearch();
    restoreFamilySearch(familySearch);
    window.history.replaceState({ route: state.route, grades: gradeSelection(), familySearch }, "", path);
  } else if (window.location.pathname + (window.location.search || "") !== path) {
    window.history.pushState({ route: state.route, grades: gradeSelection() }, "", path);
  }
  renderRoute();
  loadRouteExtras();
  if (state.route === "families") renderFamilyLearningPages();
  if (state.route === "compare") {
    renderCompare();
    renderAiComparePanel();
  }
  if (state.route === "copilot") {
    renderCopilotRoute();
  }
  if (state.route === "audit") {
    showAuditAccess();
  }
  if (!options.replace && state.route === "materials") {
    render();
  }
}

function renderRoute() {
  renderLoadNotices();
  document.body.dataset.route = state.route;
  document.body.classList.toggle("route-materials", state.route === "materials");

  const routeTitles = {
    home: t("workspaceTitle"),
    materials: `${t("navMaterials")} - MatFinder AI`,
    families: `${t("navFamilies")} - MatFinder AI`,
    pilot: `${t("navPilot")} - MatFinder AI`,
    audit: `${t("navAudit")} - MatFinder AI`,
    compare: `${t("navCompare")} - MatFinder AI`,
    copilot: `${t("navCopilot")} - MatFinder AI`,
    about: `${t("navAbout")} - MatFinder AI`
  };
  document.title = routeTitles[state.route] || "MatFinder AI";

  elements.routePanels.forEach((panel) => {
    const pages = String(panel.dataset.routePages || "").split(/\s+/);
    const routeVisible = pages.includes(state.route);
    panel.hidden = !routeVisible;
  });

  elements.routeLinks.forEach((link) => {
    const isActive = link.dataset.routeLink === state.route;
    link.classList.toggle("is-active", isActive);
    if (isActive) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

function retryAfterMs(response) {
  const value = response.headers?.get?.("Retry-After")?.trim();
  if (value && /^\d+$/.test(value)) return Number(value) * 1000;
  const date = value ? Date.parse(value) : NaN;
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return response.status === 429 ? 1000 : 0;
}

async function requestApiResponse(path, options = {}) {
  // The signal also covers a stalled body after the response headers arrive.
  const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout?.(12000);
  const response = await fetch(apiUrl(path), signal ? { ...options, signal } : options);
  if (response.status === 304 && options.headers?.["If-None-Match"]) return response;
  if (!response.ok || (response.status !== undefined && response.status !== 200)) {
    const error = new Error("Request failed");
    error.status = response.status;
    error.retryAfterMs = retryAfterMs(response);
    throw error;
  }
  return response;
}

async function requestApiJson(path) {
  return (await requestApiResponse(path)).json();
}

function coolingDown(key) {
  return retryDeadlines[key] > Date.now();
}

function rememberCooldown(key, error) {
  if (!(error?.retryAfterMs > 0)) return;
  const until = Date.now() + error.retryAfterMs;
  retryDeadlines[key] = until;
  function wake() {
    if (retryDeadlines[key] !== until) return;
    const remaining = until - Date.now();
    if (remaining > 0) {
      window.setTimeout(wake, Math.min(remaining, 2147483647));
      return;
    }
    delete retryDeadlines[key];
    if (key === "candidates") renderRecommendations();
    else renderLoadNotices();
  }
  wake();
}

function retryLabel(key) {
  if (coolingDown(key)) return state.language === "zh" ? "请稍候再试" : "Please wait";
  return state.language === "zh" ? "重试" : "Retry";
}

function renderLoadNotices() {
  const area = elements.loadNotices;
  const zh = state.language === "zh";
  const labels = {
    catalog: zh ? "牌号目录" : "Grade catalog",
    stats: zh ? "目录统计" : "Catalog statistics",
    families: zh ? "材料家族" : "Material families",
    pilot: zh ? "试点计划" : "Pilot plan"
  };
  const keys = [];
  if (catalogLoadError) keys.push("catalog");
  if (!catalogLoadError && optionalLoads.stats.status === "error") keys.push("stats");
  if (["families", "materials"].includes(state.route) && optionalLoads.families.status === "error") keys.push("families");
  if (state.route === "pilot" && optionalLoads.pilot.status === "error") keys.push("pilot");
  const reset = evidenceResetNotice && !catalogLoadError;
  area.hidden = !keys.length && !reset;
  const message = zh
    ? "证据已变化或无法核对版本。已清除旧记录，请重新评估需求并选择牌号。"
    : "Evidence changed or its version could not be confirmed. Previous records cleared. Re-evaluate and select grades again.";
  area.innerHTML = (reset ? "<div role=\"alert\">" + message + "</div>" : "") + keys.map(key => `
    <div><span>${labels[key]}${zh ? "暂时无法加载。" : " could not be loaded."}</span>
      <button type="button" data-retry-load="${key}" ${coolingDown(key) ? "disabled" : ""}>${retryLabel(key)}</button>
    </div>`).join("");
  area.querySelectorAll("[data-retry-load]").forEach(button => {
    button.addEventListener("click", () => {
      const key = button.dataset.retryLoad;
      if (coolingDown(key)) return;
      button.disabled = true;
      if (key === "catalog") loadPublicMaterialPage(state.materialsPage);
      else loadOptionalData(key);
    });
  });
}

function loadRouteExtras() {
  const key = state.route === "pilot" ? "pilot"
    : ["families", "materials"].includes(state.route) ? "families" : null;
  if (key && optionalLoads[key].status === "idle") loadOptionalData(key);
}

async function loadOptionalData(key) {
  const resource = optionalLoads[key];
  if (resource.status === "loading" || coolingDown(key)) return;
  resource.status = "loading";
  if (key === "families") elements.familySearchResults.setAttribute("aria-busy", "true");
  renderLoadNotices();
  try {
    const data = await requestApiJson(resource.path);
    if (key === "stats") {
      if (!data) throw new Error("Invalid catalog statistics");
      pendingCatalogStats = data;
      if (!catalogInitializing && !catalogLoadError) reconcileCatalogStats();
      renderCatalogStats();
    } else if (key === "families") {
      if (!Array.isArray(data)) throw new Error("Invalid families");
      polymerFamilies = data;
      resource.status = "ready";
      renderFamilySearchResults();
      renderFamilyLearningPages();
    } else {
      if (!Array.isArray(data?.slots) || !data.counts) throw new Error("Invalid pilot status");
      pilotStatus = data;
      renderPilotStatus();
    }
    if (resource.status === "loading") resource.status = "ready";
  } catch (error) {
    resource.status = "error";
    rememberCooldown(key, error);
    if (key === "stats") {
      catalogLayerStats = pendingCatalogStats = null;
      renderCatalogStats();
    } else if (key === "families") {
      polymerFamilies = [];
      elements.familySearchResults.removeAttribute("aria-busy");
      elements.familySearchResults.replaceChildren();
      elements.familyLearningGrid.replaceChildren();
    } else if (key === "pilot") {
      pilotStatus = { counts: {}, slots: [] };
      renderPilotStatus();
    }
  }
  renderLoadNotices();
}

async function loadMaterials() {
  catalogInitializing = true;
  pendingCatalogStats = null;
  catalogLayerStats = null;
  loadOptionalData("stats");
  await loadPublicMaterialPage(1);
  if (catalogLoadError) throw new Error("Failed to load the material catalog.");
}

function catalogQueryParams(page) {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.category !== "all") params.set("category", state.category);
  if (state.property !== "all") params.set("performance", state.property);
  if (state.domain !== "all") params.set("domain", state.domain);
  if (state.minTemp !== DEFAULT_MIN_TEMP) params.set("minTempC", String(state.minTemp));
  if (state.minStrength !== DEFAULT_MIN_STRENGTH) params.set("minTensileMpa", String(state.minStrength));
  if (state.recyclableOnly) params.set("recyclable", "true");
  params.set("sort", state.sort);
  params.set("limit", String(state.materialsPageSize));
  params.set("offset", String((page - 1) * state.materialsPageSize));
  return params;
}

async function loadPublicMaterialPage(page = 1) {
  if (coolingDown("catalog")) return;
  const safePage = Math.max(1, Number(page) || 1);
  const requestId = ++catalogRequestId;
  try {
    const payload = await requestApiJson(`/api/materials?${catalogQueryParams(safePage)}`);
    if (requestId !== catalogRequestId) return;
    if (!Array.isArray(payload.items) || !Number.isSafeInteger(payload.total) || payload.total < 0 ||
        (payload.generation != null && !sameCatalogGeneration(payload.generation, payload.generation)) ||
        !["categories", "performance", "domains"].every(key => Array.isArray(payload.facets?.[key]?.options))) {
      throw new Error("Invalid catalog response");
    }
    const totalPages = Math.max(1, Math.ceil(payload.total / state.materialsPageSize));
    if (safePage > totalPages && payload.total > 0) {
      await loadPublicMaterialPage(totalPages);
      return;
    }
    const restoring = catalogInitializing || catalogLoadError;
    catalogInitializing = false;
    const legacy = catalogPageGeneration === undefined && payload.generation === undefined;
    if ((!restoring || catalogPageGeneration !== undefined) && !legacy &&
        !sameCatalogGeneration(catalogPageGeneration, payload.generation)) {
      evidenceResetNotice = Boolean(state.selected.size || state.activeMaterial || state.recommendationResult);
      invalidateCatalogEntities();
      invalidateRecommendations();
    }
    catalogPageGeneration = payload.generation;
    reconcileCatalogStats();
    materials = payload.items;
    materialCatalogTotal = payload.total;
    catalogFacets = payload.facets;
    categories = catalogFacets.categories.options.map(({ value }) => value);
    state.materialsPage = Math.min(safePage, totalPages);
    catalogLoadError = false;
    if (restoring) restoreGradeSelection();
    if (restoring) renderRecommendations();
    catalogQueryResetPending = false;
    renderCategoryOptions();
    render();
  } catch (error) {
    if (requestId !== catalogRequestId) return;
    catalogInitializing = false;
    rememberCooldown("catalog", error);
    if (catalogPageGeneration !== undefined) invalidateCatalogEntities();
    catalogPageGeneration = undefined;
    pendingCatalogStats ??= catalogLayerStats;
    catalogLayerStats = null;
    materials = [];
    materialCatalogTotal = 0;
    catalogFacets = emptyCatalogFacets();
    categories = [];
    catalogLoadError = true;
    invalidateRecommendations();
    catalogQueryResetPending = false;
    renderCategoryOptions();
    render();
  }
}

let auditRequest = 0;
let auditRecordsStatus = "";

function auditStatus(key) {
  elements.auditAuthStatus.dataset.statusKey = key;
  elements.auditAuthStatus.textContent = key ? t(key) : "";
}

async function loadAuditRecords() {
  if (!elements.auditRecordsGrid || !adminToken) return;
  const query = elements.auditSearchInput?.value.trim() || "";
  const request = ++auditRequest;
  auditRecordsStatus = "generating";
  renderAuditRecords();
  try {
    const response = await fetch(
      apiUrl(`/api/materials?view=compact&audit=1&limit=48&q=${encodeURIComponent(query)}`),
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    if (request !== auditRequest) return;
    if (response.status === 401) return clearAuditAccess("auditRejected");
    if (!response.ok) throw new Error();
    const payload = await response.json();
    if (request !== auditRequest) return;
    if (!Array.isArray(payload.items)) throw new Error();
    auditMaterials = payload.items;
    auditMaterialTotal = Number(payload.total) || 0;
    auditRecordsStatus = "";
  } catch {
    if (request !== auditRequest) return;
    auditRecordsStatus = "auditDataUnavailable";
  }
  renderAuditRecords();
}

function clearAuditAccess(message = "") {
  auditRequest += 1;
  auditRecordsStatus = "";
  if (adminToken) invalidateRecommendations();
  adminToken = null;
  auditSummary = {};
  auditMaterials = [];
  auditMaterialTotal = 0;
  elements.auditAuthForm.hidden = false;
  elements.auditContent.forEach((item) => { item.hidden = true; });
  auditStatus(message);
  renderAuditRecords();
  renderAuditSummary();
}

function showAuditAccess() {
  if (!adminToken) {
    clearAuditAccess();
    return;
  }
  elements.auditAuthForm.hidden = true;
  elements.auditContent.forEach((item) => { item.hidden = false; });
  loadAuditRecords();
}

async function authenticateAudit(token) {
  if (new URL(apiUrl("/api/admin/audit-summary"), window.location.href).origin !== window.location.origin) {
    auditStatus("auditOrigin");
    return;
  }
  const request = ++auditRequest;
  auditStatus("auditChecking");
  try {
    const response = await fetch(apiUrl("/api/admin/audit-summary"), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (request !== auditRequest) return;
    if (!response.ok) {
      auditStatus(response.status === 429 ? "auditLimit" : response.status === 401 ? "auditRejected" : "auditUnavailable");
      return;
    }
    const summary = await response.json();
    if (request !== auditRequest) return;
    if (!summary || typeof summary !== "object" || Array.isArray(summary)) throw new Error();
    auditSummary = summary;
  } catch {
    if (request === auditRequest) auditStatus("auditUnavailable");
    return;
  }
  auditStatus("");
  if (adminToken !== token) invalidateRecommendations();
  adminToken = token;
  renderAuditSummary();
  showAuditAccess();
}

const statusText = {
  legacy: ["Legacy record", "历史记录"], commercial_grade: ["Commercial grade", "商业牌号"],
  reference: ["Reference", "参考记录"], generated: ["Generated", "合成数据"],
  imported: ["Imported", "已导入"], in_scope: ["In scope", "范围内"],
  out_of_scope: ["Out of scope", "范围外"], planned: ["Planned", "计划中"],
  entered: ["Entered", "已录入"], validation_failed: ["Validation failed", "验证失败"],
  awaiting_review: ["Awaiting review", "等待复核"], low: ["Low", "低"],
  medium: ["Medium", "中"], high: ["High", "高"], quarantined: ["Quarantined", "已隔离"],
  manufacturer: ["Manufacturer", "制造商"], official_datasheet: ["Official datasheet", "官方数据表"],
  academic: ["Academic publication", "学术文献"], distributor: ["Distributor", "经销商"],
  secondary_reference: ["Secondary reference", "二手资料"], verified: ["Verified", "已验证"],
  partially_verified: ["Partially verified", "部分验证"], unverified: ["Unverified", "未验证"],
  typical: ["Typical", "典型值"], minimum: ["Minimum", "最小值"], maximum: ["Maximum", "最大值"],
  estimated: ["Estimated", "估算值"], unknown: ["Unknown", "未知"], none: ["None", "无"],
  unresolved: ["Unresolved", "未解决"], resolved: ["Resolved", "已解决"],
  compliant: ["Compliant", "合规"], non_compliant: ["Non-compliant", "不合规"],
  not_compliant: ["Not compliant", "不合规"], "non-compliant": ["Non-compliant", "不合规"],
  "not compliant": ["Not compliant", "不合规"], expired: ["Expired", "已过期"],
  failed: ["Failed", "未通过"], pending: ["Pending", "待核"], certified: ["Certified", "已认证"]
};

function displayStatus(value) {
  const key = String(value || "unknown").toLowerCase();
  if (Object.hasOwn(statusText, key)) return keyedText(...statusText[key]);
  // Preserve free-form source statements, but do not display raw enum identifiers.
  return /^[a-z]+(_[a-z]+)+$/.test(key) ? keyedText("Unknown", "未知") : String(value);
}

function renderAuditRecords() {
  if (!elements.auditRecordsGrid) return;
  if (auditRecordsStatus) {
    elements.auditResultTitle.textContent = t(auditRecordsStatus);
    elements.auditRecordsGrid.replaceChildren();
    return;
  }
  elements.auditResultTitle.textContent = state.language === "zh"
    ? `${auditMaterialTotal} 条隔离记录`
    : `${auditMaterialTotal} isolated records`;
  elements.auditRecordsGrid.innerHTML = auditMaterials.map((item) => {
    const synthetic = item.record_origin === "generated" || /^(comm|gen)-/i.test(item.id);
    const title = synthetic
      ? (state.language === "zh" ? "合成测试样本，非商业牌号" : "Synthetic test fixture, no commercial grade")
      : materialName(item);
    return `
    <article class="family-card audit-record-card">
      <span class="entity-badge">${escapeHtml(displayStatus(item.record_type || "legacy"))}</span>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml([
        item.material_family || item.family,
        ...[item.record_origin, item.scope_status, item.data_quality?.level].filter(Boolean).map(displayStatus)
      ].filter(Boolean).join(" · "))}</p>
      <small>${state.language === "zh"
        ? "仅限审计；已禁止推荐、比较与 AI 分析。"
        : "Audit only; recommendation, comparison, and AI analysis are blocked."}</small>
    </article>
    `;
  }).join("");
}

function validateMaterialDetail(item, id) {
  const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
  const optionalStrings = (value, keys) => keys.every((key) => value[key] == null || typeof value[key] === "string");
  const stringList = (value) => Array.isArray(value) && value.every((entry) => typeof entry === "string");
  const optionalList = (value, member) => value == null || (Array.isArray(value) && value.every(member));
  const source = (value) => record(value) && optionalStrings(value,
    ["sourceTitle", "sourceUrl", "sourceType", "verificationStatus", "confidenceLevel"]);
  const evidence = item?.evidence;
  const identity = evidence?.identity;
  const properties = evidence?.properties;
  // Missing/empty optional evidence is supported by the detail renderer. Supplied
  // list members must be usable records before any consumer dereferences them.
  if (!record(item) || item.id !== id || typeof item.name !== "string" ||
      !stringList(item.tags) || !stringList(item.uses) ||
      !record(item.data_quality) ||
      !["high", "medium", "low", "quarantined"].includes(item.data_quality.level) ||
      typeof item.data_quality.recommendation_eligible !== "boolean" ||
      !optionalStrings(item, ["notes"]) ||
      !["processing_methods", "advantages", "disadvantages", "applications_en", "applications_zh"]
        .every((key) => item[key] == null || stringList(item[key])) ||
      !optionalList(item.data_quality.issues, (issue) => record(issue) && optionalStrings(issue, ["code", "en", "zh"])) ||
      (evidence != null && !record(evidence)) || (identity != null && !record(identity)) ||
      !optionalList(identity?.sources, source) ||
      (properties != null && (!record(properties) || !propertyEvidenceDefinitions.every(([key]) =>
        optionalList(properties[key], (claim) => record(claim) && (claim.source == null || source(claim.source)))))) ||
      !optionalList(evidence?.certifications, (certification) => record(certification) &&
        optionalStrings(certification, ["certificationName", "certificationStatus", "scope", "verificationStatus", "confidenceLevel"]) &&
        (certification.source == null ? source(certification) : source(certification.source)))) {
    throw new Error("Invalid material detail response.");
  }
}

function invalidateCatalogEntities() {
  // A grade ID can be reused with different evidence in a later generation.
  materialDetailCache.clear();
  materialDetailRequests.clear();
  selectedMaterialEntities.clear();
  compareSelectionIntents.clear();
  state.selected.clear();
  state.compareErrors.clear();
  rememberGradeSelection();
  state.activeMaterial = null;
  state.analysisCache.clear();
  state.aiCompareCache.clear();
  syncAiComparisonContext(true);
  const replacement = document.querySelector("#compareReplacement");
  if (replacement.open) replacement.close();
  closeDetail();
}

// Match the public candidate projection, not the entire detail document.
// Include the displayed provenance, ignoring extra detail-only metadata and row order.
function decisionEvidence(item) {
  const quality = item.data_quality;
  const claims = list => (list || []).map(claim => {
    const source = claim.source || {};
    return JSON.stringify([
      claim.evidenceId, claim.evidenceVersion, claim.verificationStatus, claim.confidenceLevel,
      claim.propertyKey, claim.value, claim.unit, claim.valueType, claim.testStandard,
      claim.originalValue, claim.originalUnit, claim.originalTestStandard,
      claim.testCondition, claim.conflictStatus, claim.certificationName, claim.certificationStatus, claim.scope,
      source.sourceType, source.sourceTitle, source.sourceUrl, source.sourceDate, source.sourceVersion, source.sourcePage
    ]);
  }).sort();
  const properties = item.evidence?.properties || {};
  const keys = [...propertyEvidenceDefinitions.map(([key]) => key),
    "electrical_insulation", "electrical_conductivity", "waterproof_sealing"];
  return JSON.stringify([
    item.id, item.name, item.abbr, item.record_type, item.externalAiAllowed,
    item.family || item.evidence?.identity?.materialFamily,
    item.material_family || item.evidence?.identity?.materialFamily,
    item.commercialGrade || item.grade_name || item.evidence?.identity?.commercialGrade,
    quality.level, quality.recommendation_eligible, quality.reference_only,
    keys.map(key => claims(properties[key])), claims(item.evidence?.certifications)
  ]);
}

function conflictsWithDisplayedEvidence(item) {
  const groups = state.recommendationResult?.allGroups || {};
  const previous = [state.activeMaterial, ...getSelectedMaterials()];
  for (const group of Object.values(groups)) {
    const match = group.find(candidate => candidate.material.id === item.id);
    if (match) previous.push(match.material);
  }
  const actual = decisionEvidence(item);
  return previous.some(prior => prior?.id === item.id && decisionEvidence(prior) !== actual);
}

function unsealedEvidence() {
  return catalogPageGeneration === null || state.recommendationResult?.unsealed;
}

function compatibleWithCatalog(generation) {
  if (generation === undefined) return true;
  if (generation !== null && !sameCatalogGeneration(generation, generation)) return false;
  if (catalogPageGeneration === undefined) return true;
  return generation === null ? catalogPageGeneration === null : sameCatalogGeneration(generation, catalogPageGeneration);
}

async function resolveMaterialById(id) {
  if (typeof id !== "string" || !id) throw new Error("Invalid material ID.");
  if (!unsealedEvidence() && materialDetailCache.has(id)) return materialDetailCache.get(id);
  if (materialDetailRequests.has(id)) return materialDetailRequests.get(id);
  const request = (async () => {
    const response = await fetch(apiUrl(`/api/materials/${encodeURIComponent(id)}`));
    const item = await response.json();
    if (!response.ok) throw new Error(item?.error || "Failed to load material detail.");
    validateMaterialDetail(item, id);
    if (materialDetailRequests.get(id) !== request) throw new Error("Obsolete material request.");
    const unsealed = unsealedEvidence() || item.generation === null;
    if (!compatibleWithCatalog(item.generation) || (unsealed && conflictsWithDisplayedEvidence(item))) {
      evidenceResetNotice = true;
      invalidateCatalogEntities();
      invalidateRecommendations();
      render();
      throw new Error(keyedText("The dataset has changed. Refresh the catalog.", "数据版本已变化，请刷新目录。"));
    }
    if (!unsealed) setBoundedCache(materialDetailCache, id, item, MATERIAL_DETAIL_CACHE_LIMIT);
    return item;
  })();
  materialDetailRequests.set(id, request);
  try {
    return await request;
  } finally {
    if (materialDetailRequests.get(id) === request) materialDetailRequests.delete(id);
  }
}

function invalidateDetailInteraction() {
  detailRequestId += 1;
  elements.analysisSlot.append(elements.analysisPanel);
  if (!state.activeMaterial) {
    state.selectedMaterialId = null;
    state.activeMaterialError = null;
    rerenderActiveAnalysis();
    updateCopilotContext();
  }
}

function closeDetail() {
  invalidateDetailInteraction();
  elements.detailDialog.close();
}

function setBoundedCache(cache, key, value, limit) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > limit) {
    cache.delete(cache.keys().next().value);
  }
}

function apiUrl(path) {
  return `${apiBaseUrl}${path}`;
}

function focusRequirementInput() {
  elements.requirementInput.scrollIntoView({ behavior: "smooth", block: "center" });
  window.setTimeout(() => elements.requirementInput.focus({ preventScroll: true }), 260);
}

function bindEvents() {
  elements.routeLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      setRoute(link.dataset.routeLink);
    });
  });

  elements.startSelectionButton.addEventListener("click", focusRequirementInput);

  window.addEventListener("popstate", () => {
    state.route = routeFromPath(window.location.pathname);
    if (restoreFamilySearch(previousFamilySearch())) {
      window.clearTimeout(materialSearchTimer);
      resetMaterialsPage(true);
      loadPublicMaterialPage(1);
    }
    if (!catalogInitializing && !catalogLoadError) rememberGradeSelection();
    renderRoute();
    loadRouteExtras();
    if (state.route === "families") renderFamilyLearningPages();
    if (state.route === "compare") {
      renderCompare();
      renderAiComparePanel();
    }
    if (state.route === "copilot") {
      renderCopilotRoute();
    }
    if (state.route === "audit") {
      showAuditAccess();
    }
    if (state.route === "materials") {
      render();
    }
  });

  elements.filterToggleButton.addEventListener("click", () => {
    const isOpen = elements.filterToggleButton.getAttribute("aria-expanded") === "true";
    elements.filterToggleButton.setAttribute("aria-expanded", String(!isOpen));
    elements.filterToggleButton.closest(".filters").classList.toggle("is-open", !isOpen);
  });

  elements.languageSelect.addEventListener("change", (event) => {
    const language = event.target.value === "en" ? "en" : "zh";
    try { window.localStorage.setItem("matfinder.v1.en", JSON.stringify(language === "en")); }
    catch { /* The language switch still works in memory. */ }
    changeLanguage(language);
  });
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    const language = preferredLanguage(state.language);
    if (state.language !== language) changeLanguage(language);
  });

  elements.recommendButton.addEventListener("click", runRecommendation);
  elements.requirementInput.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      runRecommendation();
    }
  });

  elements.clearRecommendationButton.addEventListener("click", () => {
    elements.requirementInput.value = "";
    invalidateRecommendations();
    render();
  });

  elements.exampleButtons.forEach((button, index) => {
    button.addEventListener("click", () => {
      const useCase = getOnboardingUseCases()[index];
      elements.requirementInput.value = useCase.query;
      runRecommendation();
    });
  });

  elements.copilotPromptButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const prompt = state.language === "zh" ? button.dataset.copilotPromptZh : button.dataset.copilotPromptEn;
      askCopilot(prompt);
    });
  });

  elements.copilotForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const prompt = elements.copilotInput.value.trim();
    if (!prompt) return;
    askCopilot(prompt);
    elements.copilotInput.value = "";
  });

  elements.searchInput.addEventListener("input", (event) => {
    forgetFamilySearch();
    state.query = event.target.value.trim().toLowerCase();
    resetMaterialsPage(true);
    renderFamilySearchResults();
    window.clearTimeout(materialSearchTimer);
    materialSearchTimer = window.setTimeout(() => {
      loadPublicMaterialPage(1);
    }, 180);
  });

  elements.auditSearchInput.addEventListener("input", () => {
    window.clearTimeout(auditSearchTimer);
    auditSearchTimer = window.setTimeout(loadAuditRecords, 180);
  });

  elements.auditAuthForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const token = elements.auditAdminToken.value;
    elements.auditAdminToken.value = "";
    if (token) authenticateAudit(token);
  });

  elements.categoryFilter.addEventListener("change", (event) => {
    state.category = event.target.value;
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.propertyFilter.addEventListener("change", (event) => {
    state.property = event.target.value;
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.propertyFacetFilter.addEventListener("click", (event) => {
    const button = event.target.closest("[data-property]");
    if (!button) return;
    state.property = button.dataset.property;
    resetMaterialsPage(true);
    syncControls();
    loadPublicMaterialPage(1);
  });

  elements.domainFacetFilter.addEventListener("click", (event) => {
    const button = event.target.closest("[data-domain]");
    if (!button) return;
    state.domain = button.dataset.domain;
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.tempRange.addEventListener("input", (event) => {
    state.minTemp = Number(event.target.value);
    renderRangeValues();
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.strengthRange.addEventListener("input", (event) => {
    state.minStrength = Number(event.target.value);
    renderRangeValues();
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.recyclableOnly.addEventListener("change", (event) => {
    state.recyclableOnly = event.target.checked;
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.sortSelect.addEventListener("change", (event) => {
    state.sort = event.target.value;
    resetMaterialsPage(true);
    loadPublicMaterialPage(1);
  });

  elements.resetButton.addEventListener("click", () => {
    forgetFamilySearch();
    state.query = "";
    state.category = "all";
    state.property = "all";
    state.domain = "all";
    state.minTemp = DEFAULT_MIN_TEMP;
    state.minStrength = DEFAULT_MIN_STRENGTH;
    state.recyclableOnly = false;
    state.sort = "match";
    resetMaterialsPage(true);
    syncControls();
    renderFamilySearchResults();
    window.clearTimeout(materialSearchTimer);
    loadPublicMaterialPage(1);
  });

  elements.clearCompareButton.addEventListener("click", () => {
    state.selected.clear();
    selectedMaterialEntities.clear();
    compareSelectionIntents.clear();
    state.compareErrors.clear();
    rememberGradeSelection();
    syncAiComparisonContext(true);
    render();
    renderRecommendations();
  });

  elements.runAiCompareButton.addEventListener("click", runAiComparison);
  elements.runAiAnalysisButton.addEventListener("click", runAiAnalysis);

  elements.closeDialogButton.addEventListener("click", closeDetail);
  elements.detailDialog.addEventListener("click", (event) => {
    if (event.target === elements.detailDialog) {
      closeDetail();
    }
  });
  elements.detailDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDetail();
  });
  elements.detailDialog.addEventListener("close", () => {
    // A queued close event from an earlier session must not cancel a newly opened one.
    if (!elements.detailDialog.open) invalidateDetailInteraction();
  });
}

function validateRecommendationEnvelope(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      !Array.isArray(payload.items) || payload.complete !== true || payload.bounded !== false ||
      ![payload.total, payload.eligibleTotal, payload.referenceTotal].every((count) =>
        Number.isSafeInteger(count) && count >= 0) ||
      payload.total !== payload.items.length ||
      payload.eligibleTotal + payload.referenceTotal > payload.total) {
    throw new Error("Invalid complete recommendation candidate response.");
  }
  const ids = new Set();
  let eligible = 0;
  let reference = 0;
  for (const item of payload.items) {
    const quality = item?.data_quality;
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        typeof item.id !== "string" || !item.id || ids.has(item.id) ||
        typeof item.name !== "string" ||
        typeof quality?.recommendation_eligible !== "boolean" ||
        typeof quality?.reference_only !== "boolean" ||
        (quality.recommendation_eligible && quality.reference_only) ||
        !item.evidence?.properties || typeof item.evidence.properties !== "object" ||
        Array.isArray(item.evidence.properties) ||
        !Object.values(item.evidence.properties).every((claims) => Array.isArray(claims) &&
          claims.every((claim) => claim && typeof claim === "object" && !Array.isArray(claim))) ||
        !Array.isArray(item.evidence.certifications) ||
        !item.evidence.certifications.every((claim) => claim && typeof claim === "object" && !Array.isArray(claim))) {
      throw new Error("Invalid recommendation candidate.");
    }
    ids.add(item.id);
    eligible += Number(quality.recommendation_eligible);
    reference += Number(quality.reference_only);
  }
  if (eligible !== payload.eligibleTotal || reference !== payload.referenceTotal) {
    throw new Error("Invalid recommendation candidate counts.");
  }
}

const recommendationPageSize = 5;
const recommendationGroupKeys = { verified: "verifiedMatches", potential: "potentialMatches", rejected: "rejectedMaterials" };

// Keep one decision for every candidate. A disclosure changes the visible
// immutable slice used by the cards, detail view and export together.
function recommendationView(result, order = "id", extend = "") {
  const allGroups = result.allGroups || result.groups;
  const ranking = window.MatFinderAI.orderVerified(allGroups.verifiedMatches, order);
  const groups = {};
  for (const [bucket, key] of Object.entries(recommendationGroupKeys)) {
    const entries = bucket === "verified" ? ranking.sorted : allGroups[key];
    const current = result.allGroups ? result.groups[key].length : recommendationPageSize;
    const count = extend === bucket ? current + recommendationPageSize : current;
    groups[key] = Object.freeze(entries.slice(0, count));
  }
  return Object.freeze({
    ...result, allGroups, groups: Object.freeze(groups),
    recommendations: Object.freeze([...groups.verifiedMatches, ...groups.potentialMatches]),
    tieOrder: ranking.order, marginOptions: Object.freeze(ranking.options)
  });
}

function snapshotRecommendation(result, payload) {
  const generation = payload.generation;
  if (!compatibleWithCatalog(generation)) {
    throw new Error("Candidate generation does not match the catalog.");
  }
  const snapshot = {
    ...result, catalogEmpty: payload.total === 0,
    capturedAt: new Date().toISOString(), generation: generation || null,
    unsealed: catalogPageGeneration === null || generation === null
  };
  function freeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  freeze(snapshot);
  return recommendationView(snapshot, snapshot.requestedTieOrder);
}

const candidatePath = "/api/recommendation-candidates";

function candidatePoolKey() {
  const generation = catalogPageGeneration;
  if (!sameCatalogGeneration(generation, generation)) return null;
  const url = new URL(apiUrl(candidatePath), window.location.href);
  if (url.origin !== window.location.origin) return null;
  return [url.href, generation.formatVersion, generation.datasetDigest, generation.policyDigest].join("|");
}

function clearCandidatePool() {
  candidatePool = candidateFlight = null;
  state.recommendationCache.clear();
}

async function fetchCandidatePool(key) {
  // A fresh entry only permits a conditional request. No local hit, including
  // a repeated query, can skip the server's public eligibility check.
  const prior = key && candidatePool?.key === key && candidatePool.expires > Date.now() ? candidatePool : null;
  const response = await requestApiResponse(candidatePath, {
    cache: "no-store", credentials: "omit", headers: prior ? { "If-None-Match": prior.etag } : {}
  });
  const etag = response.headers?.get?.("ETag");
  if (response.status === 304) {
    if (!prior || prior.etag !== etag) throw new Error("Invalid candidate revalidation.");
    return prior;
  }
  const payload = await response.json();
  validateRecommendationEnvelope(payload);
  const generation = payload.generation;
  const reusable = key && sameCatalogGeneration(generation, catalogPageGeneration) &&
    etag === `W/"public-candidates-v1-${generation.formatVersion}-${generation.datasetDigest}-${generation.policyDigest}"`;
  return { key, payload, etag: reusable ? etag : null, expires: Date.now() + candidateRetentionMs };
}

function requestCandidatePool(key) {
  if (!key) return fetchCandidatePool(null);
  if (candidateFlight?.key === key) return candidateFlight.promise;
  const flight = { key };
  candidateFlight = flight;
  flight.promise = fetchCandidatePool(key).finally(() => {
    if (candidateFlight === flight) candidateFlight = null;
  });
  return flight.promise;
}

function invalidateRecommendations() {
  recommendationRequestId += 1;
  state.recommendationLoading = false;
  state.recommendationLoadError = false;
  state.recommendations = [];
  state.recommendationCriteria = [];
  state.recommendationQuery = "";
  state.recommendationResult = null;
  clearCandidatePool();
  renderRecommendations();
  if (state.activeMaterial) rerenderActiveAnalysis();
}

async function runRecommendation() {
  if (catalogInitializing || catalogLoadError || coolingDown("candidates")) return;
  const query = elements.requirementInput.value.trim();
  if (state.recommendationLoading && state.recommendationQuery === query) return;
  const requestId = ++recommendationRequestId;
  state.recommendationQuery = query;
  state.recommendations = [];
  state.recommendationCriteria = [];
  state.recommendationResult = null;
  state.recommendationLoadError = false;
  state.recommendationLoading = true;
  renderRecommendations();
  try {
    const key = candidatePoolKey();
    // Older catalogs omit generation altogether and support only the original
    // exact-query cache. An explicit null means verification failed: never cache it.
    let result = catalogPageGeneration === undefined && state.recommendationCache.get(query);
    if (!result) {
      const pool = await requestCandidatePool(key);
      if (requestId !== recommendationRequestId) return;
      if (key !== candidatePoolKey()) throw new Error("Candidate catalog changed.");
      const payload = pool.payload;
      if (pool === candidatePool) result = state.recommendationCache.get(query);
      else if (key || Object.hasOwn(payload, "generation")) state.recommendationCache.clear();
      if (!result) {
        const service = window.MatFinderAI.createRecommendationService({ materials: payload.items });
        result = snapshotRecommendation(await service.recommend(query, { limit: payload.total }), payload);
        if (requestId !== recommendationRequestId) return;
        candidatePool = pool.etag ? pool : null;
        if (candidatePool || (catalogPageGeneration === undefined && !Object.hasOwn(payload, "generation"))) {
          // Large full-result snapshots must not accumulate across searches.
          setBoundedCache(state.recommendationCache, query, result, payload.total > recommendationPageSize ? 1 : 20);
        }
      }
    }
    evidenceResetNotice = Boolean(result.unsealed && (state.selected.size || state.activeMaterial));
    if (result.unsealed) invalidateCatalogEntities();
    state.recommendations = result.recommendations;
    state.recommendationCriteria = result.criteria;
    state.recommendationResult = result;
    if (state.selected.size) rememberGradeSelection();
  } catch (error) {
    if (requestId === recommendationRequestId) {
      clearCandidatePool();
      rememberCooldown("candidates", error);
      state.recommendationLoadError = true;
    }
  } finally {
    if (requestId === recommendationRequestId) {
      state.recommendationLoading = false;
      renderRecommendations();
      if (state.activeMaterial) rerenderActiveAnalysis();
      render();
    }
  }
}

function syncControls() {
  elements.searchInput.value = state.query;
  elements.categoryFilter.value = state.category;
  elements.propertyFilter.value = state.property;
  elements.tempRange.value = state.minTemp;
  elements.strengthRange.value = state.minStrength;
  elements.recyclableOnly.checked = state.recyclableOnly;
  elements.sortSelect.value = state.sort;
}

function formatValue(value, suffix = "") {
  if (value === null || value === undefined) {
    return t("none");
  }
  return `${value}${suffix}`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// External evidence links are absolute HTTP(S) URLs, never page-relative URLs.
function parseExternalSourceUrl(value) {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (/[\u0000-\u001f\u007f-\u009f]/.test(candidate) || !/^https?:\/\//i.test(candidate)) return null;
  // Reject a missing authority instead of letting URL repair extra slashes/backslashes.
  if (!/^https?:\/\/[^\s/\\?#]+(?:[/?#]|$)/i.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    // Some browser URL implementations preserve invalid host bytes as % escapes.
    return ["http:", "https:"].includes(parsed.protocol) && parsed.hostname && !parsed.username && !parsed.password &&
      !/[%\s\\]/.test(parsed.hostname) ? parsed.href : null;
  } catch {
    return null;
  }
}

function renderTextElement(tag, text, className = "") {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function renderAnalysisBlock(title, ...paragraphs) {
  const block = document.createElement("div");
  block.className = "analysis-block";
  block.append(renderTextElement("h3", title), ...paragraphs.map((text) => renderTextElement("p", text)));
  return block;
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function getSearchText(item) {
  return [
    item.name,
    item.name_en,
    item.name_zh,
    materialName(item),
    item.abbr,
    item.abbreviation,
    item.category,
    item.category_en,
    item.category_zh,
    item.subcategory,
    item.family,
    item.material_family,
    item.grade_name,
    item.supplier_or_brand,
    item.manufacturer,
    item.trade_name,
    materialCategory(item),
    item.summary,
    item.description,
    item.description_en,
    item.description_zh,
    materialSummary(item),
    item.notes,
    item.chemical_resistance,
    item.flame_rating,
    item.electrical_insulation,
    item.transparency,
    item.flexibility,
    item.waterproof_sealing,
    item.source_note,
    item.flammability,
    item.recyclability,
    item.cost_level,
    ...(item.tags || []),
    ...(item.tags_en || []),
    ...(item.tags_zh || []),
    ...materialTags(item),
    ...(item.uses || []),
    ...(item.applications || []),
    ...(item.applications_en || []),
    ...(item.applications_zh || []),
    ...materialUses(item),
    ...(item.processing_methods || []),
    ...(item.typical_applications || []),
    ...(item.advantages || []),
    ...(item.disadvantages || []),
    ...(item.limitations || []),
    ...(item.alternatives || [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function localizedProfileText(en, zh) {
  return state.language === "zh" ? zh : en;
}

function materialAdvantageList(item) {
  if (item.data_quality?.recommendation_eligible === false) {
    return [
      state.language === "zh"
        ? "数据质量未通过，暂不提供该记录的性能优势结论。"
        : "Data quality failed; no performance advantage is asserted for this record."
    ];
  }
  if (Array.isArray(item.advantages) && item.advantages.length) {
    return item.advantages;
  }

  const advantages = [];
  const tags = new Set(item.tags);
  const add = (en, zh) => advantages.push(localizedProfileText(en, zh));

  if (item.maxTemp >= 200) add(`High continuous use temperature of ${formatValue(item.maxTemp, " deg C")}.`, `连续使用温度可达 ${formatValue(item.maxTemp, " deg C")}。`);
  else if (item.maxTemp >= 120) add(`Useful heat resistance with continuous use up to ${formatValue(item.maxTemp, " deg C")}.`, `具备较好的耐热性，连续使用温度约 ${formatValue(item.maxTemp, " deg C")}。`);
  if (item.tensile >= 80) add(`High tensile strength for load-bearing applications.`, `拉伸强度较高，适合承载类应用。`);
  if (item.density && item.density <= 1) add(`Low density supports lightweight part design.`, `密度较低，有利于轻量化设计。`);
  if (tags.has("chemical resistant")) add(`Chemical resistance is represented in the local dataset tags.`, `本地数据标签体现出耐化学特征。`);
  if (tags.has("electrical insulation") || (item.dielectric !== null && item.dielectric <= 3.5)) add(`Suitable electrical insulation profile based on dielectric data or tags.`, `基于介电数据或标签，具备电绝缘应用潜力。`);
  if (tags.has("transparent") || tags.has("optical")) add(`Transparency or optical-use fit is indicated by the dataset.`, `数据集中体现出透明或光学用途适配性。`);
  if (tags.has("wear resistant") || tags.has("low friction")) add(`Wear or low-friction behavior is represented in the material profile.`, `材料档案体现出耐磨或低摩擦特征。`);
  if (item.recyclable) add(`Listed as recyclable in the local material database.`, `本地材料数据库中标记为可回收。`);

  if (!advantages.length) {
    add(`Balanced profile for the listed typical applications.`, `对已列出的典型应用具备综合适配性。`);
  }

  return [...new Set(advantages)].slice(0, 6);
}

function materialDisadvantageList(item) {
  if (item.data_quality?.recommendation_eligible === false) {
    const issues = Array.isArray(item.data_quality?.issues) ? item.data_quality.issues : [];
    return issues.length
      ? issues.map((entry) => state.language === "zh" ? entry.zh : entry.en)
      : [
          state.language === "zh"
            ? "该记录没有足够的可验证来源。"
            : "This record lacks sufficient verifiable evidence."
        ];
  }
  if (Array.isArray(item.disadvantages) && item.disadvantages.length) {
    return item.disadvantages;
  }

  const disadvantages = [];
  const add = (en, zh) => disadvantages.push(localizedProfileText(en, zh));

  if (!item.recyclable) add(`Not listed as recyclable in the local material database.`, `本地材料数据库中未标记为可回收。`);
  if (item.maxTemp !== null && item.maxTemp < 90) add(`Continuous use temperature is limited to ${formatValue(item.maxTemp, " deg C")}.`, `连续使用温度较低，约为 ${formatValue(item.maxTemp, " deg C")}。`);
  if (item.tensile !== null && item.tensile < 25) add(`Tensile strength is modest compared with higher-performance engineering plastics.`, `与高性能工程塑料相比，拉伸强度偏低。`);
  if (item.elongation !== null && item.elongation <= 10) add(`Low elongation suggests limited ductility or brittleness risk.`, `断裂伸长率较低，可能存在韧性不足或脆性风险。`);
  if (item.density !== null && item.density >= 1.7) add(`High density may be a drawback for lightweight designs.`, `密度较高，可能不利于轻量化设计。`);

  const missing = [
    item.tg === null ? "Tg" : null,
    item.tm === null ? "Tm" : null,
    item.tensile === null ? t("tensileStrength") : null,
    item.elongation === null ? t("elongation") : null,
    item.dielectric === null ? t("dielectricConstant") : null
  ].filter(Boolean);
  if (missing.length) {
    add(`Some profile values are not specified: ${missing.join(", ")}.`, `部分档案数值未明确：${missing.join("、")}。`);
  }

  if (item.notes) {
    const note = item.notes.split(/[.;。]/).find(Boolean);
    if (note) add(`Selection note: ${note.trim()}.`, `选材提示：${note.trim()}。`);
  }

  if (!disadvantages.length) {
    add(`No major limitation is explicitly called out beyond grade-specific verification.`, `除需按具体牌号验证外，当前数据未明确列出主要限制。`);
  }

  return [...new Set(disadvantages)].slice(0, 6);
}

function renderProfileList(items) {
  return `<ul class="profile-list">${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function dataQualityMeta(item) {
  const level = item.data_quality?.level || "low";
  const labels = {
    high: { zh: "高可信度", en: "High confidence", tone: "high" },
    medium: { zh: "中等可信度", en: "Medium confidence", tone: "medium" },
    low: { zh: "低可信度", en: "Low confidence", tone: "low" },
    quarantined: { zh: "已隔离", en: "Quarantined", tone: "quarantined" },
    synthetic: { zh: "已隔离", en: "Quarantined", tone: "quarantined" },
    rejected: { zh: "已隔离", en: "Quarantined", tone: "quarantined" }
  };
  const meta = labels[level] || labels.low;
  return { ...meta, label: state.language === "zh" ? meta.zh : meta.en };
}

function renderDataQuality(item) {
  const quality = item.data_quality || {};
  const meta = dataQualityMeta(item);
  const languageIsZh = state.language === "zh";
  const issues = Array.isArray(quality.issues) ? quality.issues : [];
  const issueItems = issues.length
    ? issues.map((entry) => `<li>${escapeHtml(languageIsZh ? entry.zh : entry.en)}</li>`).join("")
    : `<li>${languageIsZh ? "当前自动检查没有发现明显异常，但仍须核对具体牌号数据表。" : "No obvious automated check failure was found; the grade-specific datasheet still requires review."}</li>`;
  const yes = languageIsZh ? "是" : "Yes";
  const no = languageIsZh ? "否" : "No";

  return `
    <section class="profile-section data-quality-section is-${meta.tone}">
      <div class="data-quality-heading">
        <div>
          <p class="result-label">${languageIsZh ? "证据与不确定性" : "Evidence and uncertainty"}</p>
          <h3>${escapeHtml(meta.label)}</h3>
        </div>
        <span class="quality-badge is-${meta.tone}">${escapeHtml(meta.label)}</span>
      </div>
      <div class="quality-facts">
        <span>${languageIsZh ? "外部来源" : "External sources"}: <strong>${escapeHtml(quality.external_source_count ?? 0)}</strong></span>
        <span>${languageIsZh ? "制造商资料" : "Manufacturer source"}: <strong>${quality.manufacturer_backed ? yes : no}</strong></span>
        <span>${languageIsZh ? "测试条件齐全" : "Test conditions attached"}: <strong>${quality.has_test_conditions ? yes : no}</strong></span>
        <span>${languageIsZh ? "可用于投产放行" : "Factory-release ready"}: <strong>${quality.factory_ready ? yes : no}</strong></span>
      </div>
      <ul class="quality-issues">${issueItems}</ul>
      <p class="profile-muted">${
        languageIsZh
          ? "连续使用温度、强度等数值只有在牌号、试样、测试标准、温度与介质条件一致时才可比较。"
          : "Numeric values are comparable only when grade, specimen, standard, temperature, and media conditions match."
      }</p>
    </section>
  `;
}

function materialDataText(item) {
  return [
    item.name,
    item.abbr,
    item.category,
    item.summary,
    item.notes,
    item.chemical_resistance,
    item.flammability,
    item.recyclability,
    ...(item.tags || []),
    ...(item.uses || []),
    ...(item.processing_methods || []),
    ...(item.typical_applications || [])
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function hasAnyText(item, terms) {
  const text = materialDataText(item);
  return terms.some((term) => text.includes(term));
}

function formatValueFor(value, suffix = "", language = state.language) {
  if (value === null || value === undefined || value === "") {
    return language === "zh" ? "\u672a\u8bf4\u660e" : "Not specified";
  }
  return `${value}${suffix}`;
}

function keyedText(en, zh, language = state.language) {
  return language === "zh" ? zh : en;
}

function keyPropertyRows(item) {
  const tags = new Set((item.tags || []).map((tag) => String(tag).toLowerCase()));
  const text = materialDataText(item);
  const flexibleByData = tags.has("flexible") || tags.has("elastomer") || /elastomer|rubber|seal|gasket/.test(text);
  const transparentByData = hasAnyText(item, ["transparent", "clear", "optical", "window", "lens"]);
  const electricalByData = tags.has("electrical insulation") || /electrical|dielectric|connector|cable/.test(text);
  const waterproofByData = tags.has("low moisture") || hasAnyText(item, ["water resistant", "low water", "low moisture", "seal", "gasket", "pipe", "tank"]);
  const flameByData = tags.has("flame retardant") || hasAnyText(item, ["flame retardant", "fire", "self extinguishing"]);

  return [
    [t("density"), formatCanonicalProperty(item, "density", "density", " g/cm3")],
    [t("continuousUse"), formatCanonicalProperty(item, "continuous_use_temperature", "maxTemp", " deg C")],
    ...(item.propertyProjections ? [[t("tensileStrength"), formatCanonicalProperty(item, "tensile_strength", "tensile", " MPa")],
      ["HDT", formatCanonicalProperty(item, "hdt", "hdt", " deg C")]] : []),
    [
      t("propertyTransparency"),
      transparentByData
        ? keyedText("Indicated by local tags, uses, or summary.", "\u672c\u5730\u6807\u7b7e\u3001\u7528\u9014\u6216\u6458\u8981\u663e\u793a\u652f\u6301\u3002")
        : keyedText("Not indicated by local tags or uses.", "\u672c\u5730\u6807\u7b7e\u6216\u7528\u9014\u672a\u663e\u793a\u3002")
    ],
    [
      t("propertyFlexibility"),
      item.elongation !== null && item.elongation !== undefined
        ? `${formatValue(item.elongation, "%")} ${keyedText("elongation", "\u65ad\u88c2\u4f38\u957f\u7387")}`
        : flexibleByData
          ? keyedText("Indicated by local tags, category, or uses.", "\u672c\u5730\u6807\u7b7e\u3001\u7c7b\u522b\u6216\u7528\u9014\u663e\u793a\u652f\u6301\u3002")
          : formatValueFor(null)
    ],
    [
      t("propertyElectricalInsulation"),
      item.dielectric !== null && item.dielectric !== undefined
        ? `${t("dielectricConstant")} ${formatValue(item.dielectric)}`
        : electricalByData
          ? keyedText("Indicated by local tags or uses.", "\u672c\u5730\u6807\u7b7e\u6216\u7528\u9014\u663e\u793a\u652f\u6301\u3002")
          : formatValueFor(null)
    ],
    [
      t("propertyWaterproof"),
      item.water_absorption !== null && item.water_absorption !== undefined
        ? `${t("waterAbsorption")} ${formatValue(item.water_absorption, "%")}`
        : waterproofByData
          ? keyedText("Indicated by low-moisture, sealing, or fluid-handling data.", "\u4f4e\u5438\u6c34\u3001\u5bc6\u5c01\u6216\u6d41\u4f53\u4ecb\u8d28\u6570\u636e\u663e\u793a\u652f\u6301\u3002")
          : formatValueFor(null)
    ],
    [
      t("propertyFlameRetardant"),
      item.flammability ? formatQualityCheckedValue(item, "flammability", item.flammability) : flameByData ? keyedText("Indicated by local tags or uses.", "\u672c\u5730\u6807\u7b7e\u6216\u7528\u9014\u663e\u793a\u652f\u6301\u3002") : formatValueFor(null)
    ],
    [
      t("chemicalResistance"),
      item.chemical_resistance ? formatValue(item.chemical_resistance) : tags.has("chemical resistant") ? keyedText("Indicated by local tags.", "\u672c\u5730\u6807\u7b7e\u663e\u793a\u652f\u6301\u3002") : formatValueFor(null)
    ]
  ];
}

function formatQualityCheckedValue(item, field, value, suffix = "") {
  const issues = item.data_quality?.issues || [];
  const issueCodes = new Set(issues.map((entry) => entry.code));
  const fieldIssues = {
    density: ["density_out_of_range"],
    maxTemp: ["max_temperature_out_of_range", "temperature_inconsistency"],
    tensile: ["tensile_out_of_range"],
    tm: ["melting_temperature_out_of_range", "temperature_inconsistency"],
    flammability: ["flammability_inconsistency"]
  };
  if (
    item.data_quality?.level === "quarantined" ||
    (fieldIssues[field] || []).some((code) => issueCodes.has(code))
  ) {
    return state.language === "zh" ? "异常值已阻断" : "Invalid value blocked";
  }
  return formatValue(value, suffix);
}

// Server-owned property projection: this renderer never selects raw evidence.
function projectionVerificationLabel(value) {
  const labels = {
    verified: ["Verified", "已验证"], partially_verified: ["Partially verified", "部分验证"],
    mixed: ["Verified and partially verified sources", "含已验证与部分验证来源"]
  };
  const pair = labels[value];
  return pair ? keyedText(...pair) : keyedText("Reference only", "仅供参考");
}

function formatCanonicalProperty(item, propertyKey, legacyField, suffix = "") {
  const projection = item.propertyProjections?.[propertyKey];
  if (!projection) return formatQualityCheckedValue(item, legacyField, item[legacyField], suffix);
  let text;
  switch (projection.projectionState) {
    case "single":
      text = `${projection.value} ${projection.unit} · ${projection.valueType} · ${projectionVerificationLabel(projection.sourceState)}`;
      text += ` — ${projection.standard}; ${projection.condition}`;
      break;
    case "range":
      text = `${keyedText("Observed values (same conditions)", "观察值范围（同条件）")}: ${projection.observedRange.join("–")} ${projection.unit} · ${projectionVerificationLabel(projection.sourceState)}`;
      break;
    case "multiple": text = `${keyedText("Multiple conditions / types", "多条件／多类型")} (${projection.contextCount}) · ${projectionVerificationLabel(projection.sourceState)}`; break;
    case "conflicting": text = keyedText("Conflicting evidence — see details", "证据冲突，请查看详情"); break;
    default: text = projection.reasonCodes.includes("partial_only")
      ? keyedText("Partially verified — see details", "部分验证，请查看详情")
      : projection.sourceState === "blocked" ? keyedText("Blocked evidence — see details", "证据已阻断，请查看详情")
      : projection.claimCount ? keyedText("No usable measurement — see details", "暂无可用测量，请查看详情") : formatValueFor(null);
  }
  if (projection.excludedCount) text += keyedText(" · Additional reference/unusable claims in details", " · 详情含额外参考或不可用证据");
  return formatQualityCheckedValue(item, legacyField, text);
}

function renderCanonicalCompareCell(item, propertyKey, legacyField, suffix = "") {
  const matchingRows = getScoredRecommendationForMaterial(item)?.requirementResults
    ?.filter(row => row.propertyKey === propertyKey);
  if (matchingRows?.length) {
    return matchingRows.map(row => row.materialValue || t("notSpecified")).join(" / ");
  }
  const projection = item.propertyProjections?.[propertyKey];
  if (!projection) return formatValue(item[legacyField], suffix); // Existing learning/audit representation.
  const cell = document.createElement("div");
  cell.append(renderTextElement("p", formatCanonicalProperty(item, propertyKey, legacyField, suffix)));
  if (item.data_quality?.level !== "quarantined") {
    for (const entry of projection.entries) {
      const values = entry.values.join(", ");
      if (projection.projectionState !== "single")
        cell.append(renderTextElement("p", `${values} ${entry.unit} · ${entry.valueType} · ${projectionVerificationLabel(entry.sourceState)} — ${entry.standard}; ${entry.condition}`));
      cell.append(renderTextElement("p", keyedText(
        `Source records: ${entry.sourceCount}; evidence claims: ${entry.claimCount}; distinct reported values: ${entry.distinctValueCount}.`,
        `来源记录：${entry.sourceCount}；证据条目：${entry.claimCount}；不同报告值：${entry.distinctValueCount}。`
      )));
      const shown = entry.supportingClaimRefs.length;
      const total = entry.sourceReferenceCount;
      cell.append(renderTextElement("p", keyedText(
        `Source references: ${shown} / ${total} shown; ${total - shown} more in details.`,
        `来源引用：已显示 ${shown} / 共 ${total}；另有 ${total - shown} 项可在详情查看。`
      )));
      for (const source of entry.supportingClaimRefs) {
        const sourceUrl = documentSourceUrl(source);
        const label = `${source.sourceTitle || keyedText("Source unavailable", "来源未提供")} · ${projectionVerificationLabel(sourceUrl && source.verificationStatus)}`;
        if (sourceUrl) {
          const link = renderTextElement("a", label);
          link.href = sourceUrl; link.target = "_blank"; link.rel = "noopener noreferrer";
          cell.append(link);
        } else cell.append(renderTextElement("span", label));
        const context = [
          source.value != null && source.unit && evidenceMeasurement(source, `${source.value} ${source.unit}`),
          evidenceStandard(source), documentReference(source, sourceUrl)
        ].filter(Boolean).join(" · ");
        if (context) cell.append(renderTextElement("p", context));
      }
    }
  }
  if (!projection.entries.length) cell.append(renderTextElement("p", keyedText(
    "0 source references shown; available original evidence is in details.",
    "已显示 0 项来源引用；已有原始证据可在详情查看。"
  )));
  cell.append(renderTextElement("p", keyedText("Reported test conditions; different conditions are not equivalent.", "所列为记录的测试条件；不同条件不表示等价。")));
  if (!projection.complete) cell.append(renderTextElement("p", keyedText("Summary shown; full evidence in details.", "此处为摘要，完整证据请查看详情。")));
  const details = renderTextElement("button", keyedText("View evidence details", "查看证据详情"));
  details.type = "button"; details.addEventListener("click", () => showDetail(item.id));
  cell.append(details);
  return cell;
}

function getRecommendationForMaterial(item) {
  return state.recommendations.find((candidate) => candidate.material.id === item.id) || null;
}

function decisionReasons(candidate, passed = true, language = state.language) {
  if (!candidate || (passed && candidate.bucket === "rejected")) return [];
  if (!candidate.requirementResults?.length) {
    return ((passed ? candidate.reasons : candidate.warnings) || []).filter(Boolean)
      .map(reason => localizeRecommendationReasonFor(reason, language));
  }
  return candidate.requirementResults.filter(row => (row.status === "satisfied") === passed)
    .map(row => requirementLabel(row, language) + " · " + requirementExplanation(row, language));
}

function requirementLabel(row, language = state.language) {
  if (language === "zh" && row.propertyKey === "material_family") {
    return row.requirement.replace("Exclude ", "禁用 ").replace("Require ", "指定 ");
  }
  return localizeTermFor(row.requirement, language);
}

function getScoredRecommendationForMaterial(item) {
  const result = state.recommendationResult;
  if (!result?.query) return null;
  return getRecommendationForMaterial(item) ||
    result.groups?.rejectedMaterials?.find(candidate => candidate.material.id === item.id) || null;
}

function buildMaterialSummary(item, language) {
  if (item.data_quality?.level === "quarantined") {
    return language === "zh"
      ? `${materialNameFor(item, language)} 的材料身份、来源或物性证据尚未通过验证，已停止作为推荐、比较或 AI 分析依据。请先核对真实制造商、商业牌号和物性级原始资料。`
      : `${materialNameFor(item, language)} has unverified identity, source, or property evidence and is blocked from recommendation, comparison, and AI analysis. Confirm the real manufacturer, commercial grade, and property-level source first.`;
  }
  const name = materialNameFor(item, language);
  const category = materialCategoryFor(item, language);
  const propertyLabels = language === "zh"
    ? {
        maxTemp: "\u8fde\u7eed\u4f7f\u7528",
        tensile: "\u62c9\u4f38\u5f3a\u5ea6",
        density: "\u5bc6\u5ea6",
        chemical: "\u8010\u5316\u5b66\u6027"
      }
    : {
        maxTemp: "continuous use",
        tensile: "tensile strength",
        density: "density",
        chemical: "chemical resistance"
      };
  const properties = [
    [propertyLabels.maxTemp, item.maxTemp, " deg C"],
    [propertyLabels.tensile, item.tensile, " MPa"],
    [propertyLabels.density, item.density, " g/cm3"],
    [propertyLabels.chemical, item.chemical_resistance, ""]
  ]
    .filter(([, value]) => value !== null && value !== undefined && value !== "")
    .slice(0, 3)
    .map(([label, value, suffix]) => `${label} ${formatValueFor(value, suffix, language)}`)
    .join(language === "zh" ? "\u3001" : "; ");
  const uses = materialUsesFor(item, language).slice(0, 3).join(language === "zh" ? "\u3001" : ", ");

  if (language === "zh") {
    return `${name}\u5c5e\u4e8e${category}\u3002\u6750\u6599\u6863\u6848\u663e\u793a${properties || "\u5176\u5177\u5907\u5e38\u89c4\u5de5\u7a0b\u6750\u6599\u5c5e\u6027"}\u3002\u5178\u578b\u5e94\u7528\u5305\u62ec${uses || "\u6682\u672a\u8bf4\u660e"}\u3002\u53ef\u7ed3\u5408\u5177\u4f53\u724c\u53f7\u3001\u5de5\u827a\u548c\u4f9b\u5e94\u5546\u6570\u636e\u8fdb\u4e00\u6b65\u786e\u8ba4\u3002`;
  }

  return `${name} is a ${category}. The material profile lists ${properties || "standard engineering-material properties"}. Typical applications include ${uses || "not specified"}. Confirm against the specific grade, process, and supplier data before selection.`;
}

function decisionLabel(candidate, language = state.language) {
  if (candidate?.bucket === "verified") return keyedText("Verified match", "已验证匹配", language);
  if (candidate?.bucket === "rejected") return keyedText("Rejected", "已拒绝", language);
  return keyedText("Review required", "待核实", language);
}

function decisionContext(result) {
  if (!result?.query) return "";
  const version = result.generation;
  const stamp = version
    ? keyedText("Dataset ", "数据版本 ") + version.datasetDigest + " · " +
      keyedText("Policy ", "策略版本 ") + version.policyDigest
    : keyedText("Dataset version unavailable", "数据版本未提供");
  return `<div class="decision-context">
    <strong>${escapeHtml(result.query)}</strong>
    <small>${escapeHtml([result.capturedAt, stamp].filter(Boolean).join(" · "))}</small>
  </div>`;
}

function recommendationLimitations(candidate, language = state.language) {
  if (!candidate) return [];
  const warnings = decisionReasons(candidate, false, language);
  if (candidate.referenceOnly || candidate.material.data_quality?.reference_only) {
    warnings.push(keyedText("Reference only. Confirm grade identity and source quality.", "仅供参考，需核实牌号身份和来源质量。", language));
  }
  if (candidate.material.data_quality?.level === "quarantined") {
    warnings.push(keyedText("Record quarantined.", "该记录已隔离。", language));
  }
  if (candidate.requirementResults?.some(row => row.evidenceDetails?.some(entry => entry.valueType === "typical"))) {
    warnings.push(keyedText("Typical values apply to the stated conditions and are not guaranteed limits.",
      "典型值仅适用于所列条件，不能代替保证值。", language));
  }
  if (!warnings.length) warnings.push(keyedText("Only the listed requirements were assessed. Confirm operating conditions before selection.",
    "仅评估所列要求，选型前仍需核实实际工况。", language));
  return [...new Set(warnings)];
}

function buildRecommendationSummary(item, candidate, language) {
  if (!candidate) return buildMaterialSummary(item, language);
  const name = materialNameFor(item, language);
  const reasons = decisionReasons(candidate, true, language);
  return [name + " · " + decisionLabel(candidate, language), ...reasons, ...recommendationLimitations(candidate, language)]
    .join(" · ");
}

function rankSimilarMaterials(item, limit = 5) {
  // A catalog page is not a safe source of alternatives to a constrained result.
  const active = state.recommendationResult;
  if (active?.query) {
    if (rejectedForCurrentRequest(item)) return [];
    return (active.groups?.verifiedMatches || []).filter(entry => entry.material.id !== item.id).slice(0, limit);
  }
  return materials
    .filter((candidate) => candidate.id !== item.id && candidate.data_quality?.recommendation_eligible !== false)
    .map((candidate) => {
      const sharedTags = candidate.tags.filter((tag) => item.tags.includes(tag)).length;
      const sharedUses = candidate.uses.filter((use) => item.uses.includes(use)).length;
      const sameCategory = candidate.category === item.category ? 8 : 0;
      const densityFit = item.density && candidate.density ? Math.max(0, 4 - Math.abs(item.density - candidate.density) * 4) : 0;
      const tempFit = item.maxTemp !== null && candidate.maxTemp !== null ? Math.max(0, 5 - Math.abs(item.maxTemp - candidate.maxTemp) / 35) : 0;
      const rawScore = sameCategory + sharedTags * 3 + sharedUses * 2 + densityFit + tempFit;
      return {
        material: candidate,
        score: Math.round(Math.min(100, (rawScore / 24) * 100))
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.material.name.localeCompare(b.material.name))
    .slice(0, limit);
}

function renderKeyProperties(item) {
  return `
    <div class="key-property-grid">
      ${keyPropertyRows(item)
        .map(
          ([label, value]) => `
            <div class="metric key-property">
              <span>${escapeHtml(label)}</span>
              <strong>${escapeHtml(value)}</strong>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

const propertyEvidenceDefinitions = [
  ["density", "Density", "密度"],
  ["tensile_strength", "Tensile strength", "拉伸强度"],
  ["yield_strength", "Yield strength", "屈服强度"],
  ["flexural_strength", "Flexural strength", "弯曲强度"],
  ["impact_strength", "Impact strength", "冲击强度"],
  ["elongation", "Elongation at break", "断裂伸长率"],
  ["glass_transition_temperature", "Glass transition temperature", "玻璃化转变温度"],
  ["melting_temperature", "Melting temperature", "熔融温度"],
  ["hdt", "Heat deflection temperature", "热变形温度"],
  ["continuous_use_temperature", "Continuous use temperature", "连续使用温度"],
  ["thermal_conductivity", "Thermal conductivity", "导热系数"],
  ["dielectric_constant", "Dielectric constant", "介电常数"],
  ["water_absorption", "Water absorption", "吸水率"],
  ["flame_rating", "Flame rating", "阻燃等级"],
  ["chemical_resistance", "Chemical resistance", "耐化学性"],
  ["transparency", "Transparency", "透明性"],
  ["flexibility", "Flexibility", "柔韧性"]
];

function matchingPropertyClaims(item, key) {
  const rows = item.evidence?.properties?.[key];
  return Array.isArray(rows) ? rows.filter(claim => claim && (!claim.propertyKey || claim.propertyKey === key)) : [];
}

function documentSourceUrl(source) {
  const url = parseExternalSourceUrl(source.sourceUrl);
  return url && window.MatFinderAI.hasDocumentSource(source) ? url : null;
}

// Keep the document revision separate from the version of the evidence record.
function documentReference(source, url, showMissing = false) {
  const page = source?.sourcePage ?? url?.match(/#page=(\d+)(?:&|$)/i)?.[1];
  const missing = keyedText("not supplied", "未提供");
  return [
    source?.sourceDate || source?.source_date,
    (source?.sourceVersion || showMissing) && keyedText("Document revision ", "文档版次 ") + (source?.sourceVersion || missing),
    (page != null || showMissing) && keyedText("Page ", "页码 ") + (page ?? missing)
  ].filter(Boolean).join(" · ");
}

function evidenceMeasurement(claim, value) {
  if (!value || claim?.originalValue == null || String(claim.originalValue).trim() === "") return value;
  const original = String(claim.originalValue) + (claim.originalUnit ? " " + claim.originalUnit : "");
  if (original === value) return value;
  return keyedText("Original ", "原始值 ") + original + " → " + value;
}

function evidenceStandard(claim, standard) {
  if (!claim?.originalTestStandard || claim.originalTestStandard === standard) return standard;
  return [standard, keyedText("Original standard ", "原始标准 ") + claim.originalTestStandard].filter(Boolean).join(" · ");
}

function evidenceStatus(status, hasSource) {
  return displayStatus(!hasSource && ["verified", "partially_verified"].includes(status) ? "unverified" : status || "unverified");
}

function evidenceLink(source, url) {
  if (!url) return `<span class="property-missing">${escapeHtml(t("sourceUnverified"))}</span>`;
  const reference = documentReference(source, url);
  return `<a href="${escapeAttribute(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.sourceTitle)}</a>`
    + (reference ? " · " + escapeHtml(reference) : "");
}

function renderPropertyEvidence(item) {
  const languageIsZh = state.language === "zh";
  const rows = propertyEvidenceDefinitions.flatMap(([propertyKey, en, zh]) => {
    const claims = matchingPropertyClaims(item, propertyKey);
    const visibleClaims = claims.length ? claims : [null];
    return visibleClaims.map((claim) => {
      const source = claim?.source || claim || {};
      const sourceUrl = documentSourceUrl(source);
      const value = claim?.value === null || claim?.value === undefined || claim?.value === ""
        ? keyedText("Property data unavailable", "缺少物性数据")
        : `${claim.value}${claim.unit ? ` ${claim.unit}` : keyedText(" (Unit unavailable)", "（缺少单位）")}`;
      const verifiable = sourceUrl && claim && window.MatFinderAI.claimIsVerifiable(claim, propertyKey);

      return `
        <article class="property-evidence-row" data-property-key="${escapeAttribute(propertyKey)}">
          <div class="property-evidence-value">
            <strong>${escapeHtml(languageIsZh ? zh : en)}</strong>
            <span>${escapeHtml(evidenceMeasurement(claim, value))}</span>
          </div>
          <dl>
            <div><dt>${languageIsZh ? "测试标准" : "Test standard"}</dt><dd>${escapeHtml(evidenceStandard(claim, claim?.testStandard || keyedText("Test standard unavailable", "缺少测试标准")))}</dd></div>
            <div><dt>${languageIsZh ? "测试条件" : "Test condition"}</dt><dd>${escapeHtml(claim?.testCondition || keyedText("Test condition unavailable", "缺少测试条件"))}</dd></div>
            <div><dt>${languageIsZh ? "数值类型" : "Value type"}</dt><dd>${escapeHtml(displayStatus(claim?.valueType || "unknown"))}</dd></div>
            <div><dt>${languageIsZh ? "验证状态" : "Verification status"}</dt><dd>${escapeHtml(evidenceStatus(claim?.verificationStatus, verifiable))}</dd></div>
            <div><dt>${languageIsZh ? "可信度" : "Confidence"}</dt><dd>${escapeHtml(displayStatus(claim?.confidenceLevel || "low"))}</dd></div>
            <div><dt>${languageIsZh ? "证据版本" : "Evidence version"}</dt><dd>${escapeHtml([claim?.evidenceId, claim?.evidenceVersion ?? t("notSpecified")].filter(Boolean).join(" · "))}</dd></div>
            <div><dt>${languageIsZh ? "冲突状态" : "Conflict status"}</dt><dd>${escapeHtml(displayStatus(claim?.conflictStatus || "none"))}</dd></div>
            <div><dt>${languageIsZh ? "来源" : "Source"}</dt><dd>${evidenceLink(source, sourceUrl)}</dd></div>
          </dl>
        </article>
      `;
    });
  });

  return `<div class="property-evidence-table">${rows.join("")}</div>`;
}

function renderIdentityEvidence(item) {
  const identity = item.evidence?.identity || {};
  const languageIsZh = state.language === "zh";
  const valueOrUnknown = (value) => escapeHtml(value || displayStatus("unknown"));
  const sources = Array.isArray(identity.sources) ? identity.sources : [];
  const sourceCards = sources.length
    ? sources.map((source) => {
        const sourceUrl = documentSourceUrl(source);
        const verifiedLink = sourceUrl && ["manufacturer", "official_datasheet", "academic", "distributor"].includes(source.sourceType);
        const reference = documentReference(source, sourceUrl);
        return `
          <article class="source-item">
            <h4>${sourceUrl ? escapeHtml(source.sourceTitle) : escapeHtml(t("sourceUnverified"))}</h4>
            <p><strong>${languageIsZh ? "来源类型" : "Source type"}:</strong> ${escapeHtml(displayStatus(source.sourceType || "unknown"))}</p>
            <p><strong>${languageIsZh ? "验证状态" : "Verification status"}:</strong> ${escapeHtml(evidenceStatus(source.verificationStatus, verifiedLink))}</p>
            <p><strong>${languageIsZh ? "可信度" : "Confidence"}:</strong> ${escapeHtml(displayStatus(source.confidenceLevel || "low"))}</p>
            ${sourceUrl && reference ? `<p>${escapeHtml(reference)}</p>` : ""}
            ${sourceUrl ? `<a href="${escapeAttribute(sourceUrl)}" target="_blank" rel="noopener noreferrer">${languageIsZh ? "查看来源" : "View source"}</a>` : `<p class="property-missing">${escapeHtml(t("sourceUnverified"))}</p>`}
          </article>
        `;
      }).join("")
    : `<p class="property-missing">${escapeHtml(t("sourceUnverified"))}</p>`;

  return `
    <div class="quality-facts identity-evidence-facts">
      <span>${languageIsZh ? "制造商" : "Manufacturer"}: <strong>${valueOrUnknown(identity.manufacturer)}</strong></span>
      <span>${languageIsZh ? "品牌" : "Brand"}: <strong>${valueOrUnknown(identity.brand)}</strong></span>
      <span>${languageIsZh ? "商业牌号" : "Commercial grade"}: <strong>${valueOrUnknown(identity.commercialGrade)}</strong></span>
      <span>${languageIsZh ? "材料家族" : "Material family"}: <strong>${valueOrUnknown(identity.materialFamily)}</strong></span>
      <span>${languageIsZh ? "验证状态" : "Verification status"}: <strong>${escapeHtml(displayStatus(identity.verificationStatus))}</strong></span>
      <span>${languageIsZh ? "最后验证" : "Last verified"}: <strong>${valueOrUnknown(identity.lastVerifiedAt)}</strong></span>
    </div>
    <div class="source-list">${sourceCards}</div>
  `;
}

function renderCertificationEvidence(item) {
  const certifications = Array.isArray(item.evidence?.certifications)
    ? item.evidence.certifications
    : [];
  const languageIsZh = state.language === "zh";
  if (!certifications.length) {
    return `<p class="property-missing">${languageIsZh ? "认证证据不可用" : "Certification evidence unavailable"}</p>`;
  }
  return `
    <div class="property-evidence-table certification-evidence-table">
      ${certifications.map((certification) => {
        const source = certification.source || certification;
        const sourceUrl = documentSourceUrl(source);
        const verifiedLink = sourceUrl && ["manufacturer", "official_datasheet"].includes(source.sourceType);
        return `
          <article class="property-evidence-row certification-evidence-row">
            <div class="property-evidence-value">
              <strong>${escapeHtml(certification.certificationName || displayStatus("unknown"))}</strong>
              <span>${escapeHtml(displayStatus(certification.certificationStatus || "unknown"))}</span>
            </div>
            <dl>
              <div><dt>${languageIsZh ? "证据版本" : "Evidence version"}</dt><dd>${escapeHtml([certification.evidenceId, certification.evidenceVersion ?? t("notSpecified")].filter(Boolean).join(" · "))}</dd></div>
              <div><dt>${languageIsZh ? "范围" : "Scope"}</dt><dd>${escapeHtml(certification.scope || displayStatus("unknown"))}</dd></div>
              <div><dt>${languageIsZh ? "验证状态" : "Verification status"}</dt><dd>${escapeHtml(evidenceStatus(certification.verificationStatus, verifiedLink))}</dd></div>
              <div><dt>${languageIsZh ? "可信度" : "Confidence"}</dt><dd>${escapeHtml(displayStatus(certification.confidenceLevel || "low"))}</dd></div>
              <div><dt>${languageIsZh ? "来源" : "Source"}</dt><dd>${evidenceLink(source, sourceUrl)}</dd></div>
            </dl>
          </article>
        `;
      }).join("")}
    </div>
  `;
}

function renderRankedAlternatives(item) {
  const alternatives = rankSimilarMaterials(item);
  if (!alternatives.length) {
    return `<p class="profile-muted">${t("noAlternativeMaterials")}</p>`;
  }

  return `
    <div class="similar-grid ranked-alternatives">
      ${alternatives
        .map(
          (entry, index) => `
            <button class="similar-card ranked-alternative" type="button" data-profile-id="${escapeAttribute(entry.material.id)}">
              <span>#${index + 1} ${escapeHtml(entry.material.abbr)} · ${state.recommendationResult?.query ? t("matchScore") : t("similarityScore")} ${entry.score}</span>
              <strong>${escapeHtml(materialName(entry.material))}</strong>
              <small>${escapeHtml(materialCategory(entry.material))}</small>
            </button>
          `
        )
        .join("")}
    </div>
  `;
}

function getCopilotContext() {
  // Selecting a detail supersedes the first result, including while it is loading.
  if (state.selectedMaterialId && state.activeMaterial?.id !== state.selectedMaterialId) {
    return { item: null, candidate: null };
  }
  const item = state.activeMaterial || state.recommendations[0]?.material || null;
  return { item, candidate: item ? getScoredRecommendationForMaterial(item) : null };
}

let copilotScope = {};
function updateCopilotContext() {
  const { item, candidate } = getCopilotContext();
  const result = state.recommendationResult;
  if (copilotScope.item !== item || copilotScope.result !== result || copilotScope.language !== state.language) {
    copilotScope = { item, result, language: state.language };
    state.copilotMessages = [];
    renderCopilotMessages();
  }
  if (!elements.copilotContext) return;
  const score = candidate?.bucket === "verified" && isVerifiedCatalogGrade(item) && !rejectedForCurrentRequest(item)
    ? ` · ${t("copilotScore")} ${candidate.score}` : "";
  elements.copilotContext.textContent = item
    ? `${t("copilotContextPrefix")}: ${materialName(item)} [${item.id}]${score}`
    : t("copilotContextEmpty");
}

function renderCopilotRoute() {
  rerenderActiveAnalysis();
  updateCopilotContext();
}

function detectCopilotIntent(prompt) {
  if (/source|citation|reference|literature|datasheet|test method|test standard|specimen|文献|来源|引用|出处|数据表|测试方法|试验方法|测试标准|试样条件/i.test(prompt)) return "evidence";
  if (/alternative|similar|replace|substitute|替代|相似|备选|换/i.test(prompt)) return "alternatives";
  if (/limitation|weakness|risk|disadvantage|缺点|限制|风险|不足|弱点/i.test(prompt)) return "limitations";
  if (/why|recommend|推荐|为什么|为何|原因/i.test(prompt)) return "why";
  if (/advantage|benefit|优点|优势|好处|强项/i.test(prompt)) return "advantages";
  if (/典型用途|用途|应用|用在哪|用来做|做什么|适合做|applications?|\buses?\b|used for/i.test(prompt)) return "uses";
  if (/overview|snapshot|profile|evaluate|概览|概况|简介|介绍|评估/i.test(prompt)) return "overview";
  return "unknown";
}

function copilotPropertyKeys(text) {
  text = text.normalize("NFKC");
  const keys = [];
  if (/\bhdt(?![a-z])|\biso\s*75\b|\bastm\s*d\s*648\b|heat deflection|heat distortion|temperature of deflection under load|热变[形型]|载荷|负荷/i.test(text)) keys.push("hdt");
  if (/\btg\b|glass transition|玻璃化/i.test(text)) keys.push("glass_transition_temperature");
  if (/\btm\b|melting|熔点|熔融/i.test(text)) keys.push("melting_temperature");
  if (/continuous[- ]use|service temperature|连续使用|长期使用/i.test(text) ||
      (!keys.length && /temperature|\btemp\b|温度|耐温|耐热|耐多少度/i.test(text))) keys.push("continuous_use_temperature");
  // Consume the full yield term first. A separate tensile term can still be asked alongside it.
  const strengthText = text.normalize("NFKC").replace(/[-_\s]+/g, " ")
    .replace(/\b(stress|strength) ?\/ ?(?:strength|stress)\b/gi, "$1");
  const otherTerms = window.MatFinderAI.removeYieldStrengthTerms(strengthText);
  if (otherTerms !== strengthText) keys.push("yield_strength");
  if (/\btensile (?:strength|stress)\b|(?:拉伸|抗拉) *(?:应力|强度)|^\s*tensile\s*[?？]?\s*$/i.test(otherTerms)) {
    keys.push("tensile_strength");
  }
  if (/density|密度/i.test(text)) keys.push("density");
  return keys;
}

function copilotSourceLabel(source = {}) {
  const title = source.sourceTitle || source.source_title;
  const url = documentSourceUrl({ sourceTitle: title, sourceUrl: source.sourceUrl || source.source_url, sourcePage: source.sourcePage });
  return [title, url, documentReference(source, url),
    title && url ? null : keyedText("Source incomplete", "来源缺失或不完整")].filter(Boolean).join(" · ");
}

function copilotQualityIssues(item) {
  return (item.data_quality?.issues || []).map(entry => entry[state.language] || entry.code).filter(Boolean);
}

function buildCopilotEvidenceAnswer(item) {
  const sources = [...(item.sources || []), ...(item.evidence?.identity?.sources || [])];
  for (const claims of Object.values(item.evidence?.properties || {})) {
    if (Array.isArray(claims)) {
      for (const claim of claims) if (claim?.source) sources.push(claim.source);
    }
  }
  const labels = [...new Set(sources.filter(Boolean).map(copilotSourceLabel))];
  const issues = copilotQualityIssues(item);
  return [
    dataQualityMeta(item).label,
    ...issues,
    labels.length ? copilotLineList(labels) : keyedText("No sources attached.", "未附来源记录。"),
    keyedText("Ask about a property for its specific test conditions.", "可指定物性查询对应的标准和测试条件。")
  ].join("\n");
}

function normalizeHdtText(text) {
  return String(text ?? "").normalize("NFKC").toLowerCase()
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/\biso\s*75\s*-\s*1\s*[,/]\s*-\s*2\b/g, "iso 75-1/-2")
    .replace(/\biso\s*75\s*-\s*2([a-z])?\b/g, (_, method) => method ? "iso 75-2 " + method : "iso 75-2")
    .replace(/\bhdt(?=[\d.])/g, "hdt ");
}

// A standard number identifies a test, not a pressure. Retain it as a
// constraint, and leave unrecognised numbers for the ambiguity check.
function copilotHdtTest(text, evidence = false) {
  const normalized = normalizeHdtText(text);
  const named = window.MatFinderAI.hdtMethod(normalized.replace(/[,;](?=\s*[a-z]\b)/g, " "));
  const standards = new Set();
  let input = normalized.replace(/\b(?:iso\s*75(?:-1\/-2|-2)?(?::\d{4})?|astm\s*d\s*648)\b/g, citation => {
    standards.add(citation.replace(/\s/g, ""));
    return " ";
  }).replace(/(?<!\d),(?=\d)/g, " ").replace(/(?<![\d.,])0,(\d+)(?![\d.,])/g, "0.$1");
  const [standard] = standards;
  if (standards.size > 1 || named?.invalid || (named && standard === "astmd648") ||
      /\b[abc]\s*[,;]\s*(?:method\s*)?[abc]\b/.test(normalized)) return null;
  if (evidence) {
    input = input.replace(/\d+(?:\.\d+)?\s*(?:mm\b|毫米|(?:°|deg)\s*c\b)/g, " ");
  }
  const loads = new Set();
  let invalid = false;
  const pressure = /(?<![a-z\d.,])(\d+(?:\.\d+)?|\.\d+)\s*(gpa|mpa|kpa|pa|[吉兆千]?帕(?:斯卡)?|n\s*\/\s*mm\^?2|bars?|巴)(?![a-z\d^])/g;
  const rest = input.replace(pressure, (raw, amount, unit, offset) => {
    const prefix = input.slice(0, offset);
    if (/[+~±<>=≠≤≥-]\s*$/.test(prefix) ||
        /^\s*(?:\/(?!\s*\d)|per\b|每|[·⋅]|(?:s|sec|min|h)\s*\^?-\s*1)/.test(input.slice(offset + raw.length))) invalid = true;
    const exponent = /^(?:gpa|吉)/.test(unit) ? 3 : /^(?:kpa|千)/.test(unit) ? -3
      : /^(?:pa|帕)/.test(unit) ? -6 : /^(?:bar|巴)/.test(unit) ? -1 : 0;
    const load = Number(amount + "e" + exponent);
    if (!Number.isFinite(load) || load <= 0) invalid = true;
    loads.add(load);
    return " ";
  });
  if (invalid || /\d|[±<>=≠≤≥~]|\b(?:[mgk]?pa|bars?|psi)\b|[吉兆千]?帕/.test(rest) ||
      /(?:不低于|不高于|不超过|至少|至多|大于|小于|低于|高于|超过|近似|约|非|不是|以上|以下)|\b(?:not|about|approximately|below|above|over|at least|at most|up to|less than|greater than)\b/.test(rest)) {
    return null;
  }
  const [loadMpa] = loads;
  if (loads.size > 1 || (named && loadMpa != null && loadMpa !== named.loadMpa)) return null;
  // A method may specify a requested load, but cannot fill a missing reading.
  return { standard, named, loadMpa: loadMpa ?? (evidence ? undefined : named?.loadMpa) };
}

function copilotHdtStandardMatches(actual, requested) {
  if (!requested || requested === actual) return true;
  if (!actual) return false;
  const [part, year] = requested.split(":");
  const [recorded, edition] = actual.split(":");
  if (year && year !== edition) return false;
  return part === recorded || (part === "iso75" && recorded.startsWith("iso75-")) ||
    (part === "iso75-2" && recorded === "iso75-1/-2");
}

function copilotHdtMatches(claim, request) {
  const test = copilotHdtTest(claim.testStandard, true);
  const reading = copilotHdtTest(claim.testCondition, true);
  if (!test || !reading?.loadMpa || (test.loadMpa && test.loadMpa !== reading.loadMpa) ||
      (request.loadMpa && request.loadMpa !== reading.loadMpa) ||
      !copilotHdtStandardMatches(test.standard, request.standard) ||
      !copilotHdtStandardMatches(test.standard, reading.standard)) return false;
  const specimen = window.MatFinderAI.hdtMethod(normalizeHdtText(claim.specimen));
  const methods = [request.named, test.named, reading.named, specimen].filter(Boolean);
  if (!methods.length) return true;
  if (methods.some(m => m.invalid || m.loadMpa !== reading.loadMpa)) return false;
  return window.MatFinderAI.matchesHdtMethod({
    ...claim, testStandard: normalizeHdtText(claim.testStandard)
  }, methods[0].method);
}

function copilotPropertyAnswer(item, key, question) {
  const [, en, zh] = propertyEvidenceDefinitions.find(([id]) => id === key);
  const label = keyedText(en, zh);
  const { warning, lines } = propertyEvidenceSummary(item, key, question);
  return warning ? `${label} · ${warning}` : `${label}\n${copilotLineList(lines)}`;
}

function propertyEvidenceSummary(item, key, question = "") {
  const projection = item.propertyProjections?.[key];
  let claims = matchingPropertyClaims(item, key);
  const request = key === "hdt" ? copilotHdtTest(question) : {};
  if (!request) {
    return { warning: keyedText("Specify one exact HDT load with its pressure unit.",
      "请指定一个准确的 HDT 载荷并注明压力单位。") };
  }
  const specified = request.standard || request.loadMpa;
  if (specified) claims = claims.filter(claim => copilotHdtMatches(claim, request));
  if (projection?.projectionState === "conflicting" ||
      claims.some(claim => claim.conflictStatus && claim.conflictStatus !== "none")) {
    return { warning: keyedText("Conflicting evidence. Check details.", "证据冲突，请核对详情。") };
  }
  const missing = keyedText("Insufficient evidence", "证据不足");
  if (!claims.length || projection?.sourceState === "blocked" || item.data_quality?.level === "quarantined") {
    return { warning: request.loadMpa ? `${request.loadMpa} MPa · ${missing}` : missing };
  }
  const lines = claims.map(claim => {
    const source = claim.source || {};
    if (claim.verificationStatus === "quarantined" || claim.confidenceLevel === "quarantined" ||
        source.sourceType === "generated" || !String(claim.value ?? "").trim() || !claim.unit) return missing;
    if (key === "yield_strength" && !window.MatFinderAI.validYieldMeasurement(claim)) return missing;
    const condition = claim.testCondition;
    if (key === "hdt" && !specified && !copilotHdtMatches(claim, request)) {
      return keyedText("Load unconfirmed", "载荷待核");
    }
    const gaps = [
      !claim.testStandard && keyedText("Standard missing", "缺少测试标准"),
      !condition && keyedText("Condition missing", "缺少测试条件")
    ].filter(Boolean);
    const reference = gaps.length || !isVerifiedCatalogGrade(item) || !window.MatFinderAI.claimIsVerifiable(claim, key) ||
      !["high", "medium"].includes(claim.confidenceLevel) ||
      !["typical", "minimum", "maximum"].includes(claim.valueType);
    return [reference ? keyedText("Reference only", "仅供参考") : projectionVerificationLabel(claim.verificationStatus),
      evidenceMeasurement(claim, `${claim.value} ${claim.unit}`), claim.valueType && displayStatus(claim.valueType),
      evidenceStandard(claim, claim.testStandard), condition, ...gaps,
      claim.evidenceId, claim.evidenceVersion && `v${claim.evidenceVersion}`, copilotSourceLabel(source)].filter(Boolean).join(" · ");
  });
  if (key === "yield_strength" && claims.length > 1 && !lines.includes(missing)) {
    const contexts = new Set(claims.map(c => JSON.stringify([c.testStandard, c.testCondition, c.unit, c.valueType])));
    if (contexts.size > 1) lines.unshift(keyedText(
      "Multiple test conditions, units or value types. Read each record separately.",
      "测试条件、单位或数值类型不同，请分别查看各条记录。"));
    else if (new Set(claims.map(c => c.value)).size > 1) lines.unshift(keyedText(
      "Multiple reported values. No single value selected.", "存在多个报告值，未选取单一数值。"));
  }
  return { lines };
}

function copilotLineList(items) {
  return items.filter(Boolean).map(item => `- ${item}`).join("\n");
}

function formatCopilotAlternatives(item) {
  const alternatives = rankSimilarMaterials(item);
  if (!alternatives.length) return [t("noAlternativeMaterials")];
  return alternatives.map(({ material, score }) =>
    `${materialName(material)} [${material.id}] · ${state.recommendationResult?.query ? t("matchScore") : t("similarityScore")} ${score}`);
}

function buildCopilotAnswer(prompt) {
  const { item, candidate } = getCopilotContext();
  if (!item) return t("copilotNoContext");
  const heading = `${materialName(item)} [${item.id}]\n`;
  const intent = detectCopilotIntent(prompt);
  const props = copilotPropertyKeys(prompt);
  const warnings = recommendationLimitations(candidate);
  if (rejectedForCurrentRequest(item) || candidate?.bucket === "rejected") {
    return heading + [keyedText("Rejected for this request.", "本次需求已排除此记录。"),
      ...warnings, ...copilotQualityIssues(item)].join("\n");
  }
  if (!isVerifiedCatalogGrade(item)) {
    return heading + keyedText("Reference only. Selection is unavailable.", "仅可查看证据，当前记录不可用于推荐。")
      + "\n" + buildCopilotEvidenceAnswer(item);
  }
  if (props.length) {
    const lines = props.map(key => copilotPropertyAnswer(item, key, prompt));
    if (props.includes("glass_transition_temperature") || props.includes("melting_temperature")) {
      lines.push(keyedText("Tg describes glass transition and Tm describes melting. Neither determines continuous use temperature.",
        "Tg 表示玻璃化转变温度，Tm 表示熔融温度。两者均不能替代连续使用温度。"));
    }
    return heading + lines.join("\n");
  }
  if (intent === "evidence") return heading + buildCopilotEvidenceAnswer(item);
  if (intent === "unknown") {
    return heading + keyedText("No rule covers this question. Ask about a listed property or application.",
      "现有规则无法判断此问题，请询问已列出的物性或用途。");
  }
  const uses = materialUses(item).join(state.language === "zh" ? "、" : ", ");
  const applications = `${t("typicalUses")} · ${uses || t("notSpecified")}`;
  const reasons = decisionReasons(candidate);
  const pending = candidate?.bucket === "potential" ? keyedText("Pending review", "待核") : null;
  let lines;
  if (intent === "why") {
    lines = candidate ? [pending, ...reasons, ...warnings] : [t("copilotNoRecommendation")];
  } else if (intent === "advantages") {
    lines = [pending, ...reasons, ...(item.advantages || [])];
  } else if (intent === "limitations") {
    lines = [pending, ...warnings, ...(item.disadvantages || []), ...copilotQualityIssues(item)];
  } else if (intent === "alternatives") {
    lines = formatCopilotAlternatives(item);
  } else if (intent === "uses") {
    lines = [applications];
  } else {
    lines = [pending, applications, copilotPropertyAnswer(item, "continuous_use_temperature", prompt)];
  }
  const title = { why: "copilotWhyTitle", advantages: "copilotAdvantagesTitle", limitations: "copilotLimitationsTitle",
    alternatives: "copilotAlternativesTitle", overview: "copilotOverviewTitle" }[intent];
  return [heading.trim(), title && t(title), copilotLineList([...new Set(lines)]) || t("notSpecified"),
    t("copilotSourceNote")].filter(Boolean).join("\n");
}

function askCopilot(prompt) {
  updateCopilotContext();
  const question = prompt || t("copilotDefaultQuestion");
  state.copilotMessages.push({ role: "user", text: question });
  state.copilotMessages.push({ role: "assistant", text: buildCopilotAnswer(question) });
  state.copilotMessages = state.copilotMessages.slice(-8);
  renderCopilotMessages();
}

function renderCopilotMessages() {
  if (!elements.copilotMessages) return;

  if (!state.copilotMessages.length) {
    elements.copilotMessages.innerHTML = `<p class="recommendation-empty">${t("copilotEmpty")}</p>`;
    return;
  }

  elements.copilotMessages.innerHTML = state.copilotMessages
    .slice(-8)
    .map(
      (message) => `
        <article class="copilot-message ${message.role === "user" ? "is-user" : "is-assistant"}">
          ${escapeHtml(message.text).replace(/\n/g, "<br>")}
        </article>
      `
    )
    .join("");
  elements.copilotMessages.scrollTop = elements.copilotMessages.scrollHeight;
}

function renderScoringList(items) {
  const list = items.length ? items : [t("notSpecified")];
  return renderProfileList(list);
}

function renderRecommendationDetail(item) {
  const candidate = getScoredRecommendationForMaterial(item);
  const hasRecommendationContext = Boolean(candidate);
  const scoringReasons = decisionReasons(candidate);
  const warningsAndLimitations = recommendationLimitations(candidate);
  const summaryFor = (language) => hasRecommendationContext
    ? buildRecommendationSummary(candidate.material, candidate, language)
    : buildMaterialSummary(item, language);
  const scoreCard = hasRecommendationContext
    ? `
      <div class="detail-score-card">
        <span>${state.language === "zh" ? "证据评分" : "Evidence score"}</span>
        <strong>${escapeHtml(candidate.score)}</strong>
        <small>${escapeHtml(decisionLabel(candidate))}</small>
      </div>
    `
    : `
      <div class="detail-score-card is-pending">
        <span>${t("matchStatusTitle")}</span>
        <strong class="detail-status-value">${t("matchStatusPendingValue")}</strong>
        <small>${t("matchStatusPendingHelper")}</small>
      </div>
    `;
  const contextSections = hasRecommendationContext
    ? `
      <div class="profile-grid">
        <section class="profile-section">
          <h3>${t("matchReasons")}</h3>
          ${renderScoringList(scoringReasons)}
        </section>
        <section class="profile-section">
          <h3>${t("riskLimitations")}</h3>
          ${renderScoringList([...new Set(warningsAndLimitations)])}
        </section>
      </div>
    `
    : `
      <div class="profile-grid">
        <section class="profile-section">
          <h3>${t("advantages")}</h3>
          ${renderProfileList(materialAdvantageList(item))}
        </section>
        <section class="profile-section">
          <h3>${t("processingMethods")}</h3>
          ${renderProfileList(item.processing_methods?.length ? item.processing_methods : [t("notSpecified")])}
        </section>
      </div>
    `;

  elements.detailContent.innerHTML = `
    <div class="profile-hero recommendation-detail-hero">
      <div>
        <span class="category">${escapeHtml(materialCategory(item))}</span>
        <span class="quality-badge is-${dataQualityMeta(item).tone}">${escapeHtml(dataQualityMeta(item).label)}</span>
        <p class="result-label">${hasRecommendationContext ? t("recommendationExplanation") : t("materialProfile")}</p>
        <h2>${escapeHtml(materialName(item))} (${escapeHtml(item.abbr)})</h2>
        <p class="summary">${hasRecommendationContext ? escapeHtml(item.id) : escapeHtml(materialSummary(item))}</p>
      </div>
      ${scoreCard}
    </div>

    <section class="profile-section detail-summary-section">
      <h3>${hasRecommendationContext ? t("recommendationSummary") : t("materialSummaryHeading")}</h3>
      <p>${escapeHtml(summaryFor(state.language))}</p>
      ${item.data_quality?.level === "quarantined"
        ? `<p class="recommendation-action-blocked">${state.language === "zh" ? "该记录已隔离，禁止 AI 分析。" : "This record is quarantined; AI analysis is blocked."}</p>`
        : `<div class="profile-actions">
            <button class="secondary-context-button" type="button" data-ask-copilot>${t("askCopilot")}</button>
          </div>`}
    </section>

    <div data-analysis-slot></div>

    <div class="explanation-grid">
      <section class="profile-section">
        <h3>${t("chineseExplanation")}</h3>
        <p lang="zh-CN">${escapeHtml(summaryFor("zh"))}</p>
      </section>
      <section class="profile-section">
        <h3>${t("englishExplanation")}</h3>
        <p lang="en">${escapeHtml(summaryFor("en"))}</p>
      </section>
    </div>

    ${contextSections}

    ${hasRecommendationContext ? `
      <section class="profile-section">
        <h3>${state.language === "zh" ? "逐项要求验证" : "Requirement-by-requirement verification"}</h3>
        ${decisionContext(state.recommendationResult)}
        ${renderRequirementEvidenceTable(candidate.requirementResults || [])}
      </section>
    ` : ""}

    ${renderDataQuality(item)}

    <section class="profile-section">
      <h3>${t("typicalUses")}</h3>
      ${renderProfileList(materialUses(item))}
    </section>

    <section class="profile-section">
      <h3>${t("keyProperties")}</h3>
      ${renderPropertyEvidence(item)}
    </section>

    ${rejectedForCurrentRequest(item) ? "" : `<section class="profile-section">
      <h3>${hasRecommendationContext ? t("alternativeMaterials") : t("similarMaterials")}</h3>
      ${renderRankedAlternatives(candidate?.material || item)}
    </section>`}

    <section class="profile-section">
      <h3>${state.language === "zh" ? "材料身份来源" : "Material identity sources"}</h3>
      ${renderIdentityEvidence(item)}
    </section>

    <section class="profile-section">
      <h3>${state.language === "zh" ? "独立认证证据" : "Independent certification evidence"}</h3>
      ${renderCertificationEvidence(item)}
    </section>
  `;

  elements.detailContent.querySelectorAll("[data-profile-id]").forEach((button) => {
    button.addEventListener("click", () => showDetail(button.dataset.profileId));
  });
  elements.detailContent.querySelector("[data-ask-copilot]")?.addEventListener("click", () => {
    closeDetail();
    setRoute("copilot");
  });
  // One panel follows the active material and returns to Copilot on close.
  elements.detailContent.querySelector("[data-analysis-slot]").append(elements.analysisPanel);

  if (!elements.detailDialog.open) {
    elements.detailDialog.showModal();
  }
}

function familyDisplayName(family) {
  return window.MatFinderPolymerFamilies.familyDisplayName(family, state.language);
}

function renderFamilySearchResults() {
  if (!elements.familySearchResults) return;
  if (!polymerFamilies.length && optionalLoads.families.status !== "ready") {
    if (optionalLoads.families.status === "loading") {
      elements.familySearchResults.textContent = t("catalogLoading");
    }
    return;
  }
  elements.familySearchResults.removeAttribute("aria-busy");
  const matches = polymerFamilies.filter((family) =>
    window.MatFinderPolymerFamilies.matchesFamily(family, state.query)
  );
  elements.familySearchResults.innerHTML = matches.length
    ? matches.map((family) => `
      <article class="family-card">
        <span class="entity-badge">${escapeHtml(t("polymerFamiliesLabel"))}</span>
        <h3>${escapeHtml(familyDisplayName(family))}</h3>
        <p>${escapeHtml(state.language === "zh" ? family.description.zh : family.description.en)}</p>
        <p class="family-warning">${escapeHtml(t("familyTypicalWarning"))}</p>
        <button type="button" data-family-route="${escapeAttribute(family.familyId)}"
          aria-label="${escapeAttribute(t("openLearningPages") + " · " + familyDisplayName(family))}">${escapeHtml(t("openLearningPages"))}</button>
      </article>
    `).join("")
    : `<p class="recommendation-empty">${escapeHtml(t("noMatches"))}</p>`;
  elements.familySearchResults.querySelectorAll("[data-family-route]").forEach((button) => {
    button.addEventListener("click", () => setRoute("families", { family: button.dataset.familyRoute }));
  });
}

function renderFamilyStudies(id) {
  const zh = state.language === "zh";
  const studies = window.MatFinderPolymerFamilies.familyStudies(id, state.language);
  if (!studies.length) return "";
  return `
    <section class="family-studies">
      <h3>${zh ? "研究样品对照" : "Research sample comparisons"}</h3>
      <p>${zh ? "仅用于理解试验差异，不代表家族典型范围，也不参与工程选材。"
        : "For learning only. These samples do not establish family ranges and are excluded from grade matching."}</p>
      ${studies.map(study => {
        const location = zh ? study.location.replace(/Tables? /, "表 ").replace("Figure ", "图 ") : study.location;
        return `<details class="family-study">
          <summary>${escapeHtml(study.title)}</summary>
          <p class="study-context">${escapeHtml(study.context)}</p>
          <table aria-label="${escapeAttribute(study.title)}">
            <thead><tr>${study.columns.map(col => `<th scope="col">${escapeHtml(col)}</th>`).join("")}</tr></thead>
            <tbody>${study.rows.map(([sample, ...cells]) => `<tr><th scope="row">${escapeHtml(sample)}</th>${
              cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
          </table>
          <p class="study-source">${escapeHtml(study.authors)} · ${escapeHtml(location)} ·
            <a href="https://doi.org/${escapeAttribute(study.doi)}" rel="noreferrer">DOI ${escapeHtml(study.doi)}</a><br>
            ${zh ? "据原文选取、翻译并整理" : "Selected and adapted from the original"} ·
            <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer">CC BY 4.0</a>
          </p>
        </details>`;
      }).join("")}
    </section>`;
}

function renderFamilyLearningPages() {
  if (!elements.familyLearningGrid) return;
  const { thermalTerms, familyTerm, propertyName, familyRanges } = window.MatFinderPolymerFamilies;
  const zh = state.language === "zh";
  const list = (items) => items.map(item => `<li>${escapeHtml(familyTerm(item, state.language))}</li>`).join("");
  const sections = [
    ["advantages", zh ? "优点" : "Advantages"],
    ["limitations", zh ? "局限" : "Limitations"],
    ["commonApplications", zh ? "常见应用" : "Common applications"],
    ["processingMethods", zh ? "加工方式" : "Processing methods"],
    ["modificationMethods", zh ? "增强或改性" : "Enhancement and modification"]
  ];
  elements.familyLearningGrid.innerHTML = polymerFamilies.map((family) => {
    const missing = [];
    const typicalRows = familyRanges(family).map(({ propertyKey, reviewed }) => {
      const name = propertyName(propertyKey, state.language);
      if (!reviewed) {
        missing.push(name);
        return "";
      }
      return `<li><strong>${escapeHtml(name)}</strong> ${escapeHtml(reviewed.value)}
        <p>${escapeHtml(reviewed.context)}</p>
        <a href="${escapeAttribute(reviewed.url)}" rel="noreferrer">${escapeHtml(reviewed.title)}</a></li>`;
    }).join("");
    const pending = missing.length ? `
      <p class="family-ranges-pending"><strong>${zh ? "尚未收录经复核的范围" : "No reviewed range recorded"}</strong>
      <br>${escapeHtml(missing.join(zh ? "、" : ", "))}</p>` : "";
    // Only turn reviewed local guide URLs into links. Never follow arbitrary
    // URLs from a stale or malformed catalog response.
    const local = window.MatFinderPolymerFamilies.families.find(item => item.familyId === family.familyId);
    const guides = local?.learningSources || [];
    const learningSources = guides.map(source => `<li>
      <a href="${escapeAttribute(source.sourceUrl)}" rel="noreferrer">${escapeHtml(source.sourceTitle)}</a></li>`).join("");
    return `
      <article class="family-learning-card" id="${escapeAttribute(family.familyId)}">
        <div class="card-head">
          <div>
            <span class="entity-badge">${escapeHtml(familyTerm(family.polymerType, state.language))}</span>
            <h2 tabindex="-1">${escapeHtml(familyDisplayName(family))}</h2>
          </div>
          <span class="quality-badge is-low">${family.verificationStatus === "verified"
            ? (zh ? "学习资料已复核" : "Learning material reviewed")
            : (zh ? "学习资料待复核" : "Learning material awaiting review")}</span>
        </div>
        <p>${escapeHtml(state.language === "zh" ? family.description.zh : family.description.en)}</p>
        <div class="family-learning-columns">
          <section><h3>${zh ? "典型性能范围" : "Typical property ranges"}</h3>
            ${typicalRows ? `<ul>${typicalRows}</ul>` : ""}${pending}</section>
          ${sections.map(([key, label]) => `<section><h3>${label}</h3><ul>${list(family[key])}</ul></section>`).join("")}
        </div>
        ${renderFamilyStudies(family.familyId)}
        <section class="thermal-term-grid">
          ${Object.values(thermalTerms).map((term) => `
            <div><strong>${escapeHtml(term.label)}</strong><p>${escapeHtml(zh ? term.zh : term.en)}</p></div>
          `).join("")}
        </section>
        <section class="family-guide">
          <h3>${zh ? "热分析参考资料" : "Thermal analysis references"}</h3>
          <ul>${learningSources || `<li>${escapeHtml(t("familySourcesPending"))}</li>`}</ul>
        </section>
        <p class="family-warning">${escapeHtml(t("familyTypicalWarning"))}</p>
      </article>
    `;
  }).join("");
  if (state.route !== "families") return;
  const target = new URLSearchParams(window.location.search).get("family");
  if (!target || !polymerFamilies.some(family => family.familyId === target)) return;
  const heading = document.getElementById(target)?.querySelector("h2");
  if (heading && elements.familyLearningGrid.contains(heading)) {
    window.requestAnimationFrame(() => {
      if (!heading.isConnected || state.route !== "families") return;
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }
}

function renderPilotStatus() {
  if (!elements.pilotStatusGrid || !elements.pilotPlanGrid) return;
  elements.pilotStatusGrid.innerHTML = Object.entries(pilotStatus.counts || {}).map(([status, count]) => `
    <div class="catalog-stat">
      <span>${escapeHtml(displayStatus(status))}</span>
      <strong>${Number(count) || 0}</strong>
    </div>
  `).join("");
  elements.pilotPlanGrid.innerHTML = (pilotStatus.slots || []).map((slot) => `
    <article class="family-card">
      <span class="entity-badge">${escapeHtml(slot.materialFamily)}</span>
      <h3>${escapeHtml(slot.slotId)}</h3>
      <p>${escapeHtml(displayStatus(slot.status))}</p>
      <small>${state.language === "zh" ? "仅为录入流程位置，不是商业牌号。" : "Planning slot only; not a commercial grade."}</small>
    </article>
  `).join("");
}

function renderAuditSummary() {
  if (!elements.auditStatsGrid) return;
  const definitions = [
    ["legacyMaterialRecords", state.language === "zh" ? "旧材料记录" : "Legacy material records"],
    ["legacyPropertyRecords", state.language === "zh" ? "旧物性记录" : "Legacy property records"],
    ["generatedRecords", state.language === "zh" ? "生成记录" : "Generated records"],
    ["quarantinedRecords", state.language === "zh" ? "隔离证据记录" : "Quarantined evidence records"],
    ["quarantinedMaterialRecords", state.language === "zh" ? "隔离材料记录" : "Quarantined material records"],
    ["outOfScopeRecords", state.language === "zh" ? "范围外记录" : "Out-of-scope records"]
  ];
  elements.auditStatsGrid.innerHTML = definitions.map(([key, label]) => `
    <div class="catalog-stat">
      <span>${escapeHtml(label)}</span>
      <strong>${Number(auditSummary[key]) || 0}</strong>
    </div>
  `).join("");
}

function sameCatalogGeneration(left, right) {
  return left && right && left.formatVersion === 1 && right.formatVersion === 1 &&
    /^[a-f0-9]{64}$/.test(left.datasetDigest) && /^[a-f0-9]{64}$/.test(left.policyDigest) &&
    left.datasetDigest === right.datasetDigest && left.policyDigest === right.policyDigest;
}

function reconcileCatalogStats() {
  if (pendingCatalogStats) {
    catalogLayerStats = pendingCatalogStats;
    pendingCatalogStats = null;
  }
  const fields = ["polymerFamilies", "verifiedCommercialGrades", "verifiedPropertyDataPoints",
    "materialsAwaitingVerification"];
  if (!catalogLayerStats) return;
  if (!sameCatalogGeneration(catalogPageGeneration, catalogLayerStats.generation) ||
      !fields.every((key) => Number.isSafeInteger(catalogLayerStats[key]) && catalogLayerStats[key] >= 0) ||
      !Number.isSafeInteger(catalogLayerStats.verifiedCommercialGrades + catalogLayerStats.materialsAwaitingVerification)) {
    catalogLayerStats = null;
    optionalLoads.stats.status = "error";
  }
}

function catalogMatchCount() {
  if (catalogLoadError) return t("unavailable");
  return catalogInitializing || catalogQueryResetPending ? t("catalogLoading") : materialCatalogTotal;
}

function renderCatalogStats() {
  // The v1 artifact partitions the full catalog. The filtered total comes only from /api/materials.
  const display = (key) => {
    if (key === "matches") return catalogMatchCount();
    if (!catalogLayerStats) return t("unavailable");
    if (key === "catalogTotal") return catalogLayerStats.verifiedCommercialGrades + catalogLayerStats.materialsAwaitingVerification;
    return catalogLayerStats[key];
  };
  for (const [element, key] of [
    ["totalCount", "catalogTotal"], ["homeFamilyCount", "polymerFamilies"],
    ["homeVerifiedGradeCount", "verifiedCommercialGrades"], ["homeVerifiedPropertyCount", "verifiedPropertyDataPoints"],
    ["homeAwaitingCount", "materialsAwaitingVerification"], ["aboutMaterialCount", "catalogTotal"],
    ["aboutCategoryCount", "polymerFamilies"]
  ]) if (elements[element]) elements[element].textContent = display(key);
  if (!elements.catalogStats) return;
  elements.catalogStats.innerHTML = [
    ["catalogTotalMaterials", "catalogTotal"], ["statVerifiedGrades", "verifiedCommercialGrades"],
    ["statAwaitingVerification", "materialsAwaitingVerification"], ["statPolymerFamilies", "polymerFamilies"],
    ["statVerifiedProperties", "verifiedPropertyDataPoints"], ["catalogMatches", "matches"]
  ].map(([label, key]) => `<div class="catalog-stat" data-stat="${key}"><span>${t(label)}</span><strong>${display(key)}</strong></div>`).join("");
}

function isVerifiedCatalogGrade(item) {
  const quality = item.data_quality;
  return quality?.recommendation_eligible === true && !quality.reference_only &&
    ["high", "medium"].includes(quality.level);
}

function renderCatalogHeading() {
  const loading = (catalogInitializing || catalogQueryResetPending) && !catalogLoadError;
  const pageReady = !loading && !catalogLoadError && materials.length > 0;
  elements.resultTitle.textContent = `${t("catalogMatches")} · ${catalogMatchCount()}`;
  const verified = materials.filter(isVerifiedCatalogGrade).length;
  const partial = materials.some(item => item.data_quality?.level === "medium" && isVerifiedCatalogGrade(item));
  const quarantined = materials.some(item => item.data_quality?.level === "quarantined");
  elements.catalogPageSummary.hidden = !pageReady;
  elements.catalogPageSummary.textContent = pageReady ? [
    `${t("catalogPage")} ${materials.length}`,
    `${t(partial ? "catalogWithPartial" : "catalogVerified")} ${verified}`,
    `${t(quarantined ? "catalogWithQuarantine" : "catalogPending")} ${materials.length - verified}`
  ].join(" · ") : "";
  elements.activeFilters.hidden = loading;
  elements.materialsGrid.hidden = loading;
  elements.emptyState.hidden = loading || pageReady;
  const hasFilters = state.query || state.category !== "all" || state.property !== "all" || state.domain !== "all" ||
    state.minTemp !== DEFAULT_MIN_TEMP || state.minStrength !== DEFAULT_MIN_STRENGTH || state.recyclableOnly;
  elements.emptyState.textContent = catalogLoadError ? t("unavailable") : hasFilters ? t("noMatches") : t("noCatalogGrades");
}

function renderRangeValues() {
  for (const [control, output, value, initial, unit] of [
    [elements.tempRange, elements.tempOutput, state.minTemp, DEFAULT_MIN_TEMP, "°C"],
    [elements.strengthRange, elements.strengthOutput, state.minStrength, DEFAULT_MIN_STRENGTH, "MPa"]
  ]) {
    output.textContent = value === initial ? keyedText("Any", "不限") : `≥ ${value} ${unit}`;
    control.setAttribute("aria-valuetext", value === initial ? output.textContent :
      keyedText(`At least ${value} ${unit}`, `至少 ${value} ${unit}`));
  }
}

function render() {
  const needsMaterialGrid = state.route === "materials";
  renderRangeValues();
  elements.selectedCount.textContent = state.selected.size;
  renderCatalogStats();
  renderFamilySearchResults();
  renderPropertyFacets();
  renderDomainFacets();

  if (needsMaterialGrid) {
    const totalPages = Math.max(1, Math.ceil(materialCatalogTotal / state.materialsPageSize));

    renderCatalogHeading();
    renderChips();
    renderCards(materials);
    renderMaterialsPagination(materialCatalogTotal, totalPages);
  }

  if (state.route === "compare") {
    renderCompare();
    renderAiComparePanel();
  }
  if (state.route === "copilot") {
    updateCopilotContext();
  }
  renderRoute();
}

function marginOrderLabel(result, index) {
  const row = result.allGroups.verifiedMatches[0].requirementResults[index];
  return requirementLabel(row) + " " + window.MatFinderAI.describeNumeric(row.bound, state.language);
}

function rankingExplanation(result) {
  const rule = keyedText(
    "Evidence scores reflect requirement checks, sources and data quality. Equal scores share a rank. The default tie order uses grade ID.",
    "证据评分综合条件核对结果、来源和数据质量。同分并列，默认按牌号 ID 展示。");
  if (!result?.tieOrder?.startsWith("margin-")) return rule;
  const label = marginOrderLabel(result, Number(result.tieOrder.split("-").at(-1)));
  if (result.tieOrder.startsWith("margin-small-")) return rule + keyedText(
    " Verified ties show the smallest margin first for " + label + ". The closest limit across comparable measurements is used, then grade ID.",
    " 已验证组同分时按「" + label + "」余量从小到大展示。多条可比测量取离边界最近的余量，余量相同按牌号 ID 展示。");
  return rule + keyedText(
    " Verified ties show the largest margin first for " + label + ". The closest limit across comparable measurements is used, then grade ID.",
    " 已验证组同分时按「" + label + "」余量从大到小展示。多条可比测量取离边界最近的余量，余量相同按牌号 ID 展示。");
}

function renderRankingControls(result) {
  const options = result?.marginOptions || [];
  const partialReport = result?.groups?.verifiedMatches?.length && (result.groups.verifiedMatches.length < result.totals?.verified ||
    result.groups.potentialMatches?.length < result.totals?.potential);
  return `<p class="profile-muted" id="rankingHelp">${escapeHtml(rankingExplanation(result))}${partialReport ? keyedText(
    " The report includes displayed verified and pending entries. Expand a group before export to include more.",
    " 报告只收录当前显示的已验证和待核实条目。需要更多条目时，请展开后再导出。") : ""}</p>
    ${options.length ? `<label>${keyedText("Order verified ties by", "已验证组同分排序")}
      <select data-tie-order="verified" aria-describedby="rankingHelp">
        <option value="id">${keyedText("Grade ID", "牌号 ID")}</option>
        ${options.map(i => `<option value="margin-${i}" ${result.tieOrder === "margin-" + i ? "selected" : ""}>${escapeHtml(
          keyedText("Larger margin · ", "余量较大优先 · ") + marginOrderLabel(result, i))}</option>
          <option value="margin-small-${i}" ${result.tieOrder === "margin-small-" + i ? "selected" : ""}>${escapeHtml(
          keyedText("Smaller margin · ", "余量较小优先 · ") + marginOrderLabel(result, i))}</option>`).join("")}
      </select></label>` : ""}`;
}

function evidenceRankLabel(candidate, index) {
  return (candidate.tied ? keyedText("Tied ", "并列 ") : "") + (candidate.evidenceRank ?? index + 1);
}

function renderRecommendations(result = state.recommendationResult) {
  elements.recommendButton.disabled = catalogInitializing || catalogLoadError || coolingDown("candidates");
  if (catalogLoadError) {
    elements.recommendationResults.innerHTML = `<p class="recommendation-empty" role="alert">${state.language === "zh"
      ? "牌号目录加载失败，暂时无法推荐。请在页面上方重试，已输入的需求会保留。"
      : "The grade catalog could not be loaded. Retry above. Your requirements are preserved."}</p>`;
    elements.recommendationResults.setAttribute("aria-busy", "false");
    return;
  }
  elements.recommendationResults.setAttribute("aria-busy", String(state.recommendationLoading));
  if (state.recommendationLoading) {
    elements.recommendationResults.innerHTML = `<p class="recommendation-empty" role="status">${escapeHtml(t("generating"))}</p>`;
    return;
  }
  if (state.recommendationLoadError) {
    elements.recommendationResults.innerHTML = `<div class="recommendation-retry" role="alert"><span>${state.language === "zh"
      ? "推荐数据加载或评估失败，已保留需求，请重试。"
      : "Recommendation data could not be loaded or evaluated. Your requirements are preserved."}</span>
      <button type="button" data-retry-candidates="true" ${coolingDown("candidates") ? "disabled" : ""}>${retryLabel("candidates")}</button></div>`;
    elements.recommendationResults.querySelector("[data-retry-candidates]").addEventListener("click", runRecommendation);
    return;
  }
  const groups = result?.groups || {
    verifiedMatches: state.recommendations,
    potentialMatches: [],
    rejectedMaterials: []
  };
  const groupedCount = Object.values(groups).reduce((total, entries) => total + (entries?.length || 0), 0);
  if (!groupedCount) {
    renderRecommendationEmptyState(result);
    return;
  }

  const criteria = result?.criteria || state.recommendationCriteria;
  const criteriaText = criteria.length
    ? `${t("matchedRequirements")}: ${criteria.map(localizeTerm).join(state.language === "zh" ? "、" : ", ")}`
    : t("localDatasetMatch");
  elements.recommendationResults.innerHTML = `
    ${renderRecommendationSafetyBanner(result)}
    ${renderRequirementReview(result)}
    <div class="recommendation-results-header">
      <div>
        <p class="result-label">${t("recommendedMaterials")}</p>
        <h2>${escapeHtml(criteriaText)}</h2>
      </div>
      ${groups.verifiedMatches?.length ? `<button class="report-export-button" type="button" data-export-report>${t("exportReport")}</button>` : ""}
    </div>
    ${renderRankingControls(result)}
    ${renderRecommendationGroup(
      state.language === "zh" ? "已验证匹配" : "Verified Matches",
      groups.verifiedMatches || [],
      "verified"
    )}
    ${renderRecommendationGroup(
      state.language === "zh" ? "证据缺失的潜在匹配" : "Potential Matches with Missing Evidence",
      groups.potentialMatches || [],
      "potential"
    )}
    ${renderRecommendationGroup(
      state.language === "zh" ? "已拒绝材料" : "Rejected Materials",
      groups.rejectedMaterials || [],
      "rejected"
    )}
  `;

  elements.recommendationResults.querySelectorAll("[data-detail-id]").forEach((button) => {
    button.addEventListener("click", () => showDetail(button.dataset.detailId));
  });
  elements.recommendationResults.querySelectorAll("[data-compare-id]").forEach((button) => {
    button.addEventListener("click", () => {
      return toggleCompare(button.dataset.compareId);
    });
  });
  elements.recommendationResults.querySelector("[data-export-report]")?.addEventListener("click", exportMaterialSelectionReport);
  function showView(order, bucket) {
    if (state.recommendationResult !== result || !result?.allGroups) return;
    const view = recommendationView(result, order, bucket);
    state.recommendationResult = view;
    state.recommendations = view.recommendations;
    renderRecommendations();
    if (bucket) {
      const priorCount = result.groups[recommendationGroupKeys[bucket]].length;
      elements.recommendationResults.querySelectorAll(".recommendation-card.is-" + bucket)[priorCount]?.focus();
    } else {
      elements.recommendationResults.querySelector("[data-tie-order]")?.focus({ preventScroll: true });
    }
  }
  elements.recommendationResults.querySelector("[data-tie-order]")?.addEventListener("change", event => showView(event.target.value));
  elements.recommendationResults.querySelectorAll("[data-more-group]").forEach(button => {
    button.addEventListener("click", () => showView(result.tieOrder, button.dataset.moreGroup));
  });
}

function renderRecommendationGroup(title, candidates, bucket) {
  const languageIsZh = state.language === "zh";
  const total = state.recommendationResult?.totals?.[bucket] ?? candidates.length;
  const more = Math.min(total - candidates.length, recommendationPageSize);
  const emptyText = {
    verified: languageIsZh ? "没有材料满足全部硬条件及证据要求。" : "No material satisfies every hard constraint and evidence requirement.",
    potential: languageIsZh ? "没有仅因证据缺失而保留的候选。" : "No candidate is retained solely because of missing evidence.",
    rejected: languageIsZh ? "当前结果中没有被拒绝的材料。" : "No material is rejected in this result."
  };
  return `
    <section class="recommendation-group is-${bucket}">
      <div class="recommendation-group-heading">
        <h3>${escapeHtml(title)}</h3>
        <span>${escapeHtml(keyedText(`Showing ${candidates.length} of ${total}`, `已显示 ${candidates.length} 条，共 ${total} 条`))}</span>
      </div>
      ${candidates.length
        ? candidates.map((candidate, index) => renderRecommendationCard(candidate, index, bucket)).join("")
        : `<p class="profile-muted">${escapeHtml(emptyText[bucket])}</p>`}
      ${more > 0 ? `<button class="report-export-button" type="button" data-more-group="${bucket}">${escapeHtml(
        keyedText(`Show ${more} more · ${title}`, `再显示 ${more} 条 · ${title}`))}</button>` : ""}
    </section>
  `;
}

function getOnboardingUseCases(language = state.language) {
  const zh = language === "zh";
  return [
    {
      label: t("examples")[0],
      query: zh ? "柔性，连续使用温度 ≥ 100°C" : "Flexible, continuous use temperature ≥ 100°C",
      hint: zh ? "仅核对柔性和连续使用温度。用于电池密封圈前，还需指定介质、压力和密封试验。"
        : "This screen checks flexibility and continuous use temperature. Specify medium, pressure and sealing tests before selecting a battery seal."
    },
    {
      label: t("examples")[1],
      query: zh ? "透明，冲击强度 ≥ 20 kJ/m²" : "Transparent, impact strength ≥ 20 kJ/m²",
      hint: zh ? "请核对透明性、冲击试验方法和缺口条件。户外使用还需耐候和紫外线试验。"
        : "Confirm transparency, impact method and notch conditions. Outdoor use also needs weathering and UV tests."
    },
    {
      label: t("examples")[2],
      query: zh ? "耐矿物油，矿物油密封，试验条件：23°C 24 h"
        : "Mineral oil resistant, seal for mineral oil, test condition: 23°C 24 h",
      hint: zh ? "分别核对矿物油耐受性和密封试验，两项均须匹配 23°C、24 h。实际工况还需确认油品、压力和泄漏限值。"
        : "Check mineral oil resistance and sealing separately at 23°C for 24 h. Confirm oil grade, pressure and leakage limits for actual use."
    }
  ];
}

function requirementSummary(parsed) {
  if (!parsed) return [];
  const zh = state.language === "zh";
  return [
    ...(parsed.criteria || []).map(c => c.bound
      ? localizeTerm(c.label) + " " + window.MatFinderAI.describeNumeric(c.bound, state.language)
      : localizeTerm(c.label)),
    ...(parsed.certificationRequirements || []).map(c => c.label),
    ...(parsed.requiredFamilies || []).map(family => (zh ? "指定 " : "Require ") + family),
    ...(parsed.exclusions || []).map(family => (zh ? "禁用 " : "Exclude ") + family),
    ...(parsed.unsupportedConstraints || []).map(c => (zh ? "待确认 · " + c.zh : "Confirm · " + c.label))
  ];
}

function renderRequirementReview(result) {
  const p = result?.parsedRequirement;
  if (!p) return "";
  const zh = state.language === "zh";
  const notes = [];
  const required = requirementSummary(p);
  if (required.length) notes.push((zh ? "识别的条件 · " : "Detected requirements · ") + required.join(zh ? "、" : ", "));
  if (p.preferences?.length) notes.push((zh ? "偏好（不作硬性筛选） · " : "Preferences (optional) · ") + p.preferences.join(", "));
  if (p.waived?.length) notes.push((zh ? "不限制 · " : "No constraint · ") + p.waived.join(", "));
  const hints = {
    heat: ["请指定连续使用温度及单位。", "Specify the continuous use temperature and unit."],
    hdt: ["请补充热变形温度和试验载荷。", "Specify the HDT and test load."],
    strength: ["请指定拉伸强度限值、单位和试验标准。", "Specify a tensile strength limit, unit and method."],
    impact: ["请指定冲击强度、单位、缺口和试验方法。", "Specify impact strength, unit, notch and test method."],
    lightweight: ["请指定密度上限和单位。", "Specify the maximum density and unit."],
    waterproof: ["请指定吸水率上限或防水试验条件。", "Specify a water absorption limit or waterproofing test."],
    electrical: ["请提供绝缘试验证明，介电常数不能单独证明绝缘。", "Supply insulation test evidence. Dielectric constant alone is insufficient."],
    chemical: ["请确认介质、温度和接触时长。", "Confirm the medium, temperature and exposure duration."],
    sealing: ["请提供相应工况的独立密封试验。", "Supply a sealing test under the stated conditions."]
  };
  const example = [...getOnboardingUseCases("en"), ...getOnboardingUseCases("zh")].findIndex(c => c.query === result.query);
  if (example !== -1) notes.push(getOnboardingUseCases()[example % 3].hint);
  for (const c of p.criteria || []) {
    if (c.bound?.issue) {
      notes.push(zh ? (c.id === "heat" && (c.bound.op === "range" || c.bound.value < 0)
        ? "连续使用温度不能证明整个工作温区或低温适用性，请提供对应试验。"
        : "请确认属性、比较方向、单位及试验条件，当前数值无法判定。") : c.bound.issue);
    } else if (!c.bound && hints[c.id] && example === -1 && !result.groups?.verifiedMatches?.length) {
      notes.push(hints[c.id][zh ? 0 : 1]);
    }
  }
  if (!notes.length) return "";
  return '<section class="requirement-review">' + [...new Set(notes)].map(note => "<p>" + escapeHtml(note) + "</p>").join("") + "</section>";
}

function renderBomClarificationGuide(languageIsZh) {
  const fields = languageIsZh
    ? [
        ["1. 产品结构", "列出杯体、内胆、杯盖、密封圈、阀件、涂层、包装等每个独立部件及功能。"],
        ["2. 尺寸与数量", "给出每件数量、尺寸/体积、目标净重；仅有“生产 10,000 个”无法计算材料用量。"],
        ["3. 工艺与损耗", "指定注塑、吹塑、冲压、拉深、焊接或涂装工艺，并给出水口、边料、良率和启动损耗。"],
        ["4. 使用工况", "给出冷热温度、接触时间、压力、跌落、洗碗机、化学清洗剂和寿命要求。"],
        ["5. 法规与测试", "明确销售国家/地区及食品接触、迁移、阻燃等标准；必须落实到具体牌号和测试报告。"],
        ["6. 采购边界", "给出采购地区、币种、交期、MOQ、供应商白名单和允许的替代牌号。"]
      ]
    : [
        ["1. Product architecture", "List every independent component and function, such as body, liner, lid, seal, valve, coating, and packaging."],
        ["2. Dimensions and counts", "Provide quantity per unit, dimensions or volume, and target net mass. A 10,000-unit total alone cannot determine material demand."],
        ["3. Process and loss", "Specify molding, blowing, stamping, drawing, welding, or coating, plus runner loss, trim, yield, and start-up scrap."],
        ["4. Service conditions", "State hot/cold temperature, contact time, pressure, drop, dishwasher, cleaning chemistry, and design life."],
        ["5. Regulation and tests", "State the sales region and applicable food-contact, migration, flame, or other standards, tied to a specific grade and report."],
        ["6. Sourcing boundary", "State purchasing region, currency, lead time, MOQ, approved suppliers, and permitted substitute grades."]
      ];
  const columns = languageIsZh
    ? ["部件", "功能", "具体牌号", "工艺", "单件数量", "净重", "损耗率", "采购量", "来源/验证"]
    : ["Component", "Function", "Exact grade", "Process", "Qty/unit", "Net mass", "Scrap %", "Buy quantity", "Source/verification"];

  return `
    <div class="bom-guidance">
      <div>
        <h3>${languageIsZh ? "先补齐以下输入，再生成 BOM" : "Complete these inputs before generating a BOM"}</h3>
        <div class="bom-field-grid">
          ${fields.map(([title, body]) => `
            <article>
              <strong>${escapeHtml(title)}</strong>
              <p>${escapeHtml(body)}</p>
            </article>
          `).join("")}
        </div>
      </div>
      <div class="bom-template">
        <h3>${languageIsZh ? "最终 BOM 至少应包含这些列" : "The final BOM must contain at least these columns"}</h3>
        <div class="bom-column-list">${columns.map((column) => `<span>${escapeHtml(column)}</span>`).join("")}</div>
        <p>${
          languageIsZh
            ? "采购量计算应为：单件净用量 × 产量 ÷ 良率，再加启动/换线安全量；没有几何尺寸和工艺损耗时，不输出假数字。"
            : "Purchase quantity should use net use per unit × production quantity ÷ yield, plus start-up or changeover allowance. No geometry and process loss means no invented quantity."
        }</p>
      </div>
    </div>
  `;
}

function renderRecommendationEmptyState(result = null) {
  if (result?.catalogEmpty && result.query) {
    const zh = state.language === "zh";
    elements.recommendationResults.innerHTML = `
      <section class="recommendation-empty" role="status" data-result-state="empty-catalog">
        <h2>${zh ? "暂无可供选型的公开牌号" : "No public grades are available for selection yet"}</h2>
        <p>${zh ? "牌号资料仍待审核。已保留你的需求，可先在新窗口探索通用材料类型。"
          : "Grade data is pending review. Your requirements are preserved here. Explore material families in a new tab."}</p>
        ${renderRequirementReview(result)}
        <a class="explorer-link" href="/" target="_blank" rel="noopener noreferrer">${zh ? "探索通用材料" : "Explore general materials"} ↗</a>
      </section>`;
    return;
  }
  if (result?.query && result.status && result.status !== "empty") {
    const unsupported = result.parsedRequirement?.unsupportedConstraints || [];
    const languageIsZh = state.language === "zh";
    const title = result.status === "no_safe_match"
      ? (languageIsZh ? "\u6ca1\u6709\u901a\u8fc7\u786c\u6027\u6761\u4ef6\u7684\u53ef\u4fe1\u5019\u9009" : "No trustworthy candidate passed the hard constraints")
      : (languageIsZh ? "\u5f53\u524d\u9700\u6c42\u65e0\u6cd5\u5b89\u5168\u81ea\u52a8\u63a8\u8350" : "This request cannot be safely auto-recommended");
    const body = result.status === "needs_clarification"
      ? (languageIsZh
          ? "\u8bf7\u5148\u8865\u5145\u90e8\u4ef6\u3001\u5de5\u51b5\u3001\u6e29\u5ea6\u3001\u8f7d\u8377\u548c\u4ecb\u8d28\u7b49\u53ef\u9a8c\u8bc1\u7684\u9009\u6750\u6761\u4ef6\u3002\u7cfb\u7edf\u4e0d\u518d\u4f7f\u7528\u6587\u672c\u76f8\u4f3c\u5ea6\u515c\u5e95\u3002"
          : "Add verifiable part, environment, temperature, load, and media requirements first. Text-similarity fallback has been disabled.")
      : (languageIsZh
          ? "\u53ef\u4fe1\u6570\u636e\u4e2d\u6ca1\u6709\u540c\u65f6\u6ee1\u8db3\u5df2\u8bc6\u522b\u786c\u6761\u4ef6\u7684\u8bb0\u5f55\u3002\u8bf7\u653e\u5bbd\u6761\u4ef6\u6216\u8865\u5145\u5b98\u65b9\u4f9b\u5e94\u5546\u6570\u636e\u3002"
          : "No trustworthy record satisfies every detected hard constraint. Relax the requirement or add official supplier data.");
    const unsupportedItems = unsupported.map((entry) => languageIsZh ? entry.zh : entry.label);
    const hasBomRequest = unsupported.some((entry) => entry.code === "bom");

    elements.recommendationResults.innerHTML = `
      <section class="recommendation-empty recommendation-blocked">
        <div>
          <p class="result-label">${languageIsZh ? "\u5b89\u5168\u62e6\u622a" : "Safety stop"}</p>
          <h2>${escapeHtml(title)}</h2>
          <p>${escapeHtml(body)}</p>
          ${renderRequirementReview(result)}
          ${unsupportedItems.length ? `<p><strong>${languageIsZh ? "\u4ecd\u9700\u5916\u90e8\u9a8c\u8bc1" : "External verification still required"}:</strong> ${escapeHtml(unsupportedItems.join(languageIsZh ? "\u3001" : ", "))}</p>` : ""}
        </div>
        ${hasBomRequest ? renderBomClarificationGuide(languageIsZh) : ""}
      </section>
    `;
    return;
  }

  const useCases = getOnboardingUseCases();
  elements.recommendationResults.innerHTML = `
    <section class="recommendation-empty onboarding-empty">
      <div>
        <p class="result-label">${t("noRecommendations")}</p>
        <h2>${t("emptyStateTitle")}</h2>
        <p>${t("emptyStateBody")}</p>
      </div>
      <div class="empty-use-cases">
        ${useCases
          .map(
            (useCase, index) => `
              <button type="button" data-empty-example="${index}">
                <span>${String(index + 1).padStart(2, "0")}</span>
                ${escapeHtml(useCase.label)}
              </button>
            `
          )
          .join("")}
      </div>
    </section>
  `;

  elements.recommendationResults.querySelectorAll("[data-empty-example]").forEach((button) => {
    button.addEventListener("click", () => {
      const useCase = useCases[Number(button.dataset.emptyExample)];
      if (!useCase) return;
      elements.requirementInput.value = useCase.query;
      runRecommendation();
    });
  });
}

function renderRecommendationSafetyBanner(result) {
  if (result?.status === "no_safe_match") {
    return `<section class="recommendation-safety-banner" role="status" data-result-state="no-match">
      <strong>${state.language === "zh" ? "没有符合全部硬性条件的牌号" : "No grade meets all hard requirements"}</strong>
      <p>${state.language === "zh" ? "请核对下方拒绝原因，或补充相应的材料证据。" : "Review the rejection reasons below or provide the missing evidence."}</p>
    </section>`;
  }
  if (!result || !["needs_verification", "potential_matches"].includes(result.status)) return "";
  const unsupported = result.parsedRequirement?.unsupportedConstraints || [];
  const languageIsZh = state.language === "zh";
  const items = unsupported.map((entry) => languageIsZh ? entry.zh : entry.label);
  return `
    <section class="recommendation-safety-banner" role="status" data-result-state="pending-evidence">
      <strong>${languageIsZh ? "当前只有证据不完整的潜在匹配" : "Only potential matches with missing evidence are available"}</strong>
      <p>${languageIsZh ? "缺失证据的候选不得作为已验证匹配使用。" : "Candidates with missing evidence must not be treated as verified matches."}${items.length ? ` ${languageIsZh ? "仍需外部验证" : "External verification is still required for"}: ${escapeHtml(items.join(languageIsZh ? "、" : ", "))}` : ""}</p>
    </section>
  `;
}

function renderRecommendationCard(candidate, index, bucket = candidate.bucket || "potential") {
  const item = candidate.material;
  const quality = dataQualityMeta(item);
  const comparisonAllowed = bucket !== "rejected" && item.data_quality?.level !== "quarantined";
  const bucketLabel = {
    verified: state.language === "zh" ? "已验证" : "Verified",
    potential: state.language === "zh" ? "潜在匹配" : "Potential",
    rejected: state.language === "zh" ? "已拒绝" : "Rejected"
  }[bucket];
  return `
    <article class="recommendation-card is-${bucket}" data-grade-id="${escapeAttribute(item.id)}" tabindex="-1">
      <span class="rank">${escapeHtml(bucketLabel)} ${escapeHtml(evidenceRankLabel(candidate, index))}</span>
      <div>
        <div class="recommendation-card-labels">
          <span class="category">${escapeHtml(materialCategory(item))}</span>
          <span class="quality-badge is-${quality.tone}">${escapeHtml(quality.label)}</span>
        </div>
        <h3>${escapeHtml(materialName(item))} (${escapeHtml(item.abbr)})</h3>
        <p class="summary">${escapeHtml(item.id)} · ${escapeHtml(materialCategory(item))}</p>
        ${renderRequirementEvidenceTable(candidate.requirementResults || [])}
      </div>
      <div class="score-box">
        <div class="score-label"><span>${state.language === "zh" ? "证据评分" : "Evidence score"}</span><strong>${candidate.score}</strong></div>
        <div class="score-track"><div class="score-fill" style="width: ${candidate.score}%"></div></div>
        <button type="button" data-detail-id="${escapeAttribute(item.id)}">${state.language === "zh" ? "查看证据详情" : "View evidence details"}</button>
        ${comparisonAllowed
          ? `<button class="compare-button" type="button" data-compare-id="${escapeAttribute(item.id)}" aria-pressed="${state.selected.has(item.id)}">
              ${state.selected.has(item.id) ? t("added") : t("compare")}
            </button>`
          : `<span class="recommendation-action-blocked">${state.language === "zh" ? "已禁止比较和 AI 分析" : "Comparison and AI analysis blocked"}</span>`}
        ${state.compareErrors?.get(item.id) ? `<p class="recommendation-empty" role="alert">${escapeHtml(state.compareErrors.get(item.id))}</p>` : ""}
      </div>
    </article>
  `;
}

function requirementExplanation(row, language = state.language) {
  const text = row.explanation || "Property data unavailable.";
  if (language !== "zh") return text;
  if (row.bound?.issue) return "请核对属性、量纲、比较方向、工作温区和试验条件。";
  if (row.comparisonValue != null && ["satisfied", "not_satisfied"].includes(row.status)) {
    const comparison = row.comparisonValue + " " + (row.comparisonUnit === "degC" ? "°C" : row.comparisonUnit);
    return comparison + (row.status === "satisfied" ? " 满足 " : " 不满足 ") + window.MatFinderAI.describeNumeric(row.bound, language);
  }
  if (/conflict/i.test(text)) return "证据冲突，请逐项核对数值、条件和来源。";
  if (/^Incomplete or ambiguous test conditions/.test(text)) return "试验条件缺失或含义不清，请核对试样尺寸、取向及试验条件。";
  if (/^Specify the test standard/.test(text)) return "有多组试验数据，请指定标准、温度、试样尺寸、取向、状态和取值类型。";
  if (/^The value type/.test(text)) return "此取值类型无法证明要求的界限，请核对典型值和保证值。";
  if (/^No evidence matches/.test(text)) return "未找到符合指定标准、载荷和试验条件的数据。";
  if (/^Check the value/.test(text)) return "数值或单位无法安全换算，请核对物性和量纲。";
  if (/^Property data unavailable/.test(text)) return "缺少对应物性数据，请补充独立的试验记录。";
  if (/^Source not verified/.test(text)) return "缺少可核实的来源标题或链接。";
  if (/^Test standard unavailable/.test(text)) return "缺少试验标准。";
  if (/^Test condition unavailable/.test(text)) return "缺少试验条件。";
  if (/^Independent certification evidence/.test(text)) return "缺少独立认证证据。";
  if (/^Verified certification evidence/.test(text)) return "独立认证证据支持此要求。";
  if (/^The verified certification/.test(text)) return "认证记录显示未通过或已过期。";
  if (/^The certificate explicitly excludes/.test(text)) return "该证书明确排除此牌号。";
  if (/^The verified property contradicts/.test(text)) return "已验证的物性与这一要求相反。";
  if (/^The verified property explicitly supports/.test(text)) return "已核实的物性证据支持这一要求。";
  if (/^Clarify the optical requirement/.test(text)) return "请明确所需的透明程度和透光率限值。";
  if (/^Confirm the electrical test/.test(text)) return "请核对电性能试验条件和所需的性能指标。";
  if (/^The reported flame class differs/.test(text)) return "报告的阻燃等级与要求不符。";
  if (/^The reported flame class matches/.test(text)) return "报告的阻燃等级符合要求。";
  if (/^HB alone/.test(text)) return "仅有 HB 等级不足以证明所需的阻燃性能。";
  if (/^Confirm the flame class/.test(text)) return "请先核实阻燃等级及试样条件。";
  if (/^Verified evidence does not support the requested flame/.test(text)) return "已核实的证据表明阻燃性能未达到要求。";
  if (/^Confirm the certificate/.test(text)) return "请核实证书来源、牌号、适用范围及版次。";
  if (/^Certification is pending/.test(text)) return "认证待定或结论不明。";
  if (/^Property evidence is/.test(text)) return "物性证据尚未核实。";
  if (/^Specify and match|exposure test/.test(text)) return "请核对介质、温度、接触时长及对应试验结果。";
  if (/^The requested material family/.test(text)) return "所属材料类别符合要求。";
  if (/^The required material family/.test(text)) return "所属材料类别不符合要求。";
  if (/^This family/.test(text)) return "该牌号所属材料类别已被明确禁用。";
  if (/^The identified family/.test(text)) return "已识别的材料类别不在禁用清单内。";
  if (/^Confirm the material family/.test(text)) return "材料类别尚未明确，无法排除禁用项。";
  if (/^The requirement has no/.test(text)) return "缺少可验证的门槛或具体试验结论。";
  return text;
}

function renderRequirementEvidenceTable(requirementResults) {
  const languageIsZh = state.language === "zh";
  if (!requirementResults.length) {
    return `<p class="property-missing">Property data unavailable</p>`;
  }
  const statusLabels = {
    satisfied: languageIsZh ? "满足" : "satisfied",
    not_satisfied: languageIsZh ? "不满足" : "not_satisfied",
    unknown: languageIsZh ? "未知" : "unknown",
    unverifiable: languageIsZh ? "无法验证" : "unverifiable"
  };
  return `
    <div class="requirement-evidence-table">
      ${requirementResults.map((result) => {
        const evidence = result.evidenceDetails?.length ? result.evidenceDetails :
          (result.evidenceSources?.length ? result.evidenceSources : [result.evidenceSource]).map(source => ({ source }));
        const sourceMarkup = evidence.map(entry => {
          const source = entry.source;
          const url = source && documentSourceUrl(source);
          const title = source?.sourceTitle && url
            ? `<a href="${escapeAttribute(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.sourceTitle)}</a>`
            : `<span class="property-missing">${languageIsZh ? "无独立来源链接" : "No independent source link"}</span>`;
          const kind = languageIsZh ? ({ typical: "典型值", maximum: "最大值", minimum: "最小值",
            measured: "实测值", unknown: "取值类型未提供" })[entry.valueType] || entry.valueType : entry.valueType;
          const normalized = entry.comparisonValue == null ? "" :
            entry.comparisonValue + " " + (entry.comparisonUnit === "degC" ? "°C" : entry.comparisonUnit);
          const context = [evidenceMeasurement(entry, entry.value), normalized && normalized !== entry.value ? "→ " + normalized : null,
            kind, evidenceStandard(entry, entry.standard), entry.condition, entry.specimen, entry.orientation, entry.state].filter(Boolean);
          const missing = languageIsZh ? "未提供" : "not supplied";
          const refs = [
            entry.evidenceId,
            (languageIsZh ? "证据版本 " : "Evidence version ") + (entry.evidenceVersion ?? missing),
            documentReference(source, url, true)
          ].filter(Boolean);
          if (result.propertyKey === "material_family") {
            return escapeHtml(languageIsZh ? "材料身份字段" : "Grade identity fields");
          }
          return `<div class="evidence-reference" data-evidence-id="${escapeAttribute(entry.evidenceId || "")}">
            ${title}${context.length ? "<small>" + escapeHtml(context.join(" · ")) + "</small>" : ""}
            ${source || entry.evidenceId ? "<small>" + escapeHtml(refs.join(" · ")) + "</small>" : ""}
          </div>`;
        }).join("");
        const requirement = requirementLabel(result);
        const detected = result.bound ? window.MatFinderAI.describeNumeric(result.bound, state.language)
          : languageIsZh ? localizeTerm(result.detectedConstraint)?.replace(/ certification$/, " 认证") : result.detectedConstraint;
        return `
          <article class="requirement-evidence-row is-${escapeAttribute(result.status)}">
            <div>
              <strong>${escapeHtml(requirement || statusLabels.unknown)}</strong>
              ${result.propertyKey === "material_family" || detected === requirement ? "" : `<small>${escapeHtml(detected || statusLabels.unknown)}</small>`}
            </div>
            <div><span>${languageIsZh ? "材料值" : "Material value"}</span><strong>${escapeHtml(result.materialValue || (languageIsZh ? "缺少物性证据" : "Property data unavailable"))}</strong></div>
            <div><span>${languageIsZh ? "状态" : "Status"}</span><strong>${escapeHtml(statusLabels[result.status] || displayStatus(result.status))}</strong></div>
            <div class="requirement-evidence-sources"><span>${languageIsZh ? "证据来源" : "Evidence source"}</span>${sourceMarkup}</div>
            <p>${escapeHtml(requirementExplanation(result))}</p>
          </article>
        `;
      }).join("")}
    </div>
  `;
}

function exportMaterialSelectionReport() {
  const result = state.recommendationResult;
  if (!result?.groups?.verifiedMatches?.length) return;
  // Open synchronously during the user gesture. Reuse the exact document on retry,
  // even when the workspace or language subsequently changes.
  const html = buildMaterialSelectionReportHtml(result);
  const preview = document.querySelector("#reportPreview");
  const frame = document.querySelector("#reportFrame");
  const showPreview = () => {
    document.querySelector("#reportBlocked").textContent = keyedText(
      "Printing was blocked. This preview contains the same report. Allow pop-ups and retry.",
      "无法打开打印窗口。下方保留了同一份报告，允许弹窗后可重试。");
    const retry = document.querySelector("#retryReport");
    retry.textContent = keyedText("Retry printing", "重试打印");
    retry.onclick = printSnapshot;
    const close = document.querySelector("#closeReport");
    close.textContent = keyedText("Close", "关闭");
    close.onclick = () => preview.close();
    frame.title = t("reportTitle");
    frame.srcdoc = html;
    if (!preview.open) preview.showModal();
    preview.onclose = () => {
      retry.onclick = null;
      frame.removeAttribute("srcdoc");
    };
  };
  function printSnapshot() {
    try {
      const popup = window.open("", "_blank");
      if (!popup || popup.closed) return showPreview();
      popup.opener = null;
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      popup.focus();
      popup.print();
      if (preview.open) preview.close();
    } catch {
      showPreview();
    }
  }
  printSnapshot();
}

function buildMaterialSelectionReportHtml(result = state.recommendationResult) {
  const reportDate = new Date(result?.capturedAt || Date.now()).toLocaleDateString(state.language === "zh" ? "zh-CN" : "en-US", {
    year: "numeric", month: "short", day: "numeric"
  });
  const parsed = requirementSummary(result?.parsedRequirement);
  const detectedRequirements = parsed.length ? parsed : (result?.criteria || []).map(localizeTerm);
  const verified = result?.groups?.verifiedMatches || [];
  const pending = result?.groups?.potentialMatches || [];
  const countLabel = (entries, bucket) => entries.length + " / " + (result?.totals?.[bucket] ?? entries.length);
  return `<!doctype html>
    <html lang="${state.language === "zh" ? "zh-CN" : "en"}">
      <head>
        <meta charset="utf-8" />
        <title>${escapeHtml(t("reportTitle"))} - MatFinder AI</title>
        <style>
          @page { margin: 18mm; }
          * { box-sizing: border-box; }
          body { margin: 0; color: #1f2933; font-family: Inter, "Segoe UI", Arial, "Microsoft YaHei", sans-serif; font-size: 12px; line-height: 1.45; }
          h1, h2, h3, p { margin-top: 0; }
          h1 { margin-bottom: 6px; font-size: 26px; }
          h2 { margin: 22px 0 10px; padding-bottom: 6px; border-bottom: 1px solid #d8dee4; font-size: 15px; color: #115e59; }
          h3 { margin-bottom: 4px; font-size: 13px; }
          .cover { display: flex; justify-content: space-between; gap: 18px; padding-bottom: 14px; border-bottom: 2px solid #115e59; }
          .meta { min-width: 180px; padding: 10px; border: 1px solid #d8dee4; background: #f6f8f9; }
          .meta div { margin-bottom: 5px; }
          .requirement { padding: 12px; border: 1px solid #d8dee4; background: #f8fbfb; }
          .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
          .chip { padding: 4px 7px; border-radius: 999px; background: #e8f3f1; color: #115e59; font-weight: 700; }
          body { overflow-wrap: anywhere; }
          .decision-context small, .requirement-evidence-row small { display: block; color: #465967; }
          .requirement-evidence-row { break-inside: avoid; margin-top: 12px; padding: 8px 0; border-top: 1px solid #d8dee4; }
          .requirement-evidence-row > div > span { display: inline-block; min-width: 96px; color: #4a6375; }
          .requirement-evidence-row p { margin: 4px 0; }
          .requirement-evidence-row.is-satisfied p { color: #115e59; }
          .evidence-reference { padding: 4px 0; }
          .evidence-reference a::after { display: block; content: attr(href); font-size: 10px; }
          .material-head, h2, h3 { break-after: avoid; }
          .material { margin: 12px 0; padding: 12px; border: 1px solid #d8dee4; border-radius: 6px; }
          .material-head { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
          .score { min-width: 72px; padding: 8px; background: #e8f3f1; color: #115e59; text-align: center; font-weight: 800; }
          .score strong { display: block; font-size: 22px; }
          .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
          ul { margin: 0; padding-left: 18px; }
          li { margin-bottom: 4px; }
          .muted { color: #64707d; }
          .alternatives { margin-top: 8px; padding-top: 8px; border-top: 1px dashed #d8dee4; }
          @media (max-width: 540px) { .grid { grid-template-columns: 1fr; } .cover, .material-head { display: block; } }
          @media print { button { display: none; } }
        </style>
      </head>
      <body>
        <header class="cover">
          <div>
            <h1>${escapeHtml(t("reportTitle"))}</h1>
            <p class="muted">MatFinder AI</p>
          </div>
          <div class="meta">
            <div><strong>${escapeHtml(t("reportProject"))}:</strong> MatFinder AI</div>
            <div><strong>${escapeHtml(t("reportDate"))}:</strong> ${escapeHtml(reportDate)}</div>
          </div>
        </header>

        <section>
          <h2>${escapeHtml(t("reportRequirementText"))}</h2>
          <div class="requirement">
            ${decisionContext(result) || escapeHtml(state.recommendationQuery || t("notSpecified"))}
            <strong>${escapeHtml(t("reportDetectedRequirements"))}</strong>
            <div class="chips">${detectedRequirements
              .map((requirement) => `<span class="chip">${escapeHtml(requirement)}</span>`)
              .join("")}</div>
          </div>
        </section>

        <section>
          <h2>${keyedText("Verified matches", "已验证匹配")} · ${escapeHtml(countLabel(verified, "verified"))}</h2>
          <p class="muted">${escapeHtml(rankingExplanation(result))}</p>
          ${verified.map((candidate, index) => renderReportMaterial(candidate, index, verified)).join("")}
        </section>
        ${pending.length ? `<section class="pending">
          <h2>${keyedText("Review required · excluded from recommendations", "待核实 · 未列入推荐")} · ${escapeHtml(countLabel(pending, "potential"))}</h2>
          ${pending.map((candidate, index) => renderReportMaterial(candidate, index, [])).join("")}
        </section>` : ""}
      </body>
    </html>`;
}

function renderReportMaterial(candidate, index, verified = []) {
  if (candidate.bucket === "rejected") return "";
  const item = candidate.material;
  const reasons = decisionReasons(candidate);
  if (!reasons.length) reasons.push(t("notSpecified"));
  const limitations = recommendationLimitations(candidate);
  // Bound repeated cross-references while keeping every displayed grade's evidence in the report.
  const alternatives = verified.slice(0, recommendationPageSize)
    .filter(entry => entry.bucket === "verified" && entry.material.id !== item.id).slice(0, recommendationPageSize - 1);

  return `
    <article class="material" data-grade-id="${escapeAttribute(item.id)}">
      <div class="material-head">
        <div>
          <h3>${escapeHtml(evidenceRankLabel(candidate, index))} · ${escapeHtml(materialName(item))} (${escapeHtml(item.abbr)})</h3>
          <p class="muted">${escapeHtml(item.id)} · ${escapeHtml(materialCategory(item))} · ${escapeHtml(decisionLabel(candidate))}</p>
        </div>
        <div class="score">${escapeHtml(t("matchScore"))}<strong>${escapeHtml(candidate.score)}</strong></div>
      </div>
      <div class="grid">
        <div>
          <h3>${escapeHtml(t("scoringReasons"))}</h3>
          <ul>${reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul>
        </div>
        <div>
          <h3>${escapeHtml(t("reportWarnings"))}</h3>
          <ul>${limitations.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>
        </div>
      </div>
      ${renderRequirementEvidenceTable(candidate.requirementResults || [])}
      ${alternatives.length ? `<div class="alternatives">
        <h3>${escapeHtml(t("reportAlternatives"))} · ${alternatives.length} / ${verified.length - 1}</h3>
        <ul>${alternatives.map(entry => `<li>${escapeHtml(materialName(entry.material))} · ${escapeHtml(entry.material.id)} · ${escapeHtml(t("matchScore"))} ${escapeHtml(entry.score)}</li>`).join("")}</ul>
      </div>` : ""}
    </article>
  `;
}

function renderChips() {
  const chips = [];
  if (state.query) chips.push(`${t("keyword")}: ${state.query}`);
  if (state.category !== "all") chips.push(`${t("category")}: ${localizeTerm(state.category)}`);
  if (state.property !== "all") chips.push(`${t("focus")}: ${performanceLabel(state.property)}`);
  if (state.domain !== "all") chips.push(`${t("applicationDomain")}: ${domainLabel(state.domain)}`);
  if (state.minTemp > DEFAULT_MIN_TEMP) chips.push(`${t("temp")} >= ${state.minTemp} deg C`);
  if (state.minStrength > DEFAULT_MIN_STRENGTH) chips.push(`${t("strength")} >= ${state.minStrength} MPa`);
  if (state.recyclableOnly) chips.push(t("recyclable"));

  elements.activeFilters.replaceChildren(
    ...chips.map((label) => {
      const chip = document.createElement("span");
      chip.className = "chip";
      chip.textContent = label;
      return chip;
    })
  );
}

function renderCards(items) {
  const recommendedIds = new Set(state.recommendations.map((candidate) => candidate.material.id));
  const fragment = document.createDocumentFragment();
  const groupTitle = (item) => {
    if (item.data_quality?.level === "quarantined") return dataQualityMeta(item).label;
    if (!isVerifiedCatalogGrade(item)) return t("pendingGradesTitle");
    return item.data_quality.level === "medium" ? t("partialGradesTitle") : t("verifiedGradesTitle");
  };
  let previousTitle = null;

  items.forEach((item) => {
    const title = groupTitle(item);
    if (title !== previousTitle) {
      const heading = document.createElement("h3");
      heading.className = "catalog-entity-group-title";
      heading.textContent = title;
      fragment.append(heading);
      previousTitle = title;
    }
    const recommendation = state.recommendations.find((candidate) => candidate.material.id === item.id);
    const comparisonBlocked = item.data_quality?.level === "quarantined" ||
      (rejectedForCurrentRequest(item) && !state.selected.has(item.id));
    const card = document.createElement("article");
    card.className = `material-card${recommendedIds.has(item.id) ? " is-recommended" : ""}`;
    card.innerHTML = `
      <div class="card-head">
        <div>
          <span class="category">${escapeHtml(materialCategory(item))}</span>
          <h3>${escapeHtml(materialName(item))}</h3>
        </div>
        <div class="recommendation-card-labels">
          <span class="quality-badge is-${dataQualityMeta(item).tone}">${escapeHtml(dataQualityMeta(item).label)}</span>
          <span class="abbr">${escapeHtml(item.abbr)}</span>
        </div>
      </div>
      <div>
        ${recommendation ? `<span class="chip">${state.language === "zh" ? "证据评分" : "Evidence score"} ${recommendation.score}</span>` : ""}
        <p class="summary">${escapeHtml(materialSummary(item))}</p>
        <div class="metrics">
          <div class="metric"><span>${t("continuousUse")}</span><strong>${escapeHtml(formatCanonicalProperty(item, "continuous_use_temperature", "continuous_use_temperature", " deg C"))}</strong></div>
          <div class="metric"><span>${t("tensileStrength")}</span><strong>${escapeHtml(formatCanonicalProperty(item, "tensile_strength", "tensile", " MPa"))}</strong></div>
          <div class="metric"><span>${t("density")}</span><strong>${escapeHtml(formatCanonicalProperty(item, "density", "density", " g/cm3"))}</strong></div>
          ${item.propertyProjections ? `<div class="metric"><span>HDT</span><strong>${escapeHtml(formatCanonicalProperty(item, "hdt", "hdt", " deg C"))}</strong></div>` : ""}
          <div class="metric"><span>Tg / Tm</span><strong>${escapeHtml(formatValue(item.tg, " deg C"))} / ${escapeHtml(formatQualityCheckedValue(item, "tm", item.tm, " deg C"))}</strong></div>
        </div>
        <div class="tag-list">${materialTags(item).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}</div>
      </div>
      <div class="card-actions">
        <button class="primary-button detail-button" type="button" data-id="${escapeAttribute(item.id)}">${t("detailsAi")}</button>
        ${comparisonBlocked
          ? `<span class="recommendation-action-blocked">${state.language === "zh" ? "已禁止比较" : "Comparison blocked"}</span>`
          : `<button class="compare-button" type="button" data-id="${escapeAttribute(item.id)}" aria-pressed="${state.selected.has(item.id)}">
              ${state.selected.has(item.id) ? t("added") : t("compare")}
            </button>`}
        ${state.compareErrors?.get(item.id) ? `<p class="recommendation-empty" role="alert">${escapeHtml(state.compareErrors.get(item.id))}</p>` : ""}
      </div>
    `;

    card.querySelector(".detail-button").addEventListener("click", () => showDetail(item.id));
    card.querySelector(".compare-button")?.addEventListener("click", () => toggleCompare(item.id));
    fragment.append(card);
  });

  elements.materialsGrid.replaceChildren(fragment);
  state.materialsGridRendered = true;
}

function resetMaterialsPage(invalidateCatalogRequest = false) {
  state.materialsPage = 1;
  if (invalidateCatalogRequest) {
    catalogRequestId += 1;
    catalogQueryResetPending = true;
    elements.materialsPagination?.replaceChildren();
    renderCatalogStats();
    renderCatalogHeading();
  }
}

function renderMaterialsPagination(totalItems, totalPages) {
  if (!elements.materialsPagination) return;
  if (catalogQueryResetPending || catalogLoadError || !totalItems || totalPages <= 1) {
    elements.materialsPagination.replaceChildren();
    return;
  }
  const renderedRequestId = catalogRequestId;
  const navigate = (page) => {
    if (catalogQueryResetPending || catalogLoadError || renderedRequestId !== catalogRequestId) return;
    loadPublicMaterialPage(page);
  };

  const label = document.createElement("span");
  const pageStart = (state.materialsPage - 1) * state.materialsPageSize + 1;
  const pageEnd = Math.min(totalItems, state.materialsPage * state.materialsPageSize);
  label.textContent = `${pageStart}-${pageEnd} / ${totalItems}`;

  const previous = document.createElement("button");
  previous.type = "button";
  previous.setAttribute("aria-label", keyedText("Previous page", "上一页"));
  previous.textContent = "‹";
  previous.disabled = state.materialsPage <= 1;
  previous.addEventListener("click", () => {
    navigate(Math.max(1, state.materialsPage - 1));
  });

  const next = document.createElement("button");
  next.type = "button";
  next.setAttribute("aria-label", keyedText("Next page", "下一页"));
  next.textContent = "›";
  next.disabled = state.materialsPage >= totalPages;
  next.addEventListener("click", () => {
    navigate(Math.min(totalPages, state.materialsPage + 1));
  });

  const select = document.createElement("select");
  select.setAttribute("aria-label", t("materialPage"));
  for (let page = 1; page <= totalPages; page += 1) {
    const option = document.createElement("option");
    option.value = String(page);
    option.textContent = `${page} / ${totalPages}`;
    option.selected = page === state.materialsPage;
    select.append(option);
  }
  select.addEventListener("change", (event) => {
    navigate(Number(event.target.value));
  });

  elements.materialsPagination.replaceChildren(label, previous, select, next);
}

function chooseComparisonReplacement(id) {
  const dialog = document.querySelector("#compareReplacement");
  const items = getSelectedMaterials();
  const next = state.recommendations.find(entry => entry.material.id === id)?.material ||
    materials.find(item => item.id === id);
  dialog.innerHTML = `
    <h2 id="replaceTitle">${keyedText("Three grades selected", "已选择 3 个牌号")}</h2>
    <p>${keyedText("Which grade should be replaced by", "请选择要替换的牌号，准备加入")} ${escapeHtml(next ? materialName(next) : id)}</p>
    <div class="dialog-actions">
      <button type="button" data-keep-comparison autofocus>${keyedText("Cancel", "取消")}</button>
      ${items.map((item, index) => `<button type="button" data-replace-index="${index}">
        ${escapeHtml(materialName(item))} · ${escapeHtml(item.id)}</button>`).join("")}
    </div>`;
  dialog.querySelector("[data-keep-comparison]").addEventListener("click", () => dialog.close());
  dialog.querySelectorAll("[data-replace-index]").forEach((button, index) => {
    button.addEventListener("click", () => {
      dialog.close();
      return toggleCompare(id, items[index].id);
    });
  });
  dialog.showModal();
}

async function toggleCompare(id, replaceId = null, restoring = false) {
  state.compareErrors.delete(id);
  if (state.selected.has(id) || compareSelectionIntents.has(id)) {
    state.selected.delete(id);
    selectedMaterialEntities.delete(id);
    compareSelectionIntents.delete(id);
    rememberGradeSelection();
    syncAiComparisonContext();
    render();
    renderRecommendations();
    return;
  }
  if (rejectedForCurrentRequest({ id })) return;
  const replacedIntent = replaceId == null ? null : compareSelectionIntents.get(replaceId);
  if (replaceId != null && (!state.selected.has(replaceId) || !replacedIntent)) return;
  if (compareSelectionIntents.size >= 3 && (replaceId == null || compareSelectionIntents.size > 3)) {
    if (state.selected.size === 3 && compareSelectionIntents.size === 3) {
      chooseComparisonReplacement(id);
    } else {
      setBoundedCache(state.compareErrors, id, keyedText(
        "Three slots are reserved. Wait for the pending selection and retry.",
        "三个位置已占用，正在载入材料，请稍后重试。"), 3);
      render();
      renderRecommendations();
    }
    return;
  }
  const intent = ++compareIntentId;
  compareSelectionIntents.set(id, intent);
  try {
    const item = await resolveMaterialById(id);
    if (compareSelectionIntents.get(id) !== intent) return;
    if (restoring && !restorableGrade(item)) throw new Error(keyedText(
      "Saved grade no longer available. Please select it again.", "已保存的牌号不再可用，请重新选择。"));
    if (rejectedForCurrentRequest(item)) throw new Error(keyedText(
      "Rejected for these requirements. Comparison blocked.", "本次需求已拒绝该材料，无法加入对比。"));
    if (item.data_quality.level === "quarantined") throw new Error(state.language === "zh"
      ? "该材料已隔离，禁止比较。" : "This material is quarantined; comparison is blocked.");
    // Keep the original three until a valid replacement has loaded. A later
    // removal or re-selection invalidates the permission to remove that slot.
    if (replaceId != null) {
      if (compareSelectionIntents.get(replaceId) !== replacedIntent) {
        compareSelectionIntents.delete(id);
        return;
      }
      state.selected.delete(replaceId);
      selectedMaterialEntities.delete(replaceId);
      compareSelectionIntents.delete(replaceId);
    }
    selectedMaterialEntities.set(id, item);
    state.selected.add(id);
    // Response completion order must not replace the user's selection order.
    state.selected = new Set([...state.selected].sort((a, b) =>
      compareSelectionIntents.get(a) - compareSelectionIntents.get(b)));
  } catch (error) {
    if (compareSelectionIntents.get(id) !== intent) return;
    compareSelectionIntents.delete(id);
    setBoundedCache(state.compareErrors, id, error.message, 3);
  }
  rememberGradeSelection();
  syncAiComparisonContext();
  render();
  renderRecommendations();
}

function renderCompareSelection(selectedItems) {
  if (!elements.compareSelection) return;
  const errors = [...state.compareErrors.values()].map((message) =>
    `<p class="recommendation-empty" role="alert">${escapeHtml(message)}</p>`).join("");

  if (!selectedItems.length) {
    elements.compareSelection.innerHTML = `
      <div class="compare-empty-card">
        ${errors}
        <p class="result-label">${t("selectedMaterials")}</p>
        <h3>${t("compareEmptyTitle")}</h3>
        <p>${t("compareEmptyBody")}</p>
      </div>
    `;
    return;
  }

  elements.compareSelection.innerHTML = `
    ${errors}
    <div class="compare-selection-header">
      <p class="result-label">${t("selectedMaterials")}</p>
      <strong>${selectedItems.length} / 3</strong>
    </div>
    <div class="compare-selected-grid">
      ${selectedItems
        .map(
          (item) => `
            <article class="compare-selected-card">
              <span class="abbr">${escapeHtml(item.abbr)}</span>
              <div>
                <span class="category">${escapeHtml(materialCategory(item))}</span>
                <h3>${escapeHtml(materialName(item))}</h3>
                <p>${escapeHtml(getScoredRecommendationForMaterial(item)
                  ? decisionLabel(getScoredRecommendationForMaterial(item)) : materialSummary(item))}</p>
              </div>
              <div class="compare-selected-actions">
                <button type="button" data-detail-id="${escapeAttribute(item.id)}">${t("detailsAi")}</button>
                <button type="button" data-remove-compare="${escapeAttribute(item.id)}">${t("remove")}</button>
              </div>
            </article>
          `
        )
        .join("")}
    </div>
  `;

  elements.compareSelection.querySelectorAll("[data-detail-id]").forEach((button) => {
    button.addEventListener("click", () => showDetail(button.dataset.detailId));
  });
  elements.compareSelection.querySelectorAll("[data-remove-compare]").forEach((button) => {
    button.addEventListener("click", () => toggleCompare(button.dataset.removeCompare));
  });
}

// Yield has no catalog projection or legacy scalar. Keep each test and source intact.
function renderYieldCompareCell(item) {
  const { warning, lines } = propertyEvidenceSummary(item, "yield_strength");
  if (warning) return warning;
  const cell = document.createElement("div");
  for (const line of lines) cell.append(renderTextElement("p", line));
  return cell;
}

function renderCompare() {
  const selectedItems = getSelectedMaterials();
  renderCompareSelection(selectedItems);
  elements.comparePanel.hidden = false;

  if (!selectedItems.length) {
    elements.compareTableWrap.innerHTML = `
      <div class="compare-empty-card">
        <h3>${t("compareEmptyTitle")}</h3>
        <p>${t("compareGuidance")}</p>
      </div>
    `;
    return;
  }

  const rows = [
    [t("category"), (item) => materialCategory(item)],
    [t("density"), (item) => renderCanonicalCompareCell(item, "density", "density", " g/cm3")],
    [t("glassTransition"), (item) => renderCanonicalCompareCell(item, "glass_transition_temperature", "tg", " deg C")],
    [t("meltingPoint"), (item) => renderCanonicalCompareCell(item, "melting_temperature", "tm", " deg C")],
    [t("continuousUse"), (item) => renderCanonicalCompareCell(item, "continuous_use_temperature", "maxTemp", " deg C")],
    [t("tensileStrength"), (item) => renderCanonicalCompareCell(item, "tensile_strength", "tensile", " MPa")],
    ...(selectedItems.some(item => matchingPropertyClaims(item, "yield_strength").length)
      ? [[keyedText("Yield strength", "屈服强度"), renderYieldCompareCell]] : []),
    ...(selectedItems.some(item => item.propertyProjections) ? [["HDT", (item) => renderCanonicalCompareCell(item, "hdt", "hdt", " deg C")]] : []),
    [t("elongation"), (item) => renderCanonicalCompareCell(item, "elongation", "elongation", "%")],
    [t("dielectricConstant"), (item) => renderCanonicalCompareCell(item, "dielectric_constant", "dielectric")],
    [t("recyclable"), (item) => (item.recyclable ? t("yes") : t("specialtyStream"))],
    [t("typicalUses"), (item) => materialUses(item).join(state.language === "zh" ? "、" : ", ")]
  ];

  const table = document.createElement("table");
  const head = document.createElement("thead");
  const header = document.createElement("tr");
  header.append(renderTextElement("th", t("metric")));
  selectedItems.forEach((item) => {
    const cell = renderTextElement("th", item.abbr);
    cell.append(document.createElement("br"), document.createTextNode(materialName(item)));
    if (!isVerifiedCatalogGrade(item)) {
      cell.append(document.createElement("br"), renderTextElement("span",
        keyedText("Reference only · read-only", "仅供参考 · 只读"), "entity-badge"));
    }
    header.append(cell);
  });
  head.append(header);
  const body = document.createElement("tbody");
  rows.forEach(([label, getter]) => {
    const row = document.createElement("tr");
    row.append(renderTextElement("th", label));
    selectedItems.forEach((item) => {
      const value = getter(item);
      const cell = document.createElement("td");
      if (value && typeof value === "object") cell.append(value);
      else cell.textContent = value ?? "";
      row.append(cell);
    });
    body.append(row);
  });
  if (selectedItems.some(getScoredRecommendationForMaterial)) {
    const row = document.createElement("tr");
    const heading = renderTextElement("th", keyedText("Recommendation evidence", "本次推荐证据"));
    const context = document.createElement("div");
    context.innerHTML = decisionContext(state.recommendationResult);
    heading.append(context);
    row.append(heading);
    selectedItems.forEach(item => {
      const candidate = getScoredRecommendationForMaterial(item);
      const cell = document.createElement("td");
      cell.className = "comparison-evidence";
      if (candidate) {
        cell.innerHTML = `<strong>${escapeHtml(item.id)} · ${escapeHtml(decisionLabel(candidate))}</strong>
          ${renderRequirementEvidenceTable(candidate.requirementResults || [])}`;
      } else {
        cell.textContent = rejectedForCurrentRequest(item) ? keyedText("Rejected", "已拒绝")
          : keyedText("Outside the displayed results", "不在本次展示结果内");
      }
      row.append(cell);
    });
    body.append(row);
  }
  table.append(head, body);

  elements.compareTableWrap.replaceChildren(table);
}

function getSelectedMaterials() {
  return [...state.selected].map((id) => selectedMaterialEntities.get(id)).filter(Boolean);
}

function getAiComparePair() {
  return getSelectedMaterials().slice(0, 2);
}

function rejectedForCurrentRequest(item) {
  const result = state.recommendationResult;
  return result?.rejectedMaterialIds?.includes(item.id) ||
    result?.groups?.rejectedMaterials?.some((candidate) => candidate.material.id === item.id);
}

function canSendToAi(item) {
  return item?.externalAiAllowed === true && item.record_type === "commercial_grade" &&
    item.record_origin === "imported" && item.scope_status === "in_scope" &&
    item.catalog_visibility === "public" && typeof item.id === "string" &&
    item.id.length > 0 && item.id.length <= 128 && item.id.trim() === item.id &&
    !/^(comm|gen)-/i.test(item.id) && isVerifiedCatalogGrade(item) &&
    item.data_quality.reference_only === false && !rejectedForCurrentRequest(item);
}

const aiPropertyUnits = { density: "g/cm3", tensile_strength: "MPa", hdt: "degC", continuous_use_temperature: "degC" };

function aiEvidenceMatches(result, items, language = state.language) {
  const exactly = (object, keys) => object && typeof object === "object" && !Array.isArray(object) &&
    Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object, key));
  if (!items.every(canSendToAi) || !exactly(result, ["schemaVersion", "kind", "language", "groups"]) ||
      result.schemaVersion !== 1 || result.language !== language ||
      result.kind !== (items.length === 1 ? "analysis" : "comparison") ||
      !Array.isArray(result.groups) || !result.groups.length || result.groups.length > 6) return false;

  const seen = new Set();
  const fields = ["evidenceId", "evidenceVersion", "value", "unit", "valueType", "testStandard", "testCondition"];
  const sourceFields = ["sourceType", "sourceTitle", "sourceUrl", "sourceDate"];
  return result.groups.every(group => {
    if (!exactly(group, ["groupId", "propertyKey", "entries"]) ||
        typeof group.groupId !== "string" || !/^G-[0-9a-f]{24}$/.test(group.groupId) ||
        seen.has(group.groupId) || typeof group.propertyKey !== "string" || !Object.hasOwn(aiPropertyUnits, group.propertyKey) ||
        !Array.isArray(group.entries) || group.entries.length !== items.length) return false;
    seen.add(group.groupId);
    return group.entries.every((entry, index) => {
      const item = items[index];
      if (!exactly(entry, ["materialId", ...fields, "source"]) || entry.materialId !== item.id ||
          !/^P-[1-9]\d*$/.test(entry.evidenceId) || !Number.isSafeInteger(entry.evidenceVersion) ||
          entry.evidenceVersion < 1 || !Number.isFinite(entry.value) ||
          entry.unit !== aiPropertyUnits[group.propertyKey] || !["typical", "minimum", "maximum"].includes(entry.valueType) ||
          !exactly(entry.source, sourceFields) || !parseExternalSourceUrl(entry.source.sourceUrl) ||
          !["manufacturer", "official_datasheet"].includes(entry.source.sourceType) ||
          !["unit", "valueType", "testStandard", "testCondition"].every(field =>
            typeof entry[field] === "string" && entry[field].trim() && entry[field] === group.entries[0][field])) return false;
      const claims = item.evidence?.properties?.[group.propertyKey];
      const local = Array.isArray(claims) && claims.find(claim => claim?.evidenceId === entry.evidenceId);
      return local && local.propertyKey === group.propertyKey && local.verificationStatus === "verified" &&
        ["medium", "high"].includes(local.confidenceLevel) && local.conflictStatus === "none" &&
        window.MatFinderAI.claimIsVerifiable(local, group.propertyKey) &&
        fields.every(key => local[key] === entry[key]) &&
        sourceFields.every(key => local.source[key] === entry.source[key]);
    });
  });
}

// The server owns evidence selection. Recheck every field against full local
// details, and verify its content-based identifier where Web Crypto is available.
async function checkAiEvidence(result, items, language) {
  if (!aiEvidenceMatches(result, items, language)) throw new Error("Mismatched AI evidence");
  if (!window.crypto?.subtle) return;
  await Promise.all(result.groups.map(async ({ propertyKey, groupId, entries }) => {
    const input = JSON.stringify([result.kind, language, propertyKey, entries]);
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
    const hex = Array.from(new Uint8Array(digest, 0, 12), byte => byte.toString(16).padStart(2, "0")).join("");
    if (groupId !== "G-" + hex) throw new Error("Invalid evidence group ID");
  }));
}

function cachedAiEvidence(cache, key, items) {
  const result = cache.get(key);
  if (result && !aiEvidenceMatches(result, items)) {
    cache.delete(key);
    return null;
  }
  return result;
}

function renderAiEvidence(container, items, result) {
  const blocks = result.groups.map(group => {
    const [, en, zh] = propertyEvidenceDefinitions.find(([key]) => key === group.propertyKey);
    const first = group.entries[0];
    const valueType = { typical: "典型值", minimum: "最小值", maximum: "最大值" }[first.valueType];
    const block = renderAnalysisBlock(keyedText(en, zh), [first.testStandard, first.testCondition,
      keyedText(first.valueType, valueType || first.valueType)].join(" · "));
    const grid = document.createElement("div");
    grid.className = "ai-evidence-entries";
    group.entries.forEach((entry, index) => {
      const cell = document.createElement("div");
      const link = renderTextElement("a", entry.source.sourceTitle);
      link.href = parseExternalSourceUrl(entry.source.sourceUrl);
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      cell.append(renderTextElement("span", materialName(items[index])),
        renderTextElement("strong", String(entry.value) + " " + entry.unit),
        link, renderTextElement("small", [entry.evidenceId, "v" + entry.evidenceVersion, entry.source.sourceDate].filter(Boolean).join(" · ")));
      grid.append(cell);
    });
    block.append(grid, renderTextElement("small", keyedText("Evidence group ", "证据组 ") + group.groupId));
    return block;
  });
  container.replaceChildren(renderTextElement("p", keyedText(
    "AI selected these records. Values, conditions and sources come from the local catalog.",
    "AI 仅筛选证据。数值、试验条件和来源均取自本地目录。"), "ai-evidence-note"), ...blocks);
}

function renderAiFallback(container, items, blockedIds) {
  const blocked = items.filter(item => blockedIds?.includes(item.id));
  const notice = blocked.length
    ? keyedText("AI unavailable for ", "无法发送给 AI 的牌号为 ") + blocked.map(materialName).join(" / ")
    : keyedText("No verified AI selection. Review the original records below or try again.",
      "未取得可核实的 AI 结果。可展开查看本地原始证据，或手动重试。");
  const disclosures = items.map(item => {
    const details = document.createElement("details");
    details.className = "analysis-block ai-local-evidence";
    details.append(renderTextElement("summary", keyedText("Local evidence · ", "本地原始证据 · ") + materialName(item)));
    details.addEventListener("toggle", () => {
      if (!details.open || details.children.length > 1) return;
      const table = document.createElement("div");
      table.innerHTML = renderPropertyEvidence(item);
      details.append(table);
    });
    return details;
  });
  container.replaceChildren(renderTextElement("p", notice, "ai-evidence-note"), ...disclosures);
}

function updateAiControls() {
  const seconds = Math.ceil((aiCooldownUntil - Date.now()) / 1000);
  const update = (button, notice, label, items, allowed, pending, cached) => {
    const names = items.map(materialName).join(" / ");
    button.setAttribute("aria-label", names ? `${label} · ${names}` : label);
    button.disabled = !allowed || pending || (!cached && seconds > 0);
    notice.hidden = !allowed || pending;
    notice.textContent = cached ? t("aiCachedNotice") : seconds > 0 ? t("aiCooldown", seconds) : t("aiDisclosure");
  };
  const item = state.activeMaterial;
  const key = getLanguageCacheKey(item?.id);
  for (const [pendingKey, owner] of pendingAnalyses) {
    if (pendingKey !== key || owner.item !== item || !canSendToAi(item)) pendingAnalyses.delete(pendingKey);
  }
  update(elements.runAiAnalysisButton, elements.aiAnalysisNotice, t("analyzeWithAi"),
    item ? [item] : [], canSendToAi(item), pendingAnalyses.has(key),
    item && cachedAiEvidence(state.analysisCache, key, [item]));
  const pair = getAiComparePair();
  update(elements.runAiCompareButton, elements.aiCompareNotice, t("compareWithAi"),
    pair, pair.length === 2 && pair.every(canSendToAi), Boolean(aiComparisonInteraction.pending),
    pair.length === 2 && cachedAiEvidence(state.aiCompareCache, getAiCompareCacheKey(pair), pair));
}

// Analysis and comparison share a server budget. Only re-enable controls, never auto-retry.
function observeAiRateLimit(response) {
  if (response.status !== 429) return;
  aiCooldownUntil = Math.max(aiCooldownUntil, Date.now() + (retryAfterMs(response) || 1000));
  window.clearTimeout(aiCooldownTimer);
  function refresh() {
    updateAiControls();
    const remaining = aiCooldownUntil - Date.now();
    if (remaining > 0) aiCooldownTimer = window.setTimeout(refresh, Math.min(1000, remaining));
  }
  refresh();
}

function getAiCompareCacheKey(pair, language = state.language) {
  return JSON.stringify([language, pair.map((item) => item.id)]);
}

function syncAiComparisonContext(force = false) {
  const pair = getAiComparePair();
  const key = pair.length === 2 ? getAiCompareCacheKey(pair) : JSON.stringify([state.language, null]);
  if (force || key !== aiComparisonInteraction.key) {
    aiComparisonInteraction.key = key;
    aiComparisonInteraction.generation += 1;
    aiComparisonInteraction.pending = null;
    aiComparisonInteraction.error = null;
  }
}

function ownsAiComparisonRequest(request) {
  const pair = getAiComparePair();
  return aiComparisonInteraction.pending === request &&
    aiComparisonInteraction.generation === request.generation &&
    pair.length === 2 && getAiCompareCacheKey(pair) === request.key;
}

function renderAiComparePanel() {
  syncAiComparisonContext();
  const selectedItems = getSelectedMaterials();
  const pair = selectedItems.slice(0, 2);
  const hasPair = pair.length === 2;

  updateAiControls();

  if (!hasPair) {
    elements.aiCompareTitle.textContent = t("selectTwoMaterials");
    elements.aiCompareStatus.textContent = t("gptComparison");
    elements.aiCompareContent.innerHTML = `<p class="recommendation-empty">${t("aiCompareEmpty")}</p>`;
    return;
  }

  elements.aiCompareTitle.textContent = `${pair[0].abbr} vs ${pair[1].abbr}`;

  if (!pair.every(canSendToAi)) {
    if (aiComparisonInteraction.pending) syncAiComparisonContext(true);
    elements.aiCompareStatus.textContent = t("unavailable");
    const reason = pair.every(item => isVerifiedCatalogGrade(item) && !rejectedForCurrentRequest(item))
      ? "aiPairNotAuthorized" : "aiPairBlocked";
    const blocked = pair.filter(item => !canSendToAi(item)).map(item => materialName(item) + " (" + item.id + ")");
    elements.aiCompareContent.replaceChildren(renderTextElement("p",
      t(reason) + " " + blocked.join(" / "), "recommendation-empty"));
    return;
  }

  if (aiComparisonInteraction.pending) {
    renderAiComparisonLoading(pair);
    return;
  }

  const cacheKey = getAiCompareCacheKey(pair);
  if (state.aiCompareCache.has(cacheKey)) {
    renderAiComparison(pair, state.aiCompareCache.get(cacheKey), t("cachedComparison"));
    return;
  }

  if (aiComparisonInteraction.error) {
    renderAiComparisonError(pair, aiComparisonInteraction.error);
    return;
  }

  elements.aiCompareStatus.textContent = selectedItems.length > 2 ? t("usingFirstTwo") : t("ready");
  elements.aiCompareContent.replaceChildren(renderTextElement("p",
    t("selectReady", materialName(pair[0]), materialName(pair[1])), "recommendation-empty"));
}

async function runAiComparison() {
  syncAiComparisonContext();
  const pair = getAiComparePair();
  if (pair.length !== 2 || !pair.every(canSendToAi)) return;

  if (aiComparisonInteraction.pending) return aiComparisonInteraction.pending.promise;

  const cacheKey = getAiCompareCacheKey(pair);
  if (cachedAiEvidence(state.aiCompareCache, cacheKey, pair)) {
    aiComparisonInteraction.error = null;
    renderAiComparePanel();
    return;
  }
  if (Date.now() < aiCooldownUntil) return;

  const request = {
    key: cacheKey, generation: aiComparisonInteraction.generation,
    pair, materialIds: pair.map((item) => item.id), language: state.language, promise: null
  };
  aiComparisonInteraction.pending = request;
  aiComparisonInteraction.error = null;
  renderAiComparePanel();

  request.promise = (async () => {
    try {
      const response = await fetch(apiUrl("/api/material-comparison"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialIds: request.materialIds, language: request.language })
      });
      observeAiRateLimit(response);
      if (!ownsAiComparisonRequest(request)) return;
      const payload = await response.json();
      if (!ownsAiComparisonRequest(request) || !getAiComparePair().every(canSendToAi)) return;

      if (!response.ok) {
        aiComparisonInteraction.error = Array.isArray(payload?.materialIds) ? payload.materialIds : [];
        renderAiComparisonError(request.pair, aiComparisonInteraction.error);
        return;
      }
      if (!Array.isArray(payload?.materialIds) || payload.materialIds.length !== 2 ||
          payload.materialIds.some((id, index) => id !== request.materialIds[index])) {
        throw new Error("Invalid AI comparison material identity.");
      }

      await checkAiEvidence(payload.comparison, request.pair, request.language);
      if (!ownsAiComparisonRequest(request)) return;
      if (!aiEvidenceMatches(payload.comparison, getAiComparePair())) throw new Error("Stale comparison");
      renderAiComparison(request.pair, payload.comparison, t("generatedByGpt"));
      state.aiCompareCache.set(cacheKey, payload.comparison);
    } catch {
      if (!ownsAiComparisonRequest(request)) return;
      aiComparisonInteraction.error = [];
      renderAiComparisonError(request.pair, []);
    } finally {
      // An obsolete completion must not release a newer interaction's pending request.
      if (ownsAiComparisonRequest(request)) {
        aiComparisonInteraction.pending = null;
        updateAiControls();
      }
    }
  })();
  return request.promise;
}

function renderAiComparisonLoading(pair) {
  elements.aiCompareStatus.textContent = t("generating");
  elements.aiCompareContent.replaceChildren(renderTextElement("p",
    t("sendingComparison", materialName(pair[0]), materialName(pair[1])), "recommendation-empty"));
}

function renderAiComparison(pair, comparison, status) {
  elements.aiCompareStatus.textContent = status;
  renderAiEvidence(elements.aiCompareContent, pair, comparison);
}

function renderAiComparisonError(pair, blockedIds) {
  elements.aiCompareStatus.textContent = t("unavailable");
  renderAiFallback(elements.aiCompareContent, pair, blockedIds);
}

async function showDetail(id) {
  const requestId = ++detailRequestId;
  elements.analysisSlot.append(elements.analysisPanel);
  state.selectedMaterialId = id;
  state.activeMaterial = null;
  state.activeMaterialError = null;
  rerenderActiveAnalysis();
  updateCopilotContext();

  elements.detailContent.innerHTML = `
    <div class="profile-hero">
      <div>
        <p class="result-label">${state.language === "zh" ? "正在加载完整证据" : "Loading complete evidence"}</p>
        <p class="summary">${state.language === "zh" ? "正在读取来源、测试条件与质量问题……" : "Retrieving sources, test conditions, and quality issues\u2026"}</p>
      </div>
    </div>
  `;
  if (!elements.detailDialog.open) {
    elements.detailDialog.showModal();
  }

  let item;
  try {
    item = await resolveMaterialById(id);
    if (requestId !== detailRequestId || !elements.detailDialog.open) return;
    renderRecommendationDetail(item);
  } catch (error) {
    if (requestId !== detailRequestId || !elements.detailDialog.open) return;
    if (materialDetailCache.get(id) === item) materialDetailCache.delete(id);
    state.activeMaterial = null;
    state.activeMaterialError = error.message;
    rerenderActiveAnalysis();
    updateCopilotContext();
    elements.detailContent.innerHTML = `
      <section class="profile-section data-quality-section is-rejected">
        <h2>${state.language === "zh" ? "完整材料记录加载失败" : "Failed to load the complete material record"}</h2>
        <p>${escapeHtml(error.message)}</p>
      </section>
    `;
    return;
  }

  selectMaterialForAnalysis(item, requestId);
}

function selectMaterialForAnalysis(item, requestId = detailRequestId) {
  if (requestId !== detailRequestId) return;
  state.selectedMaterialId = item.id;
  state.activeMaterial = item;
  state.activeMaterialError = null;
  rerenderActiveAnalysis();
  if (state.route === "copilot") {
    updateCopilotContext();
  }
}

async function runAiAnalysis() {
  const item = state.activeMaterial;
  if (!canSendToAi(item)) return;
  const cacheKey = getLanguageCacheKey(item.id);
  if (cachedAiEvidence(state.analysisCache, cacheKey, [item])) return rerenderActiveAnalysis();
  if (pendingAnalyses.has(cacheKey) || Date.now() < aiCooldownUntil) return;
  const owner = { item, language: state.language };
  const current = () => pendingAnalyses.get(cacheKey) === owner &&
    state.activeMaterial === item && getLanguageCacheKey(item.id) === cacheKey && canSendToAi(item);
  pendingAnalyses.set(cacheKey, owner);
  rerenderActiveAnalysis();

  try {
    const response = await fetch(apiUrl("/api/material-analysis"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ materialId: item.id, language: state.language })
    });
    observeAiRateLimit(response);
    const payload = await response.json();

    if (!current()) return;
    if (!response.ok) {
      renderAnalysisError(item, Array.isArray(payload?.materialIds) ? payload.materialIds : []);
      return;
    }

    if (payload?.materialId !== item.id || !payload.analysis) {
      throw new Error("Invalid AI analysis material identity.");
    }
    await checkAiEvidence(payload.analysis, [item], owner.language);
    if (!current()) return;
    if (!aiEvidenceMatches(payload.analysis, [item])) throw new Error("Stale analysis");
    renderAnalysis(item, payload.analysis, t("generatedByGpt"));
    state.analysisCache.set(cacheKey, payload.analysis);
  } catch {
    if (current()) renderAnalysisError(item, []);
  } finally {
    if (pendingAnalyses.get(cacheKey) === owner) pendingAnalyses.delete(cacheKey);
    updateAiControls();
  }
}

function renderAnalysisQualityBlocked(item) {
  if (rejectedForCurrentRequest(item)) {
    elements.analysisStatus.textContent = t("unavailable");
    elements.analysisContent.replaceChildren(renderTextElement("p", t("aiRejected"), "recommendation-empty"));
    return;
  }
  if (isVerifiedCatalogGrade(item) && item.externalAiAllowed !== true) {
    elements.analysisStatus.textContent = t("unavailable");
    elements.analysisContent.replaceChildren(renderTextElement("p", t("aiNotAuthorized"), "recommendation-empty"));
    return;
  }
  const languageIsZh = state.language === "zh";
  const issues = Array.isArray(item.data_quality?.issues) ? item.data_quality.issues : [];
  elements.analysisStatus.textContent = languageIsZh ? "数据已阻断" : "Data blocked";
  elements.analysisContent.innerHTML = `
    <div class="analysis-block analysis-quality-blocked">
      <h3>${languageIsZh ? "不会把不可信记录发送给 AI 继续解释" : "Untrusted record is not sent to AI for further interpretation"}</h3>
      <p>${
        languageIsZh
          ? "先修复来源或异常数值，再进行材料分析；否则 AI 只会把错误包装得更流畅。"
          : "Correct the source or implausible values before analysis; otherwise AI would only make the error sound more convincing."
      }</p>
      ${renderProfileList(
        issues.length
          ? issues.map((entry) => languageIsZh ? entry.zh : entry.en)
          : [languageIsZh ? "该记录没有足够的可验证来源。" : "This record lacks sufficient verifiable evidence."]
      )}
    </div>
  `;
}

function renderAnalysisLoading(item) {
  elements.analysisStatus.textContent = t("generating");
  elements.analysisContent.replaceChildren(renderTextElement("p",
    t("sendingAnalysis", materialName(item)), "recommendation-empty"));
}

function renderAnalysis(item, analysis, status) {
  elements.analysisStatus.textContent = status;
  renderAiEvidence(elements.analysisContent, [item], analysis);
}

function renderAnalysisError(item, blockedIds) {
  elements.analysisStatus.textContent = t("unavailable");
  renderAiFallback(elements.analysisContent, [item], blockedIds);
}

init().catch(() => {
  if (catalogLoadError) return; // A recoverable catalog notice is already visible.
  elements.recommendationResults.innerHTML = `<p class="recommendation-empty">${t("unavailable")}</p>`;
  elements.materialsGrid.innerHTML = "";
  elements.emptyState.hidden = false;
  elements.emptyState.textContent = t("unavailable");
});
