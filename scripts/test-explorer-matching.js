"use strict";

// Offline regression checks. Exercise the same matcher and public projection as /.
const assert = require("node:assert/strict");
const createExplorer = require("../public/assets/explorer/explorer.js");
const data = require("../public/assets/explorer/materials.json");
const { match, natural } = createExplorer(data);

function results(query) {
  const model = match(query);
  assert.ok(!model.unsupported, query);
  assert.ok(model.ranked.length, query);
  return model;
}

function checkEveryResult(query, eligible) {
  const { direct, ranked } = results(query);
  for (const { r } of [...direct, ...ranked]) {
    assert.ok(eligible(r), query + " unexpectedly returned " + r.code);
  }
}

function blocked(query, reason) {
  const m = match(query);
  assert.equal(m.unsupported, true, query);
  assert.equal(m.reason, reason, query);
  assert.equal(m.direct.length + m.ranked.length, 0, query);
}

// F11. A duplicate label must retain all IDs. A matching code is insufficient.
assert.ok(data.length >= 1197);
let checks = 0;
for (const r of data) {
  for (const key of ["zh", "en", "code"]) {
    const m = results(r[key]);
    assert.ok(m.direct.slice(0, 12).some(x => x.r.id === r.id), key + ": " + r.id);
    assert.ok(m.ranked.some(x => x.r.id === r.id), key + ": " + r.id);
    checks++;
  }
}
for (const [input, code] of [
  ["ＰＡ　６６", "PA66"], ["pa-66", "PA66"], ["ss304", "SS 304"],
  ["CF/PEEK", "CF/PEEK"], ["CF-PEEK", "CF-PEEK"],
  [" Carbon   fiber epoxy composite ", "CF/EP"],
  ["碳纤维增强环氧树脂", "CF/EP"], ["有机玻璃", "PMMA"],
  ["赛钢", "POM"], ["304不锈钢", "SS 304"],
]) {
  assert.equal(results(input).direct[0].r.code, code, input);
}
for (const [input, code] of [["acrylic", "PMMA"], ["Teflon", "PTFE"]]) {
  const m = results(input);
  assert.equal(m.direct[0].r.code, code);
  assert.equal(m.ranked[0].r.code, code);
  assert.equal(m.notices.alias, code);
}
for (const label of ["PPA", "ACM", "PVF", "奥氏体不锈钢", "氧化铝陶瓷"]) {
  const expected = data.filter(r => r.code === label || r.zh === label).map(r => r.id);
  assert.ok(expected.length > 1);
  assert.deepEqual(results(label).direct.map(x => x.r.id).sort(), expected.sort());
}

// F22. Assert the complete visible and recommended sets, including variants.
const noABS = r => !/(?:^|[ /-])ABS(?:$|[ /-])/.test(r.code) && r.code !== "MABS";
const noPC = r => !/(?:^|[ /-])PC(?:$|[ /-])/.test(r.code);
// Check both lists, not just the first card. Any recognised exclusion should
// also warn that a name/code match cannot guarantee the full formulation.
function screened(query, eligible, keep) {
  const m = results(query);
  assert.equal(m.notices.excluded, true, query);
  for (const { r } of m.direct.concat(m.ranked)) assert.ok(eligible(r), query + " leaked " + r.code);
  assert.ok(m.ranked.some(x => x.r.code === keep), query + " should retain " + keep);
}
for (const query of [
  "手机外壳，不接受ABS", "phone case ABS should be avoided", "手机外壳，拒绝使用ＡＢＳ",
  "手机外壳，ABS不可接受", "手机外壳，ABS不接受", "手机外壳，ABS 除外", "手机外壳，避免使用 ABS",
  "手机外壳，不接受含有ABS的材料", "手机外壳，不能接受丙烯腈-丁二烯-苯乙烯",
  "phone case avoid using ABS", "phone case ABS must be avoided", "phone case ABS is unacceptable",
  "手机外壳，ABS不应使用", "phone case ABS can't be used", "phone case ABS should never be used",
  "phone case ABS should not be included", "phone case not accepting ABS",
  "phone case ABS excluded", "phone case ABS cannot be used", "phone case ABS is not accepted",
  "do not accept ABS for a phone case", "phone case must not allow ABS", "phone case, ban ABS",
  "phone case, prohibit ABS", "phone case acrylonitrile butadiene styrene should be avoided",
  "phone case, prefer PC and ABS should be avoided", "phone case must use PC, ABS banned",
  "手机外壳，优先PC，ABS禁用", "手机外壳，必须是PC，ABS禁用", "手机外壳，禁用ABS，PC可以",
  "phone case avoid ABS, PC is allowed", "phone case, avoid ABS and prefer PC"
]) screened(query, noABS, "PC");
for (const query of [
  "手机外壳，不接受PC和ABS", "手机外壳，拒绝聚碳酸酯、ABS", "手机外壳，PC与ABS均不可接受",
  "phone case PC and ABS should be avoided", "phone case neither PC nor ABS",
  "phone case PC and ABS are both prohibited", "phone case, avoid ABS, and avoid PC",
  "phone case do not accept polycarbonate or ABS", "phone case PC + ABS must be avoided",
  "phone case PC and ABS resins are not allowed", "phone case, exclude PC grades, PA66, and ABS plastics",
  "手机外壳，禁用 PC，尼龙66 以及 ABS 树脂"
]) screened(query, r => noPC(r) && noABS(r), "TPU");
// A named blend is a single product, unlike an explicit list of components.
for (const query of ["手机外壳，不接受PC/ABS", "phone case PC/ABS should be avoided"]) {
  for (const code of ["ABS", "PC"]) screened(query, r => r.code !== "PC/ABS", code);
}
// With no positive query, compare the entire catalog by ID. This catches
// leaks in generated variants and over-filtering of unrelated codes.
for (const [queries, eligible] of [
  [["不接受ABS", "ABS should be avoided", "do not accept ABS", "ABS should be avoided.",
    "should not use ABS", "must be free of ABS", "请勿使用ABS。", "no ABS, please!"], noABS],
  [["No ABS, no PC", "do not accept PC or ABS", "不接受 ABS、PC。"], r => noABS(r) && noPC(r)],
  [["不接受聚碳酸酯", "polycarbonate should be avoided"], noPC],
  [["拒绝聚丙烯", "PP should be avoided"], r => !/(?:^|[ /-])PP(?:$|[ /-])/.test(r.code)],
  [["不接受尼龙66", "拒绝聚酰胺 66", "不接受尼龙六六", "PA-66 should be avoided", "nylon 6/6 is not accepted",
    "avoid nylon 6,6"], r => !/(?:^|[ /-])PA66(?:$|[ /-])/.test(r.code)]
]) {
  const expected = data.filter(eligible).map(r => r.id).sort();
  assert.ok(expected.length && expected.length < data.length);
  for (const query of queries) {
    const m = results(query);
    for (const list of [m.direct, m.ranked]) assert.deepEqual(list.map(x => x.r.id).sort(), expected, query);
  }
}
for (const query of [
  "手机外壳，不接受ABS和XYZ", "phone case XYZ and ABS should be avoided", "phone case ABS and XYZ should be avoided",
  "phone case, avoid PC, XYZ", "phone case, XYZ, PC banned", "手机外壳，不接受ABS，未知料",
  "phone case, avoid PC, xyz", "phone case, xyzz, ABS banned", "不接受尼龙666",
  "phone case Teflon should be avoided", "手机外壳，不接受特氟龙", "手机外壳，不排除ABS", "手机外壳，不禁止使用ABS",
  "phone case ABS should not be avoided", "phone case, do not exclude ABS"
]) blocked(query, "exclusion");
checkEveryResult("avoid ABS, film", noABS);
for (const name of ["PA", "polyamide", "聚酰胺"]) {
  const expected = results("禁用尼龙").ranked.map(x => x.r.id).sort();
  assert.deepEqual(results("不接受" + name).ranked.map(x => x.r.id).sort(), expected);
}
console.log("F22 bilingual exclusion scope, component and alias identity, unknown materials and positive controls PASS");
for (const query of ["手机外壳，禁用ABS", "不要 ABS", "phone case without ABS", "ABS-free phone case"]) {
  checkEveryResult(query, noABS);
}
for (const query of [
  "手机外壳，不得使用ABS", "手机外壳，严禁使用ABS", "手机外壳，不可用ABS", "手机外壳，不得含有ABS",
  "手机外壳，不可选用 ABS", "手机外壳不能含 ABS", "手机外壳，严禁添加ＡＢＳ",
  "手机壳，ABS 禁用", "phone case ABS prohibited", "phone case must be free of ABS",
  "phone case ABS is not permitted", "phone case should not contain ABS", "do not use ABS for a phone case",
  "phone case can't include ABS", "phone case ABS must not be used",
  "手机外壳，ABS不能使用", "手机外壳，不能是ABS", "phone case must not be ABS"
]) {
  assert.equal(results(query).notices.excluded, true, query);
  checkEveryResult(query, noABS);
  assert.ok(results(query).ranked.some(x => x.r.code === "PC"), query + " should retain PC");
}
for (const query of [
  "透明外壳，禁止使用PC", "除了PC以外的透明材料", "not PC transparent cover",
  "phone case without PC", "不含PC的透明罩", "禁止使用聚碳酸酯的透明外壳",
  "除PC外的透明材料", "PC以外的透明材料", "透明护罩，无 PC", "非PC的外壳",
  "non-PC transparent cover", "phone case not made of PC", "透明盖需无聚碳酸酯",
]) {
  checkEveryResult(query, noPC);
}
checkEveryResult("除去ABS的手机壳", noABS);
checkEveryResult("不锈钢以外的金属", r => !/stainless/i.test(r.en));
for (const query of ["PE", "聚乙烯", "polyethylene"]) {
  checkEveryResult(query, r => r.zh.includes("聚乙烯") && !r.zh.includes("聚乙烯醇"));
  assert.ok(results(query).ranked.some(x => x.r.code === "HDPE"));
}
checkEveryResult("包装薄膜，禁用PE", r => !/^(?:HDPE|LDPE|LLDPE|MDPE|HMWPE|UHMWPE|PEX|RM-PE|WPC-PE)\b/.test(r.code));
assert.ok(!results("无人机机架").notices.excluded);
for (const query of [
  "手机外壳，不用PC和ABS", "手机外壳，禁止 PC、ABS", "禁用 ABS，PC",
  "phone case without PC and ABS", "no PC, ABS", "avoid PC or ABS",
  "手机壳不含PC，禁用ABS", "phone case without polycarbonate or ABS",
  "手机外壳，不得使用ABS和PC", "手机外壳，严禁使用 PC、ABS", "手机外壳，PC与ABS均不可用",
  "phone case PC and ABS are not permitted", "phone case, PC, ABS prohibited",
  "phone case, polycarbonate or ABS banned", "phone case free of ABS and PC",
  "phone case ABS/PC prohibited", "phone case PC and ABS must not be used",
  "手机外壳，禁用PC，ABS禁用", "phone case without PC, ABS prohibited",
]) {
  checkEveryResult(query, r => noABS(r) && noPC(r));
}
for (const query of ["非金属支架", "non-metal bracket", "nonmetallic bracket", "不要金属的手机外壳"]) {
  checkEveryResult(query, r => r.cat !== "Metals");
}
assert.ok(match("不要 PC").direct.some(x => x.r.code === "PCTG"));
for (const query of ["手机壳禁用XYZ", "phone case without PC and unknown", "不需要透明的外壳"]) {
  blocked(query, "exclusion");
}
for (const query of [
  "手机外壳，不得使用XYZ", "手机壳严禁采用ABS及未知料", "手机外壳，XYZ禁用",
  "phone case, XYZ prohibited", "phone case XYZ and ABS banned", "phone case free of unknown",
  "phone case must not contain ABS and unknown", "phone case ABS and XYZ are not permitted",
  "phone case PC and Teflon prohibited", "phone case, ABS is not prohibited"
]) blocked(query, "exclusion");
for (const query of ["密度小于 1 的塑料", "density < 1 g/cm³ plastic", "tensile strength at least 60 MPa", "≤ 1.0 g/cm³"]) {
  blocked(query, "numeric");
}
for (const query of ["no-warp 3d printing", "无翘曲3D打印材料"]) {
  const model = results(query);
  assert.equal(model.notices.warp, true);
  assert.ok(model.ranked.slice(0, 3).some(x => ["PETG", "PLA", "ABS"].includes(x.r.code)));
}
assert.equal(results("耐 200°C 高温的绝缘件").notices.numeric, true);
assert.ok(!results("不易变形的支架").notices.excluded);

// F40. Alloy searches exclude pure aluminum, ceramics and composites.
for (const query of [
  "铝合金", "铝合金散热器", "aluminum alloy heat sink", "Aluminium-alloy heatsink",
  "散热器用铝材，必须是铝合金", "散热器铝材，要求铝合金", "铝合金（aluminum）散热器",
  "aluminium heat sink, must be an aluminium alloy", "aluminum cooling bracket, aluminium-alloy only",
  "散热器，钛合金也考虑过，但必须是铝合金", "titanium alternatives, must use aluminum alloys"
]) {
  checkEveryResult(query, r => r.cat === "Metals" && /^铝合金/.test(r.zh));
  assert.ok(results(query).ranked.some(x => x.r.code === "Al 6061"));
}
for (const query of ["AlN", "氮化铝", "aluminium nitride"]) {
  assert.equal(results(query).direct[0].r.code, "AlN", query);
}
assert.equal(results("工业纯铝").direct[0].r.code, "Al 1100");
assert.ok(results("铝合金或钛合金支架").ranked.some(x => x.r.code.startsWith("Ti")));
assert.ok(results("必须是铝合金或钛合金支架").ranked.some(x => x.r.code.startsWith("Ti")));
assert.ok(results("heatsink must be aluminum alloy or titanium").ranked.some(x => x.r.code.startsWith("Ti")));
// F40. The punctuation between alternatives must not remove titanium.
const alloyCodes = query => Array.from(results(query).ranked, x => x.r.code).sort();
const joined = alloyCodes("散热器必须采用铝合金或者钛合金");
const separated = alloyCodes("散热器必须采用铝合金，或者钛合金");
assert.ok(joined.includes("Ti-6Al-4V") && joined.includes("Al 6061"));
assert.deepEqual(separated, joined, "F40 comma-separated alloy alternatives");
const aluminum = r => r.cat === "Metals" && r.zh.startsWith("铝合金");
const titanium = r => r.cat === "Metals" && r.zh.startsWith("钛合金");
const zhChoice = "散热器必须采用铝合金，或者钛合金";
const enChoice = "heat sink must be aluminum alloy, or titanium alloy";
function checkAlloyChoice(query, expected) {
  const { direct, ranked } = results(query);
  for (const { r } of [...direct, ...ranked]) {
    assert.ok(aluminum(r) || titanium(r), query + " unexpectedly returned " + r.code);
  }
  const top = ranked.slice(0, 3).map(x => x.r.code);
  assert.ok(top.includes("Al 6061") && top.includes("Ti-6Al-4V"), query + ": " + top);
  if (expected) assert.deepEqual(ranked.map(x => x.r.code).sort(), expected, query);
}
for (const [first, second] of [["铝合金", "钛合金"], ["钛合金", "铝合金"]]) {
  for (const join of ["或者", "，或者", ", 或", "、或是", "；或者采用", " / "]) {
    checkAlloyChoice("散热器必须采用" + first + join + second, joined);
  }
}
const english = alloyCodes("heat sink must be aluminum alloy or titanium alloy");
for (const [first, second] of [["aluminum alloy", "titanium alloy"], ["titanium alloy", "aluminum alloy"]]) {
  for (const join of [" or ", ", or ", "， OR ", "; or "]) {
    checkAlloyChoice("heat sink must be " + first + join + second, english);
  }
}
for (const query of [
  "必须采用铝合金，或者钛合金", "钛合金或者铝合金", "aluminium-alloy or titanium-alloy only",
  "散热器也考虑过不锈钢，但必须采用铝合金，或者钛合金",
  "stainless steel considered, heat sink must be either an aluminium alloy, or a titanium alloy"
]) checkAlloyChoice(query);
// Strong matches for one family must not occupy all three advisor places.
for (const scenario of ["aircraft frame", "small bracket", "resist corrosion"]) {
  const query = scenario + " must be aluminum alloy, or titanium alloy";
  const { ranked } = results(query);
  const top = ranked.slice(0, 3);
  assert.ok(top.some(x => aluminum(x.r)) && top.some(x => titanium(x.r)), query);
  checkEveryResult(query, r => aluminum(r) || titanium(r));
  for (const eligible of [aluminum, titanium]) {
    const rows = ranked.filter(x => eligible(x.r));
    const ordered = [...rows].sort((a, b) => b.score - a.score || a.r.pop - b.r.pop);
    assert.deepEqual(rows.map(x => x.r.id), ordered.map(x => x.r.id), query);
  }
}
// A separate constraint or prohibition cannot be widened into an alternative.
for (const query of [
  "铝合金或者钛合金，必须采用铝合金", "散热器必须是铝合金，或者减轻重量，钛合金曾被考虑",
  zhChoice + "，禁用钛合金", zhChoice + "，钛合金禁用", "铝合金或者钛合金，钛合金禁用",
  enChoice + ", exclude titanium alloy", enChoice + ", titanium alloys are prohibited"
]) checkEveryResult(query, aluminum);
for (const query of [
  "散热器也考虑过铝合金，但必须采用钛合金", "aluminum alloy considered, titanium alloy required",
  zhChoice + "，禁用铝合金", enChoice + ", exclude aluminium-alloys"
]) checkEveryResult(query, titanium);
for (const query of [
  zhChoice + "，禁止使用铝合金，或者钛合金", enChoice + ", exclude aluminum alloy, or titanium alloy",
  zhChoice + "，铝合金，钛合金禁用", enChoice + ", aluminum alloy, titanium alloy banned",
  "散热器必须采用铝合金，同时必须使用钛合金", "heat sink must use titanium alloy, aluminum alloy required"
]) {
  const model = match(query);
  assert.ok(!model.unsupported, query);
  assert.equal(model.direct.length + model.ranked.length, 0, query);
}
blocked(zhChoice + "，禁用钛合金，或者未知料", "exclusion");
blocked(enChoice + ", density below 4 g/cm³", "numeric");
checkEveryResult("heatsink must be aluminum alloy or titanium", r => aluminum(r) || (r.cat === "Metals" && /钛/.test(r.zh)));
assert.ok(results("铝材散热器").ranked.some(x => x.r.code === "Al 1100"));
checkEveryResult("散热器，禁用铝合金", r => !r.zh.startsWith("铝合金"));
for (const query of natural.flat()) assert.ok(results(query).ranked.length >= 3, query);
for (const query of ["asdfghjkl", "🙂🙂"]) {
  const m = match(query);
  assert.equal(m.ranked.length + m.direct.length, 0);
}
console.log("Explorer OK: " + checks + " ID lookups, aliases, exclusions, numeric/warpage limits, alloys and bilingual examples.");
