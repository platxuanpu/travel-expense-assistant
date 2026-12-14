# 差旅报销助手（单机版）

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/platxuanpu/travel-expense-assistant)](https://github.com/platxuanpu/travel-expense-assistant/releases)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-blue)](https://github.com/platxuanpu/travel-expense-assistant/releases)

> 出差回来，把票据拖进窗口，自动生成可打印的差旅报销单据。

![软件界面](docs/screenshot.png)

出差回来后，把车票 / 机票 / 住宿发票 / 出差文件（通知、邀请函）拖进软件，
自动识别票据内容，按《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46 号）
和学院《财务管理实施细则（试行）》生成可直接打印报销的单据：

| 单据 | 说明 |
|---|---|
| 出差审批单 | 与学院《差旅费、接待费报账相关表格.docx》中的"黔东南州州级党政机关国内公务差旅审批单"1:1 复刻，自动填好并打"√" |
| 旅差费报销明细表 | 与原件 18 列表格 1:1 复刻，按天自动填写交通费、伙食补助、住宿费、市内交通费 |
| 原始单据粘贴单 | 与原件（绿色横版）1:1 复刻，按票据类别自动分页，填好张数、金额、用途说明 |
| 差旅费报销清单（填写依据） | 列出每一项金额的填写依据（条款）与票据来源，并给出核对提示 |

## 下载与安装

前往 [Releases](https://github.com/platxuanpu/travel-expense-assistant/releases/latest) 下载最新版本：

| 平台 | 文件 |
|---|---|
| macOS（Apple 芯片） | `TravelExpenseAssistant-x.y.z-mac-arm64.dmg` |
| macOS（Intel） | `TravelExpenseAssistant-x.y.z-mac-x64.dmg` |
| Windows（安装版） | `TravelExpenseAssistant-x.y.z-win-setup.exe` |
| Windows（免安装） | `TravelExpenseAssistant-x.y.z-win-portable.exe` |

- macOS：打开 `TravelExpenseAssistant-1.0.0-mac-arm64.dmg`（Apple 芯片）或 `TravelExpenseAssistant-1.0.0-mac-x64.dmg`（Intel），把应用拖到"应用程序"。
  首次打开若提示"无法验证开发者"，在应用上右键 → 打开，或"系统设置 → 隐私与安全性"中允许。
- Windows：运行 `TravelExpenseAssistant-1.0.0-win-setup.exe` 安装；或直接双击 `TravelExpenseAssistant-1.0.0-win-portable.exe`（免安装绿色版）。
  若 SmartScreen 提示，点"更多信息 → 仍要运行"。

软件不依赖任何其他环境，文字识别（OCR）、PDF 解析全部在本机离线完成，票据不会上传。

## 使用步骤

1. 左侧填写出差人（多人用逗号分隔）、职别、部门；其余字段可留空，拖入票据后自动填充。
2. 把全部票据和文件拖到中间区域（支持 PDF / JPG / PNG / BMP / WEBP / TIFF / DOCX / TXT，也可直接 Ctrl+V 粘贴截图）。
   软件自动识别：车次 / 航班、席别、起讫站、日期、金额、酒店名称、入住离店日期、发票号码，通知/邀请函的标题、时间、地点、是否统一安排食宿。
3. 核对中间"行程 / 住宿 / 其他费用"（可直接修改），右侧实时显示单据；左侧"区域判定"显示补助标准与住宿限额。
4. 点击"打印全部单据"或"导出全部 PDF"，也可在右侧单独打印 / 导出某一张。

## 固化的标准（可在 `src/rules.js` 调整）

- 伙食补助费：州内 80 元/人/天；州外 100 元/人/天（西藏、青海、新疆 120）。
- 市内交通费：州内 30 元/人/天；州外 80 元/人/天。
- 住宿费限额：按目的地（省外 / 贵阳市城区 / 市州所在地城区 / 省内其他县市）和职别（省级 / 州级 / 县级及以下）查表，限额内凭发票据实报销。
- 交通工具等级：县级及以下 硬席 / 高铁动车二等座 / 经济舱；超等级自动提示。
- 乘坐公务用车（本单位 / 其他单位车辆、公务租车）不报销城市间交通费与市内交通费（自动剔除）。
- 凯里市区执行公务不报销差旅费；会议培训统一安排食宿只报销往返途中的费用；回家省亲天数可扣除。
- 单笔 ≥ 0.5 万元需分管院领导审核；发票两年内有效；多人合单需填写全部姓名。

## 项目结构

```
electron/          主进程（窗口、打印、导出 PDF、文件读取）
  main.js preload.js docPreload.js
src/
  index.html styles.css app.js   界面与交互
  rules.js         固化的差旅政策与标准（补助、限额、条款引用）
  parse.js         票据/文件识别（OCR、PDF、DOCX 解析）
  compute.js       费用计算与校验提示
  forms.js         四份单据的 HTML 模板（1:1 复刻原件）
  vendor/          构建时自动复制的离线 OCR / PDF 引擎（不入库）
scripts/vendor.js  将 OCR / PDF 引擎复制到 src/vendor
```

## 参与贡献

欢迎提交 Issue 与 Pull Request：政策标准调整、版式修正、识别准确率改进、新的票据类型等。
提交前请运行 `npm start` 自测，并在 PR 中说明改动依据（政策条款或原件版式）。

## 许可证

[MIT](LICENSE)。第三方组件：Tesseract.js、pdf.js、fflate（Apache-2.0 / MIT），中文识别模型 chi_sim 来自 tessdata。

## 开发

```
npm install        # 自动复制 OCR / PDF 引擎到 src/vendor
npm start          # 本地运行
npm run dist:mac   # 打包 macOS（Apple 芯片 + Intel）
npm run dist:win   # 打包 Windows（安装版 + 绿色版）
```
