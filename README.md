# 黔东南理工差旅报销助手

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/platxuanpu/travel-expense-assistant)](https://github.com/platxuanpu/travel-expense-assistant/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-blue)](https://github.com/platxuanpu/travel-expense-assistant/releases)

> **技术开发：教育技术与信息中心**
>
> 出差归来，把手机和电脑里乱七八糟的电子发票、12306 压缩包、OFD、通知截图直接一把拖进窗口，3 分钟核对完毕，一键导出可直接打印交财务的全套标准报销单据。

![软件界面](docs/screenshot.png)

---

## 核心亮点

- **零门槛多格式拖拽导入**：直接拖入 `PDF`、`OFD`（铁路/数电官方格式）、`ZIP`（12306 批量下载压缩包自动解压）、`JPG/PNG` 图片截图、`DOCX/DOC/XLSX/TXT` 通知文件，或直接 `Ctrl/Cmd+V` 粘贴截图，无需提前重命名整理。
- **高精度本地离线解析（100% 隐私安全）**：内置完整 `pdf.js` CMap 字体映射（彻底解决铁路电子客票中文字形空白）、坐标行重组算法与 `Tesseract.js` 中文离线 OCR，**不联网、不上传任何个人票据与隐私信息**。
- **真实业务防呆，财务一次过审**：
  - **自动去重**：基于文件哈希 + 发票号码/车次业务键，自动拦截同张票的原件/水印/微信截图重复报销。
  - **智能归类与拦截**：携程/同程代订住宿自动归入住宿费；会议通知里的“注册费 800 元”绝不误入发票；餐饮发票自动提示拦截；旧报销表自动排除；“会务统一安排、费用自理”绝不误判为免费包食宿。
  - **强阻断防废单**：缺目的地、起止倒挂、凯里市区、零有效票据时明确提醒并拦截出单；自动提示跨行程混票、超等级席别、超两年过期发票与多人合单票数核对。
- **所见即所得的原票并排对照**：点击任意票据或明细卡片，右侧即时高清展示原始发票画面（支持缩放、旋转、查看识别文本），低置信度或缺失晚数字段自动高亮，支持一键切换票据类别。
- **财务退单秒改重出**：草稿自动保存，支持将报销单及原始票据归档至本地历史记录；遇到财务退单需要增删票据或调整事由时，一键打开原记录 10 秒改完重出，支持撤销操作。
- **直接打印交财务的五套单据**：

| 单据 | 说明 |
|---|---|
| 出差审批单 | 1:1 复刻学院《黔东南州州级党政机关国内公务差旅审批单》，自动按时间排好往返行程并打“√” |
| 差旅费报销明细表 | 1:1 复刻 18 列明细表，自动按天填列交通/伙食/住宿/市内交通，长行程自动续表分页零截断 |
| 原始单据粘贴单 | 1:1 复刻绿色横版粘贴单，按交通/住宿/其他费用自动分页并汇总张数、金额与用途说明 |
| 差旅费报销清单 | 逐项列明报销金额、政策依据条款与票据来源，分项加总与总额严格平账 |
| 电子发票拼版附件（可选） | 自动将电子发票 PDF/图片按报销明细顺序 2 合 1 排版至 A4 纸，打印沿虚线裁切即可粘贴 |

---

## 下载与安装

前往 [Releases](https://github.com/platxuanpu/travel-expense-assistant/releases/latest) 下载对应平台安装包：

| 平台 | 安装包命名格式 | 说明 |
|---|---|---|
| macOS（Apple 芯片 M1/M2/M3/M4） | `QDNST-TravelExpense-x.y.z-mac-arm64.dmg` | 拖入“应用程序”即可 |
| macOS（Intel 芯片） | `QDNST-TravelExpense-x.y.z-mac-x64.dmg` | 拖入“应用程序”即可 |
| Windows（安装版） | `QDNST-TravelExpense-x.y.z-win-setup.exe` | 向导安装，支持自定义目录与桌面快捷方式 |
| Windows（绿色免安装版） | `QDNST-TravelExpense-x.y.z-win-portable.exe` | 双击即用 |

> **首次打开提示说明**：开源单机安装包未使用商业代码签名证书。
> - **macOS**：首次打开如提示“无法验证开发者”，请在应用图标上右键 → 打开，或在「系统设置 → 隐私与安全性」中点击“仍要打开”。
> - **Windows**：如遇 SmartScreen 蓝色提示，请点击「更多信息 → 仍要运行」。

---

## 三步快速上手

1. **填基本信息**：在左侧填写出差人、部门、职级（点击「记住常用信息」后下次自动带出），其余起止日期、目的地、事由可留空由票据自动推断。
2. **一把拖入票据**：将车票、机票、住宿发票、12306 压缩包、出差通知全部拖入中间区域；在卡片区快速扫一眼黄色「请核对」高亮项，点「原票」即可在右侧并排核对原图。
3. **一键导出打印**：确认顶部显示绿色「校验通过 · 可直接打印」后，点击「批量导出 PDF」一次性输出全套单据到选定文件夹，或点击「打印全部」直接送印。

---

## 固化的政策标准（可在 `src/rules.js` 维护）

- **政策依据**：《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46 号）及《黔东南理工职业学院财务报账管理规定（试行）》。
- **伙食补助费**：州内 80 元/人/天；州外 100 元/人/天；西藏/青海/新疆 120 元/人/天。
- **市内交通费**：州内 30 元/人/天；州外 80 元/人/天。
- **住宿费限额**：内置全国各省市、计划单列市、贵州各市州县限额表（支持不写省名的纯城市名精准匹配），按职级与晚数核定限额，限额内据实报销；当天往返午休房按限额一半封顶。
- **特殊规则**：公务派车自动剔除交通与市内交通费；凯里市区不报销差旅费；三棵树/高新区/下司镇仅报凭据交通费；会议培训免费包食宿按往返 2 天补助；回家省亲自动扣除天数；单笔 ≥ 0.5 万元提示分管院领导审批。

---

## 源码构建与开发

环境要求：Node.js 18+（推荐 Node.js 20 LTS）。

```bash
# 1. 安装依赖（自动同步离线 OCR / PDF CMap 资产到 src/vendor）
npm install

# 2. 运行核心自动化测试
npm test

# 3. 本地启动桌面应用
npm start

# 4. 打包双端安装包（输出至 release/）
npm run dist:mac   # macOS arm64 + x64 DMG
npm run dist:win   # Windows x64 Setup + Portable
```

### 项目结构

```text
electron/            主进程、安全协议、原生菜单、PDF打印/批量导出、本地记录持久化
src/
  index.html         三栏商业级工作台与原票对照视图
  styles.css         克制专业视觉体系与 macOS/Windows 高 DPI 响应式布局
  app.js             交互控制、智能行程聚类、手填保护、去重、撤销与历史管理
  rules.js           差旅政策标准与全国省市县地域反查引擎
  parse.js           PDF 坐标行重组 / OFD / ZIP / DOCX / XLSX / 离线 OCR 引擎
  compute.js         费用核算、比例平账、跨行程防呆与强阻断校验
  forms.js           五套标准单据 HTML 模板（自动分页与 A4 2-up 发票拼版）
scripts/vendor.js    离线运行时资产（Tesseract / pdf.js / CMap / fflate）同步与校验
test/core.test.mjs   核心规则、解析、去重、计算与单据排版自动化测试
build/               macOS (.icns) 与 Windows (.ico) 应用图标
docs/release-workflow.yml GitHub Actions 双端自动构建发布工作流模板（复制到 .github/workflows/ 即可启用）
```

---

## 开源协议

基于 [MIT License](LICENSE) 开源。第三方开源组件包括 Electron、pdf.js、Tesseract.js、fflate 及 tessdata 中文模型。
