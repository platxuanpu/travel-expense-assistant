# 更新日志

本项目的所有重要变更都会记录在此文件中。版本号遵循 [语义化版本](https://semver.org/)。

## [1.0.1] - 2025-12-15

### 修复
- `rules.js`：修复 `locate()` 函数中 `pname` 未定义导致省外目的地判定崩溃的严重 Bug。
- `scripts/vendor.js`：补充缺失的 fflate 库复制规则，修复 DOCX 文件解析失败问题。
- `app.js`：修复 Electron 对话框选择的图片文件无法 OCR 识别的问题（构造真正的 File 对象）。
- `forms.js`：修复明细表 `emptyRow()` 缺少第 18 列导致表格错位的问题。
- `app.js`：移除 `bindForm()` 中重复的 `change` 事件绑定，消除双倍 `recompute()` 调用。
- `electron/main.js`：将 data URL 加载替换为临时文件加载，避免大型文档打印/导出 PDF 时超过 2MB 限制。
- `forms.js`：修复住宿费按天分摊的浮点累积误差问题（最后一天用减法补足）。
- `parse.js`：DOCX 解析加入表格和页眉页脚文本提取，不再遗漏表格中的关键信息。

### 改进
- `compute.js`：回家省亲天数现在实际从伙食补助和市内交通费天数中扣除（此前仅提示）。
- `compute.js`：实现午休房规则（当天往返超半天可报销住宿限额一半）。
- `compute.js`：添加交通意外保险每人次限一份的检查提示。
- `parse.js`：提升票据分类准确度（机票分类增加航班特征优先级，防止发票关键词误判）。
- `parse.js`：改进错误处理，`processFile()` 失败时输出完整错误日志便于调试。
- `app.js`：`localStorage` 读写增加 try/catch 安全包装，防止隐私模式/配额满时崩溃。
- `app.js`：`recompute()` 和 `renderDocs()` 添加 requestAnimationFrame 节流，减少快速输入时的重绘。
- `app.js`：统一 `MODE_LABEL` 定义（从 `compute.js` 导入，移除重复定义）。
- `app.js`：添加输入校验（自动修正负金额、负天数等非法值）。
- `app.js`：`saveProfile()` 失败时给出友好提示。
- `scripts/vendor.js`：添加源文件存在性检查，依赖路径变更时不再静默失败。

## [1.0.0] - 2025-12-14

### 新增
- 拖放识别车票、机票、住宿发票、通知/邀请函（PDF、图片、DOCX、TXT），本地离线 OCR（Tesseract.js 中文模型）。
- 自动生成并打印/导出 PDF：出差审批单、旅差费报销明细表、原始单据粘贴单（均与原件 1:1 复刻）、差旅费报销清单（填写依据）。
- 固化《黔东南州州级党政机关差旅费管理办法》（黔东南财行〔2024〕46 号）与学院财务管理实施细则：伙食补助、市内交通费、住宿限额、交通工具等级、公务用车、凯里市区、会议培训、回家省亲等规则。
- macOS（Apple 芯片 / Intel）与 Windows（安装版 / 便携版）单机安装包。
