// ============================================================
// 差旅报销政策标准与行政区划精准匹配引擎
// 政策版本：QDNST-2024.46-v2.1（依据：黔东南财行〔2024〕46号，2024-09-25生效）
// ============================================================

export const POLICY_META = {
  version: 'QDNST-2024.46-v2.1',
  effectiveDate: '2024-09-25',
  templateVersion: 'FORM-2.1',
  institution: '黔东南理工职业学院',
  developer: '教育技术与信息中心',
};

export const POLICY_SRC = {
  A: '《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号，2024-09-25印发）',
  B: '《黔东南理工职业学院财务报账管理规定（试行）》',
  C: '《差旅费、接待费报账相关表格》（黔东南州州级党政机关国内公务差旅审批单、旅差费报销明细表）',
  D: '《原始单据粘贴单》（学院通用表单）',
};

const A = POLICY_SRC.A;
const B = POLICY_SRC.B;

// ---------- 唯一权威职级与职称映射源（严格按 46 号文三档 + 学院财务处确认口径） ----------
export const POLICY_LEVEL_OPTIONS = [
  { key: 'provincial', label: '省级及相当职务', tier: 'provincial', tierIdx: 0, tierLabel: '省级及相当职务', group: 'admin', basis: '46号文三档「省级及相当职务人员 / 部级」' },
  { key: 'prefecture', label: '州级（厅局级）及相当职务', tier: 'prefecture', tierIdx: 1, tierLabel: '州级及相当职务', group: 'admin', basis: '46号文三档「州级及相当职务人员 / 厅（局）级」' },
  { key: 'county', label: '县级（校领导 / 正副县处级）', tier: 'county', tierIdx: 2, tierLabel: '县级及以下', group: 'admin', basis: '46号文三档「县级及以下人员 / 其他人员」（学院为正县级单位，财务处确认）' },
  { key: 'section', label: '科级及以下（含科员 / 行政教辅）', tier: 'county', tierIdx: 2, tierLabel: '县级及以下', group: 'admin', basis: '46号文三档「县级及以下人员 / 其他人员」' },
  { key: 'professor', label: '教授', tier: 'county', tierIdx: 2, tierLabel: '县级及以下', group: 'academic', basis: '46号文三档「县级及以下人员」（财务处确认：高校专业技术职称统一执行县级及以下标准）' },
  { key: 'assoc_professor', label: '副教授', tier: 'county', tierIdx: 2, tierLabel: '县级及以下', group: 'academic', basis: '46号文三档「县级及以下人员」（财务处确认：高校专业技术职称统一执行县级及以下标准）' },
  { key: 'lecturer', label: '讲师及以下（含助教 / 专任教师）', tier: 'county', tierIdx: 2, tierLabel: '县级及以下', group: 'academic', basis: '46号文三档「县级及以下人员」（财务处确认：高校专业技术职称统一执行县级及以下标准）' },
];

const POLICY_TIER_ALIAS = [
  ['provincial', /^(?:provincial|省级|省部级|省|部级|正省|正省级|副省|副省级|正部|副部|省级及相当职务|省级及相当职务人员)$/i],
  ['prefecture', /^(?:prefecture|州级|厅级|厅局级|厅|正厅|正厅级|副厅|副厅级|正州|正州级|副州|副州级|州级及相当职务|州级及相当职务人员|厅局级及相当职务|厅局级及相当职务人员|州级\(厅局级\)及相当职务|州级（厅局级）及相当职务)$/i],
  ['county', /^(?:county|section|professor|assoc_professor|lecturer|县级|县级及以下|县级及以下人员|县处级|县处级及以下|正县|正县级|副县|副县级|处级|正处|正处级|副处|副处级|校领导|院领导|院长|副院长|党委书记|处长|副处长|科级|科级及以下|正科|正科级|副科|副科级|科长|副科长|科员|一般|一般人员|普通|其他人员|其余人员|教职工|教师|普通教师|专任教师|辅导员|行政|教辅|助教|讲师|讲师及以下|高级讲师|副教授|教授|二级教授|三级教授|四级教授|研究员|副研究员|工程师|高级工程师)$/i],
];

/**
 * 唯一权威职级/职称/括号别名归一函数：全项目所有模块统一收口为 46 号文三档
 * 返回：'provincial' | 'prefecture' | 'county'
 */
export function resolvePolicyTier(raw, fallback = 'county') {
  const fb = fallback === 'provincial' || fallback === 'prefecture' ? fallback : 'county';
  const s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return fb;
  const hit = POLICY_TIER_ALIAS.find(([, re]) => re.test(s));
  return hit ? hit[0] : fb;
}

export function normalizeLevelTier(level) {
  return resolvePolicyTier(level, 'county');
}

export function policyTierIndex(level) {
  return { provincial: 0, prefecture: 1, county: 2 }[resolvePolicyTier(level, 'county')] ?? 2;
}

export const LEVEL_GUIDE = {
  section: '按 46 号文「县级及以下」标准执行（校内行政管理、教辅及科级及以下人员）。',
  county: '按 46 号文「县级及以下」标准执行（校领导及正副县处级干部；学院为正县级单位）。',
  prefecture: '按 46 号文「州级及相当职务」标准执行（厅局级及相当职务人员）。',
  provincial: '按 46 号文「省级及相当职务」标准执行（省部级及相当职务人员）。',
  professor: '按 46 号文「县级及以下」标准执行（经学院财务处确认，高校专业技术职称统一执行县级及以下标准）。',
  assoc_professor: '按 46 号文「县级及以下」标准执行（经学院财务处确认，高校专业技术职称统一执行县级及以下标准）。',
  lecturer: '按 46 号文「县级及以下」标准执行（讲师、助教及普通专任教师）。',
};

// ---------- 补助标准 ----------
export const MEAL = {
  inState: 80,
  outState: 100,
  westThree: 120, // 西藏、青海、新疆
  cite: `${A}第十五条：伙食补助费按出差自然（日历）天数计算，按规定标准包干使用。出差目的地为西藏、青海、新疆的，伙食补助费标准为每人每天120元；出差目的地为其他地区的，伙食补助费标准为每人每天100元；州内出差伙食补助费每人每天80元。`,
};

export const TRANSIT = {
  inState: 30,
  outState: 80,
  cite: `${A}第十八条：市内交通费按出差自然（日历）天数计算，州内出差每人每天30元，其他地区出差每人每天80元，包干使用。`,
};

export const RULES = {
  approveFirst: `${A}第四条：州级党政机关应当建立健全公务差旅审批制度。出差必须按规定报经单位有关领导批准。`,
  reimbDocs: `${A}第二十五条：差旅费报销时应当提供出差审批单、机票、车票、住宿费发票等凭证。`,
  attachDoc: `${B}第三条六.1（1）：差旅费报账应附相关文件、通知、差旅审批单等。`,
  pasteSheet: `${B}第三条六.1：经办人员将合法的原始凭证单据整理粘贴在"原始单据粘贴单"上，填制报销明细表，并签业务经办人。`,
  inkAndNames: `${B}第四条5：差旅费报销单须用蓝（黑）墨水笔填写。数人一起出差使用一张差旅费报销单时，要将每个人的姓名都填上，内容填写要齐全，要有负责人的签章。报销标准严格按照《黔东南州州级党政机关差旅费管理办法》执行。`,
  approvalLevel: `${B}第三条六.2：单笔业务报销金额不超过0.5万元（不含）的支出，由部门负责人审核签署意见后报计划财务部审核报销；0.5万元（含）以上的支出，由部门负责人和分管业务院领导审核签署意见后报计划财务部审核报销。`,
  lodgingReal: `${A}第二十二条：住宿费在标准限额之内凭发票据实报销。`,
  lodgingNoInvoice: `${A}第二十二条：出差人员在出差期间实际发生住宿，未取得住宿发票的，不得报销住宿费。`,
  lodgingRoomType: `${A}第十三条：县级及以下人员住单间或标准间；州级及相当职务人员住单间；省级及相当职务人员住普通套间。`,
  siesta: `${A}第十二条：返回当日公务活动超半天，或同一天出差目的地涉及两个及以上县（市、区、特区）且公务活动超半天的，可以安排一次午休房，费用在职务级别对应的目的地住宿费标准限额一半以内凭据报销。`,
  officialCar: `${A}第二十九条：乘坐本单位或其他单位公务用车、公务租车出差的，不得报销城市间交通费和市内交通费。`,
  sameDay: `${A}第二十二条：出差人员当天往返而未发生住宿的，可按本办法规定报销城市间交通费、伙食补助费和市内交通费。`,
  mealTransit: `${A}第二十三条：伙食补助费按出差目的地规定标准报销，在途期间的伙食补助费按当天最后到达目的地规定标准报销。`,
  planeFees: `${A}第九条：乘坐飞机的，民航发展基金、燃油附加费可以凭据报销。`,
  ticketFees: `${A}第二十一条：城市间交通费按乘坐交通工具的等级凭据报销，订票费、经批准发生的签转或退票费、乘坐交通工具的交通意外保险费凭据报销。`,
  insurance: `${A}第十条：乘坐飞机、火车、轮船、长途汽车等交通工具的，每人次可以购买交通意外保险一份。所在单位统一购买交通意外保险的，不再重复购买。`,
  kaili: `${A}第二十七条：驻凯里市区的州级党政机关工作人员在凯里市区执行公务的，不报销差旅费（凯里市区主要指大十字街道、洗马河街道、城西街道、西门街道、湾溪街道、白果井街道、开怀街道、鸭塘街道、白午街道所辖区域）。到三棵树镇、黔东南高新技术产业开发区、下司镇所在地执行公务，单位未提供交通工具的，可以凭据报销交通费。`,
  kailiTowns: `${A}第二十八条：出差人员到炉山镇、湾水镇、龙场镇、旁海镇、万潮镇、舟溪镇、凯棠镇、大风洞镇、碧波镇执行公务活动的，按照本办法规定执行。`,
  meeting: `${A}第三十三条：工作人员参加会议、培训，举办单位统一安排食宿的，会议、培训期间执行会议和培训费相关制度。往返会议、培训地点发生的城市间交通费、伙食补助费和市内交通费按照差旅费管理办法规定由所在单位报销。`,
  homeVisit: `${A}第三十一条（原PDF第9页）：工作人员经所在单位批准在出差期间回家省亲办事的，城市间交通费按不高于往返单位与出差目的地按规定乘坐相应交通工具的票价予以报销，超出部分由个人自理；伙食补助费和市内交通费按扣除回家省亲办事的天数和规定标准予以报销。`,
  overSpend: `${A}第二十四条：未按规定范围和标准开支差旅费的，超支部分由个人自理。`,
  economy: `${A}第八条：有多种交通工具可选择时，应在不影响公务、确保安全的前提下选乘相对经济便捷的交通工具。`,
  invoiceTwoYears: `${B}第四条9：年限在两年之内（含两年）的发票按程序办理报销手续，超过两年的发票原则上不予报销。`,
  invoiceForm: `${B}第四条1-3：发票须为发票联或报销联；抬头、日期、品名、单价、数量、金额填写齐全，大小写一致；须有收款单位公章（或收款专用章）及收款人签字（章）。`,
  signatures: `${B}第四条4：所有报账的原始票据，必须有经办人、证明人或验收人、部门领导签字。`,
  noTransfer: `${A}第二十条：差旅费由所在单位承担，不得向下级单位、企业或其他单位转嫁。`,
  noDoubleMeal: `${A}第十五条：伙食补助费已按出差自然天数包干发放，个人餐饮消费发票一般不得重复计入差旅杂费报销。`,
};

// ---------- 交通工具等级（第七条） ----------
export const TRANSPORT_LEVEL = {
  cite: `${A}第七条：出差人员应当按规定等级乘坐交通工具；未按规定等级乘坐交通工具的，超支部分由个人自理。`,
  table: {
    provincial: { label: '省级及相当职务人员', train: '软席（软座、软卧），高铁/动车商务座，全列软席列车一等软座', ship: '头等舱/一等舱', plane: '公务舱/商务舱', other: '凭据报销' },
    prefecture: { label: '州级及相当职务人员', train: '软席（软座、软卧），高铁/动车一等座，全列软席列车一等软座', ship: '二等舱', plane: '经济舱', other: '凭据报销' },
    county: { label: '县级及以下人员', train: '硬席（硬座、硬卧），高铁/动车二等座，全列软席列车二等软座', ship: '三等舱', plane: '经济舱', other: '凭据报销' },
  },
  trainClassRank: { '商务座': 1, '特等座': 1, '一等座': 2, '一等软座': 2, '软座': 2, '软卧': 2, '动卧': 1, '二等座': 3, '二等软座': 3, '硬座': 3, '硬卧': 3, '无座': 3 },
  planeClassRank: { '公务舱': 1, '商务舱': 1, '头等舱': 1, '一等舱': 1, '经济舱': 3, '经济舱折扣': 3, '超级经济舱': 2 },
  levelRank: { provincial: 1, prefecture: 2, county: 3 },
  sleeperRule: `${A}第三十四条：乘坐全列软席列车或动车出行，原则上乘坐软座或规定等级席别，但在晚8时至次日晨7时期间乘车时间6小时以上的，或连续乘车超过12小时的，经单位领导批准，可以乘坐软卧或动卧，按照软卧或动卧车票报销。`,
};

// ---------- 住宿费标准限额（元/人·天）[省级, 州级, 县级及以下] ----------
// 权威来源：《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号，2024-09-25印发）
// 附件1-1：省外差旅住宿费标准明细表（原PDF第13–16页，附件第1–4页）
// 附件1-2：省内差旅住宿费标准明细表（原PDF第17页，附件第1页）
// 注意：平季三档为「省级 / 州级 / 县级及以下人员」；旺季三档原表列头为「部级 / 厅（局）级 / 其他人员」，一一对应。
export const LODGING_SOURCE_DOC = '黔东南财行〔2024〕46号';
const TBL_OUT = '附件1-1：黔东南州州级党政机关省外差旅住宿费标准明细表';
const TBL_IN = '附件1-2：黔东南州州级党政机关省内差旅住宿费标准明细表';

const srcMeta = (isIn, tablePage, entryName) => {
  const pdfPage = isIn ? 17 : 12 + tablePage;
  return {
    sourceDoc: LODGING_SOURCE_DOC,
    sourceTable: isIn ? TBL_IN : TBL_OUT,
    tablePage,
    pdfPage,
    sourcePage: isIn ? `原PDF第${pdfPage}页（附件1-2）` : `原PDF第${pdfPage}页（附件1-1第${tablePage}页）`,
    entryName,
  };
};

// ranges: [[startMonth, startDay, endMonth, endDay], ...]（闭区间，不跨年；跨年时段如11–2月拆成两段）
export const LODGING_IN_PROVINCE = [
  {
    name: '贵阳市城区（南明区、云岩区、花溪区、乌当区、观山湖区、白云区）',
    std: [800, 470, 370],
    match: ['贵阳', '南明', '云岩', '花溪', '乌当', '观山湖', '白云'],
    ...srcMeta(true, 1, '贵阳市城区（包括南明区、云岩区、花溪区、乌当区、观山湖区、白云区）'),
  },
  {
    name: '市（州）党委、政府所在地城区',
    std: [750, 450, 300], // 原PDF第17页核正：省级为 750（原代码误写为 800）
    match: ['都匀', '兴义', '遵义', '安顺', '六盘水', '毕节', '铜仁', '凯里'],
    ...srcMeta(true, 1, '市（州）党委、政府所在地城区'),
  },
  {
    name: '省内其他县市',
    std: [750, 430, 280],
    match: [],
    default: true,
    ...srcMeta(true, 1, '省内其他县市'),
  },
];

export const LODGING_OUT_PROVINCE = [
  { province: '北京', areas: [
    { name: '北京市', std: [1100, 650, 500], match: ['北京'], districts: ['东城区', '西城区', '朝阳区', '丰台区', '石景山区', '海淀区', '门头沟区', '房山区', '通州区', '顺义区', '昌平区', '大兴区', '怀柔区', '平谷区', '密云区', '延庆区'], ...srcMeta(false, 1, '北京 · 全市') },
  ] },
  { province: '天津', areas: [
    { name: '宁河区', std: [600, 350, 320], match: ['宁河'], districts: ['宁河区'], ...srcMeta(false, 1, '天津 · 宁河区') },
    { name: '天津6个中心城区、滨海新区、东丽/西青/津南/北辰/武清/宝坻/静海/蓟县', std: [800, 480, 380], match: ['天津', '滨海新区', '武清', '宝坻', '静海', '蓟州', '蓟县'], districts: ['和平区', '河东区', '河西区', '南开区', '河北区', '红桥区', '东丽区', '西青区', '津南区', '北辰区', '武清区', '宝坻区', '静海区', '蓟州区', '滨海'], default: true, ...srcMeta(false, 1, '天津 · 6个中心城区、滨海新区等') },
  ] },
  { province: '河北', areas: [
    { name: '张家口市', std: [800, 450, 350], match: ['张家口'], districts: ['桥东区', '桥西区', '宣化区', '下花园区', '万全区', '崇礼区', '崇礼', '张北', '蔚县', '怀来'], peak: { label: '7-9月、11-3月', ranges: [[7, 1, 9, 30], [11, 1, 12, 31], [1, 1, 3, 31]], std: [1200, 675, 525] }, ...srcMeta(false, 1, '河北 · 张家口市') },
    { name: '秦皇岛市', std: [800, 450, 350], match: ['秦皇岛'], districts: ['海港区', '山海关区', '山海关', '北戴河区', '北戴河', '抚宁区', '昌黎'], peak: { label: '7-8月', ranges: [[7, 1, 8, 31]], std: [1200, 680, 500] }, ...srcMeta(false, 1, '河北 · 秦皇岛市') },
    { name: '承德市', std: [800, 450, 350], match: ['承德'], districts: ['双桥区', '双滦区', '鹰手营子', '丰宁县', '围场县', '木兰围场', '塞罕坝', '滦平县', '兴隆县'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [1000, 580, 580], note: '原表印数（其他人员旺季580元/人·天）' }, ...srcMeta(false, 1, '河北 · 承德市') },
    { name: '石家庄、廊坊、保定', std: [800, 450, 350], match: ['石家庄', '廊坊', '保定'], districts: ['长安区', '裕华区', '鹿泉区', '藁城区', '栾城区', '正定', '雄安', '白洋淀', '竞秀区', '莲池区', '广阳区', '安次区', '三河', '霸州', '固安'], ...srcMeta(false, 1, '河北 · 石家庄市、廊坊市、保定市') },
    { name: '河北其他地区', std: [800, 450, 310], match: ['唐山', '邯郸', '邢台', '沧州', '衡水'], default: true, ...srcMeta(false, 1, '河北 · 其他地区') },
  ] },
  { province: '山西', areas: [
    { name: '太原市、大同市、晋城市', std: [800, 480, 350], match: ['太原', '大同', '晋城'], districts: ['小店区', '迎泽区', '杏花岭区', '尖草坪区', '万柏林区', '晋源区', '平城区', '云冈区'], ...srcMeta(false, 1, '山西 · 太原市、大同市、晋城市') },
    { name: '临汾市', std: [800, 480, 330], match: ['临汾'], districts: ['尧都区'], ...srcMeta(false, 1, '山西 · 临汾市') },
    { name: '阳泉市、长治市、晋中市', std: [800, 480, 310], match: ['阳泉', '长治', '晋中'], districts: ['平遥', '榆次区', '潞州区'], ...srcMeta(false, 1, '山西 · 阳泉市、长治市、晋中市') },
    { name: '山西其他地区', std: [800, 400, 240], match: ['运城', '忻州', '朔州', '吕梁'], districts: ['五台山'], default: true, ...srcMeta(false, 1, '山西 · 其他地区') },
  ] },
  { province: '内蒙古', areas: [
    { name: '呼和浩特市', std: [800, 460, 350], match: ['呼和浩特'], districts: ['新城区', '回民区', '玉泉区', '赛罕区'], ...srcMeta(false, 1, '内蒙古 · 呼和浩特市') },
    { name: '海拉尔市、满洲里市、阿尔山市', std: [800, 460, 320], match: ['海拉尔', '满洲里', '阿尔山'], districts: ['海拉尔区'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [1200, 690, 480] }, ...srcMeta(false, 1, '内蒙古 · 海拉尔市、满洲里市、阿尔山市') },
    { name: '二连浩特市', std: [800, 460, 320], match: ['二连浩特'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [1000, 580, 400] }, ...srcMeta(false, 1, '内蒙古 · 二连浩特市') },
    { name: '额济纳旗', std: [800, 460, 320], match: ['额济纳'], peak: { label: '9-10月', ranges: [[9, 1, 10, 31]], std: [1200, 690, 480] }, ...srcMeta(false, 1, '内蒙古 · 额济纳旗') },
    { name: '内蒙古其他地区', std: [800, 460, 320], match: ['包头', '鄂尔多斯', '赤峰', '通辽', '呼伦贝尔', '乌海', '巴彦淖尔', '乌兰察布', '锡林郭勒', '兴安盟', '阿拉善'], default: true, ...srcMeta(false, 1, '内蒙古 · 其他地区') },
  ] },
  { province: '辽宁', areas: [
    { name: '沈阳市', std: [800, 480, 350], match: ['沈阳'], districts: ['和平区', '沈河区', '大东区', '皇姑区', '铁西区', '苏家屯区', '浑南区', '沈北新区', '于洪区'], ...srcMeta(false, 1, '辽宁 · 沈阳市') },
    { name: '辽宁其他地区', std: [800, 480, 330], match: ['鞍山', '抚顺', '本溪', '丹东', '锦州', '营口', '阜新', '辽阳', '盘锦', '铁岭', '朝阳', '葫芦岛'], default: true, ...srcMeta(false, 1, '辽宁 · 其他地区') },
  ] },
  { province: '大连', areas: [
    { name: '大连市', std: [800, 490, 350], match: ['大连'], districts: ['中山区', '西岗区', '沙河口区', '甘井子区', '旅顺口区', '金州区', '普兰店区', '瓦房店', '庄河', '金普新区', '高新园区'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [960, 590, 420] }, ...srcMeta(false, 1, '大连 · 全市') },
  ] },
  { province: '吉林', areas: [
    { name: '长春市', std: [800, 450, 350], match: ['长春'], districts: ['南关区', '宽城区', '朝阳区', '二道区', '绿园区', '双阳区', '九台区', '净月'], ...srcMeta(false, 1, '吉林 · 长春市') },
    { name: '吉林市、延边州、长白山管理区', std: [800, 450, 350], match: ['吉林市', '延边', '延吉', '长白山'], districts: ['船营区', '昌邑区', '龙潭区', '丰满区', '珲春', '图们', '敦化', '龙井市', '和龙市', '汪清县', '安图县', '永吉县', '蛟河市', '桦甸市', '舒兰市', '磐石市'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [960, 540, 420] }, ...srcMeta(false, 1, '吉林 · 吉林市、延边州、长白山管理区') },
    { name: '吉林其他地区', std: [750, 400, 300], match: ['四平', '辽源', '通化', '白山', '松原', '白城'], default: true, ...srcMeta(false, 1, '吉林 · 其他地区') },
  ] },
  { province: '黑龙江', areas: [
    { name: '哈尔滨市', std: [800, 450, 350], match: ['哈尔滨'], districts: ['道里区', '南岗区', '道外区', '平房区', '松北区', '香坊区', '呼兰区', '阿城区', '双城区'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [960, 540, 420] }, ...srcMeta(false, 1, '黑龙江 · 哈尔滨市') },
    { name: '牡丹江市、伊春市、大兴安岭地区、黑河市、佳木斯市', std: [750, 450, 300], match: ['牡丹江', '伊春', '大兴安岭', '黑河', '佳木斯'], districts: ['漠河', '绥芬河', '镜泊湖', '五大连池', '抚远'], peak: { label: '6-8月', ranges: [[6, 1, 8, 31]], std: [900, 540, 360] }, ...srcMeta(false, 1, '黑龙江 · 牡丹江/伊春/大兴安岭/黑河/佳木斯') },
    { name: '黑龙江其他地区', std: [750, 450, 300], match: ['齐齐哈尔', '大庆', '鸡西', '双鸭山', '七台河', '鹤岗', '绥化'], default: true, ...srcMeta(false, 1, '黑龙江 · 其他地区') },
  ] },
  { province: '上海', areas: [
    { name: '上海市', std: [1100, 600, 500], match: ['上海'], districts: ['黄浦区', '徐汇区', '长宁区', '静安区', '普陀区', '虹口区', '杨浦区', '闵行区', '宝山区', '嘉定区', '浦东新区', '金山区', '松江区', '青浦区', '奉贤区', '崇明区'], ...srcMeta(false, 1, '上海 · 全市') },
  ] },
  { province: '江苏', areas: [
    { name: '南京、苏州、无锡、常州、镇江', std: [900, 490, 380], match: ['南京', '苏州', '无锡', '常州', '镇江', '昆山', '江阴'], districts: ['玄武区', '秦淮区', '建邺区', '鼓楼区', '浦口区', '栖霞区', '雨花台区', '江宁区', '姑苏区', '吴中区', '相城区', '吴江区', '虎丘区', '常熟', '张家港', '太仓', '梁溪区', '锡山区', '惠山区', '滨湖区', '新吴区', '宜兴', '天宁区', '钟楼区', '新北区', '武进区', '京口区', '润州区', '丹徒区'], ...srcMeta(false, 2, '江苏 · 南京市、苏州市、无锡市、常州市、镇江市') },
    { name: '江苏其他地区', std: [900, 490, 360], match: ['徐州', '南通', '连云港', '淮安', '盐城', '扬州', '泰州', '宿迁'], default: true, ...srcMeta(false, 2, '江苏 · 其他地区') },
  ] },
  { province: '浙江', areas: [
    { name: '杭州市', std: [900, 500, 400], match: ['杭州'], districts: ['上城区', '拱墅区', '西湖区', '滨江区', '萧山区', '余杭区', '临平区', '钱塘区', '富阳区', '临安区', '桐庐', '淳安', '千岛湖', '建德'], ...srcMeta(false, 2, '浙江 · 杭州市') },
    { name: '浙江其他地区', std: [800, 490, 340], match: ['温州', '嘉兴', '湖州', '绍兴', '金华', '衢州', '舟山', '台州', '丽水', '义乌'], default: true, ...srcMeta(false, 2, '浙江 · 其他地区') },
  ] },
  { province: '宁波', areas: [
    { name: '宁波市', std: [800, 450, 350], match: ['宁波'], districts: ['海曙区', '江北区', '北仑区', '镇海区', '鄞州区', '奉化区', '余姚', '慈溪', '象山', '宁海'], ...srcMeta(false, 2, '宁波 · 全市') },
  ] },
  { province: '安徽', areas: [
    { name: '安徽省', std: [800, 460, 350], match: ['合肥', '芜湖', '蚌埠', '淮南', '马鞍山', '淮北', '铜陵', '安庆', '黄山', '滁州', '阜阳', '宿州', '六安', '亳州', '池州', '宣城'], default: true, ...srcMeta(false, 2, '安徽 · 全省') },
  ] },
  { province: '福建', areas: [
    { name: '福州市、泉州市、平潭综合实验区', std: [900, 480, 380], match: ['福州', '泉州', '平潭'], districts: ['鼓楼区', '台江区', '仓山区', '马尾区', '晋安区', '长乐区', '闽侯', '福清', '鲤城区', '丰泽区', '洛江区', '泉港区', '石狮', '晋江', '南安'], ...srcMeta(false, 2, '福建 · 福州市、泉州市、平潭综合实验区') },
    { name: '福建其他地区', std: [900, 480, 350], match: ['莆田', '三明', '漳州', '南平', '龙岩', '宁德'], districts: ['武夷山'], default: true, ...srcMeta(false, 2, '福建 · 其他地区') },
  ] },
  { province: '厦门', areas: [
    { name: '厦门市', std: [900, 500, 400], match: ['厦门'], districts: ['思明区', '海沧区', '湖里区', '集美区', '同安区', '翔安区', '鼓浪屿'], ...srcMeta(false, 2, '厦门 · 全市') },
  ] },
  { province: '江西', areas: [
    { name: '江西省', std: [800, 470, 350], match: ['南昌', '景德镇', '萍乡', '九江', '新余', '鹰潭', '赣州', '吉安', '宜春', '抚州', '上饶'], default: true, ...srcMeta(false, 2, '江西 · 全省') },
  ] },
  { province: '山东', areas: [
    { name: '烟台市、威海市、日照市', std: [800, 480, 380], match: ['烟台', '威海', '日照'], districts: ['芝罘区', '福山区', '牟平区', '莱山区', '蓬莱区', '蓬莱', '龙口', '招远', '环翠区', '文登区', '荣成', '乳山', '东港区', '岚山区'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [960, 570, 450] }, ...srcMeta(false, 2, '山东 · 烟台市、威海市、日照市') },
    { name: '济南、淄博、枣庄、东营、潍坊、济宁、泰安', std: [800, 480, 380], match: ['济南', '淄博', '枣庄', '东营', '潍坊', '济宁', '泰安', '曲阜'], districts: ['历下区', '市中区', '槐荫区', '天桥区', '历城区', '长清区', '章丘区', '莱芜区', '张店区', '奎文区', '任城区', '泰山区'], ...srcMeta(false, 2, '山东 · 济南/淄博/枣庄/东营/潍坊/济宁/泰安') },
    { name: '山东其他地区', std: [800, 460, 360], match: ['临沂', '德州', '聊城', '滨州', '菏泽'], default: true, ...srcMeta(false, 2, '山东 · 其他地区') },
  ] },
  { province: '青岛', areas: [
    { name: '青岛市', std: [800, 490, 380], match: ['青岛'], districts: ['市南区', '市北区', '黄岛区', '崂山区', '李沧区', '城阳区', '即墨区', '胶州', '平度', '莱西', '西海岸新区'], peak: { label: '7-9月', ranges: [[7, 1, 9, 30]], std: [960, 590, 450] }, ...srcMeta(false, 2, '青岛 · 全市') },
  ] },
  { province: '河南', areas: [
    { name: '郑州市', std: [900, 480, 380], match: ['郑州'], districts: ['中原区', '二七区', '管城回族区', '金水区', '上街区', '惠济区', '郑东新区', '新郑', '登封', '巩义', '荥阳', '新密', '中牟'], ...srcMeta(false, 2, '河南 · 郑州市') },
    { name: '洛阳市', std: [800, 480, 330], match: ['洛阳'], districts: ['老城区', '西工区', '瀍河区', '涧西区', '偃师区', '孟津区', '洛龙区'], peak: { label: '4-5月上旬（4月1日-5月10日）', ranges: [[4, 1, 5, 10]], std: [1200, 720, 500] }, ...srcMeta(false, 2, '河南 · 洛阳市') },
    { name: '河南其他地区', std: [800, 480, 330], match: ['开封', '平顶山', '安阳', '鹤壁', '新乡', '焦作', '濮阳', '许昌', '漯河', '三门峡', '南阳', '商丘', '信阳', '周口', '驻马店', '济源'], default: true, ...srcMeta(false, 2, '河南 · 其他地区') },
  ] },
  { province: '湖北', areas: [
    { name: '武汉市', std: [800, 480, 350], match: ['武汉'], districts: ['江岸区', '江汉区', '硚口区', '汉阳区', '武昌区', '青山区', '洪山区', '东西湖区', '汉南区', '蔡甸区', '江夏区', '黄陂区', '新洲区', '东湖高新', '光谷'], ...srcMeta(false, 2, '湖北 · 武汉市') },
    { name: '湖北其他地区', std: [800, 480, 320], match: ['黄石', '十堰', '宜昌', '襄阳', '鄂州', '荆门', '孝感', '荆州', '黄冈', '咸宁', '随州', '恩施', '仙桃', '潜江', '天门', '神农架'], default: true, ...srcMeta(false, 2, '湖北 · 其他地区') },
  ] },
  { province: '湖南', areas: [
    { name: '长沙市', std: [800, 450, 350], match: ['长沙'], districts: ['芙蓉区', '天心区', '岳麓区', '开福区', '雨花区', '望城区', '浏阳', '宁乡'], ...srcMeta(false, 2, '湖南 · 长沙市') },
    { name: '湖南其他地区', std: [800, 450, 330], match: ['株洲', '湘潭', '衡阳', '邵阳', '岳阳', '常德', '张家界', '益阳', '郴州', '永州', '怀化', '娄底', '湘西', '吉首'], default: true, ...srcMeta(false, 2, '湖南 · 其他地区') },
  ] },
  { province: '广东', areas: [
    { name: '广州、珠海、佛山、东莞、中山、江门', std: [900, 550, 450], match: ['广州', '珠海', '佛山', '东莞', '中山', '江门'], districts: ['越秀区', '荔湾区', '海珠区', '天河区', '白云区', '黄埔区', '番禺区', '花都区', '南沙区', '从化区', '增城区', '香洲区', '斗门区', '金湾区', '横琴', '禅城区', '南海区', '顺德区', '三水区', '高明区', '蓬江区', '江海区', '新会区'], ...srcMeta(false, 2, '广东 · 广州市、珠海市、佛山市、东莞市、中山市、江门市') },
    { name: '广东其他地区', std: [850, 530, 420], match: ['韶关', '汕头', '湛江', '茂名', '肇庆', '惠州', '梅州', '汕尾', '河源', '阳江', '清远', '潮州', '揭阳', '云浮'], default: true, ...srcMeta(false, 2, '广东 · 其他地区') },
  ] },
  { province: '深圳', areas: [
    { name: '深圳市', std: [900, 550, 450], match: ['深圳'], districts: ['罗湖区', '福田区', '南山区', '宝安区', '龙岗区', '盐田区', '龙华区', '坪山区', '光明区', '大鹏新区', '前海'], ...srcMeta(false, 2, '深圳 · 全市') },
  ] },
  { province: '广西', areas: [
    { name: '南宁市', std: [800, 470, 350], match: ['南宁'], districts: ['兴宁区', '青秀区', '江南区', '西乡塘区', '良庆区', '邕宁区', '武鸣区'], ...srcMeta(false, 3, '广西 · 南宁市') },
    { name: '桂林市、北海市', std: [800, 470, 330], match: ['桂林', '北海'], districts: ['秀峰区', '叠彩区', '象山区', '七星区', '雁山区', '临桂区', '阳朔', '灵川', '兴安', '龙胜', '海城区', '银海区', '铁山港区', '合浦', '涠洲岛'], peak: { label: '1-2月、7-9月', ranges: [[1, 1, 2, 29], [7, 1, 9, 30]], std: [1040, 610, 430] }, ...srcMeta(false, 3, '广西 · 桂林市、北海市') },
    { name: '广西其他地区', std: [800, 470, 330], match: ['柳州', '梧州', '防城港', '钦州', '贵港', '玉林', '百色', '贺州', '河池', '来宾', '崇左'], default: true, ...srcMeta(false, 3, '广西 · 其他地区') },
  ] },
  { province: '海南', areas: [
    { name: '三亚市', std: [1000, 600, 400], match: ['三亚'], districts: ['海棠区', '吉阳区', '天涯区', '崖州区', '亚龙湾', '海棠湾', '三亚湾', '大东海'], peak: { label: '10-4月', ranges: [[10, 1, 12, 31], [1, 1, 4, 30]], std: [1200, 720, 480] }, ...srcMeta(false, 3, '海南 · 三亚市') },
    { name: '海口市、文昌市、澄迈县', std: [800, 500, 350], match: ['海口', '文昌', '澄迈'], districts: ['秀英区', '秀英', '龙华区', '龙华', '琼山区', '琼山', '美兰区', '美兰', '海口龙华', '桂林洋', '老城镇'], peak: { label: '11-2月', ranges: [[11, 1, 12, 31], [1, 1, 2, 29]], std: [1040, 650, 450] }, ...srcMeta(false, 3, '海南 · 海口市、文昌市、澄迈县') },
    { name: '琼海市、万宁市、陵水县、保亭县', std: [800, 500, 350], match: ['琼海', '万宁', '陵水', '保亭'], districts: ['博鳌', '兴隆镇', '日月湾', '清水湾'], peak: { label: '11-3月', ranges: [[11, 1, 12, 31], [1, 1, 3, 31]], std: [1040, 650, 450] }, ...srcMeta(false, 3, '海南 · 琼海市、万宁市、陵水县、保亭县') },
    { name: '海南其他市县及洋浦开发区', std: [800, 500, 350], match: ['三沙', '儋州', '五指山', '东方', '定安', '屯昌', '临高', '白沙', '昌江', '乐东', '琼中', '洋浦'], default: true, ...srcMeta(false, 3, '海南 · 三沙/儋州/五指山等其他市县及洋浦开发区') },
  ] },
  { province: '重庆', areas: [
    { name: '重庆9个中心城区、北部新区', std: [800, 480, 370], match: ['重庆', '北部新区', '两江新区'], districts: ['渝中区', '大渡口区', '江北区', '沙坪坝区', '九龙坡区', '南岸区', '北碚区', '渝北区', '巴南区', '渝中', '南岸', '九龙坡', '大渡口', '渝北', '巴南', '北碚', '两江'], default: true, ...srcMeta(false, 3, '重庆 · 9个中心城区、北部新区') },
    { name: '重庆其他区县', std: [770, 450, 300], match: ['万州', '涪陵', '黔江', '长寿', '江津', '合川', '永川', '南川', '綦江', '大足', '璧山', '铜梁', '潼南', '荣昌', '开州', '梁平', '武隆', '城口', '丰都', '垫江', '忠县', '云阳', '奉节', '巫山', '巫溪', '石柱', '秀山', '酉阳', '彭水', '万盛'], ...srcMeta(false, 3, '重庆 · 其他地区') },
  ] },
  { province: '四川', areas: [
    { name: '成都市', std: [900, 470, 370], match: ['成都'], districts: ['锦江区', '青羊区', '金牛区', '武侯区', '成华区', '龙泉驿区', '青白江区', '新都区', '温江区', '双流区', '郫都区', '新津区', '天府新区', '都江堰', '彭州', '邛崃', '崇州', '简阳', '金堂', '大邑', '蒲江'], ...srcMeta(false, 3, '四川 · 成都市') },
    { name: '阿坝州、甘孜州', std: [800, 430, 330], match: ['阿坝', '甘孜'], districts: ['马尔康', '九寨沟', '松潘', '康定', '稻城', '泸定'], ...srcMeta(false, 3, '四川 · 阿坝州、甘孜州') },
    { name: '绵阳市、乐山市、雅安市', std: [800, 430, 320], match: ['绵阳', '乐山', '雅安'], districts: ['涪城区', '游仙区', '峨眉山', '雨城区'], ...srcMeta(false, 3, '四川 · 绵阳市、乐山市、雅安市') },
    { name: '宜宾市', std: [800, 430, 300], match: ['宜宾'], districts: ['翠屏区', '叙州区'], ...srcMeta(false, 3, '四川 · 宜宾市') },
    { name: '凉山州', std: [750, 430, 330], match: ['凉山', '西昌'], ...srcMeta(false, 3, '四川 · 凉山州') },
    { name: '德阳市、遂宁市、巴中市', std: [750, 430, 310], match: ['德阳', '遂宁', '巴中'], ...srcMeta(false, 3, '四川 · 德阳市、遂宁市、巴中市') },
    { name: '四川其他地区', std: [750, 430, 300], match: ['自贡', '攀枝花', '泸州', '广元', '内江', '南充', '眉山', '广安', '达州', '资阳'], default: true, ...srcMeta(false, 3, '四川 · 其他地区') },
  ] },
  { province: '云南', areas: [
    { name: '昆明、大理、丽江、迪庆、西双版纳', std: [900, 480, 380], match: ['昆明', '大理', '丽江', '迪庆', '香格里拉', '西双版纳', '景洪'], districts: ['五华区', '盘龙区', '官渡区', '西山区', '东川区', '呈贡区', '晋宁区', '安宁', '古城区', '束河', '玉龙', '勐海', '勐腊'], ...srcMeta(false, 3, '云南 · 昆明市、大理州、丽江市、迪庆州、西双版纳州') },
    { name: '云南其他地区', std: [900, 480, 330], match: ['曲靖', '玉溪', '保山', '昭通', '普洱', '临沧', '楚雄', '红河', '文山', '德宏', '怒江', '腾冲', '芒市', '蒙自'], default: true, ...srcMeta(false, 3, '云南 · 其他地区') },
  ] },
  { province: '西藏', areas: [
    { name: '拉萨市', std: [800, 500, 350], match: ['拉萨'], districts: ['城关区', '堆龙德庆区', '达孜区'], peak: { label: '6-9月', ranges: [[6, 1, 9, 30]], std: [1200, 750, 530] }, ...srcMeta(false, 3, '西藏 · 拉萨市') },
    { name: '西藏其他地区', std: [500, 400, 300], match: ['日喀则', '昌都', '林芝', '山南', '那曲', '阿里'], peak: { label: '6-9月', ranges: [[6, 1, 9, 30]], std: [800, 500, 350] }, default: true, ...srcMeta(false, 3, '西藏 · 其他地区') },
  ] },
  { province: '陕西', areas: [
    { name: '西安市', std: [800, 460, 350], match: ['西安'], districts: ['新城区', '碑林区', '莲湖区', '灞桥区', '未央区', '雁塔区', '阎良区', '临潼区', '长安区', '高陵区', '鄠邑区', '曲江', '西咸新区'], ...srcMeta(false, 4, '陕西 · 西安市') },
    { name: '榆林市、延安市', std: [680, 350, 300], match: ['榆林', '延安'], districts: ['榆阳区', '宝塔区'], ...srcMeta(false, 4, '陕西 · 榆林市、延安市') },
    { name: '杨凌区', std: [680, 320, 260], match: ['杨凌', '杨陵'], ...srcMeta(false, 4, '陕西 · 杨凌区') },
    { name: '咸阳市、宝鸡市', std: [600, 320, 260], match: ['咸阳', '宝鸡'], districts: ['秦都区', '渭城区', '渭滨区', '金台区'], ...srcMeta(false, 4, '陕西 · 咸阳市、宝鸡市') },
    { name: '渭南市、韩城市', std: [600, 300, 260], match: ['渭南', '韩城'], districts: ['临渭区', '华阴', '华山'], ...srcMeta(false, 4, '陕西 · 渭南市、韩城市') },
    { name: '陕西其他地区', std: [600, 300, 230], match: ['铜川', '汉中', '安康', '商洛'], default: true, ...srcMeta(false, 4, '陕西 · 其他地区') },
  ] },
  { province: '甘肃', areas: [
    { name: '兰州市', std: [800, 470, 350], match: ['兰州'], districts: ['城关区', '七里河区', '西固区', '安宁区', '红古区', '兰州新区'], ...srcMeta(false, 4, '甘肃 · 兰州市') },
    { name: '甘肃其他地区', std: [700, 450, 310], match: ['嘉峪关', '金昌', '白银', '天水', '武威', '张掖', '平凉', '酒泉', '敦煌', '庆阳', '定西', '陇南', '临夏', '甘南'], default: true, ...srcMeta(false, 4, '甘肃 · 其他地区') },
  ] },
  { province: '青海', areas: [
    { name: '西宁市', std: [800, 500, 350], match: ['西宁'], districts: ['城东区', '城中区', '城西区', '城北区', '湟中区', '大通县', '湟源县'], peak: { label: '6-9月', ranges: [[6, 1, 9, 30]], std: [1200, 750, 530] }, ...srcMeta(false, 4, '青海 · 西宁市') },
    { name: '玉树州', std: [600, 350, 300], match: ['玉树'], peak: { label: '5-9月', ranges: [[5, 1, 9, 30]], std: [900, 525, 450] }, ...srcMeta(false, 4, '青海 · 玉树州') },
    { name: '果洛州', std: [600, 350, 300], match: ['果洛'], note: '原表旺季地区仅列玉树州，未列果洛州', ...srcMeta(false, 4, '青海 · 果洛州') },
    { name: '海北州、黄南州', std: [600, 350, 250], match: ['海北', '黄南'], districts: ['门源县', '祁连县', '刚察县', '海晏县', '同仁市', '同仁县'], peak: { label: '5-9月', ranges: [[5, 1, 9, 30]], std: [900, 525, 375] }, ...srcMeta(false, 4, '青海 · 海北州、黄南州') },
    { name: '海东市、海南州', std: [600, 300, 250], match: ['海东', '海南州'], districts: ['乐都区', '平安区', '共和县', '青海湖'], peak: { label: '5-9月', ranges: [[5, 1, 9, 30]], std: [900, 450, 375] }, ...srcMeta(false, 4, '青海 · 海东市、海南州') },
    { name: '海西州', std: [600, 300, 200], match: ['海西', '格尔木', '德令哈'], districts: ['茫崖市', '茶卡', '乌兰县', '都兰县'], peak: { label: '5-9月', ranges: [[5, 1, 9, 30]], std: [900, 450, 300] }, default: true, ...srcMeta(false, 4, '青海 · 海西州') },
  ] },
  { province: '宁夏', areas: [
    { name: '银川市', std: [800, 470, 350], match: ['银川'], districts: ['兴庆区', '西夏区', '金凤区', '永宁', '贺兰', '灵武'], ...srcMeta(false, 4, '宁夏 · 银川市') },
    { name: '宁夏其他地区', std: [800, 430, 330], match: ['石嘴山', '吴忠', '固原', '中卫'], default: true, ...srcMeta(false, 4, '宁夏 · 其他地区') },
  ] },
  { province: '新疆', areas: [
    { name: '乌鲁木齐市', std: [800, 480, 350], match: ['乌鲁木齐'], districts: ['天山区', '沙依巴克区', '新市区', '水磨沟区', '头屯河区', '达坂城区', '米东区'], ...srcMeta(false, 4, '新疆 · 乌鲁木齐市') },
    { name: '克州', std: [800, 480, 320], match: ['克州', '克孜勒苏', '阿图什'], ...srcMeta(false, 4, '新疆 · 克州') }, // 原PDF第16页核正：克州单列 800/480/320
    { name: '石河子、克拉玛依、昌吉、伊犁、阿勒泰、博州、吐鲁番、哈密、巴州、和田', std: [800, 480, 340], match: ['石河子', '克拉玛依', '昌吉', '伊犁', '伊宁', '阿勒泰', '博州', '吐鲁番', '哈密', '巴州', '库尔勒', '和田'], districts: ['博乐', '博尔塔拉', '巴音郭楞', '奎屯', '霍尔果斯', '布尔津', '喀纳斯', '阜康', '伊州区'], ...srcMeta(false, 4, '新疆 · 石河子/克拉玛依/昌吉/伊犁/阿勒泰/博州/吐鲁番/哈密/巴州/和田') },
    { name: '喀什地区', std: [780, 480, 300], match: ['喀什'], ...srcMeta(false, 4, '新疆 · 喀什地区') },
    { name: '阿克苏地区', std: [700, 450, 300], match: ['阿克苏'], districts: ['库车'], ...srcMeta(false, 4, '新疆 · 阿克苏地区') },
    { name: '塔城地区', std: [700, 400, 300], match: ['塔城'], districts: ['乌苏', '沙湾'], default: true, ...srcMeta(false, 4, '新疆 · 塔城地区') },
  ] },
];

export const PROVINCES = [
  '北京', '天津', '河北', '山西', '内蒙古', '辽宁', '吉林', '黑龙江', '上海', '江苏', '浙江', '安徽', '福建', '江西', '山东',
  '河南', '湖北', '湖南', '广东', '广西', '海南', '重庆', '四川', '贵州', '云南', '西藏', '陕西', '甘肃', '青海', '宁夏', '新疆',
  '香港', '澳门', '台湾',
];

// 黔东南州（州内）县级行政区 —— 用于判定"州内"
export const QDN_COUNTIES = [
  '凯里', '黄平', '施秉', '三穗', '镇远', '岑巩', '天柱', '锦屏', '剑河', '台江', '黎平', '榕江', '从江', '雷山', '麻江', '丹寨',
];
export const QDN_ALIAS = ['黔东南', '黔东南州', '黔东南苗族侗族自治州'];

// 贵州省其他市州（州外、省内）
export const GUIZHOU_CITIES = ['贵阳', '遵义', '安顺', '六盘水', '毕节', '铜仁', '都匀', '兴义', '黔南', '黔西南'];
export const GUIZHOU_DISTRICTS_GY = ['南明', '云岩', '花溪', '乌当', '观山湖', '白云'];
export const GUIZHOU_PREFECTURE_DISTRICTS = ['红花岗', '汇川', '西秀', '钟山', '七星关', '碧江'];
export const GUIZHOU_OTHER_COUNTIES = [
  '仁怀', '赤水', '习水', '桐梓', '绥阳', '正安', '道真', '务川', '凤冈', '湄潭', '余庆', '播州',
  '清镇', '修文', '息烽', '开阳', '福泉', '瓮安', '荔波', '平塘', '惠水', '独山', '罗甸', '贵定', '龙里', '长顺', '三都',
  '兴仁', '盘州', '水城', '六枝', '织金', '大方', '黔西', '金沙', '威宁', '赫章', '纳雍',
  '江口', '松桃', '玉屏', '思南', '德江', '印江', '石阡', '沿河', '关岭', '镇宁', '紫云', '普定', '平坝',
  '贞丰', '普安', '晴隆', '望谟', '册亨', '安龙',
];

// 凯里市区街道（在此执行公务不报销差旅费）及特殊乡镇
export const KAILI_CITY = ['大十字', '洗马河', '城西', '西门', '湾溪', '白果井', '开怀', '鸭塘', '白午'];
export const KAILI_TOWN_NEAR = ['三棵树', '高新技术产业开发区', '高新区', '下司'];
export const KAILI_TOWNS = ['炉山', '湾水', '龙场', '旁海', '万潮', '舟溪', '凯棠', '大风洞', '碧波'];

export const WEST_THREE = ['西藏', '青海', '新疆'];

// 5 个计划单列市与所属母省映射（用于省名继承及省内下辖区直达计划单列市）
export const PLAN_CITY_PARENT = { 深圳: '广东', 厦门: '福建', 青岛: '山东', 大连: '辽宁', 宁波: '浙江' };
const PARENT_PLAN_CITIES = { 广东: ['深圳'], 福建: ['厦门'], 山东: ['青岛'], 辽宁: ['大连'], 浙江: ['宁波'] };
const MUNICIPAL_OR_PLAN_PROVS = new Set(['北京', '上海', '天津', '重庆', '深圳', '厦门', '青岛', '大连', '宁波']);

export function sameParentProvince(provA, provB) {
  if (!provA || !provB) return false;
  const pa = PLAN_CITY_PARENT[provA] || provA;
  const pb = PLAN_CITY_PARENT[provB] || provB;
  return pa === pb;
}

// 常见交通枢纽/机场名 → 标准城市名映射（修复“上海虹桥”“三亚凤凰”“西安咸阳机场”“广州白云机场”“重庆江北机场”等站名归并）
export const HUB_TO_CITY = {
  虹桥: '上海', 浦东: '上海', 松江: '上海',
  大兴: '北京', 首都: '北京', 丰台: '北京', 清河: '北京',
  凤凰: '三亚', 美兰: '海口',
  宝安: '深圳', 坪山: '深圳', 福田: '深圳', 光明城: '深圳',
  双流: '成都', 天府: '成都',
  江北: '重庆', 沙坪坝: '重庆',
  萧山: '杭州', 禄口: '南京', 天河: '武汉', 汉口: '武汉', 武昌: '武汉',
  黄花: '长沙', 龙洞堡: '贵阳', 长水: '昆明',
  太平: '哈尔滨', 中川: '兰州', 高崎: '厦门', 胶东: '青岛', 流亭: '青岛',
  周水子: '大连', 桃仙: '沈阳', 龙嘉: '长春', 遥墙: '济南', 新郑: '郑州',
  白塔: '呼和浩特', 地窝堡: '乌鲁木齐', 贡嘎: '拉萨', 曹家堡: '西宁',
  河东: '银川', 吴圩: '南宁', 长乐: '福州', 新桥: '合肥', 昌北: '南昌',
  武宿: '太原', 正定: '石家庄', 滨海: '天津', 硕放: '无锡', 栎社: '宁波',
  南沙: '广州', 黄平机场: '凯里', 新舟: '遵义', 茅台机场: '遵义',
  // 与地名/区县重名冲突的机场，必须带复合词或“机场”上下文优先匹配
  白云国际机场: '广州', 白云机场: '广州', 广州白云: '广州',
  咸阳国际机场: '西安', 咸阳机场: '西安', 西安咸阳: '西安',
  江北国际机场: '重庆', 江北机场: '重庆', 重庆江北: '重庆',
  滨海国际机场: '天津', 滨海机场: '天津', 天津滨海: '天津',
  河东国际机场: '银川', 河东机场: '银川', 银川河东: '银川',
  太平国际机场: '哈尔滨', 太平机场: '哈尔滨', 哈尔滨太平: '哈尔滨',
  铜仁凤凰: '铜仁',
};

// 容易被区县/机场重名抢占的词条（按长度降序优先匹配）
const SORTED_HUB_ENTRIES = Object.entries(HUB_TO_CITY).sort((a, b) => b[0].length - a[0].length);
// 仅作为区县/枢纽词、不应拼成“XX市”的词
const NON_CITY_HUBS = new Set(['江北', '沙坪坝', '滨海', '南沙', '丰台', '松江', '坪山', '福田', '河东', '太平', '新桥', '长乐', '光明城', '清河', '武昌', '汉口', '虹桥', '浦东', '大兴', '首都', '凤凰', '美兰', '宝安', '双流', '天府', '萧山', '禄口', '天河', '黄花', '龙洞堡', '长水', '中川', '高崎', '胶东', '流亭', '周水子', '桃仙', '龙嘉', '遥墙', '新郑', '白塔', '地窝堡', '贡嘎', '曹家堡', '吴圩', '昌北', '武宿', '正定', '硕放', '栎社']);
// 仅在机场/站名语境下可触发枢纽映射的歧义词（防止“天津市河东区”被误映射银川、“宁波市江北区”被误映射重庆）
const CONTEXT_ONLY_HUBS = new Set(['河东', '太平', '江北', '滨海', '长乐', '新桥', '南沙', '丰台', '松江', '坪山', '福田', '正定', '新郑', '安宁']);

// 跨省重名或易误抢占的市辖区词：仅在已明确省/市上下文时才生效，严禁裸词全局抢占
const AMBIGUOUS_DISTRICTS = new Set([
  '朝阳区', '城关区', '和平区', '鼓楼区', '江北区', '长安区', '龙华区', '龙华',
  '白云区', '青山区', '新华区', '桥东区', '桥西区', '新城区', '铁西区', '市中区',
  '城中区', '城东区', '城北区', '河北区', '河东区', '河西区', '新市区', '西山区',
  '老城区', '安宁', '安宁区', '兴宁区', '江南区', '滨海', '和平', '南开', '红桥', '高新园区',
  '东山区', '西城区', '东城区',
]);

// 预构建省外城市关键词索引，按关键词长度降序
const OUT_CITY_INDEX = [];
const DISTRICT_FREQ = new Map();
for (const entry of LODGING_OUT_PROVINCE) {
  for (const area of entry.areas) {
    for (const kw of area.match || []) {
      OUT_CITY_INDEX.push({ kw, province: entry.province, area });
    }
    for (const dk of area.districts || []) {
      const k = `${entry.province}::${area.name}`;
      if (!DISTRICT_FREQ.has(dk)) DISTRICT_FREQ.set(dk, new Set());
      DISTRICT_FREQ.get(dk).add(k);
    }
  }
}
OUT_CITY_INDEX.sort((a, b) => b.kw.length - a.kw.length);

// 全国无歧义知名县市/景区白名单（不带“区”字亦可安全全局命中）
const SAFE_BARE_DISTRICTS = new Set([
  '北戴河', '山海关', '崇礼', '塞罕坝', '木兰围场', '白洋淀', '雄安', '平遥', '五台山',
  '漠河', '绥芬河', '镜泊湖', '五大连池', '千岛湖', '武夷山', '鼓浪屿', '蓬莱',
  '阳朔', '涠洲岛', '亚龙湾', '海棠湾', '三亚湾', '大东海', '博鳌', '日月湾', '清水湾',
  '都江堰', '九寨沟', '峨眉山', '稻城', '马尔康', '康定', '青海湖', '茶卡',
  '喀纳斯', '布尔津', '霍尔果斯', '博尔塔拉', '巴音郭楞', '张家港', '瓦房店', '珲春', '敦化',
  '美兰', '秀英', '琼山',
]);

// 预构建全国无歧义市辖区/县级市/重点景区索引（跨省唯一出现、带区/市/县后缀或白名单，且不在歧义黑名单中）
const UNAMBIGUOUS_DISTRICT_INDEX = [];
for (const entry of LODGING_OUT_PROVINCE) {
  for (const area of entry.areas) {
    for (const dk of area.districts || []) {
      if (AMBIGUOUS_DISTRICTS.has(dk)) continue;
      if ((DISTRICT_FREQ.get(dk)?.size || 0) !== 1) continue;
      if (PROVINCES.includes(dk) || QDN_COUNTIES.includes(dk) || GUIZHOU_OTHER_COUNTIES.includes(dk)) continue;
      if (!/[区市县旗]$/.test(dk) && !SAFE_BARE_DISTRICTS.has(dk)) continue;
      UNAMBIGUOUS_DISTRICT_INDEX.push({ kw: dk, province: entry.province, area });
    }
  }
}
UNAMBIGUOUS_DISTRICT_INDEX.sort((a, b) => b.kw.length - a.kw.length);

// 导出全量已知城市词表供票据解析器与城市清洗使用（按长度降序）
export const ALL_KNOWN_CITIES = Array.from(new Set([
  ...OUT_CITY_INDEX.map((x) => x.kw),
  ...GUIZHOU_CITIES,
  ...QDN_COUNTIES,
  ...GUIZHOU_OTHER_COUNTIES,
  '香港', '澳门', '台北',
])).filter((w) => w.length >= 2).sort((a, b) => b.length - a.length);

/**
 * 基于“枢纽/机场优先 → 行政词典 → 前缀/包含 → 无歧义市辖区”清洗站名/机场名 → 规范城市名
 * 彻底修复“咸阳机场→咸阳”“白云机场→白云”“江北机场→江北”“济南西站→济”等误伤（D-04 / 问题3）
 */
export function extractCleanCity(raw) {
  const s = String(raw || '').replace(/\s+/g, '').replace(/(?:T[1-4]|航站楼)$/i, '').trim();
  if (!s || s.length < 2) return '';
  const hasHubCtx = /机场|航站楼|站$|高铁|动车/.test(s);
  // 1) 优先匹配带机场/枢纽特征的复合映射（解决“咸阳国际机场→西安”“广州白云机场→广州”“重庆江北机场→重庆”）
  for (const [hub, city] of SORTED_HUB_ENTRIES) {
    if (!s.includes(hub)) continue;
    if (CONTEXT_ONLY_HUBS.has(hub)) {
      // 防止“天津市河东区”“宁波市江北区”等区县名被误作机场枢纽词抢占
      if (!hasHubCtx && s !== hub) continue;
      if (s.includes(`${hub}区`) && !/机场/.test(s)) continue;
    }
    return city;
  }
  // 2) 精确命中已知城市词典（直接命中“济南”“渭南”“淮南”“台北”“山南”等含方位字的城市，绝不裁切！）
  const strippedSuffix = s.replace(/(?:高铁|动车)?(?:南站|北站|东站|西站|新站|站|国际机场|机场)$/, '');
  for (const city of ALL_KNOWN_CITIES) {
    if (s === city || strippedSuffix === city) return city;
  }
  // 3) 检查是否以已知城市名开头（如“济南西”→“济南”、“北京西”→“北京”、“广州南”→“广州”、“贵阳北”→“贵阳”）
  for (const city of ALL_KNOWN_CITIES) {
    if (strippedSuffix.startsWith(city) && strippedSuffix.length <= city.length + 2) {
      return city;
    }
  }
  // 4) 检查文本中任意包含的已知城市名（如“贵州省遵义市”→“遵义”）
  for (const city of ALL_KNOWN_CITIES) {
    if (s.includes(city)) return city;
  }
  // 5) 无歧义全国重点市辖区兜底（如“崂山区→青岛”“秀英区→海口”“武侯区→成都”）
  for (const item of UNAMBIGUOUS_DISTRICT_INDEX) {
    if (s.includes(item.kw)) {
      return item.area.match?.[0] || item.province;
    }
  }
  return '';
}

/**
 * 规范化目的地短名称（如 "哈尔滨" -> "黑龙江省哈尔滨市"、"江北" -> "重庆市"，绝不输出“江北市/沙坪坝市/滨海市”）
 */
export function formatDestinationName(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (NON_CITY_HUBS.has(s) && HUB_TO_CITY[s]) s = HUB_TO_CITY[s];
  else {
    const cleanHub = s.replace(/(?:国际机场|机场|站)$/, '');
    if (HUB_TO_CITY[s]) s = HUB_TO_CITY[s];
    else if (NON_CITY_HUBS.has(cleanHub) && HUB_TO_CITY[cleanHub]) s = HUB_TO_CITY[cleanHub];
  }
  if (/[省市区县州]$/.test(s) && s.length >= 3) return s;
  if (['北京', '上海', '天津', '重庆'].includes(s)) return `${s}市`;
  if (QDN_COUNTIES.includes(s)) return s === '凯里' ? '贵州省凯里市' : `贵州省${s}县`;
  if (GUIZHOU_CITIES.includes(s)) {
    if (s === '黔南' || s === '黔西南') return `贵州省${s}州`;
    return `贵州省${s}市`;
  }
  if (GUIZHOU_OTHER_COUNTIES.includes(s)) return `贵州省${s}`;
  const hit = OUT_CITY_INDEX.find((x) => x.kw === s);
  if (hit) {
    const prov = hit.province;
    if (MUNICIPAL_OR_PLAN_PROVS.has(prov)) {
      return `${s}市`;
    }
    const suffix = /(?:州|区|县|市)$/.test(s) ? '' : '市';
    const provSuffix = ['内蒙古', '广西', '西藏', '宁夏', '新疆'].includes(prov) ? '' : '省';
    return `${prov}${provSuffix}${s}${suffix}`;
  }
  return s;
}

// 内部：统一附加 46 号文权威溯源字段与省名兜底标记
function buildLocResult(base, area, { isProvinceFallback = false } = {}) {
  return {
    ...base,
    lodging: area ? area.std : (base.lodging || null),
    peak: area?.peak || null,
    note: area?.note || area?.peak?.note || '',
    sourceDoc: area?.sourceDoc || LODGING_SOURCE_DOC,
    sourceTable: area?.sourceTable || '',
    tablePage: area?.tablePage ?? null,
    pdfPage: area?.pdfPage ?? null,
    sourcePage: area?.sourcePage || '',
    entryName: area?.entryName || base.areaName || '',
    isProvinceFallback: Boolean(isProvinceFallback),
  };
}

function areaMatchesText(area, text, excludeBare = '') {
  if (!text) return false;
  const kws = [...(area.match || []), ...(area.districts || [])];
  return kws.some((m) => m && m !== excludeBare && text.includes(m));
}

// 内部：在指定省外条目内匹配具体子区域（严格区分“吉林省”与“吉林市”，并标记仅含省名的通用兜底档）
function resolveOutProvinceEntry(entry, d) {
  if (!entry) return null;
  let dNoProv = d;
  if (MUNICIPAL_OR_PLAN_PROVS.has(entry.province)) {
    dNoProv = d.replace(new RegExp(`^${entry.province}市?`), '').trim();
  } else if (entry.province === '吉林') {
    dNoProv = d.replace(/^吉林省/, '').trim();
    if (dNoProv === '吉林') dNoProv = '';
  } else {
    dNoProv = d.replace(new RegExp(`^${entry.province}(?:省|壮族自治区|回族自治区|维吾尔自治区|自治区)?`), '').trim();
  }

  // 1) 优先在剥离省名后的子串中命中非默认条目（含该省/市下辖区县）
  let area = entry.areas.find((a) => !a.default && areaMatchesText(a, dNoProv));
  // 2) 若未命中，再检查原串中是否明确包含非省名关键词（如“北京市区”“吉林市”）
  if (!area) {
    area = entry.areas.find((a) => !a.default && areaMatchesText(a, d, entry.province));
  }
  let isProvinceFallback = false;
  if (!area) {
    const defArea = entry.areas.find((a) => a.default) || entry.areas[0];
    area = defArea;
    // 仅当该省/自治区（非直辖市/计划单列市）存在多档区域且输入串未命中默认档中任何具体市/县/区关键词时，标为 isProvinceFallback=true
    const matchedDefExplicit = Boolean(defArea && (areaMatchesText(defArea, dNoProv) || areaMatchesText(defArea, d, entry.province)));
    isProvinceFallback = !MUNICIPAL_OR_PLAN_PROVS.has(entry.province) && entry.areas.length > 1 && !matchedDefExplicit;
  }
  return buildLocResult({
    scope: 'outProvince',
    province: entry.province,
    areaName: area ? area.name : entry.province,
    inState: false,
  }, area, { isProvinceFallback });
}

// 内部：解析贵州省/黔东南州内的区域（全部携带附件1-2 原PDF第17页溯源）
function resolveGuizhou(d) {
  const gyArea = LODGING_IN_PROVINCE[0];
  const cityArea = LODGING_IN_PROVINCE[1]; // 原PDF第17页核正：[750, 450, 300]
  const countyArea = LODGING_IN_PROVINCE[2]; // [750, 430, 280]

  // 1) 凯里市区/近郊/乡镇规则
  if (d.includes('凯里')) {
    const hit = KAILI_CITY.find((s) => d.includes(s));
    const near = KAILI_TOWN_NEAR.find((s) => d.includes(s));
    const town = KAILI_TOWNS.find((s) => d.includes(s));
    if (hit) return buildLocResult({ scope: 'kailiCity', province: '贵州', areaName: `凯里市区（${hit}）`, inState: true }, cityArea);
    if (near) return buildLocResult({ scope: 'kailiNear', province: '贵州', areaName: `凯里市${near}`, inState: true }, cityArea);
    if (town) return buildLocResult({ scope: 'inState', province: '贵州', areaName: `凯里市${town}镇`, inState: true }, cityArea);
    if (/凯里(市)?$/.test(d) || d.includes('黔东南') || d.includes('州内')) {
      return buildLocResult({ scope: 'inState', province: '贵州', areaName: '黔东南州（凯里市）', inState: true }, cityArea);
    }
  }

  // 2) 显式黔东南州前缀
  if (QDN_ALIAS.some((a) => d.includes(a))) {
    const county = QDN_COUNTIES.find((c) => c !== '凯里' && d.includes(c));
    if (county) return buildLocResult({ scope: 'inState', province: '贵州', areaName: `${county}（黔东南州）`, inState: true }, countyArea);
    return buildLocResult({ scope: 'inState', province: '贵州', areaName: '黔东南州', inState: true }, cityArea);
  }

  // 3) 黔东南州下辖县（注意避开“台江区”等外省市辖区重名）
  const qdnCounty = QDN_COUNTIES.find((c) => c !== '凯里' && d.includes(c) && !d.includes(`${c}区`));
  if (qdnCounty) {
    return buildLocResult({ scope: 'inState', province: '贵州', areaName: `${qdnCounty}（黔东南州）`, inState: true }, countyArea);
  }

  // 4) 贵州省其他县市优先于市州全称判定（如“贵阳市清镇市”“遵义市仁怀市”“毕节市织金县”按46号文归入省内其他县市 280，而非城区 370/300）
  //    同时避开“金沙江”“金沙路”“金沙遗址”等道路/景点名误判
  const gzCounty = GUIZHOU_OTHER_COUNTIES.find((c) => {
    const idx = d.indexOf(c);
    if (idx === -1) return false;
    const nextChar = d[idx + c.length] || '';
    if (/[江路街区大道遗址公园广场站]/.test(nextChar)) return false;
    return true;
  });
  if (gzCounty) {
    return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: `${gzCounty}（省内其他县市）`, inState: false }, countyArea);
  }

  // 5) 贵阳市6个主城区与各市州所在地城区（含下辖主城区名）
  if ((d.includes('贵州') || d.includes('贵阳')) && GUIZHOU_DISTRICTS_GY.some((dist) => d.includes(dist))) {
    return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: '贵阳市城区', inState: false }, gyArea);
  }
  const gzPrefDist = GUIZHOU_PREFECTURE_DISTRICTS.find((dist) => d.includes(dist));
  if (gzPrefDist) {
    return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: `${gzPrefDist}（市州所在地城区）`, inState: false }, cityArea);
  }
  const gzCity = GUIZHOU_CITIES.find((c) => d.includes(c));
  if (gzCity) {
    if (gzCity === '贵阳') return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: '贵阳市城区', inState: false }, gyArea);
    return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: `${gzCity}（市州所在地城区）`, inState: false }, cityArea);
  }

  // 6) 仅含“贵州”或“省内”字样且无具体市县：标记 isProvinceFallback=true，供通用省名继承规则使用
  if (d.includes('贵州') || d.includes('省内')) {
    return buildLocResult({ scope: 'inProvince', province: '贵州', areaName: '贵州省内其他县市', inState: false }, countyArea, { isProvinceFallback: true });
  }
  return null;
}

/**
 * 基于“机场消歧 → 省/直辖市（含计划单列市与省内市辖区）→ 地级市 → 全国无歧义市辖区 → 贵州县区 → 枢纽兜底”
 * 精准判定目的地并携带 46 号文页码溯源（D-02 + 46号文全表零降级）
 */
export function locate(destination) {
  const d = (destination || '').replace(/\s+/g, '');
  if (!d) return { scope: 'unknown', province: '', areaName: '', lodging: null, peak: null, sourceDoc: LODGING_SOURCE_DOC, sourcePage: '', pdfPage: null, inState: null, isProvinceFallback: false };

  // 优先级 0：显式与区县重名的机场名优先映射（如“咸阳国际机场→西安”“广州白云机场→广州”“重庆江北机场→重庆”）
  if (/机场|航站楼/.test(d)) {
    for (const [hub, city] of SORTED_HUB_ENTRIES) {
      if (d.includes(hub) && /机场/.test(hub)) {
        return locate(city);
      }
    }
  }

  // 优先级 1：显式贵州/黔东南/凯里前缀 → 严格在贵州规则内判定
  if (d.includes('贵州') || QDN_ALIAS.some((a) => d.includes(a)) || d.includes('凯里')) {
    const gz = resolveGuizhou(d);
    if (gz) return gz;
  }

  // 优先级 2：显式非贵州省级行政区（排除“海南州”归青海、“河北区”归天津）
  const explicitProv = PROVINCES.find((p) => {
    if (p === '贵州') return false;
    if (p === '海南' && d.includes('海南州')) return false;
    if (p === '河北' && d.includes('河北区') && !d.includes('河北省')) return false;
    return d.includes(p);
  });
  if (explicitProv) {
    // 2a) 特别处理计划单列市（深圳/厦门/青岛/大连/宁波）—— 含直写市名或其下辖区（如“山东省崂山区→青岛”“广东省南山区→深圳”）
    const childPlanCities = PARENT_PLAN_CITIES[explicitProv] || [];
    for (const planCity of ['深圳', '厦门', '青岛', '大连', '宁波']) {
      if (d.includes(planCity)) {
        return resolveOutProvinceEntry(LODGING_OUT_PROVINCE.find((e) => e.province === planCity), d);
      }
    }
    for (const planCity of childPlanCities) {
      const planEntry = LODGING_OUT_PROVINCE.find((e) => e.province === planCity);
      if (planEntry && planEntry.areas.some((a) => areaMatchesText(a, d, explicitProv))) {
        return resolveOutProvinceEntry(planEntry, d);
      }
    }
    const entry = LODGING_OUT_PROVINCE.find((e) => e.province === explicitProv);
    if (entry) return resolveOutProvinceEntry(entry, d);
    return { scope: 'outProvince', province: explicitProv, areaName: explicitProv, lodging: null, peak: null, sourceDoc: LODGING_SOURCE_DOC, sourcePage: '', pdfPage: null, inState: false, isProvinceFallback: true };
  }

  // 优先级 3：无省份前缀时，先比对所有“地级市/直辖市/计划单列市”（按在文本中出现的最早位置裁决）
  const cityHits = [];
  for (const c of GUIZHOU_CITIES) {
    const pos = d.indexOf(c);
    if (pos !== -1) cityHits.push({ pos, len: c.length, type: 'gzCity', val: c });
  }
  for (const item of OUT_CITY_INDEX) {
    const pos = d.indexOf(item.kw);
    if (pos !== -1) cityHits.push({ pos, len: item.kw.length, type: 'outCity', val: item });
  }
  if (cityHits.length) {
    cityHits.sort((a, b) => a.pos - b.pos || b.len - a.len);
    const best = cityHits[0];
    if (best.type === 'gzCity') {
      const gz = resolveGuizhou(d);
      if (gz) return gz;
    } else {
      const entry = LODGING_OUT_PROVINCE.find((e) => e.province === best.val.province);
      return resolveOutProvinceEntry(entry, d);
    }
  }

  // 优先级 4：全国无歧义市辖区/县级市/重点景区（如裸写“海淀区”“武侯区”“崂山区”“秀英区”“海棠区”“北戴河”“崇礼”“思明区”）
  const distHits = [];
  for (const item of UNAMBIGUOUS_DISTRICT_INDEX) {
    const pos = d.indexOf(item.kw);
    if (pos !== -1) distHits.push({ pos, len: item.kw.length, val: item });
  }
  if (distHits.length) {
    distHits.sort((a, b) => a.pos - b.pos || b.len - a.len);
    const best = distHits[0].val;
    return buildLocResult({
      scope: 'outProvince',
      province: best.province,
      areaName: best.area.name,
      inState: false,
    }, best.area, { isProvinceFallback: false });
  }

  // 优先级 5：单写贵州县级行政区（如“从江”“镇远”“仁怀”“凯里市炉山镇”等）
  const gzFallback = resolveGuizhou(d);
  if (gzFallback) return gzFallback;

  // 优先级 6：常见枢纽/机场名兜底（如单独输入“美兰机场”“凤凰机场”“龙洞堡”）
  const mappedHub = extractCleanCity(d);
  if (mappedHub && mappedHub !== d) {
    const hubLoc = locate(mappedHub);
    if (hubLoc.scope !== 'unknown') return hubLoc;
  }

  return { scope: 'unknown', province: '', areaName: d, lodging: null, peak: null, sourceDoc: LODGING_SOURCE_DOC, sourcePage: '', pdfPage: null, inState: null, isProvinceFallback: false };
}

/**
 * 通用住宿票城市归属与省名继承解析器（单一权威入口，零单城硬编码）：
 * 当单张住宿票仅识别出省名（isProvinceFallback=true，如“海南迎宾馆”“四川宾馆”“青海宾馆”“贵州饭店”），
 * 且本单行程目的地明确落在该省某个具体城市（含计划单列市如 山东→青岛、广东→深圳）时，
 * 自动继承行程目的地的具体城市标准，绝不反向降级为“其他地区”！
 */
export function resolveLodgingLocation(itemCity, itemHotel, tripDestLoc) {
  const canInheritDest = Boolean(tripDestLoc && tripDestLoc.lodging && !tripDestLoc.isProvinceFallback);
  const inheritIfFallback = (cand) => {
    if (!cand || !cand.lodging) return null;
    if (cand.isProvinceFallback && canInheritDest && sameParentProvince(cand.province, tripDestLoc.province)) {
      return tripDestLoc;
    }
    return cand;
  };

  const cityLoc = itemCity ? locate(itemCity) : null;
  const hotelLoc = itemHotel ? locate(itemHotel) : null;

  // 1) 若城市栏给出明确具体市县（非省名兜底），优先采用
  if (cityLoc && cityLoc.lodging && !cityLoc.isProvinceFallback) return cityLoc;
  // 2) 若酒店名包含明确具体市/区（如城市栏仅填“海南省”，但酒店名含“海口美兰”或“海南省龙华区”），优先采用
  if (hotelLoc && hotelLoc.lodging && !hotelLoc.isProvinceFallback) return hotelLoc;
  // 3) 若城市栏或酒店名仅含省名，命中同母省的明确行程目的地时自动继承目的地标准
  const cityResolved = inheritIfFallback(cityLoc);
  if (cityResolved) return cityResolved;
  const hotelResolved = inheritIfFallback(hotelLoc);
  if (hotelResolved) return hotelResolved;
  // 4) 兜底使用行程目的地
  return tripDestLoc;
}

// ---------- 46 号文淡/旺季判定、逐晚拆算与速查 API ----------

/**
 * 判断某具体日期 ISO（YYYY-MM-DD）是否落在旺季区间内
 * 支持跨年区间（如11-2月）及精确到日区间（如洛阳 4月1日-5月10日）
 */
export function isPeakDate(peak, isoDate) {
  if (!peak || !Array.isArray(peak.ranges) || !peak.ranges.length) return false;
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}/.test(isoDate)) return false;
  const parts = isoDate.slice(0, 10).split('-');
  const m = Number(parts[1]);
  const day = Number(parts[2]);
  if (!(m >= 1 && m <= 12 && day >= 1 && day <= 31)) return false;
  const md = m * 100 + day;
  return peak.ranges.some(([m1, d1, m2, d2]) => md >= m1 * 100 + d1 && md <= m2 * 100 + d2);
}

/**
 * 获取指定地点、职级索引(0=省/1=州/2=县)、具体日期(YYYY-MM-DD)的执行住宿标准与溯源信息
 * 注意：淡/旺季严格按实际入住日期判定，严禁传入开票日期！
 */
export function getLodgingStandardForDate(locObj, levelIdx = 2, isoDate = '') {
  if (!locObj || !locObj.lodging) return null;
  const idx = Math.max(0, Math.min(2, Number(levelIdx) || 0));
  const hasPeak = Boolean(locObj.peak && Array.isArray(locObj.peak.std));
  const isPeak = hasPeak && Boolean(isoDate) && isPeakDate(locObj.peak, isoDate);
  const rate = isPeak ? locObj.peak.std[idx] : locObj.lodging[idx];
  return {
    rate,
    isPeak,
    hasPeak,
    seasonLabel: isPeak ? `旺季上浮（${locObj.peak.label}）` : (hasPeak ? '平季标准' : '全年统一标准'),
    shortSeason: isPeak ? '旺季' : (hasPeak ? '平季' : '全年'),
    peakLabel: hasPeak ? locObj.peak.label : '',
    std: locObj.lodging,
    peakStd: hasPeak ? locObj.peak.std : null,
    note: locObj.note || (isPeak ? locObj.peak?.note || '' : ''),
    sourceDoc: locObj.sourceDoc || LODGING_SOURCE_DOC,
    sourceTable: locObj.sourceTable || '',
    tablePage: locObj.tablePage ?? null,
    pdfPage: locObj.pdfPage ?? null,
    sourcePage: locObj.sourcePage || '',
    entryName: locObj.entryName || locObj.areaName || '',
  };
}

/**
 * 按实际逐晚日期列表汇总住宿标准拆算明细（支持跨淡/旺季月份及多人不同职级）
 * 返回：{ totalCents, segments: [{ month, isPeak, shortSeason, nights, unitSum, unitSumCents, subtotalCents }], formulaText, hasPeakNight, isCrossSeason, sourcePage }
 */
export function summarizeLodgingForDates(locObj, travelerLevelIdxs, stayDates) {
  if (!locObj || !locObj.lodging || !Array.isArray(stayDates) || !stayDates.length) {
    return { totalCents: 0, segments: [], formulaText: '', hasPeakNight: false, isCrossSeason: false, sourcePage: locObj?.sourcePage || '' };
  }
  const lvIdxs = (travelerLevelIdxs || [2]).map((i) => Math.max(0, Math.min(2, Number(i) || 0)));
  const buckets = new Map();
  let totalCents = 0;
  let hasPeakNight = false;
  let hasOffPeakNight = false;

  for (const iso of stayDates) {
    const validIso = iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : '';
    const month = validIso ? Number(validIso.slice(5, 7)) : 0;
    const isPeak = Boolean(locObj.peak && validIso && isPeakDate(locObj.peak, validIso));
    if (isPeak) hasPeakNight = true;
    else hasOffPeakNight = true;
    const unitSumCents = lvIdxs.reduce((s, li) => {
      const r = isPeak ? locObj.peak.std[li] : locObj.lodging[li];
      return s + Math.round(r * 100);
    }, 0);
    totalCents += unitSumCents;
    const shortSeason = isPeak ? '旺季' : (locObj.peak ? '平季' : '全年');
    const key = `${month}|${isPeak ? 1 : 0}|${unitSumCents}`;
    if (!buckets.has(key)) {
      buckets.set(key, { month, isPeak, shortSeason, nights: 0, unitSumCents, unitSum: unitSumCents / 100, subtotalCents: 0 });
    }
    const b = buckets.get(key);
    b.nights += 1;
    b.subtotalCents += unitSumCents;
  }

  const segments = [...buckets.values()];
  const fmtMoney = (c) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));
  const formulaText = segments
    .map((seg) => `${seg.month ? `${seg.month}月` : ''}${seg.shortSeason}${seg.nights}晚×${fmtMoney(seg.unitSumCents)}元`)
    .join(' + ') + (segments.length > 1 ? ` = ${fmtMoney(totalCents)}元` : ` = ${fmtMoney(totalCents)}元`);
  const citeSuffix = locObj.sourcePage ? `（依据：${locObj.sourceDoc || LODGING_SOURCE_DOC} ${locObj.sourcePage}）` : '';
  return {
    totalCents,
    segments,
    formulaText,
    citeText: `${formulaText}${citeSuffix}`,
    hasPeakNight,
    isCrossSeason: hasPeakNight && hasOffPeakNight,
    sourcePage: locObj.sourcePage || '',
    pdfPage: locObj.pdfPage ?? null,
    entryName: locObj.entryName || locObj.areaName || '',
  };
}

// 预构建全量速查索引（附件1-2 + 附件1-1，导出供 100% 全表矩阵自动化校验）
export const ALL_STD_RECORDS = [
  ...LODGING_IN_PROVINCE.map((a) => ({
    province: '贵州（省内）',
    isInProvince: true,
    ...a,
    searchText: `贵州 省内 ${a.name} ${a.entryName} ${(a.match || []).join(' ')} ${(a.districts || []).join(' ')} ${a.default ? GUIZHOU_OTHER_COUNTIES.join(' ') : ''}`,
  })),
  ...LODGING_OUT_PROVINCE.flatMap((p) =>
    p.areas.map((a) => ({
      province: p.province,
      isInProvince: false,
      ...a,
      searchText: `${p.province} ${a.name} ${a.entryName} ${(a.match || []).join(' ')} ${(a.districts || []).join(' ')}`,
    }))
  ),
];

/**
 * 模糊搜索 46 号文住宿标准（支持省/市/州/县、市辖区、机场/车站枢纽别名及全表浏览）
 */
export function searchLodgingStandards(query = '', { checkIn = '', checkOut = '', level = 'county' } = {}) {
  const q = String(query || '').replace(/\s+/g, '').trim();
  const levelIdx = policyTierIndex(level);

  let records = ALL_STD_RECORDS;
  let cleanHub = '';
  let locHit = null;
  if (q) {
    locHit = locate(q);
    cleanHub = extractCleanCity(q);
    const terms = [q];
    if (cleanHub && cleanHub !== q) terms.push(cleanHub);
    if (locHit?.entryName) terms.push(locHit.entryName);
    records = ALL_STD_RECORDS.filter((r) => {
      if (locHit?.entryName && r.entryName === locHit.entryName && (r.pdfPage === locHit.pdfPage)) return true;
      return terms.some((t) => r.searchText.includes(t) || r.entryName.includes(t) || (r.match || []).some((m) => t.includes(m) || m.includes(t)));
    });
    // 将精确 locate 命中的条排到最前面
    if (locHit?.entryName) {
      records = [...records].sort((a, b) => {
        const ae = a.entryName === locHit.entryName && a.pdfPage === locHit.pdfPage ? 0 : 1;
        const be = b.entryName === locHit.entryName && b.pdfPage === locHit.pdfPage ? 0 : 1;
        return ae - be;
      });
    }
  }

  // 生成查询区间逐晚日期列表（若仅选了 checkIn 则查单晚；均为空则返回全年参考）
  const stayDates = [];
  if (checkIn && /^\d{4}-\d{2}-\d{2}/.test(checkIn)) {
    const startIso = checkIn.slice(0, 10);
    if (checkOut && /^\d{4}-\d{2}-\d{2}/.test(checkOut) && checkOut.slice(0, 10) > startIso) {
      let d = new Date(startIso + 'T00:00:00');
      const endMs = new Date(checkOut.slice(0, 10) + 'T00:00:00').getTime();
      while (d.getTime() < endMs && stayDates.length < 60) {
        stayDates.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
        d.setDate(d.getDate() + 1);
      }
    } else {
      stayDates.push(startIso);
    }
  }

  return records.map((r) => {
    const locObj = {
      lodging: r.std,
      peak: r.peak || null,
      note: r.note || r.peak?.note || '',
      sourceDoc: r.sourceDoc,
      sourceTable: r.sourceTable,
      tablePage: r.tablePage,
      pdfPage: r.pdfPage,
      sourcePage: r.sourcePage,
      entryName: r.entryName,
      areaName: r.name,
    };
    const active = stayDates.length ? getLodgingStandardForDate(locObj, levelIdx, stayDates[0]) : getLodgingStandardForDate(locObj, levelIdx, '');
    const breakdown = stayDates.length ? summarizeLodgingForDates(locObj, [levelIdx], stayDates) : null;
    const isTopHit = Boolean(q && locHit?.entryName && r.entryName === locHit.entryName && r.pdfPage === locHit.pdfPage);
    const aliasMapped = isTopHit && cleanHub && !q.includes(cleanHub)
      ? `${q} → ${cleanHub}${r.province && !r.name.includes(cleanHub) ? `（${r.name}）` : '市'}`
      : (isTopHit && q && !r.name.includes(q) && !r.province.includes(q) ? `${q} → ${r.name}` : '');
    return { ...r, active, breakdown, stayDates, matchedAlias: aliasMapped };
  });
}

export function isWestThree(text) {
  return WEST_THREE.some((p) => (text || '').includes(p));
}

export function mealRate(loc, destination) {
  if (isWestThree(`${destination || ''}${(loc && loc.province) || ''}`)) return MEAL.westThree;
  return loc && loc.inState ? MEAL.inState : MEAL.outState;
}

export function transitRate(loc) {
  return loc && loc.inState ? TRANSIT.inState : TRANSIT.outState;
}

export function levelLabel(level) {
  const tier = resolvePolicyTier(level, 'county');
  return { provincial: '省级及相当职务', prefecture: '州级及相当职务', county: '县级及以下' }[tier] || '县级及以下';
}
