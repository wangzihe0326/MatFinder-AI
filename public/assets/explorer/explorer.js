'use strict';
// The general-purpose index is a public projection. It never includes private
// review records and is independent of verified commercial materials.
async function loadMaterials() {
  const response = await fetch('/assets/explorer/materials.json')
  if (!response.ok) throw new Error('Catalog unavailable')
  const rows = await response.json()
  if (!Array.isArray(rows) || !rows.length) throw new Error('Catalog empty')
  return rows
}
if (typeof module === 'object' && module.exports) module.exports = startExplorer
else loadMaterials().then(startExplorer).catch(() => {
  let en = false
  try { en = localStorage.getItem('matfinder.v1.en') === 'true' } catch {}
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  document.title = en ? 'MatFinder AI · Material explorer' : 'MatFinder AI · 材料探索与智能选材'
  const target = document.getElementById('content')
  document.getElementById('hero').hidden = true
  document.querySelector('.brand').disabled = true
  document.body.classList.remove('loading')
  target.setAttribute('aria-busy', 'false')
  target.textContent = en ? 'Could not load materials. ' : '通用材料加载失败，请重试。'
  const retry = document.createElement('button')
  retry.textContent = en ? 'Retry' : '重试'
  retry.onclick = () => location.reload()
  const grades = document.createElement('a')
  grades.href = '/materials'
  grades.textContent = en ? 'Grades' : '牌号目录'
  target.append(retry, ' · ', grades)
})

function startExplorer(DATA) {
// Bilingual retrieval examples. Candidate order is a starting point for exploration only.
// Each row contains a Chinese topic, an English topic, search cues and candidate family IDs.
const CASES = [
  // Applications
  ['手机外壳', 'Phone enclosure', '手机 手机壳 手机外壳 手机后盖 手机保护壳 手机中框 手机套 smartphone phone cellphone phonecase mobilephone', 'PC/ABS ABS PC TPU Al_6061'],
  ['无人机机架', 'Drone frame', '无人机 飞行器 四轴飞行器 无人机机架 无人机机身 无人机机臂 航拍机 穿越机 drone drones quadcopter multirotor UAV FPV', 'CF/EP Al_7075 CF-PA Al_6061 GF-PA66'],
  ['透明防护罩', 'Clear protective cover', '透明防护罩 透明保护罩 防护罩 透明罩 防护屏 观察窗 防护面罩 挡板 护罩 面屏 visor faceshield guard shield viewport', 'PC UV-PC PETG PMMA'],
  ['耐磨齿轮', 'Wear-resistant gears', '耐磨齿轮 齿轮 齿条 齿轮箱 减速齿轮 传动齿轮 小齿轮 gear gears gearbox pinion sprocket', 'POM PA66 POM-C PA6 PEEK 4140_steel'],
  ['3D打印', '3D printing', '3D打印 3d打印 三维打印 增材制造 打印耗材 打印线材 打印件 原型打样 快速成型 3dprint 3dprinting 3d-printed 3d filament FDM FFF prototyping', 'PLA PETG ABS TPU ASA PA12'],
  ['户外外壳', 'Outdoor enclosure', '户外外壳 室外外壳 户外机箱 室外机箱 户外设备 室外设备 户外壳体 防雨罩 室外罩壳 防雨箱 户外箱 weatherproof enclosure enclosures', 'ASA ASA-W UV-PC PBT/ASA Al_5052 SS_316'],
  ['食品包装', 'Food packaging', '食品包装 食品袋 食品容器 食品级 零食包装 食品接触 保鲜盒 饭盒 餐盒 食品 保鲜膜 食物 包装袋 food packaging foodpack takeaway lunchbox food-contact', 'PP PET LDPE HDPE LLDPE EVOH'],
  ['汽车零部件', 'Automotive parts', '汽车 轿车 汽车零部件 汽车配件 乘用车 车辆 车用 汽车部件 汽配 automotive automobile car cars vehicle', 'PP GF-PA66 PC/ABS Al_6061 TPO'],
  ['散热器', 'Heat sink', '散热器 散热片 散热鳍片 散热板 散热底座 散热模组 散热 fins heatsink heatsinks heat-sink radiator heatspreader', 'Al_6061 C110 Al_1100 Al_3003 AlN'],
  ['运动鞋', 'Athletic footwear', '运动鞋 跑鞋 球鞋 鞋底 鞋垫 中底 鞋材 运动鞋底 鞋子 sneakers sneaker shoe shoes footwear midsole outsole insole trainers', 'EVA TPU PEBA SBR NR'],
  ['密封圈', 'Sealing rings', '密封 密封件 密封圈 垫圈 胶圈 密封垫 油封 O型圈 O形圈 橡胶圈 gasket gaskets o-ring o-rings oring seal seals sealing', 'NBR EPDM FKM VMQ HNBR'],
  ['笔记本电脑外壳', 'Laptop chassis', '笔记本电脑 电脑外壳 笔记本外壳 电脑机壳 笔电 笔记本 laptop notebook ultrabook macbook', 'Al_6061 PC/ABS AZ91 GF-PC ABS'],
  ['耳机与耳塞', 'Earbud housings and tips', '耳机 耳塞 耳罩 耳机壳 蓝牙耳机 头戴式耳机 headphone headphones headset earbuds earbud earphones', 'ABS PC/ABS PC LSR SEBS'],
  ['手表表带', 'Watch straps', '表带 腕带 手表带 运动手环 智能手环 手环 手表 智能手表 watchband strap smartwatch wristband wearable', 'VMQ TPU FKM LSR SS_316'],
  ['键盘键帽', 'Keyboard keycaps', '键盘 键帽 机械键盘 键盘按键 keyboard keycap keycaps keyboards', 'PBT ABS PC POM'],
  ['玩具积木', 'Toys and building blocks', '玩具 积木 拼装玩具 玩具车 玩偶 模型玩具 toy toys brick bricks figurine', 'ABS PP HDPE HIPS'],
  ['饮料瓶与水杯', 'Drinks bottles and cups', '水瓶 饮料瓶 矿泉水瓶 塑料瓶 水杯 杯子 杯盖 随行杯 保温杯 运动水壶 bottle bottles tumbler flask cup cups drinkware', 'PET PP PCTG SS_304 Boro_glass'],
  ['热水管道', 'Hot water piping', '热水管 热水管道 地暖管 热水输送 暖通管 热水系统 hydronic underfloor hot-water', 'PEX CPVC PB-1 C110 SS_316'],
  ['给排水管', 'Water pipes', '水管 管道 给水管 排水管 排水管道 输水管 输水管道 管件 管材 piping pipes pipeline plumbing drainage', 'HDPE PVC PP PEX SS_304'],
  ['化学储罐', 'Chemical tanks', '化工储罐 化学储罐 酸碱槽 储液罐 储罐 药液桶 酸洗槽 化工容器 tank tanks vat reservoir', 'HDPE PP PVDF GFRP-VE PFA'],
  ['泵阀零件', 'Pumps and valves', '泵体 泵壳 水泵 叶轮 泵轮 阀体 阀门 阀座 球阀 泵阀 pump pumps impeller valve valves', 'SS_316 PVDF GF-PPS PTFE PEEK'],
  ['滑动轴承', 'Plain bearings', '轴承 轴套 滑动轴承 衬套 滑块 导轨 轴瓦 滑动件 bearing bearings bushing bushings slider sleeve', 'BG-PEEK POM-C C932 CF-PTFE PA66'],
  ['输送带与滑轨', 'Conveyors and wear strips', '输送带 传送带 输送链 耐磨条 传送链 滑轨 导向条 输送机 conveyor conveyors belt guideway', 'UHMWPE POM PA6 TPU HDPE'],
  ['紧固件与螺栓', 'Fasteners and bolts', '螺丝 螺栓 螺母 紧固件 螺钉 螺杆 铆钉 fastener fasteners screw screws bolt bolts nut nuts rivet', 'SS_304 4140_steel SS_316 Ti-6Al-4V PA66'],
  ['注塑模具', 'Injection molds', '注塑模具 塑料模具 模仁 模架 模具 压铸模 模芯 tooling mold mould molds moulds', 'H13 D2 Al_7075 4140_steel'],
  ['机器支架', 'Machinery brackets', '支架 机架 支撑架 安装架 金属框架 托架 结构支撑 机械框架 底座 bracket brackets mounting mount fixture frame', 'Al_6061 A36 1018_steel SS_304 GF-PA66'],
  ['机器人手臂', 'Robot arms', '机械臂 机械手 机器人 机器人手臂 机械夹爪 机器臂 协作机器人 robot robots robotic robotics gripper manipulator cobot', 'Al_6061 CF/EP Al_7075 GF-PA66 CF-PA'],
  ['自行车车架', 'Bicycle frames', '自行车 山地车 公路车 骑行 自行车架 自行车车架 单车 bicycle bike bikes cycling bicycles MTB', 'Al_6061 CF/EP Ti-6Al-4V 4140_steel'],
  ['球拍与运动器材', 'Rackets and sports equipment', '球拍 网球拍 羽毛球拍 高尔夫球杆 滑雪板 运动器材 体育器材 racket racquet badminton tennis golf snowboard skis', 'CF/EP GF/EP Al_6061 AF/EP'],
  ['行李箱', 'Luggage shells', '行李箱 拉杆箱 旅行箱 登机箱 箱包 硬壳箱 luggage suitcase suitcases trolley baggage', 'PC ABS PP PC/ABS Al_5052'],
  ['汽车保险杠', 'Car bumpers', '保险杠 前杠 后杠 汽车保险杠 车身包围 防撞杠 bumper bumpers fascia', 'TPO PP TF-PP PC/PBT'],
  ['车内饰板', 'Automotive trim', '汽车内饰 车内饰 中控台 仪表板 仪表盘 内饰件 门饰板 内饰板 车门板 dashboard trim console doorpanel', 'PP PC/ABS ABS TF-PP TPO'],
  ['车灯与透镜', 'Lamp covers and lenses', '车灯 大灯 尾灯 灯罩 透镜 镜片 导光板 照明罩 光学镜片 lamp headlamp headlight taillight lens lenses diffuser', 'PC PMMA UV-PC COC Boro_glass'],
  ['电池包外壳', 'Battery enclosures', '电池 电池包 电池壳 电池盒 电池仓 动力电池 电池外壳 充电宝 battery batteries powerbank cellpack', 'Al_5052 Al_6061 FR-PC GF-PP SMC'],
  ['电气连接器', 'Electrical connectors', '连接器 插头 插座 接插件 接线端子 连接端子 线束接头 connector connectors socket plug terminals terminal', 'GF-PBT PA66 LCP PPA GF-PPS'],
  ['电线电缆护套', 'Cable jackets', '电缆 电线 线缆 护套 电源线 绝缘线 线皮 电线外皮 电缆护套 cable cables wiring jacketing wire', 'PVC LDPE TPU ETFE FEP'],
  ['电路板基材', 'Circuit substrates', '电路板 线路板 印刷电路板 柔性电路板 电子基板 覆铜板 PCB FPC substrate circuit motherboard', 'G10/FR4 PI_film Al2O3_96 AlN LCP_film'],
  ['电子设备外壳', 'Electronics housings', '电子外壳 电子产品 电子设备外壳 电器外壳 控制盒 电源外壳 塑料外壳 机壳 机箱 外壳 壳体 充电器 路由器 housing housings casing electronics charger router', 'PC/ABS ABS FR-PC FR-ABS PC'],
  ['风扇叶片', 'Fan blades', '风扇 叶片 风扇叶片 扇叶 风机 风轮 鼓风机 fan fans blower impellers', 'GF-PA66 GF-PBT PP GF-PP ABS'],
  ['运动头盔外壳', 'Helmet shells', '头盔 头盔外壳 骑行头盔 滑雪头盔 安全帽 helmet helmets hardhat', 'PC ABS CF/EP GF/EP'],
  ['建筑门窗', 'Architectural glazing', '门窗 窗户 采光板 天窗 阳光房 阳光板 玻璃窗 隔断板 glazing skylight window windows greenhouse', 'SL_glass UV-PC PMMA PC'],
  ['户外家具', 'Outdoor furniture', '户外家具 花园家具 露台家具 公园座椅 长椅 桌椅 椅子 座椅 家具 furniture patio bench chair chairs decking', 'HDPE PP WPC-PE Al_5052 SS_304'],
  ['保温隔热层', 'Thermal insulation panels', '保温层 隔热层 保温板 隔热板 冷藏箱 保温箱 泡沫板 冰箱 隔热 保温 cooler insulation-panel refrigerator insulated', 'Rigid_PUR PET_foam PVC_foam_core PMI_foam'],
  ['缓冲与减震垫', 'Shock-absorbing pads', '减震垫 缓冲垫 减振垫 隔振 垫片 减震 减振 缓冲垫片 防震 脚垫 damper dampers cushioning padding vibration damping', 'EVA NR EPDM Flex_PUR TPU'],
  ['柔软握把', 'Soft-touch grips', '握把 手柄 手把 工具把手 把手 防滑套 软胶包覆 包胶 grip grips handle handles overmold overmolding', 'TPU SEBS TPV VMQ TPEE'],
  ['薄膜与软包装', 'Films and flexible packaging', '塑料薄膜 软包装 塑料袋 缠绕膜 包装膜 薄膜 热收缩膜 薄膜袋 film films wrap pouch pouches bags', 'LLDPE LDPE PP PET EVOH'],
  ['纺织纤维', 'Textile fibers', '纺织 服装 织物 纤维布 面料 运动服 纺丝 衣服 布料 textile textiles fabric fabrics garment apparel yarn', 'PET PA6 PA66 PTT PP'],
  ['船舶配件', 'Marine fittings', '海水 船舶 游艇 船体 船用 海洋环境 海洋配件 海边 marine seawater offshore boat yacht saltwater', 'SS_316 Ti_Gr_2 Al_5052 GFRP-VE Monel_400'],
  ['工业软管', 'Flexible hoses', '软管 胶管 软管接头 气管 液压管 油管 燃油管 hose hoses tubing pneumatic hydraulic', 'TPU PA12 NBR FKM PFA_tube'],
  ['广告标牌', 'Display signage', '广告牌 标牌 标识牌 广告灯箱 展示架 指示牌 招牌 展示板 signage signboard billboard signs lightbox', 'PMMA PVC PETG Al_5052 UV-PC'],
  // Property preferences
  ['耐腐蚀', 'Corrosion resistance', '耐腐蚀 防腐蚀 防腐 抗腐蚀 耐锈 防锈 不生锈 耐盐雾 corrosion anti-corrosion rustproof rust-resistant corrosive', 'SS_316 Ti_Gr_2 PVDF PTFE C276'],
  ['高温耐热', 'Heat resistance', '耐高温 高温 耐热 高耐热 热稳定 耐温 热变形 高温环境 耐热性 高温下 heat-resistant heatproof high-temperature heat thermal HDT', 'PEEK PPS PI PAI PEI Al2O3_96'],
  ['耐磨损', 'Wear resistance', '耐磨 耐磨损 抗磨 耐刮 耐摩擦 磨损 摩擦磨损 wear abrasion wear-resistant abrasion-resistant', 'UHMWPE POM PA66 BG-PEEK PEEK'],
  ['高透明度', 'Optical clarity', '透明 透明度 透明的 高透明 透光 透光率 光学透明 清晰 光学级 transparent transparency clear translucent optical clarity', 'PMMA PC PETG COC Boro_glass'],
  ['轻量化', 'Lightweight design', '轻量 轻量化 减重 轻便 重量轻 轻巧 低密度 尽量轻 轻薄 质量轻 lightweight lighter light-weight weight-saving light', 'PP HDPE CF/EP PA12 AZ31'],
  ['柔性与弹性', 'Flexibility and elasticity', '柔性 柔软 弹性 软胶 弹力 软质 可弯曲 可折叠 柔韧 回弹 flexible elastic elasticity soft flexibility bendable', 'TPU VMQ SEBS EPDM PEBA'],
  ['抗冲击', 'Impact resistance', '抗冲击 耐冲击 抗摔 防摔 耐摔 跌落 防撞 结实 韧性 抗撞击 impact tough toughness shockproof drop-resistant impact-resistant', 'PC PC/ABS TPU UHMWPE ABS'],
  ['耐候与抗紫外', 'Outdoor weatherability', '户外 室外 露天 耐候 抗老化 抗紫外 紫外线 耐晒 防晒 防紫外线 长期日晒 weather weathering weatherproof UV UV-resistant outdoor exterior sunlight', 'ASA ASA-W UV-PC PMMA PVDF EPDM'],
  ['低摩擦', 'Low friction', '低摩擦 低摩擦系数 自润滑 润滑性 滑动 减摩 顺滑 friction low-friction lubricity self-lubricating sliding', 'PTFE UHMWPE POM CF-PTFE BG-PEEK'],
  ['高强度', 'High strength', '高强度 强度高 强度大 高强 抗拉 拉伸强度 承重 承载 抗断裂 strong strength high-strength tensile load-bearing', '4140_steel Ti-6Al-4V Al_7075 CF/EP GF-PA66'],
  ['高刚性', 'High stiffness', '刚度 刚性 高模量 不易变形 坚硬 抗弯 弯曲模量 rigid stiff rigidity stiffness modulus', 'CF/EP 4140_steel GF-PA66 Al_7075 Al2O3_96'],
  ['低成本', 'Low cost', '低成本 低价 便宜 廉价 经济实惠 成本低 预算有限 性价比 价格低 cheap affordable economical budget inexpensive low-cost', 'PP HDPE LDPE PS HIPS ABS'],
  ['防水与低吸湿', 'Water resistance', '防水 耐水 低吸水 低吸湿 吸水率低 防潮 潮湿 不吸水 waterproof moisture water-resistant hydrophobic waterproofing', 'HDPE PP PTFE POM-C EPDM'],
  ['电气绝缘', 'Electrical insulation', '绝缘 电绝缘 电气绝缘 不导电 介电 耐电压 绝缘性 dielectric insulation insulating insulator nonconductive', 'PTFE G10/FR4 PBT Al2O3_96 PI_film'],
  ['高导热', 'Thermal conductivity', '导热 高导热 热导率 热传导 导热性 导热好 传热 散热好 thermally heat-conducting thermoconductive heat-transfer', 'C110 Al_1100 Al_6061 AlN SiC'],
  ['导电性', 'Electrical conductivity', '导电性 导电好 高导电 低电阻 电导率 导体 电传导 conductive conductivity conductor electrically-conductive', 'C110 Al_1100 Al_6061 C260 Ni_200'],
  ['阻燃需求', 'Flame resistance', '阻燃 防火 耐燃 难燃 阻燃性 自熄 flame retardant flame-retardant fire-resistant flammability UL94', 'FR-PC FR-ABS FR-PP PPS PEI'],
  ['耐化学品', 'Chemical resistance', '耐化学 耐溶剂 耐酸 耐碱 耐酸碱 抗溶剂 化学稳定 耐药品 chemical solvent solvents acid alkali chemical-resistant', 'PTFE PFA PVDF FEP HDPE PP'],
  ['耐油性', 'Oil resistance', '耐油 抗油 耐燃油 耐汽油 润滑油 机油 油污 柴油 oil fuel grease gasoline oil-resistant', 'NBR FKM HNBR PA12 PTFE'],
  ['耐低温', 'Cold resistance', '低温 耐寒 寒冷 抗冻 防冻 耐冻 零下 冷冻 低温韧性 cold subzero freezing frost low-temperature', 'VMQ PTFE UHMWPE HDPE FVMQ'],
  ['尺寸稳定', 'Dimensional stability', '尺寸稳定 精度高 精密 低收缩 低膨胀 低热膨胀 低翘曲 稳定尺寸 precision dimensional low-shrinkage low-expansion', 'PPS GF-PPS LCP Invar_36 SiO2'],
  ['可回收利用', 'Recyclability', '可回收 再生 循环利用 易回收 回收利用 回收 recyclable recycling recycled reuse', 'PET HDPE PP Al_6061 SS_304'],
  ['生物降解方向', 'Biodegradable options', '降解 生物降解 可降解 堆肥 可堆肥 生物基 biodegradable compostable bioplastic bio-based', 'PLA PHA PBS PBAT PHB'],
  ['适合注塑', 'Injection molding', '注塑 注射成型 注塑成型 射出成型 量产注塑 injection injection-molded injection-moulded', 'PP ABS HDPE PC/ABS PA6 POM'],
  ['容易机加工', 'Machinability', '机加工 切削 车削 铣削 机械加工 数控加工 易加工 CNC machining machinable milling turning', 'Al_6061 POM-C ABS HDPE C260'],
  ['耐疲劳', 'Fatigue resistance', '耐疲劳 抗疲劳 弯折寿命 反复弯曲 循环载荷 活铰链 反复折叠 fatigue cyclic cycles flexure hinge', 'POM PP PA66 TPEE Ti-6Al-4V']
];

// Local bilingual material search and explainable nearest-neighbour recommendation.
const cats={Plastics:'塑料',Metals:'金属',Elastomers:'弹性体',Composites:'复合材料',Ceramics:'陶瓷',Thermosets:'热固性材料',Foams:'泡沫',Adhesives:'胶黏剂',Coatings:'涂层',Sealants:'密封剂',Fibers:'纤维'}
const norm=s=>String(s).normalize('NFKC').toLowerCase().replace(/[‐‑–—]/g,'-').replace(/aluminium/g,'aluminum').trim().replace(/\s+/g,' ')
const compact=s=>norm(s).replace(/[^a-z0-9\u3400-\u9fff]/g,'')
const words=s=>norm(s).match(/[a-z0-9]+|[\u3400-\u9fff]+/g)||[]
const unique=xs=>[...new Set(xs)]
const samples=['PC','Al 6061','CF/EP','TPU','ABS','SS 304','PA66','POM','PEEK','PMMA','PP','Al 7075','PETG','PLA','Ti-6Al-4V','HDPE','PC/ABS','EPDM','PTFE','PBT','EVA','SiC','G10/FR4','Al2O3 96']
const aliases=[
 [/wood|balsa/,'木头 木材 木板 木质 wood'],[/^polymer/,'高分子'],[/^pa6/,'尼龙 nylon'],
 [/polyamide|nylon/,'尼龙 锦纶 nylon 聚酰胺'],
 [/polycarbonate/,'聚碳酸酯 PC 防弹胶'],
 [/aluminum/,'铝合金 铝材 铝 aluminum alloy'],
 [/carbon[- ]fiber|cf\/|cf-/,'碳纤维 碳纤 碳纤维复合材料 carbon fiber fibre cfrp'],
 [/glass[- ]fiber|gf\/|gf-/,'玻璃纤维 玻纤 玻纤增强 glass fiber fibre'],
 [/stainless/,'不锈钢 stainless steel inox'],
 [/titanium/,'钛合金 钛材 titanium'],
 [/steel/,'钢铁 钢材'],[/^ss 304/,'304不锈钢 304钢 sus304'],[/^ss 316/,'316不锈钢 sus316'],
 [/copper/,'铜 铜合金'],[/acrylic|^pmma/,'有机玻璃 亚克力 acrylic'],[/^pom/,'赛钢 塑钢 聚甲醛 acetal delrin'],
 [/rubber/,'橡胶 rubber'],[/silicone/,'硅胶 硅橡胶 silicone'],[/^ptfe/,'特氟龙 铁氟龙 聚四氟乙烯'],
 [/polyethylene\b/,'聚乙烯'],[/polypropylene/,'聚丙烯'],[/^abs /,'ABS塑料 abs resin'],
 [/^pc /,'pc塑料'],[/^pe(e)?k /,'聚醚醚酮'],[/^pla /,'3D打印 3d printing'],[/^petg /,'3D打印 3d printing'],
 [/^pc |^pc\/abs |^abs |^tpu /,'手机壳 手机外壳 防摔 phone case'],
 [/^pc |^uv-pc |^pmma /,'透明防护罩 透明板 protective cover'],
 [/^cf\/ep |^al 7075 |^cf-pa /,'无人机机架 drone frame'],[/^pom |^pa66 /,'耐磨齿轮 gears'],
 [/insulat/,'电气绝缘'],[/enclosure|housing/,'外壳 壳体 外罩 机壳 case housing'],
 [/impact resist/,'抗冲击 防摔 耐冲击'],[/heat resist/,'耐热 耐高温'],[/wear resist/,'耐磨 耐磨损'],
 [/lightweight/,'轻量化 轻质 重量轻'],[/weather resist/,'户外 室外 抗老化 耐候']
]
const special={Plastics:'塑胶 塑料 树脂 plastic polymer 高分子',Metals:'合金 金属 metal',Elastomers:'橡胶 弹性体 rubber elastomer',Adhesives:'胶水 粘合剂 胶粘剂',Composites:'复材 复合 composite',Ceramics:'陶瓷 ceramic',Foams:'泡棉 发泡 foam'}
const library=DATA.map((r,i)=>{
 const title=norm([r.code,r.en,r.zh].join(' ')), raw=norm([title,...r.t.flat(),...r.u.flat()].join(' '))
 const index=[title,r.cat,cats[r.cat],special[r.cat]||'',...r.t.flat(),...r.u.flat(),...aliases.filter(x=>x[0].test(raw)).map(x=>x[1])].join(' ')
 const rank=samples.indexOf(r.code)
 return {...r,i,title,wordset:new Set(words(index)),index:norm(index),cc:compact(r.code),pop:rank>=0?rank:100+i}
})
// A category word inside a full name must not filter out the record itself.
// Keep all rows for shared names and codes, and prefer literal punctuation
// (e.g. CF/PEEK vs CF-PEEK) before trying a compact code like "PA 66".
const identifiers=new Map(), codes=new Map()
function addIdentifier(index,key,row){
 if(!index.has(key))index.set(key,[])
 const entries=index.get(key)
 if(!entries.includes(row))entries.push(row)
}
for(const r of library){
 for(const value of [r.code,r.zh,r.en])addIdentifier(identifiers,norm(value),r)
 addIdentifier(codes,r.cc,r)
}
function lookup(q){
 return identifiers.get(q)||(/^[a-z0-9 .\/-]+$/.test(q)&&codes.get(compact(q)))
}
const commonNames=new Map([['acrylic','PMMA'],['teflon','PTFE'],['特氟龙','PTFE'],['铁氟龙','PTFE']])
const natural=[['轻量、强度高的无人机机架','A lightweight, high strength drone frame'],['户外透明防护罩，要求抗冲击','A transparent, impact-resistant outdoor guard'],['耐磨、低摩擦的精密齿轮','Wear-resistant precision gears with low friction'],['耐摔的手机外壳，适合注塑','An impact-resistant phone case for injection molding'],['耐油、有弹性的密封圈','A flexible, oil-resistant seal'],['容易加工的轻量化散热器','A lightweight, machinable heat sink']]
function scoreSearch(r,q){
 if(!q)return 1
 const c=compact(q)
 if(!c)return 0
 if(r.cc===c)return 130
 if(norm(r.en)===q||norm(r.zh)===q)return 120
 const tokens=words(q)
 if(tokens.length===1&&/^[a-z0-9]+$/.test(q)){
  if(words(r.code).includes(q))return 102
  if(r.cc.startsWith(c)&&(!codes.has(c)||/^\d+$/.test(q)))return 96
  if(r.wordset.has(q))return r.title.includes(q)?88:62
  if(q.length<=2)return 0
  if(!/^\d+$/.test(q)&&[...r.wordset].some(t=>t.startsWith(q)))return 46
  return 0
 }
 if(r.title.includes(q))return 99
 if(c.length>=4&&r.cc.startsWith(c))return 93
 if(r.index.includes(q))return 82
 if(tokens.every(t=>/^[a-z0-9]+$/.test(t)?r.wordset.has(t)||r.cc===t:r.index.includes(t)))return 76
 return 0
}
// Each bilingual training example is labeled with an ordered list of candidate families.
// Fit inverse document frequency locally, then vote across nearby examples by cosine similarity.
function terms(s){
 const a=[]
 for(const word of words(s)){
  if(/^[a-z0-9]+$/.test(word)){if(!/^(the|and|with|for|of|a|an|to|is|or|need|i|my|material|materials|please)$/.test(word))a.push(word)}
  else for(let i=0;i<word.length-1;i++)a.push(word.slice(i,i+2))
 }
 return unique(a)
}
const moreCases=[
 ['车胎与胎面','Tire tread','轮胎 车胎 胎面 tire tires tyres tyre','SBR NR'],
 ['眼镜与镜架','Eyeglass frames','眼镜 镜架 眼镜框 太阳镜 墨镜 eyewear glasses sunglasses','PA12 PC Ti_Gr_2 CA'],
 ['滑板与滑轮','Skateboard wheels','滑板 滑轮 滑板轮 溜冰鞋 滑板车 skateboard rollers','TPU EU AU'],
 ['鼠标外壳','Mouse housing','鼠标 鼠标外壳 mouse gamepad 游戏手柄','ABS PC/ABS PBT PC'],
 ['平板与显示器支架','Display stands','平板 显示器 显示屏 手机支架 支架 tablet monitor stand','Al_6061 ABS PC/ABS'],
 ['电子设备保护套','Protective phone case','手机套 保护套 手机壳 保护壳 软壳 手机保护壳 phonecase','TPU VMQ PC SEBS'],
 ['厨具及餐具','Kitchen utensils','厨具 餐具 刀叉 勺子 锅铲 筷子 厨房 stainlessware cutlery kitchenware utensils','SS_304 PP VMQ SS_316'],
 ['保温容器','Insulated flasks','保温杯 保温瓶 保温壶 thermos flask','SS_304 SS_316 PP'],
 ['可重复使用的杯子','Reusable cups','杯子 杯 水杯 玻璃杯 咖啡杯 茶杯 mugs mug cup tumbler','SS_304 PCTG Boro_glass PP'],
 ['桌板与木塑板','Table tops and wood composites','桌子 书桌 桌板 办公桌 木板 木材 木头 desktop desk tabletop table wood','WPC-PP WPC-PE Balsa_core'],
 ['灯具与灯罩','Light covers','灯具 灯罩 灯泡 台灯 led 照明 灯条 luminaire lighting lampshade','PC PMMA UV-PC'],
 ['充电连接件','Charger connections','电源适配器 数据线 充电线 充电头 充电桩 USB adapter charger','PBT PA66 FR-PC PC/ABS'],
 ['包装与快递缓冲','Protective packaging','包装盒 快递 防震包装 包装箱 包装材料 包装袋 package parcel','EVA PP HDPE PET'],
 ['耐用工业机壳','Industrial casing','工业外壳 金属外壳 散热外壳 设备外壳 防水外壳 casework','Al_5052 Al_6061 SS_304 PC/ABS'],
 ['运动水壶','Sports bottles','运动水壶 水壶 水瓶 水杯 运动水杯 drinking flask','PCTG PP SS_304 HDPE'],
 ['电子设备散热','Cooling hardware','散热 导热 芯片散热 热管理 cooling cooler heatsinks','Al_6061 C110 Al_1100 AlN'],
 ['日用容器','Everyday containers','饭盒 垃圾桶 收纳盒 盒子 瓶子 容器 container bin lunchbox box','PP HDPE PET ABS'],
 ['隔音减振','Acoustic damping','吸音 隔音 隔振 降噪 隔音板 消音 acoustic soundproof damping','Flex_PUR EPDM EVA'],
 ['建筑与室内面板','Interior panels','装修 建筑 墙板 地板 室内装饰 面板 flooring wall cladding','WPC-PE Al_5052 PVC WPC-PP'],
 ['穿戴设备','Wearable devices','穿戴 皮肤接触 可穿戴设备 穿戴设备 穿戴式 wearable wearables','LSR VMQ TPU PC']
]
const df=Object.create(null)
const training=CASES.concat(moreCases).map(([zh,en,cues,labels],i)=>{
 const tokens=terms(zh+' '+en+' '+cues)
 tokens.forEach(k=>df[k]=(df[k]||0)+1)
 return {zh,en,i,cues:unique([zh,en,...cues.split(' ')].map(norm)),tokens,labels:labels.split(' ').map(x=>x.replaceAll('_',' ')).filter(s=>library.some(r=>r.code===s))}
})
const idf=t=>1+Math.log((1+training.length)/(1+(df[t]||0)))
const mag=a=>Math.hypot(...a.map(idf))||1
for(const c of training)c.magnitude=mag(c.tokens)
function nearby(q){
 const a=terms(q).filter(t=>Object.hasOwn(df,t)), set=new Set(a), len=mag(a)
 const tokenized=' '+words(q).join(' ')+' '
 const neighbors=[]
 for(const row of training){
  const common=row.tokens.filter(k=>set.has(k))
  if(!common.length)continue
  const cosine=common.reduce((n,t)=>n+idf(t)**2,0)/(row.magnitude*len)
  const exact=row.cues.filter(t=>/[\u3400-\u9fff]/.test(t)?q.includes(t):tokenized.includes(' '+words(t).join(' ')+' '))
  if(row.zh==='机器支架'&&/无人机|自行车|bike|drone/.test(q)||row.zh==='电子设备外壳'&&/手机|笔记本|电脑/.test(q)||row.zh==='汽车零部件'&&/轮胎|车胎|tire|tyre|保险杠|车灯|内饰/.test(q)||row.zh==='高温耐热'&&/heat sink|heat-sink/.test(q)||row.zh==='保温隔热层'&&/保温杯|保温瓶|保温壶/.test(q)||row.zh==='电气绝缘'&&/thermal insulation/.test(q))continue
  const strong=exact.length>0
  if(!strong&&(common.length<2||cosine<.125))continue
  const weight=(strong?.68:0)+cosine+Math.min(.23,Math.max(0,...exact.map(x=>x.length))*.025)
  neighbors.push({...row,weight,strong})
 }
 const strong=neighbors.some(c=>c.strong)
 return neighbors.filter(c=>!strong||c.strong).sort((a,b)=>b.weight-a.weight).slice(0,6)
}
// Only treat explicit families and categories as hard filters. Keep screening
// examples separate from commercial catalog queries and verified properties.
const alloyName=/铝合金|\b(?:aluminum|al)[ -]+alloys?\b/
const aluminumName=/铝材|\baluminum\b(?![ -]+alloys?\b)/
const titaniumAlloyName=/钛合金|\b(?:titanium|ti)[ -]+alloys?\b/
const titaniumName=/\btitanium\b(?![ -]+alloys?\b)/
function isAluminumAlloy(r){return r.cat==='Metals'&&r.zh.startsWith('铝合金')}
function isTitaniumAlloy(r){return r.cat==='Metals'&&r.zh.startsWith('钛合金')}
const families=[
 [/不锈钢|stainless steel|\binox\b/,r=>/stainless/.test(r.title)],
 [alloyName,isAluminumAlloy],
 [aluminumName,r=>/aluminum/.test(r.title)],
 [titaniumAlloyName,isTitaniumAlloy],
 [titaniumName,r=>/titanium/.test(r.title)],
 [/硅胶|硅橡胶|\bsilicone rubber\b/,r=>/silicone/.test(r.title)],
 [/尼龙|\bnylon\b/,r=>/polyamide|nylon/.test(r.title)],
 [/碳纤维|\bcarbon fib(?:er|re)\b/,r=>/carbon[- ]fib|^cf[-/]/.test(r.title)]
]
const familyMentions=new RegExp(families.map(([re])=>re.source).join('|'),'g')
const requiredBefore=/(?:必须|只能|仅限|要求|限定|指定|只用)\s*(?:是|为|使用|采用|选用|用)?\s*$|\b(?:must (?:be|use)|only|restricted to|required to be)\s+(?:either )?(?:an? )?$/
const requiredAfter=/^\s*(?:限定|\b(?:only|required)\b)/
const alternative=/^\s*(?:或者|或是|或|\bor\b|[、/])\s*(?:(?:必须)?(?:使用|采用|选用|是|为)|(?:must (?:be|use)\s+)?(?:an?\s+)?)?\s*$/
function familyGroups(q){
 // Only an explicit connector between adjacent names extends a requirement.
 // A different family mentioned in an earlier clause is not an alternative.
 const groups=[]
 let group
 for(const mention of q.matchAll(familyMentions)){
  const between=q.slice(group?.end||0,mention.index)
  if(!group||!alternative.test(between)){
   group={required:false,items:[]}
   groups.push(group)
  }
  group.end=mention.index+mention[0].length
  group.items.push(families.find(([re])=>re.test(mention[0])))
  if(requiredBefore.test(between)||requiredAfter.test(q.slice(group.end)))group.required=true
 }
 return groups
}
function requestedFamilies(q){
 const al=alloyName.test(q),ti=titaniumAlloyName.test(q)
 // A broad name must not undo a narrower alloy requirement. When offered
 // alongside an alloy, bare "titanium" means metal, not titanium carbide.
 function allowed([re]){
  return !(al&&re===aluminumName)&&!(ti&&re===titaniumName)
 }
 function predicate([re,test]){
  if((al||ti)&&(re===aluminumName||re===titaniumName))return r=>r.cat==='Metals'&&test(r)
  return test
 }
 if(al||ti){
  const groups=familyGroups(q).filter(g=>g.required).map(g=>g.items.filter(allowed).map(predicate)).filter(group=>group.length)
  if(groups.length===1)return unique(groups[0])
  if(groups.length>1)return [r=>groups.every(group=>group.some(test=>test(r)))]
 }
 return families.filter(item=>allowed(item)&&item[0].test(q)).map(predicate)
}
function categories(q){
 const tokens=words(q)
 return Object.keys(cats).filter(k=>q.includes(cats[k])||tokens.includes(k.toLowerCase().replace(/s$/,''))||tokens.includes(k.toLowerCase()))
}
// PE denotes the polyethylene family here. Prefix matching would also pull in
// PEEK and PET, which are different materials.
function polyethylene(r){
 // Use whole catalog identifiers. 聚乙烯醇 (PVA) shares a prefix only.
 return /^(?:HDPE|LDPE|LLDPE|MDPE|HMWPE|UHMWPE|PEX|RM-PE|WPC-PE)(?:$|[ -])/.test(r.code)
}
const peTerms = ['pe','聚乙烯','polyethylene']
const alloyTerms=['aluminum','al','titanium','ti'].flatMap(name=>
 [' alloy',' alloys','-alloy','-alloys'].map(suffix=>name+suffix))
// Resolve aliases only when consuming a material in an exclusion. In
// particular, "nylon 6/6" is PA66, not a list or the whole nylon family.
const nylonTerms=['尼龙','聚酰胺','nylon','polyamide','pa']
const exclusionAliases=Object.create(null)
for(const name of nylonTerms){
 for(const join of ['',' ','-']){
  for(const number of ['66','6/6','6,6','6.6'])exclusionAliases[name+join+number]='pa66'
  exclusionAliases[name+join+'6']='pa6'
 }
}
exclusionAliases['尼龙六六']='pa66'
exclusionAliases['聚酰胺六六']='pa66'
for(const name of ['丙烯腈-丁二烯-苯乙烯','丙烯腈丁二烯苯乙烯','acrylonitrile-butadiene-styrene'])exclusionAliases[name]='abs'
// Consume complete material names, including lists. Never pass an unresolved
// negative clause to the positive similarity scorer.
const exclusionTerms=unique([
 ...identifiers.keys(),...codes.keys(),...commonNames.keys(),...peTerms,...nylonTerms,...Object.keys(exclusionAliases),
 ...Object.entries(cats).flatMap(([en,zh])=>[zh,en.toLowerCase(),en.toLowerCase().replace(/s$/,'')]),
 '不锈钢','硅橡胶','铝合金','铝材','钛合金','碳纤维','尼龙','硅胶','stainless steel','inox',
 ...alloyTerms,'aluminum','titanium','carbon fiber','carbon fibre','silicone rubber','nylon'
]).sort((a,b)=>b.length-a.length)
const exclusionCue=new RegExp([
 /(?:严禁|禁止|禁用|拒绝|勿|不接受|不要|不用|不想用|不考虑|不需要|不允许|不准|不许|不得|不能|不可(?:以)?|不应(?:该)?|不(?=含|采用|使用|选|添加|包含|是)|避免|排除|去除|除去|除了)\s*(?:接受|使用|采用|选用|选|添加|加入|掺入|用|是|有|为)?\s*(?:包含|含有|含)?\s*/.source,
 /\b(?:(?:without|exclude|excluding|avoid|ban|prohibit|forbid|disallow|reject)(?: using)?|neither|except(?: for)?|(?:(?:must|should|shall) be )?free (?:of|from)|no)\b\s*/.source,
 /\b(?:(?:(?:do|does|will|would|can|may|must|shall|should) )?not|cannot|never|(?:ca|do|does|must|should|wo)n['’]t)(?: be)?(?: (?:use|using|contain|include|select|accept(?:ing)?|allow|made of|made from))?\b\s*/.source
].join('|'))
const postfixCue=new RegExp([
 /\b(?:(?:is|are|was|were|(?:must|shall|should) be) (?:both )?)?(?:prohibited|banned|forbidden|disallowed|avoided|excluded|unacceptable|not (?:allowed|permitted|acceptable|accepted|to be used))\b/.source,
 /\b(?:(?:must|shall|should|may|can) (?:not|never)|cannot|(?:ca|must|should)n['’]t) be (?:used|included|selected|accepted)\b/.source,
 /(?:均|都|应)?(?:禁用|除外|拒绝|不接受|避免使用|(?:禁止|不得|不可|不能|不允许|不应)(?:使用|采用|用|接受)?)(?=\s*(?:[,;。.!?]|$))/.source
].join('|'),'g')
const independentRequest=/(?:优先|偏好|首选|希望|考虑|接受|推荐|允许|可用|选择|倾向于|需要|使用|选用|采用)\s*$|\b(?:prefer|preferably|prioriti[sz]e|choose|use|allow|accept|require|want|need)\s+(?:an? )?$/
const permissionAfter=/^\s*(?:可以|可用|允许|可接受|优先|首选|\b(?:(?:is|are) )?(?:allowed|permitted|acceptable|preferred|required|only)\b)/
const materialSuffix=/\s*(?:材料|树脂|塑料|混合料|\b(?:grades?|materials?|resins?|plastics?))$/
// A comma can introduce either another excluded code or a use case.
// Don't silently treat an unknown code in a list as a positive search term.
function unknownListItem(part){
 const label=part.trim().replace(materialSuffix,'').trimEnd()
 if(/^(?:unknown\b|未知|不明)/.test(label))return true
 // Treat a standalone unrecognised code conservatively, regardless of case.
 // An indexed use such as "film" can still start a new positive clause.
 return /^[a-z][a-z0-9-]+$/.test(label)&&!library.some(r=>r.wordset.has(label))
}
function exclusionTerm(text){
 return exclusionTerms.find(key=>text.startsWith(key)&&
  !(/[a-z0-9]$/.test(key)&&/^[a-z0-9-]/.test(text.slice(key.length))))
}
function excludes(term){
 // A trade name cannot be used to prove a composition exclusion.
 if(commonNames.has(term))return null
 if(peTerms.includes(term))return polyethylene
 if(nylonTerms.includes(term))return r=>/polyamide|nylon/.test(r.title)
 // The family name 钛合金 is also a catalog label. Exclude its variants too.
 if(term==='钛合金'||term==='铝合金'||alloyTerms.includes(term))return alloyName.test(term)?isAluminumAlloy:isTitaniumAlloy
 const related=lookup(exclusionAliases[term]||term)
 if(related)return r=>related.some(base=>{
  // Component boundaries keep PC out of PC/ABS, GF-PC and PC-GF30,
  // without treating unrelated PCTG or WPC-PE as polycarbonate.
  return r===base||words(r.code).includes(base.cc)||compact(r.code.split('-')[0])===base.cc||
   (base.code==='ABS'&&/\bacrylonitrile butadiene styrene\b/.test(norm(r.en)))
 })
 const family=families.find(([re])=>re.test(term))
 if(family)return family[1]
 const cat=categories(term)
 if(cat.length)return r=>cat.includes(r.cat)
}
// A trailing prohibition applies to the entire material list immediately
// before it. Never reinterpret an unknown list member as a positive request.
function trailingTerm(text){
 return exclusionTerms.find(key=>text.endsWith(key)&&
  !(/^[a-z0-9]/.test(key)&&/[a-z0-9-]$/.test(text.slice(0,-key.length))))
}
function stripPostfix(input,forbidden){
 let rest='',start=0
 for(const marker of input.matchAll(postfixCue)){
  let left=input.slice(start,marker.index).trimEnd()
  while(true){
   const bare=left.replace(materialSuffix,'')
   if(bare!==left&&trailingTerm(bare))left=bare
   const term=trailingTerm(left)
   const predicate=term&&excludes(term)
   if(!predicate)return null
   forbidden.push(predicate)
   left=left.slice(0,-term.length).trimEnd()
   const sep=left.match(/(?:以及|或者|及|和|或|与|、|&|\+|\/|,|\b(?:and|or))$/)
   if(!sep)break
   const before=left.slice(0,sep.index).trimEnd().replace(/,$/,'').trimEnd()
   const prev=trailingTerm(before)
   if(prev){
    // "prefer PC and ABS should be avoided" applies only to ABS.
    const prefix=before.slice(0,-prev.length)
    if(requiredBefore.test(prefix)||independentRequest.test(prefix))break
   }
   // Leave a preceding independent clause to the prefix parser.
   if(sep[0]===','){
    if(!prev&&unknownListItem(before.split(/[,;。]/).pop()))return null
    if(!prev||exclusionCue.test(before))break
    // Stop at the immediately preceding requirement or repeated choice,
    // without skipping other members of a comma-separated prohibition.
    if(familyGroups(before).some(g=>g.end===before.length&&
     (g.required||g.items.length>1&&g.items.some(([,test])=>forbidden.includes(test)))))break
   }
   left=before
  }
  rest+=left+' '
  start=marker.index+marker[0].length
 }
 return rest+input.slice(start)
}
function parseExclusions(input){
 const forbidden=[]
 // A negated prohibition cannot establish either inclusion or exclusion.
 if(/不(?:禁止|禁用|排除|拒绝|避免)|(?:无需|不必|不要)(?:排除|避免|禁用)|\b(?:not|never|don['’]t) (?:be )?(?:exclude[ds]?|avoid(?:ed)?|ban(?:ned)?|prohibit(?:ed)?|disallow(?:ed)?|forbid(?:den)?)\b/.test(input))return null
 // Read a punctuated "or" the same way in requests and in prohibited lists.
 input=input.replace(/[,;、]\s*(?=或|\bor\b)/g,' ')
 input=stripPostfix(input,forbidden)
 if(input===null)return null
 let rest=input.replace(/\bnon[ -]?metals?(?:lic)?\b/g,'without metal')
  .replace(/\bnon[ -](?=[a-z])/g,'without ')
  .replace(/\b([a-z][a-z0-9/-]*)[ -]free\b(?!\s+(?:of|from)\b)/g,'without $1')
  // Only treat 无/非 as negation before an identifier. Keep 无人机 and 非常 intact.
  .replace(/[无非]\s*/g,(word,i,s)=>exclusionTerm(s.slice(i+word.length))?'禁用':word)
  .replace(/(^|[^排去])除[了去]?\s*([^,。;]{1,48}?)(?:以外|之外|外)/g,'$1禁用$2 ')
  .replace(/(^|[,。;\s])([^,。;\s]{1,48}?)(?:以外|之外)/g,'$1禁用$2 ')
 let positive='',cue
 while((cue=exclusionCue.exec(rest))){
  positive+=rest.slice(0,cue.index)+' '
  rest=rest.slice(cue.index+cue[0].length)
  while(true){
   const term=exclusionTerm(rest)
   if(!term||(nylonTerms.includes(term)&&/^\s*\d/.test(rest.slice(term.length))))return null
   const predicate=excludes(term)
   if(!predicate)return null
   forbidden.push(predicate)
   rest=rest.slice(term.length).trimStart().replace(/^(?:材料|树脂|塑料|混合料|(?:grades?|materials?|resins?|plastics?)\b)\s*/,'')
   const separator=/^(?:以及|或者|及|和|或|与|、|&|\+|\/|(?:and|or|nor)\b)\s*/.exec(rest)
   if(separator)rest=rest.slice(separator[0].length)
   else{
    // Commas can also separate the next positive use case.
    const afterComma=rest.replace(/^,\s*(?:(?:and|or|nor)\s+)?/,'')
    if(afterComma===rest)break
    if(!exclusionTerm(afterComma)){
     if(exclusionCue.test(afterComma))break
     if(unknownListItem(afterComma.split(/[,;。]/)[0])||/^,\s*(?:and|or|nor)\b/.test(rest))return null
     break
    }
    rest=afterComma
   }
   const next=exclusionTerm(rest)
   if(!separator&&next&&permissionAfter.test(rest.slice(next.length)))break
   if(/^(?:优先|首选|必须|偏好|要求|\b(?:prefer|must|require|use)\b)/.test(rest))break
   if(exclusionCue.exec(rest)?.index===0)break
  }
  rest=rest.replace(/^(?:以外|之外|外的)/,'')
 }
 if(/以外|之外/.test(positive+rest))return null
 const query=norm(positive+rest)
 // With only exclusions, show all remaining records. Punctuation left
 // between clauses and courtesy words must not become search keywords.
 if(forbidden.length&&!query.replace(/[,;。.!?:、]|请|\b(?:please|and|or)\b/g,'').trim())return {query:'',forbidden}
 return {query,forbidden}
}
function balanceAlternatives(ranked,requested){
 // The advisor displays only three rows. Reserve a place for the highest
 // scoring eligible row of each choice, retaining order within each family.
 const top=new Set()
 for(const test of requested){
  const first=ranked.find(({r})=>test(r))
  if(first)top.add(first)
 }
 if(top.size<2||top.size>3)return ranked
 for(const row of ranked){
  if(top.size===3)break
  top.add(row)
 }
 return ranked.filter(row=>top.has(row)).concat(ranked.filter(row=>!top.has(row)))
}
function match(q){
 q=norm(q)
 const exact=lookup(q)
 if(exact){
  const direct=exact.map(r=>({r,score:130}))
  return {direct,ranked:direct.slice(),cases:[]}
 }
 if(peTerms.includes(q)){
  const direct=library.filter(polyethylene).map(r=>({r,score:120}))
  return {direct,ranked:direct.slice(),cases:[]}
 }
 // General examples have no verified numeric properties. A hard limit cannot
 // be applied here. A use case with a temperature hint stays exploratory.
 const limit=/(?:[<>≤≥=]=?|小于|大于|低于|高于|不少于|不超过|至少|至多|最多|最少|不低于|不高于|超过|\b(?:less than|more than|greater than|at least|at most|up to|under|over|below|above))\s*[+-]?(?:\d|\.\d)|\d\s*(?:以内|以下|以上)/
 if(limit.test(q))return {direct:[],ranked:[],cases:[],unsupported:true,reason:'numeric'}
 const numeric=/\d\s*(?:°|mm\b|[gmk]?pa\b|kg\b|g\/|度|兆帕|元|毫米|牛|%)/.test(q)
 const warp=/\bno[ -]warp(?:ing)?\b|不翘曲|无翘曲|防翘曲/g
 const scenario=q.replace(warp,' ')
 const parsed=parseExclusions(scenario)
 if(!parsed)return {direct:[],ranked:[],cases:[],unsupported:true,reason:'exclusion'}
 const {query,forbidden}=parsed
 const alias=commonNames.get(query)
 const notices={numeric,warp:scenario!==q,excluded:forbidden.length>0,alias}
 q=query
 const cases=nearby(q)
 const direct=[],ranked=[]
 const scope=categories(q), requested=requestedFamilies(q)
 const candidates=library.filter(r=>(!scope.length||scope.includes(r.cat))&&(!requested.length||requested.some(test=>test(r)))&&!forbidden.some(f=>f(r)))
 const parts=words(q).filter(t=>/^[a-z0-9]+$/.test(t)&&t.length>=2)
 const explicit=q?unique(candidates.filter(r=>!r.gen&&((r.zh.length>=2&&q.includes(r.zh))||parts.includes(r.cc)||norm(r.code)===q)).map(r=>r.code)):[]
 const alternatives=requested.length>1&&(alloyName.test(q)||titaniumAlloyName.test(q))
 // A literal family label (e.g. 钛合金) can match just one catalog row.
 // Keep the normal family fallback for each eligible alternative.
 const fallback=new Set()
 if(alternatives&&explicit.length){
  const popular=candidates.slice().sort((a,b)=>a.pop-b.pop)
  for(const test of requested){
   const first=popular.find(test)
   if(first)fallback.add(first)
  }
 }
 for(const r of candidates){
  const literal=r.code===alias?120:scoreSearch(r,q)
  let score=literal>=120?10:literal>=96?2.2:literal>=76?1.55:literal*.012
  if(explicit.includes(r.code))score+=4
  if((scope.length||requested.length)&&!literal&&!explicit.length)score+=.15
  const reasons=[],missing=[]
  for(const c of cases){
   const j=c.labels.indexOf(r.code)
   const overlap=c.cues.some(t=>/[\u3400-\u9fff]/.test(t)?r.index.includes(t):r.wordset.has(t))
   if(j!==-1||overlap){
    const value=j!==-1?1.42-.127*j:.81
    score+=c.weight*value*(c.i<50||c.i>=CASES.length?2.25:1)
    if(c.i>=50&&c.i<CASES.length&&overlap)score+=c.weight*.45
    reasons.push(c)
   }else missing.push(c)
  }
  if(literal)direct.push({r,score:literal+(r.gen?0:12)+(parts.includes(r.cc)?20:0)+(r.cat===scope[0]?16:0)})
  if(missing.length&&reasons.length)score*=1-.14*missing.length/cases.length
  if(!score&&fallback.has(r))score=.15
  if(score>0)ranked.push({r,reasons,missing,score:score*(r.gen?.76:1)})
 }
 const order=(a,b)=>b.score-a.score||a.r.pop-b.r.pop
 ranked.sort(order)
 return {direct:direct.sort(order),ranked:alternatives?balanceAlternatives(ranked,requested):ranked,cases,notices}
}

// Run exactly the browser matcher in Node without fetching data or mounting a UI.
if(typeof document==='undefined')return {match,library,natural}

const tips={
 'PC':['着重考察透明度与抗冲击性。户外使用时，另查抗紫外和表面耐刮表现。','Consider clarity and impact resistance. Check UV and scratch resistance for outdoor use.'],
 'UV-PC':['同时关注透光与耐候时可优先打样。核实老化后的透光率和冲击强度。','Consider this for outdoor clarity. Test transmission and impact strength after weathering.'],
 'PMMA':['可用于光学外观样件，受冲击的部位需额外做跌落或冲击测试。','Explore optical appearance first. Test impact resistance for exposed parts.'],
 'PETG':['可用透明样件检查外观和成型效果，再评估实际受热后的变形。','Prototype for clarity and forming, then check distortion under heat.'],
 'PC/ABS':['适合探索兼顾抗冲击与表面外观的硬壳。打样时检查卡扣和熔接线。','Explore a rigid housing with impact resistance and a good finish. Check snap fits and weld lines.'],
 'ABS':['可先验证外观和成型细节，再做跌落测试。长期日晒时另核耐候性。','Prototype surface finish and molded details, then run drop and weathering tests.'],
 'TPU':['适合需要弯折或包边的部位。选定硬度后再检查回弹和耐磨性。','Consider flexible edges and grips. Check rebound and abrasion at the chosen hardness.'],
 'CF/EP':['轻量化与强度是主要考虑。铺层方向和连接孔会影响受力，建议先测接头。','A lightweight structural option. Fiber orientation and fastener holes matter, so test the joints.'],
 'CF-PA':['适合考察增强塑料的结构用途。核实纤维方向和吸湿后的尺寸变化。','Explore reinforced plastic parts. Check fiber orientation and dimensional changes with moisture.'],
 'Al 7075':['兼顾轻量与强度，可先考虑高载荷位置。再核实热处理状态和连接方式。','A light, strong option for loaded parts. Check temper and joining method.'],
 'Al 6061':['方便加工样件，适合快速调整结构。验证壁厚和加工后的变形量。','Useful for machined prototypes and quick design changes. Check wall thickness and distortion.'],
 'Al 1100':['作为散热材料候选，需平衡热传导、结构刚度与加工方式。','For heat transfer, weigh conductivity against stiffness and forming needs.'],
 'C110':['重点比较导热需求与重量代价，核实热源接触面的设计。','Weigh heat transfer against mass and check the thermal contact design.'],
 'PA66':['适合考察强度和耐磨表现。吸湿可能影响尺寸，需在目标湿度下复测。','Explore strength and wear resistance. Check dimensional change at the target humidity.'],
 'POM':['低摩擦与尺寸稳定性值得优先比较。按真实载荷、转速和润滑条件测磨损。','Compare low friction and dimensional stability. Check wear at the actual load, speed and lubrication.'],
 'POM-C':['可从精密传动件入手，重点核实公差、间隙和长期磨损。','For precision motion, verify tolerances, clearance and long-term wear.'],
 'NBR':['适合作为耐油密封方向。按实际油品和温度核实溶胀与压缩变形。','Explore oil seals. Verify swelling and compression set with the actual fluid and temperature.'],
 'FKM':['可比较耐热和介质相容性。需按具体配方检查低温弹性与成本。','Compare heat and fluid compatibility. Check low-temperature flexibility and cost for the specific compound.'],
 'PLA':['适合先验证模型的几何和装配。实际承力和受热前需要单独测试。','Prototype geometry and fit first. Test under load and heat before functional use.'],
 'PP':['可从轻量化和成型成本入手，另行确认刚度、收缩和接触要求。','Consider weight and forming cost. Verify stiffness, shrinkage and contact requirements.'],
 'SS 304':['可从耐腐蚀性和成型需求入手，再结合接触介质与表面处理筛选。','Compare corrosion and forming requirements against the actual medium and finish.']
}
function guidance(r){
 if(tips[r.code])return t(...tips[r.code])
 const a=fmt(names(r.t).slice(0,2)),b=fmt(names(r.u).slice(0,2))
 return t('可重点考察'+a+'，参考用途包括'+b+'。需另核具体使用条件。','Explore '+a+'. Example applications include '+b+'. Verify actual operating conditions.')
}
const $=s=>document.querySelector(s)
const paths={search:'M20.5 20.5 16 16 M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 0 1 15 0',spark:'M9 3c.6 6 2 8 8 9-6 1-7.4 3-8 9-.9-6-2-8-8-9 6-1 7-3 8-9ZM19 2v6m-3-3h6M19 16v5m-2.5-2.5h5',heart:'M20.5 5.5a5.4 5.4 0 0 0-7.7 0L12 6.4l-.8-.9a5.4 5.4 0 0 0-7.7 7.7L12 21l8.5-7.8a5.4 5.4 0 0 0 0-7.7Z',compare:'M3 6h16l-4-4m6 16H5l4 4M7 10v4m5-4v4m5-4v4',plus:'M12 5v14M5 12h14',cross:'M6 6l12 12M18 6 6 18',globe:'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',list:'M3 5h2m4 0h12M3 12h2m4 0h12M3 19h2m4 0h12',arrow:'M4 12h16m-7-7 7 7-7 7',check:'M4 12l5 5L20 6',down:'M6 9l6 6 6-6',cube:'M3 7l9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5M12 12v10'}
const icon=(key,n=18)=>'<svg aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function loadPreference(k,fallback){try{return JSON.parse(localStorage.getItem('matfinder.v1.'+k))??fallback}catch{return fallback}}
function save(k,v){try{localStorage.setItem('matfinder.v1.'+k,JSON.stringify(v))}catch{}}
let en=loadPreference('en',false)===true, page='home', count=12, layout='grid', category='', selection=[], order='featured', saved=[loadPreference("likes",[])].filter(Array.isArray).flat().map(id=>library.findIndex(r=>r.id===id)).filter(i=>i>=0)
const t=(zh,eng)=>en?eng:zh, titleOf=r=>esc(t(r.zh,r.en)), catName=c=>t(cats[c],c)
const many=rs=>rs.length.toLocaleString('en-US')
const btn=(go,body,cls='',n='',label='')=>'<button data-go="'+go+'" class="'+cls+'" data-n="'+n+'" '+(label?'aria-label="'+esc(label)+'" title="'+esc(label)+'"':'')+'>'+body+'</button>'
const tags=(arr,cl='')=>'<div class="tags full">'+arr.map(a=>'<span class="tag '+cl+'">'+esc(a)+'</span>').join('')+'</div>'
const names=xs=>unique(xs.map(a=>a[en?1:0]))
const fmt=xs=>xs.join(t('、',', '))
const genCount=library.filter(r=>r.gen).length
const exampleLinks=[[0,'无人机机架','Drone frame'],[1,'透明防护罩','Clear cover'],[2,'耐磨齿轮','Gears'],[3,'手机外壳','Phone case']]
const q=$('#q'),detail=$('#detail')
let noteTimeout,detailId=-1
function note(s){$('#toast').textContent=s;clearTimeout(noteTimeout);noteTimeout=setTimeout(()=>$('#toast').textContent='',2000)}
function header(){
 document.documentElement.lang=t('zh-CN','en')
 document.title=t('MatFinder AI · 材料探索与智能选材','MatFinder AI · Material explorer')
 $('meta[name="description"]').content=t('在 MatFinder AI 里探索通用材料、比较特点与常见用途，或进入独立的商业牌号目录查阅证据。','Explore materials, compare features and uses, or browse the separate commercial grade catalog for evidence.')
 $('#nav').ariaLabel=t('材料探索导航','Material explorer navigation')
 $('#nav').innerHTML=btn('home',t('通用材料','Explore'),page==='home'?'active':'')+btn('ai',icon('spark')+t('AI 选材','AI advisor'),page==='ai'?'active':'')+btn('compare',t('材料对比','Compare')+' <span class="count">'+selection.length+'</span>',page==='compare'?'active':'')
 $('#actions').innerHTML='<a class="catalog-link" href="/materials">'+t('牌号目录','Grades')+'</a>'+btn('saved',icon('heart',19)+'<span class="label">'+t('我的收藏','Saved')+'</span>'+(saved.length?' '+saved.length:''),page==='saved'?'active':'','',t('我的收藏','Saved'))+btn('lang',icon('globe')+t('EN','中文'))
 $('#actions [data-go="lang"]').ariaLabel=t('切换为英文','Switch to Chinese')
 $('#nav .active, #actions .active')?.setAttribute('aria-current','page')
 $('#hero').classList.toggle('compact',page==='ai')
 $('#hero').hidden=page==='compare'||page==='saved'
 $('#over').textContent=page==='ai'?t('本地 AI · 需求匹配','Offline AI · Material advisor'):t('通用材料探索','MATERIAL EXPLORER')
 $('#title').innerHTML=page==='ai'?t('描述需求，获取选材建议','What are you building?'):t('为你的设计找到合适材料','Find the right material')+'<span>.</span>'
 $('#glass').innerHTML=icon('search',23)
 $('#glass').ariaLabel=t('搜索','Search')
 $('#reset').innerHTML=icon('cross',18)
 $('#reset').ariaLabel=t('清除输入','Clear input')
 $('#reset').hidden=!q.value
 $('#recommend').innerHTML=icon('spark',20)+t('AI 推荐','Ask AI')
 q.placeholder=innerWidth<580?t('搜材料或描述用途','Name or use case'):t('试试 PC、铝合金，或描述你的产品和需求','Try PC, aluminum, or describe your design needs')
 q.ariaLabel=t('搜索材料或描述选材需求','Search materials or describe your needs')
 $('#hot').innerHTML='<span>'+t('试一试','Try')+'</span>'+exampleLinks.map(([i,a,b])=>btn('example',t(a,b),'',i)).join('')
 $('#foot').innerHTML='<span>'+t('通用材料库 · '+(library.length-genCount)+' 条基础示例 + '+genCount+' 条衍生样例 · 图形为示意图','General library · '+(library.length-genCount)+' base examples + '+genCount+' generated variants · Illustrative renders')+'</span><span>'+t('仅供选材初筛，不代表商业牌号、认证或投产资格。','Screening only. No certified grade or production approval.')+'</span>'
 $('#tray').innerHTML=selection.length&&page!=='compare'?'<b>'+t('对比','Compare')+' '+selection.length+'/3</b>'+selection.map(i=>btn('add',esc(library[i].code)+icon('cross',14),'chip',i)).join('')+btn('empty',t('清空','Clear'))+btn('compare',t('查看对比','Compare')+icon('arrow',16),'primary'):''
}
const pics={}
function art(r){
 const c=r.code,a=r.cat,seed=r.i%4
 if(/^CF|^C\/C/.test(c)||a==='Composites')return ['sheets',2,2]
 if(a==='Metals')return ['bars',/^C[12]|^Cu|^Br/.test(c)?3:1,0]
 if(['Elastomers','Sealants'].includes(a))return ['rings',c==='TPU'?3:[2,5,0,2][seed],c==='TPU'?3:0]
 if(a==='Ceramics')return ['bars',4,0]
 if(a==='Fibers'||a==='Adhesives')return ['roll',[3,4,5,2][seed],1]
 if(a==='Foams'||a==='Coatings')return ['sheets',a==='Foams'?4:5,0]
 if(c==='PC'||c==='UV-PC')return ['sheets',0,1]
 if(/PMMA|PETG|^PET$|^SAN|PC-|^ABS-/.test(c))return ['sheets',4,1]
 if(c==='POM'||c==='PTFE'||c==='PA66')return ['bars',c==='PA66'?2:4,0]
 if(/^PEEK|^PI$/.test(c))return ['bars',3,3]
 if(c==='ABS')return ['pellets',5,2]
 if(c==='PC/ABS')return ['pellets',2,0]
 return ['pellets',[0,4,3,5][seed],[1,0,3,2][seed]]
}
function visual(r,buttons=false){
 const [k,c,b]=art(r),key=k+'_'+c
 if(!pics[key])pics[key]='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(scene(k,c)).replaceAll('"','%22')
 return '<div class="art" data-kind="'+b+'"><img src="'+pics[key]+'" alt="" draggable="false">'+(buttons?'<span class="pill">'+catName(r.cat)+'</span>'+like(r.i):'')+'</div>'
}
function like(i){const on=saved.includes(i);return btn('like',icon('heart',18),'heart'+(on?' on':''),i,on?t('取消收藏','Remove from saved'):t('收藏','Save'))}
function add(i,css='add'){const on=selection.includes(i);return btn('add',icon(on?'check':'plus',16)+(on?t('已加入','Added'):t('对比','Compare')),css+(on?' on':''),i,on?t('移出对比','Remove from comparison'):t('加入对比','Add to comparison'))}
function card({r,reasons=[],missing=[]},rank=-1){
 const n=r.i,ai=rank>=0,why=reasons.map(c=>t(c.zh,c.en)),gaps=missing.map(c=>t(c.zh,c.en))
 let copy=''
 if(ai){
  copy='<p class="reason"><b>'+t('推荐依据','Why this option')+'</b><br>'+esc(guidance(r))+'</p>'
  if(gaps.length)copy+='<p class="reason">'+esc(t('仍需核实「'+fmt(gaps)+'」','Not matched: '+fmt(gaps)))+'</p>'
 }
 return '<article class="card" data-id="'+n+'">'+visual(r,true)+'<div class="cardbody">'+(ai?'<div class="rank">'+t('候选 ','OPTION ')+String(rank+1).padStart(2,'0')+'</div>':'')+'<div class="code">'+esc(r.code)+'</div><p class="name">'+titleOf(r)+(r.gen?' <span class="badge">'+t('衍生样例','Generated')+'</span>':'')+'</p><div class="tags">'+names(r.t).slice(0,3).map(s=>'<span class="tag">'+esc(s)+'</span>').join('')+'</div>'+copy+'<div class="between cta">'+btn('detail',t('查看详情','Details')+icon('arrow',15),'link',n)+add(n)+'</div></div></article>'
}
function showDetail(i){
 detailId=i
 const r=library[i]
 const use=training.filter(c=>c.i<50&&c.labels.includes(r.code)).slice(0,4)
 detail.innerHTML=visual(r)+btn('close',icon('cross',21),'bare','',t('关闭','Close'))+'<div class="body"><div class="row"><span class="badge">'+catName(r.cat)+'</span><span class="sub">'+(r.gen?t('衍生样例','Generated variant'):t('基础示例','Base example'))+'</span></div><h2 style="margin-top:10px">'+esc(r.code)+'</h2><p class="name">'+titleOf(r)+'</p><p class="sub">'+esc(t(r.en,r.zh))+'</p><h3>'+t('材料特点','Characteristics')+'</h3>'+tags(names(r.t),'hit')+'<h3>'+t('常见应用','Application examples')+'</h3>'+tags(names(r.u))+(use.length?'<h3>'+t('用 AI 探索相关用途','Explore related use cases')+'</h3><div class="row">'+use.map(c=>btn('use',icon('spark',15)+esc(t(c.zh,c.en)),'link',c.i)).join('')+'</div>':'')+'<h3>'+t('选材提示','Design notes')+'</h3><p>'+esc(guidance(r))+'</p><p class="muted">'+t('示例库仅用于方向筛选。温度、载荷、认证和量产适用性需以具体牌号的数据表与测试为准。','Use for exploration only. Check service conditions, approvals and suitability against the specific grade and test results.')+'</p><div class="between foot">'+btn('like',icon('heart',17)+(saved.includes(i)?t('已收藏','Saved'):t('收藏','Save')),'small',i)+add(i,'primary')+'</div></div>'
 detail.ariaLabel=t(r.zh,r.en)
 if(!detail.open)detail.showModal()
 detail.scrollTop=0
}
function prompts(){
 return '<div class="promptgrid">'+natural.map(([a,b],i)=>btn('example',esc(t(a,b))+icon('arrow',17),'',i)).join('')+'</div>'
}
function homeLink(){return btn('home',t('浏览全部材料','Browse all materials')+icon('arrow',16),'small')}
function compare(){
 const rows=selection.map(i=>library[i])
 const line=(heading,fn)=>'<tr><th>'+heading+'</th>'+rows.map(r=>'<td>'+fn(r)+'</td>').join('')+'</tr>'
 const current=new Set(rows.flatMap(r=>names(r.t)))
 const shared=[...current].filter(s=>rows.every(r=>names(r.t).includes(s)))
 const header='<div class="between" style="padding-top:26px"><h2>'+t('材料对比','Material comparison')+'  '+rows.length+'/3</h2><div class="row">'+(rows.length?btn('empty',t('清空','Clear'),'link'):'')+homeLink()+'</div></div>'
 if(rows.length<2)return header+'<div class="block"><p>'+t('点击材料卡片上的「＋ 对比」选择 2 至 3 种材料。','Select two or three materials with + Compare.')+'</p><div class="row" style="margin-top:14px">'+rows.map(r=>btn('add',esc(r.code)+icon('cross',16),'small',r.i)).join('')+btn('preset',t('示例对比 · PC、ABS 和铝合金','Example · PC, ABS and aluminum'),'primary')+'</div></div>'
 return header+'<div class="compare"><table style="min-width:'+((rows.length*230)+112)+'px"><tbody>'+line(t('材料','Material'),r=>visual(r)+'<div class="between"><strong class="code">'+esc(r.code)+'</strong>'+btn('add',icon('cross',17),'bare',r.i,t('移除','Remove'))+'</div><p>'+titleOf(r)+'</p>')+line(t('类别','Category'),r=>catName(r.cat))+line(t('特点','Features'),r=>tags(names(r.t),'hit'))+line(t('应用','Uses'),r=>tags(names(r.u)))+line(t('选材提示','Design notes'),r=>esc(guidance(r)))+line(t('记录类型','Record'),r=>r.gen?t('衍生样例','Generated variant'):t('基础示例','Base example'))+line(t('更多','Details'),r=>btn('detail',t('查看详情','View details')+icon('arrow',14),'link',r.i))+'</tbody></table></div><div class="row">'+btn('swap',icon('compare')+t('交换顺序','Swap order'),'small')+(shared.length?'<span class="sub">'+t('共同特点 · ','Shared tags · ')+esc(fmt(shared))+'</span>':'')+'</div>'
}
function toggleView(){
 return '<div class="icons">'+btn('grid',icon('grid',17),layout==='grid'?'active':'','',t('卡片视图','Grid view'))+btn('list',icon('list',17),layout==='list'?'active':'','',t('列表视图','List view'))+'</div>'
}
function screeningNote(model){
 const notes=[],flags=model.notices||{}
 if(flags.alias)notes.push(t('这是俗称或商品名，可能对应多种材料。请查看材料全名再确认。','This common or trade name can refer to more than one material. Check the full material name.'))
 if(flags.excluded)notes.push(t('已按材料名称、代码或类别排除。样例不含完整成分，请另核实际配方。','Exclusions use material names, codes or categories. Check the actual formulation separately.'))
 if(flags.warp)notes.push(t('仅按应用场景展示，无法验证是否翘曲。请结合工艺和试样确认。','Application examples only. Warpage depends on processing and must be tested.'))
 if(flags.numeric)notes.push(t('数值未用于筛选。请用具体牌号的数据表核实。','Numeric values were not applied as filters. Check the specific grade data sheet.'))
 if(/认证|食品|医用|医疗|阻燃|ul.?94|fda|food|medical|certif/i.test(q.value))notes.push(t('通用示例不能证明认证或合规。','These examples do not establish certification or compliance.'))
 return notes.length?'<p class="screening-note"><strong>'+esc(notes.join(' '))+'</strong></p>':''
}
function advisor(model){
 const list=model.ranked.slice(0,3)
 const topics=model.cases.map(c=>t(c.zh,c.en))
 if(!q.value.trim())return '<h2>'+t('选择场景，或在上方输入需求','Select a scenario or describe your needs')+'</h2>'+prompts()+method()
 if(!list.length)return noMatch(model)
 return '<div class="between heading"><div class="row"><h2>'+t('AI 推荐','AI recommendations')+'</h2><span class="badge">'+t('本地模型','Offline model')+'</span></div>'+btn('showLibrary',t('查看搜索结果','Search results')+icon('arrow',16),'link')+'</div><div class="panel"><div class="between"><div class="row"><b>'+t('识别到的需求','Detected needs')+'</b>'+tags(topics.length?topics:[q.value.slice(0,55)],'hit')+'</div>'+(list.length>1?btn('all',icon('compare')+t('对比这些材料','Compare these'),'small'):'')+'</div>'+screeningNote(model)+'<p class="sub">'+t('根据相似应用和材料标签排序。先看看这 '+list.length+' 种材料，再核对实际工况。','Ranked by related uses and material tags. Check your operating conditions before choosing.')+'</p></div><div class="grid">'+list.map((v,i)=>card(v,i)).join('')+'</div>'+method()
}
function method(){return '<div class="block"><b>'+t('本地 AI 如何推荐？','How does the offline model work?')+'</b><p class="sub" style="margin-top:6px">'+t('用 TF-IDF 和余弦相似度识别需求，从 '+training.length+' 组双语示例中选取近邻，再按照示例中的候选顺序和材料标签加权排序。离线运行，无需 API 密钥。结果是选材方向，不是工程认证。','TF-IDF and cosine similarity retrieve nearest neighbors from '+training.length+' bilingual examples. Weighted votes and catalog tags rank the candidates locally. This is a screening tool, not a qualification check.')+'</p></div>'}
function noMatch(model){
 let title=t('没有直接匹配的记录','No direct match')
 let hint=t('试试材料缩写、中文名或下面的使用场景。','Try an abbreviation, a material name or a use case below.')
 if(model.reason==='numeric'){
  title=t('通用示例无法按数值筛选','Numeric limits cannot be checked here')
  hint=t('此库没有可验证的数值物性，无法判断材料是否达标。请查阅具体牌号的数据表或改用应用场景探索。','This library has no verified numeric properties. Consult a grade data sheet or explore by application.')
 }else if(model.reason==='exclusion'){
  title=t('无法可靠解析排除条件','Unrecognized exclusion')
  hint=t('请指明要排除的材料代码或类别，例如“手机外壳，禁用 PC 和 ABS”。','Specify a material code or category, e.g. “phone case without PC and ABS”.')
 }
 return '<div class="block"><div class="between heading"><h2>'+title+'</h2>'+homeLink()+'</div><p class="muted">'+hint+'</p>'+screeningNote(model)+prompts()+'</div>'
}
function catalog(m){
 const savedOnly=page==='saved',fallback=!savedOnly&&!m.direct.length&&m.ranked.length
 let all=savedOnly?saved.map(i=>({r:library[i]})):(fallback?m.ranked:m.direct)
 const tally={}
 for(const {r}of all)tally[r.cat]=(tally[r.cat]||0)+1
 let rows=all.filter(({r})=>!category||r.cat===category)
 if(order==='abc')rows.sort((a,b)=>a.r.code.localeCompare(b.r.code,'en',{numeric:true}))
 if(order==='base')rows.sort((a,b)=>Number(a.r.gen)-Number(b.r.gen))
 const heading=savedOnly?t('我的收藏','Saved materials'):!q.value.trim()?t('材料库','Material library'):fallback?t('相关材料','Related materials'):t('搜索结果','Search results')
 let out='<div class="between heading"'+(savedOnly?' style="padding-top:26px"':'')+'><div class="row"><h2>'+heading+'</h2><span class="sub" aria-live="polite">'+many(rows)+t(' 条示例',' examples')+'</span></div><div class="tool">'+(savedOnly?homeLink():'<select id="sort" aria-label="'+t('排序','Sort')+'">'+[['featured',q.value?t('相关性','Relevance'):t('精选优先','Featured')],['abc','A – Z'],['base',t('基础优先','Base first')]].map(([v,s])=>'<option value="'+v+'" '+(order===v?'selected':'')+'>'+s+'</option>').join('')+'</select>')+toggleView()+'</div></div>'
 if(!all.length)return out+(savedOnly?'<div class="block">'+t('点击材料卡片右上角的爱心，收藏常用材料，方便下次查看。','Select the heart on any material to save it here.')+'</div>':noMatch(m))
 if(!savedOnly)out+=screeningNote(m)
 out+='<div class="filters">'+['',...Object.keys(cats).filter(k=>tally[k])].map(k=>btn('filter',k?catName(k):t('全部','All'),category===k?'active':'',k)).join('')+'</div>'
 if(fallback)out+='<div class="row" style="margin-bottom:16px"><span class="muted">'+t('已按需求关联材料，查看前三项的推荐理由。','Showing related items. Explore the reasoning for the top picks.')+'</span>'+btn('recommend',icon('spark')+t('查看 AI 推荐','Ask AI'),'link')+'</div>'
 out+='<div class="grid '+layout+'">'+rows.slice(0,count).map(v=>card(v)).join('')+'</div>'
 if(rows.length>count)out+='<div class="more">'+btn('more',t('加载更多','Load more')+'  ·  '+count+' / '+many(rows)+icon('down',15),'small')+'</div>'
 return out
}
let lastQuery,lastModel
function results(){
 const term=q.value.trim()
 if(lastQuery!==term){
  lastQuery=term
  lastModel=term?match(term):{direct:library.map(r=>({r})).sort((a,b)=>a.r.pop-b.r.pop),ranked:[],cases:[]}
 }
 $('#reset').hidden=!q.value
 const target=$('#content')
 target.className=page==='ai'?'ai':''
 target.innerHTML=page==='compare'?compare():page==='ai'?advisor(lastModel):catalog(lastModel)
 const el=$('.filters .active')
 if(el&&el.offsetLeft>innerWidth*.7)el.parentNode.scrollLeft=el.offsetLeft-innerWidth*.5
}
function render(){header();results()}
let timer
// The query belongs to this tab's history entry. Neither the URL nor the
// shared language preference contains it. Only public explorer IDs survive
// reloads, so a re-ordered catalog cannot silently change the comparison.
const indexById=new Map(library.map(r=>[r.id,r.i]))
function recordView(push=false){
 const explorer={page,query:q.value.slice(0,360),count,layout,category,order,
  ids:selection.map(i=>library[i].id)}
 const url=location.pathname+location.search
 if(push)history.pushState({explorer},'',url)
 else history.replaceState({explorer},'',url)
}
function localizeExample(){
 const example=natural.find(pair=>pair.includes(q.value))
 if(example)q.value=example[+en]
}
function restoreView(view){
 clearTimeout(timer)
 if(detail.open)detail.close()
 page=['home','ai','saved','compare'].includes(view.page)?view.page:'home'
 q.value=typeof view.query==='string'?view.query.slice(0,360):''
 localizeExample()
 count=Number.isInteger(view.count)?Math.max(12,Math.min(library.length,view.count)):12
 layout=view.layout==='list'?'list':'grid'
 category=Object.hasOwn(cats,view.category)?view.category:''
 order=['abc','base'].includes(view.order)?view.order:'featured'
 const ids=Array.isArray(view.ids)?view.ids:[]
 selection=[...new Set(ids)].filter(id=>indexById.has(id)).slice(0,3).map(id=>indexById.get(id))
 render()
}
function go(p,query=q.value){
 const previous=history.state?.explorer
 clearTimeout(timer);page=p;q.value=query;count=12;category='';order='featured'
 if(detail.open)detail.close()
 recordView(!!previous&&(previous.page!==p||previous.query!==query))
 render()
 window.scrollTo(0,0)
}
q.addEventListener('input',()=>{
 clearTimeout(timer)
 count=12;category='';$('#reset').hidden=!q.value
 // One Back step returns to the library, not to every intermediate keystroke.
 timer=setTimeout(()=>{
  recordView(!history.state?.explorer?.query&&!!q.value)
  results()
 },120)
})
q.addEventListener('keydown',e=>{
 if(e.isComposing)return
 if(e.key==='Enter'){
  const model=match(q.value)
  go(page==='ai'||(!model.direct.length&&model.cases.length)?'ai':'home')
 }
 if(e.key==='Escape')go('home','')
})
document.addEventListener('change',e=>{
 if(e.target.id==='sort'){order=e.target.value;count=12;recordView();results();$('#sort').focus({preventScroll:true})}
})
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-go]')
 if(!b){
  const row=e.target.closest('article.card')
  if(row)showDetail(+row.dataset.id)
  if(e.target===detail){const r=detail.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)detail.close()}
  return
 }
 const action=b.dataset.go,i=Number(b.dataset.n),fromTray=!!b.closest('#tray')
 if(action==='home')go('home','')
 else if(action==='ai'||action==='recommend'){go('ai');if(!q.value)q.focus()}
 else if(action==='showLibrary'||action==='find'){go('home');q.focus()}
 else if(action==='clear'){go(page,'');q.focus()}
 else if(action==='lang'){en=!en;save('en',en);localizeExample();render();$('#actions [data-go="lang"]').focus({preventScroll:true})}
 else if(action==='saved'||action==='compare')go(action)
 else if(action==='example')go('ai',natural[i][+en])
 else if(action==='use')go('ai',t(training[i].zh,training[i].en))
 else if(action==='filter'){category=b.dataset.n;count=12;results()}
 else if(action==='more'){count+=24;results()}
 else if(action==='list'||action==='grid'){layout=action;results()}
 else if(action==='detail')showDetail(i)
 else if(action==='close')detail.close()
 else if(action==='like'){
  saved=saved.includes(i)?saved.filter(n=>n!==i):[i,...saved]
  save('likes',saved.map(n=>library[n].id))
  if(page==='saved')category=''
  render()
  if(detail.open)showDetail(i)
 }
 else if(action==='add'){
  if(selection.includes(i))selection=selection.filter(n=>n!==i)
  else if(selection.length<3)selection.push(i)
  else{const msg=t('最多对比三种材料，请先移除一项。','Remove a material before adding another.');if(detail.open)detail.querySelector('.muted').textContent=msg;else note(msg);return}
  render()
  if(detail.open)showDetail(i)
 }
 else if(action==='empty'){selection=[];render()}
 else if(action==='swap'){selection.reverse();results()}
 else if(action==='all'){selection=lastModel.ranked.slice(0,3).map(v=>v.r.i);recordView();go('compare')}
 else if(action==='preset'){selection=['PC','ABS','Al 6061'].map(s=>library.find(r=>r.code===s).i);go('compare')}
 if(['lang','filter','more','list','grid','like','add','empty','swap'].includes(action))recordView()
 if(!b.isConnected&&!detail.open&&['like','add','filter','more','list','grid','swap'].includes(action)){
  const scope=fromTray?$('#tray'):$('#content')
  const replacement=[...scope.querySelectorAll('button[data-go]')].find(item=>item.dataset.go===action&&item.dataset.n===b.dataset.n)
  replacement?.focus({preventScroll:true})
 }
})
$('#drawing').innerHTML=scene('hero',0,true)
function loadLink(){
 const args=Object.fromEntries(new URLSearchParams(location.hash.slice(1)))
 if(['en','zh'].includes(args.lang)){en=args.lang==='en';save('en',en)}
 // Consume legacy bookmarks once, stripping the fragment including any q.
 restoreView({page:args.view==='ai'?'ai':'home',query:args.q})
 recordView()
}
window.addEventListener('popstate',event=>{
 if(event.state?.explorer)restoreView(event.state.explorer)
})
window.addEventListener('hashchange',()=>{if(location.hash)loadLink()})
window.addEventListener('pageshow',event=>{
 if(!event.persisted)return
 en=loadPreference('en',en)===true
 localizeExample()
 render()
 recordView()
})
if(history.state?.explorer&&!location.hash){restoreView(history.state.explorer);recordView()}
else loadLink()
document.body.classList.remove('loading')
$('#content').setAttribute('aria-busy','false')

}
