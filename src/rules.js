// ============================================================
// 规则与政策依据（固化）
// 来源目录：/Users/kaiser/Desktop/桌面杂项/差旅文件
//  A. 黔东南财行〔2024〕46号《黔东南州州级党政机关差旅费管理办法》（扫描件，经 OCR 整理）
//  B. 黔东南理工职业学院《财务报账管理规定（试行）》（收录于《财务管理实施细则（试行）》）
//  C. 《差旅费、接待费报账相关表格.docx》（公务差旅审批单 / 旅差费报销明细表）
//  D. 《差旅单据粘贴单.pdf》（原始单据粘贴单格式）
// ============================================================

export const POLICY_SRC = {
  A: '《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46号，2024-09-25印发）',
  B: '《黔东南理工职业学院财务报账管理规定（试行）》',
  C: '《差旅费、接待费报账相关表格》（黔东南州州级党政机关国内公务差旅审批单、旅差费报销明细表）',
  D: '《原始单据粘贴单》（学院通用表单）',
};

const A = POLICY_SRC.A;
const B = POLICY_SRC.B;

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
  homeVisit: `${A}第三十一条：经所在单位批准在出差期间回家省亲办事的，城市间交通费按不高于往返单位与出差目的地的票价报销，超出部分由个人自理；伙食补助费和市内交通费按扣除回家省亲办事的天数和规定标准予以报销。`,
  overSpend: `${A}第二十四条：未按规定范围和标准开支差旅费的，超支部分由个人自理。`,
  economy: `${A}第八条：有多种交通工具可选择时，应在不影响公务、确保安全的前提下选乘相对经济便捷的交通工具。`,
  invoiceTwoYears: `${B}第四条9：年限在两年之内（含两年）的发票按程序办理报销手续，超过两年的发票原则上不予报销。`,
  invoiceForm: `${B}第四条1-3：发票须为发票联或报销联；抬头、日期、品名、单价、数量、金额填写齐全，大小写一致；须有收款单位公章（或收款专用章）及收款人签字（章）。`,
  signatures: `${B}第四条4：所有报账的原始票据，必须有经办人、证明人或验收人、部门领导签字。`,
  noTransfer: `${A}第二十条：差旅费由所在单位承担，不得向下级单位、企业或其他单位转嫁。`,
};

// ---------- 交通工具等级（第七条） ----------
export const TRANSPORT_LEVEL = {
  cite: `${A}第七条：出差人员应当按规定等级乘坐交通工具；未按规定等级乘坐交通工具的，超支部分由个人自理。`,
  table: {
    provincial: { label: '省级及相当职务人员', train: '软席（软座、软卧），高铁/动车商务座，全列软席列车一等软座', ship: '头等舱/一等舱', plane: '公务舱/商务舱', other: '凭据报销' },
    prefecture: { label: '州级及相当职务人员', train: '软席（软座、软卧），高铁/动车一等座，全列软席列车一等软座', ship: '二等舱', plane: '经济舱', other: '凭据报销' },
    county: { label: '县级及以下人员', train: '硬席（硬座、硬卧），高铁/动车二等座，全列软席列车二等软座', ship: '三等舱', plane: '经济舱', other: '凭据报销' },
  },
  // 席别 → 等级序号（1 省级 2 州级 3 县级）
  trainClassRank: { '商务座': 1, '特等座': 1, '一等座': 2, '一等软座': 2, '软座': 2, '软卧': 2, '动卧': 1, '二等座': 3, '二等软座': 3, '硬座': 3, '硬卧': 3, '无座': 3 },
  planeClassRank: { '公务舱': 1, '商务舱': 1, '头等舱': 1, '一等舱': 1, '经济舱': 3, '经济舱折扣': 3, '超级经济舱': 2 },
  levelRank: { provincial: 1, prefecture: 2, county: 3 },
  sleeperRule: `${A}第三十四条：乘坐全列软席列车或动车出行，原则上乘坐软座或规定等级席别，但在晚8时至次日晨7时期间乘车时间6小时以上的，或连续乘车超过12小时的，经单位领导批准，可以乘坐软卧或动卧，按照软卧或动卧车票报销。`,
};

// ---------- 住宿费标准限额（元/人/天）[省级, 州级, 县级及以下] ----------
// 省内（附件1-2）
export const LODGING_IN_PROVINCE = [
  { name: '贵阳市城区（南明区、云岩区、花溪区、乌当区、观山湖区、白云区）', std: [800, 470, 370], match: ['贵阳', '南明', '云岩', '花溪', '乌当', '观山湖', '白云'] },
  { name: '市（州）党委、政府所在地城区', std: [800, 450, 300], match: ['都匀', '兴义', '遵义', '安顺', '六盘水', '毕节', '铜仁', '凯里'] },
  { name: '省内其他县市', std: [750, 430, 280], match: [], default: true },
];
// 省外（附件1-1），按 地区 → 子区域 列表；std [省级, 州级, 县级及以下]
export const LODGING_OUT_PROVINCE = [
  { province: '北京', areas: [{ name: '全市', std: [1100, 650, 500] }] },
  { province: '天津', areas: [
    { name: '6个中心城区、滨海新区、东丽区、西青区、津南区、北辰区、武清区、宝坻区、静海区、蓟县', std: [800, 480, 380] },
    { name: '宁河区', std: [600, 350, 320], match: ['宁河'] },
  ] },
  { province: '河北', areas: [
    { name: '石家庄市、张家口市、秦皇岛市、廊坊市、承德市、保定市', std: [800, 450, 350], match: ['石家庄', '张家口', '秦皇岛', '廊坊', '承德', '保定'] },
    { name: '其他地区', std: [800, 450, 310], default: true },
  ] },
  { province: '山西', areas: [
    { name: '太原市、大同市、晋城市', std: [800, 480, 350], match: ['太原', '大同', '晋城'] },
    { name: '临汾市', std: [800, 480, 330], match: ['临汾'] },
    { name: '阳泉市、长治市、晋中市', std: [800, 480, 310], match: ['阳泉', '长治', '晋中'] },
    { name: '其他地区', std: [800, 400, 240], default: true },
  ] },
  { province: '内蒙古', areas: [
    { name: '呼和浩特市', std: [800, 460, 350], match: ['呼和浩特'] },
    { name: '其他地区', std: [800, 460, 320], default: true },
  ] },
  { province: '辽宁', areas: [
    { name: '沈阳市', std: [800, 480, 350], match: ['沈阳'] },
    { name: '其他地区', std: [800, 480, 330], default: true },
  ] },
  { province: '大连', areas: [{ name: '全市', std: [800, 490, 350] }] },
  { province: '吉林', areas: [
    { name: '长春市、吉林市、延边州、长白山管理区', std: [800, 450, 350], match: ['长春', '吉林', '延边', '长白山'] },
    { name: '其他地区', std: [750, 400, 300], default: true },
  ] },
  { province: '黑龙江', areas: [
    { name: '哈尔滨市', std: [800, 450, 350], match: ['哈尔滨'] },
    { name: '其他地区', std: [750, 450, 300], default: true },
  ] },
  { province: '上海', areas: [{ name: '全市', std: [1100, 600, 500] }] },
  { province: '江苏', areas: [
    { name: '南京市、苏州市、无锡市、常州市、镇江市', std: [900, 490, 380], match: ['南京', '苏州', '无锡', '常州', '镇江'] },
    { name: '其他地区', std: [900, 490, 360], default: true },
  ] },
  { province: '浙江', areas: [
    { name: '杭州市', std: [900, 500, 400], match: ['杭州'] },
    { name: '其他地区', std: [800, 490, 340], default: true },
  ] },
  { province: '宁波', areas: [{ name: '全市', std: [800, 450, 350] }] },
  { province: '安徽', areas: [{ name: '全省', std: [800, 460, 350] }] },
  { province: '福建', areas: [
    { name: '福州市、泉州市、平潭综合实验区', std: [900, 480, 380], match: ['福州', '泉州', '平潭'] },
    { name: '其他地区', std: [900, 480, 350], default: true },
  ] },
  { province: '厦门', areas: [{ name: '全市', std: [900, 500, 400] }] },
  { province: '江西', areas: [{ name: '全省', std: [800, 470, 350] }] },
  { province: '山东', areas: [
    { name: '济南市、淄博市、枣庄市、东营市、烟台市、潍坊市、济宁市、泰安市、威海市、日照市', std: [800, 480, 380], match: ['济南', '淄博', '枣庄', '东营', '烟台', '潍坊', '济宁', '泰安', '威海', '日照'] },
    { name: '其他地区', std: [800, 460, 360], default: true },
  ] },
  { province: '青岛', areas: [{ name: '全市', std: [800, 490, 380] }] },
  { province: '河南', areas: [
    { name: '郑州市', std: [900, 480, 380], match: ['郑州'] },
    { name: '其他地区', std: [800, 480, 330], default: true },
  ] },
  { province: '湖北', areas: [
    { name: '武汉市', std: [800, 480, 350], match: ['武汉'] },
    { name: '其他地区', std: [800, 480, 320], default: true },
  ] },
  { province: '湖南', areas: [
    { name: '长沙市', std: [800, 450, 350], match: ['长沙'] },
    { name: '其他地区', std: [800, 450, 330], default: true },
  ] },
  { province: '广东', areas: [
    { name: '广州市、珠海市、佛山市、东莞市、中山市、江门市', std: [900, 550, 450], match: ['广州', '珠海', '佛山', '东莞', '中山', '江门'] },
    { name: '其他地区', std: [850, 530, 420], default: true },
  ] },
  { province: '深圳', areas: [{ name: '全市', std: [900, 550, 450] }] },
  { province: '广西', areas: [
    { name: '南宁市', std: [800, 470, 350], match: ['南宁'] },
    { name: '其他地区', std: [800, 470, 330], default: true },
  ] },
  { province: '海南', areas: [
    { name: '海口市、三沙市、儋州市、澄迈县、五指山市、文昌市、琼海市、万宁市、东方市、定安县、屯昌县、临高县、白沙县、昌江县、乐东县、陵水县、保亭县、琼中县、洋浦开发区', std: [800, 500, 350], default: true },
    { name: '三亚市', std: [1000, 600, 400], match: ['三亚'] },
  ] },
  { province: '重庆', areas: [
    { name: '9个中心城区、北部新区', std: [800, 480, 370], default: true },
    { name: '其他地区', std: [770, 450, 300] },
  ] },
  { province: '四川', areas: [
    { name: '成都市', std: [900, 470, 370], match: ['成都'] },
    { name: '阿坝州、甘孜州', std: [800, 430, 330], match: ['阿坝', '甘孜'] },
    { name: '绵阳市、乐山市、雅安市', std: [800, 430, 320], match: ['绵阳', '乐山', '雅安'] },
    { name: '宜宾市', std: [800, 430, 300], match: ['宜宾'] },
    { name: '凉山州', std: [750, 430, 330], match: ['凉山'] },
    { name: '德阳市、遂宁市、巴中市', std: [750, 430, 310], match: ['德阳', '遂宁', '巴中'] },
    { name: '其他地区', std: [750, 430, 300], default: true },
  ] },
  { province: '云南', areas: [
    { name: '昆明市、大理州、丽江市、迪庆州、西双版纳州', std: [900, 480, 380], match: ['昆明', '大理', '丽江', '迪庆', '西双版纳'] },
    { name: '其他地区', std: [900, 480, 330], default: true },
  ] },
  { province: '西藏', areas: [
    { name: '拉萨市', std: [800, 500, 350], match: ['拉萨'] },
    { name: '其他地区', std: [500, 400, 300], default: true },
  ] },
  { province: '陕西', areas: [
    { name: '西安市', std: [800, 460, 350], match: ['西安'] },
    { name: '榆林市、延安市', std: [680, 350, 300], match: ['榆林', '延安'] },
    { name: '杨凌区', std: [680, 320, 260], match: ['杨凌'] },
    { name: '咸阳市、宝鸡市', std: [600, 320, 260], match: ['咸阳', '宝鸡'] },
    { name: '渭南市、韩城市', std: [600, 300, 260], match: ['渭南', '韩城'] },
    { name: '其他地区', std: [600, 300, 230], default: true },
  ] },
  { province: '甘肃', areas: [
    { name: '兰州市', std: [800, 470, 350], match: ['兰州'] },
    { name: '其他地区', std: [700, 450, 310], default: true },
  ] },
  { province: '青海', areas: [
    { name: '西宁市', std: [800, 500, 350], match: ['西宁'] },
    { name: '玉树州、果洛州', std: [600, 350, 300], match: ['玉树', '果洛'] },
    { name: '海北州、黄南州', std: [600, 350, 250], match: ['海北', '黄南'] },
    { name: '海东市、海南州', std: [600, 300, 250], match: ['海东', '海南'] },
    { name: '海西州', std: [600, 300, 200], match: ['海西'] },
  ] },
  { province: '宁夏', areas: [
    { name: '银川市', std: [800, 470, 350], match: ['银川'] },
    { name: '其他地区', std: [800, 430, 330], default: true },
  ] },
  { province: '新疆', areas: [
    { name: '乌鲁木齐市', std: [800, 480, 350], match: ['乌鲁木齐'] },
    { name: '石河子市、克拉玛依市、昌吉州、伊犁州、阿勒泰地区、博州、吐鲁番市、哈密地区、巴州、和田地区、克州', std: [800, 480, 340], match: ['石河子', '克拉玛依', '昌吉', '伊犁', '阿勒泰', '博州', '吐鲁番', '哈密', '巴州', '和田', '克州'] },
    { name: '喀什地区', std: [780, 480, 300], match: ['喀什'] },
    { name: '阿克苏地区', std: [700, 450, 300], match: ['阿克苏'] },
    { name: '塔城地区', std: [700, 400, 300], match: ['塔城'] },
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

// 凯里市区街道（在此执行公务不报销差旅费）及特殊乡镇
export const KAILI_CITY = ['大十字', '洗马河', '城西', '西门', '湾溪', '白果井', '开怀', '鸭塘', '白午'];
export const KAILI_TOWN_NEAR = ['三棵树', '高新技术产业开发区', '高新区', '下司'];
export const KAILI_TOWNS = ['炉山', '湾水', '龙场', '旁海', '万潮', '舟溪', '凯棠', '大风洞', '碧波'];

export const WEST_THREE = ['西藏', '青海', '新疆'];

/**
 * 根据目的地文本判定区域：{ scope: 'kailiCity'|'inState'|'inProvince'|'outProvince', province, areaName, lodging:[s,p,c] }
 */
export function locate(destination, officialCar = false) {
  const d = (destination || '').replace(/\s+/g, '');
  if (!d) return { scope: 'unknown', province: '', areaName: '', lodging: null, inState: null };

  // 凯里市区
  if (d.includes('凯里')) {
    const hit = KAILI_CITY.find((s) => d.includes(s));
    const town = KAILI_TOWNS.find((s) => d.includes(s));
    if (hit) return { scope: 'kailiCity', province: '贵州', areaName: '凯里市区', lodging: [800, 450, 300], inState: true };
    if (town) return { scope: 'inState', province: '贵州', areaName: `凯里市${town}镇`, lodging: [800, 450, 300], inState: true };
    if (/凯里(市)?$/.test(d) || d.includes('黔东南') || d.includes('州内')) {
      return { scope: 'inState', province: '贵州', areaName: '黔东南州（凯里市）', lodging: [800, 450, 300], inState: true };
    }
  }
  if (QDN_ALIAS.some((a) => d.includes(a))) return { scope: 'inState', province: '贵州', areaName: '黔东南州', lodging: [800, 450, 300], inState: true };

  // 州内县（黔东南州所辖，凯里以外）
  const county = QDN_COUNTIES.find((c) => d.includes(c));
  if (county && !GUIZHOU_CITIES.some((c) => d.includes(c))) {
    return { scope: 'inState', province: '贵州', areaName: `${county}（黔东南州）`, lodging: [750, 430, 280], inState: true };
  }

  // 省外
  const prov = PROVINCES.find((p) => d.includes(p));
  if (prov && prov !== '贵州') {
    const entry = LODGING_OUT_PROVINCE.find((p) => p.province === prov);
    let area = entry && entry.areas.find((a) => (a.match || []).some((m) => d.includes(m)));
    if (!area) area = entry && entry.areas.find((a) => a.default);
    if (!area && entry) area = entry.areas[0];
    return { scope: 'outProvince', province: pname, areaName: area ? area.name : '', lodging: area ? area.std : null, inState: false };
  }
  // 省内市州城市名直接出现（如"都匀""遵义"）
  const gzCity = GUIZHOU_CITIES.find((c) => d.includes(c));
  if (gzCity) {
    if (gzCity === '贵阳') return { scope: 'inProvince', province: '贵州', areaName: '贵阳市城区', lodging: [800, 470, 370], inState: false };
    return { scope: 'inProvince', province: '贵州', areaName: `${gzCity}（市州所在地城区）`, lodging: [800, 450, 300], inState: false };
  }
  if (d.includes('贵州') || d.includes('省内')) {
    return { scope: 'inProvince', province: '贵州', areaName: '贵州省内其他县市', lodging: [750, 430, 280], inState: false };
  }
  return { scope: 'unknown', province: '', areaName: d, lodging: null, inState: null };
}

export function isWestThree(text) {
  return WEST_THREE.some((p) => (text || '').includes(p));
}

export function mealRate(loc, destination) {
  if (isWestThree(destination || (loc && loc.province))) return MEAL.westThree;
  return loc && loc.inState ? MEAL.inState : MEAL.outState;
}

export function transitRate(loc) {
  return loc && loc.inState ? TRANSIT.inState : TRANSIT.outState;
}

export function levelLabel(level) {
  return { provincial: '省级及相当职务', prefecture: '州级及相当职务', county: '县级及以下' }[level] || '县级及以下';
}
