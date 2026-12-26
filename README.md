<div align="center">

<img src="src/assets/logo.svg" width="76" height="76" alt="TripExpense Assistant Logo" />

# TripExpense Assistant

### 出差报销助手 · `QDNPC-TripExpense`

**把手机和电脑里的杂乱发票、12306 压缩包、通知文档一把拖进来，3 分钟核对完毕，一键生成可直接打印交财务的全套标准报销单据。**

<sub>技术开发：教育技术与信息中心 · 纯本机离线运行 · 数据不出本机</sub>

<p>
  <a href="https://github.com/platxuanpu/TripExpense-Assistant/releases/latest">
    <img src="https://img.shields.io/github/v/release/platxuanpu/TripExpense-Assistant?style=flat-square&color=1b568e&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC" alt="Latest Release" />
  </a>
  <a href="https://github.com/platxuanpu/TripExpense-Assistant/releases/latest">
    <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-2f855a?style=flat-square" alt="Platform" />
  </a>
  <img src="https://img.shields.io/badge/%E8%BF%90%E8%A1%8C%E6%A8%A1%E5%BC%8F-%E7%BA%AF%E6%9C%AC%E6%9C%BA%E7%A6%BB%E7%BA%BF-0f766e?style=flat-square" alt="Offline" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-d97706?style=flat-square" alt="License: MIT" />
  </a>
</p>

<p>
  <a href="#一页看懂--三步上手">快速上手</a> ·
  <a href="#核心功能">核心功能</a> ·
  <a href="#五套标准报销单据">五套单据</a> ·
  <a href="#下载与安装">下载安装</a> ·
  <a href="#政策标准与合规规则">政策标准</a> ·
  <a href="#源码构建与开发">源码构建</a> ·
  <a href="CHANGELOG.md">更新日志</a>
</p>

</div>

---

<div align="center">
  <img src="docs/screenshot.png" alt="TripExpense Assistant（出差报销助手）v2.4.2 工作台界面" width="100%" />
  <br />
  <sub>▲ <b>v2.4.2 实机工作台界面</b>：左侧核心信息渐进披露 · 中间整夹拖入与快速核对 · 右侧 5 套单据实时预览、缩放与版式配置</sub>
</div>

---

## 一页看懂 · 三步上手

<table>
  <tr>
    <td width="52%" valign="top" align="center">
      <a href="docs/image.png">
        <img src="docs/image.png" alt="TripExpense Assistant（出差报销助手）一页看懂使用指南海报" width="100%" />
      </a>
      <br />
      <sub>📌 点击查看高清一图速览海报（<code>docs/image.png</code>）</sub>
    </td>
    <td width="48%" valign="top">
      <h3>🎬 23 秒快速上手演示视频</h3>
      <a href="docs/3set.MOV">
        <img src="docs/guide-video-cover.jpg" alt="三步上手演示视频预览封面" width="100%" />
      </a>
      <p align="center">
        <a href="https://github.com/platxuanpu/TripExpense-Assistant/raw/main/docs/3set.MOV">
          <img src="https://img.shields.io/badge/%E2%96%B6%20%E4%B8%8B%E8%BD%BD%20%2F%20%E6%92%AD%E6%94%BE%E6%BC%94%E7%A4%BA%E8%A7%86%E9%A2%91-3set.MOV%20(1080P%20%C2%B7%2019MB)-c0392b?style=for-the-badge" alt="下载或播放 3set.MOV" />
        </a>
        <br />
        <sub>仓库文件路径：<a href="docs/3set.MOV"><code>docs/3set.MOV</code></a>（1920×1080 · 23 秒 · HEVC/AAC）</sub>
      </p>
      <hr />
      <h3>三步完成报销</h3>
      <ol>
        <li><b>填基本信息</b>：在左侧填写出差人、部门、职级（点「记住常用信息」下次自动带出），其余日期、目的地、事由可留空由票据自动推断。</li>
        <li><b>一把拖入票据</b>：将整个票据文件夹或车票、机票、住宿票、12306 压缩包、出差通知全部拖入中间区域；黄色「请核对」项点「原票」即可右侧并排对照原图。</li>
        <li><b>一键导出打印</b>：确认顶部绿色「校验通过 · 可直接打印」后，按提示完成 5 秒自检清单，即可批量导出 PDF + 原票归档包，或合并送印交财务。</li>
      </ol>
      <hr />
      <h3>常见场景秒办</h3>
      <ul>
        <li><b>事前审批</b>：仅拖入出差通知，即可先导出/打印《出差审批单》并存为待补票草稿；归来拖入票据继续办完报销。</li>
        <li><b>财务退单</b>：导出/打印自动保存到「历史记录」，退单后一键重开修改重出。</li>
        <li><b>公用电脑</b>：导出确认框勾选「公用电脑无痕模式」，完成后自动清空本机草稿。</li>
      </ul>
    </td>
  </tr>
</table>

---

## 核心功能

<table>
  <tr>
    <td width="50%" valign="top">
      <h4>📥 整夹拖入与全格式离线识别</h4>
      <ul>
        <li>支持直接拖入<b>整个多级文件夹</b>或点击「选文件夹」批量递归导入</li>
        <li>兼容 <code>PDF</code> / <code>OFD</code> / <code>ZIP</code>（12306 压缩包自动解压）/ 图片截图 / <code>DOCX</code> / <code>DOC</code> / <code>XLSX</code> / <code>TXT</code></li>
        <li>macOS 与 Windows 双端纯 JS 离线读取老版 Word <code>.doc</code> 通知，零原生编译依赖</li>
        <li>内置 <code>pdf.js</code> 完整 CMap 字体、坐标行重组与 <code>Tesseract.js</code> 中文 OCR（含 EXIF 旋正与 Chrome 打印康熙部首归一化）</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>📏 46 号文权威住宿标准与速查溯源</h4>
      <ul>
        <li>逐页核对黔东南财行〔2024〕46 号附件 1-1 / 1-2 全国 <b>96 个地区 × 7 档职级/职称</b></li>
        <li>强制按<b>实际入住日期逐晚分月</b>拆算平季、旺季与跨季边界，绝不用开票日冒充</li>
        <li>仅含省名住宿票智能继承同省明确目的地；重点城市市辖区与跨省重名精确消歧</li>
        <li>内置「46号文标准速查」弹窗：支持机场/车站别名检索、跨月试算与<b>原件页码溯源</b></li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🛡️ 真实业务防呆与零错算核验</h4>
      <ul>
        <li><b>分级去重 + 跨单防重报</b>：文件哈希与发票号拦截本单及跨历史已报销重复票（严格排除通知、酒店水单与已忽略废票防误杀）</li>
        <li><b>酒店水单智能互补</b>：<code>lodging-folio</code> 默认不重复计费，通过订单号 / 金额 / 酒店名严格 1 对 1 回填缺失入离店日期</li>
        <li><b>师生同行 &amp; 食宿三态</b>：铁路学生优惠票自动分流至随行学生（交通与住宿按县级及以下，默认不发包干补助）；支持「食宿自理 / 仅包伙食 / 免费包食宿」三态</li>
        <li><b>超席别核定 &amp; 不予报销拦截</b>：商务座/一等座阻断并引导填核定额；市内打车、餐饮、退改签、保险、红冲负数票自动拦截；非本学院购买方抬头即时预警</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>🗂️ 原票无损归档与高质量打印</h4>
      <ul>
        <li><b>原票规范归档包</b>：批量导出 PDF 时可同步输出 <code>原票归档/</code> 子目录，直接按原始字节无损拷贝（完整保留电子签章与扩展名），按明细顺序规范重命名并附《归档清单说明.txt》</li>
        <li><b>合并打印 &amp; 高清拼版</b>：纵向单据严格 CSS 作用域隔离合并为 1 次打印作业（整套最多 2 次打印框）；2200px 高清可扫码 2 合 1 发票拼版</li>
        <li><b>黑白激光友好</b>：粘贴单默认开启高对比打印模式（屏幕保留财务绿，打印自动强化为锐利黑线）</li>
        <li><b>5 秒交单自检门禁</b>：打印/导出前动态提示 ≥ 0.5 万元须分管院领导签字、OFD 原件需单独打印等注意事项</li>
      </ul>
    </td>
  </tr>
</table>

> **隐私与安全**：应用不发起任何网络请求（CSP 严格锁定本地来源），所有票据解析、OCR 与核算均在本机完成。草稿与历史记录仅保存于本机应用数据目录，支持在「历史记录」或「文件」菜单一键彻底清除。

---

## 五套标准报销单据

| # | 单据名称 | 纸张方向 | 核心特性 |
| :-: | :--- | :-: | :--- |
| 1 | **出差审批单** | A4 纵向 | 1:1 复刻《黔东南州州级党政机关国内公务差旅审批单》，标题黑体加粗无框线；支持「首尾直达 / 中转链分段」与「标准城市 / 票面站点」切换，支持无票事前速打 |
| 2 | **旅差费报销明细表** | A4 纵向 | 1:1 复刻 18 列原表，整数分精度核算与逐日平账，长行程自动续表分页；`经领人盖章` 双行留空，`宿费` 双行表头，出差人仅输出纯姓名、单据张数无多余括号 |
| 3 | **原始单据粘贴单** | A4 横向 | 1:1 复刻绿色横版粘贴单，全票种合一归档（超容量自动顺延分页），支持切换「原票票面额 / 实报凭证额」，默认黑白激光高对比打印 |
| 4 | **差旅费报销清单（核算说明·选交）** | A4 纵向 | 逐项列明报销金额、政策依据条款与票据来源，分项加总与总额严格闭合，跨页表头重复并防签字栏孤行 |
| 5 | **电子发票拼版附件（可选）** | A4 纵向 | 2200px 高清可扫码 2 合 1 排版（OFD 电子原件生成醒目占位框防漏印），沿虚线裁切即可粘贴 |

---

## 下载与安装

前往 [**Releases 最新版本页面**](https://github.com/platxuanpu/TripExpense-Assistant/releases/latest) 下载对应平台安装包（均附 `SHA256SUMS.txt` 校验文件）：

| 平台 | 安装包命名格式 | 适用说明 |
| :--- | :--- | :--- |
| **macOS (Apple Silicon)** | `QDNPC-TripExpense-x.y.z-mac-arm64.dmg` | M1 / M2 / M3 / M4 / M5 及后续芯片，拖入「应用程序」即可 |
| **macOS (Intel)** | `QDNPC-TripExpense-x.y.z-mac-x64.dmg` | Intel 芯片 Mac，拖入「应用程序」即可 |
| **Windows (安装版)** | `QDNPC-TripExpense-x.y.z-win-setup.exe` | x64 安装向导，快捷方式名 `出差报销助手 (QDNPC)` |
| **Windows (绿色版)** | `QDNPC-TripExpense-x.y.z-win-portable.exe` | x64 免安装单文件，双击即用 |

> **老用户升级提示（从 `v2.4.0` 及更早版本迁移）**：自 `v2.4.2` 起启动时会自动将旧版历史报销记录、原票附件与跨单查重指纹**增量合并迁移**至新目录（绝不删除旧数据）。确认无误后，可手动卸载/移除旧的 `黔东南理工差旅报销助手` 图标，并重新点击一次「记住常用信息」保存个人默认填单资料。

<details>
<summary><b>⚠️ 首次打开出现安全提示怎么办？（macOS / Windows 放行说明）</b></summary>

<br />

开源单机安装包未使用付费商业代码签名证书。每个 Release 均附带 `SHA256SUMS.txt`，下载后可先核对文件哈希完整性。

- **macOS（尤其 M1～M5 与 macOS Sequoia 15+）**：因未购买 Apple 付费公证，首次打开可能提示 **“无法验证开发者”** 或 **“已损坏，无法打开”**（并非文件损坏）。将应用拖入「应用程序」后，任选一种方式放行：
  1. **图形界面放行（推荐）**：点击弹窗中的 **“完成”**（切勿点“移到废纸篓”）→ 打开 **「系统设置 → 隐私与安全性」** → 滚至底部点击 **「仍要打开」** 并确认。
  2. **终端一键放行**：执行以下命令后重新打开应用：
     ```bash
     xattr -cr /Applications/QDNPC-TripExpense.app
     ```
- **Windows**：若出现 SmartScreen 蓝色提示框，点击 **「更多信息 → 仍要运行」** 即可。

</details>

---

## 政策标准与合规规则

所有政策参数集中维护于 [`src/rules.js`](src/rules.js)，方便后续随制度调整更新：

| 项目 | 现行标准（黔东南财行〔2024〕46 号） |
| :--- | :--- |
| **伙食补助费** | 州内 **80** 元/人/天 · 州外 **100** 元/人/天 · 西藏 / 青海 / 新疆 **120** 元/人/天 |
| **市内交通费** | 州内 **30** 元/人/天 · 州外 **80** 元/人/天 |
| **住宿费限额** | 内置附件 1-1 / 1-2 全国 96 个地区淡旺季限额，按「实际职级 × 实际入住逐晚日期 × 地区标准」核算，限额内据实报销 |
| **职级 / 职称映射** | 行政管理职级（省级 / 州级 / 县级 / 科级及以下）与高校专业技术职称（教授 / 副教授 / 讲师及以下）均严格按 46 号文及学院财务处口径执行 |
| **特殊规则** | 公务派车剔除交通与市内交通补助；凯里市区不报销差旅费（近郊仅报凭据交通费）；会议包食宿按往返 2 天补助；顺路省亲按第 31 条（第 9 页）扣除天数；单笔 ≥ 0.5 万元提示分管院领导签字 |

---

## 源码构建与开发

环境要求：**Node.js 18+**（推荐 Node.js 20 LTS）。

```bash
# 1. 安装依赖（自动同步离线 OCR / PDF CMap 资产到 src/vendor）
npm install

# 2. 运行全量自动化测试（当前 60/60 全部通过）
npm test

# 3. 启动桌面应用
npm start

# 4. 打包双端安装包（输出至 release/）
npm run dist:mac   # macOS arm64 + x64 DMG
npm run dist:win   # Windows x64 Setup + Portable
```

<details>
<summary><b>📁 查看项目目录结构</b></summary>

```text
TripExpense-Assistant/
├── electron/                    主进程、安全协议、原生菜单、PDF打印/合并导出、原票磁盘托管与持久化
├── src/
│   ├── index.html               三栏工作台、渐进披露高级抽屉与自检弹窗
│   ├── styles.css               商业级视觉体系与窄屏/高 DPI 响应式适配
│   ├── app.js                   交互控制、智能行程聚类、手填保护、去重、撤销与历史管理
│   ├── rules.js                 46 号文权威住宿标准库（含页码溯源）、唯一职级源与地名消歧引擎
│   ├── parse.js                 PDF 坐标行重组 / OFD / ZIP / DOCX / XLSX / 离线 OCR 引擎
│   ├── docBinary.js             零原生依赖纯 JS OLE2/CFB 老版 Word (.doc) 文本提取器
│   ├── folderDrop.js            多级目录文件夹递归拖入收集器
│   ├── organizer.js             差旅原票按明细同序规范重命名归档与清单生成模块
│   ├── compute.js               费用核算、随行学生/食宿三态、跨单防重与强阻断校验
│   ├── forms.js                 五套标准单据 HTML 模板（CSS 隔离合并打印与 2200px 2-up 拼版）
│   └── assets/logo.svg          应用矢量图标
├── docs/
│   ├── screenshot.png           v2.4.2 最新实机界面截图
│   ├── image.png                一页看懂 · 三步上手高清指南海报
│   ├── guide-video-cover.jpg    上手演示视频封面图
│   └── 3set.MOV                 23 秒三步上手演示视频（1080P）
├── scripts/vendor.js            离线运行时资产（Tesseract / pdf.js / CMap / fflate）同步与校验
├── test/                        12 组 60 项全链路自动化回归测试（含 1,008 次 46 号文全表矩阵校验）
├── build/                       macOS (.icns) 与 Windows (.ico) 应用图标
└── .github/workflows/release.yml GitHub Actions 双端自动测试与 Tag 发布工作流
```

</details>

---

<div align="center">

<sub>基于 <a href="LICENSE">MIT License</a> 开源 · 第三方组件包括 Electron、pdf.js、Tesseract.js、fflate 及 tessdata 中文模型</sub>
<br />
<sub><b>TripExpense Assistant（出差报销助手）</b> · 软件名称：<code>QDNPC-TripExpense</code> · 黔东南理工职业学院 · 教育技术与信息中心</sub>

</div>
