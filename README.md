# ScholarVerify · v0.3

**Do the percentages in a paper’s abstract match its tables?** ScholarVerify finds candidate evidence in PDF and JATS XML papers, recomputes percentages, and ranks passages with a local English language model. The interface is in Chinese. Your paper stays in the browser.

[Open the demo · 在线试用](https://yubannn.github.io/ScholarVerify/) · [Blind review · 独立盲标](https://yubannn.github.io/ScholarVerify/study.html) · [Sample PDF · 模拟论文](https://yubannn.github.io/ScholarVerify/examples/survey.pdf) · [Source ZIP · 源码](https://github.com/Yubannn/ScholarVerify/archive/refs/heads/main.zip)

## Blind review and benchmarking · 独立盲标

Open **study.html** directly for a clean review session. Each reviewer records evidence without seeing predictions. Save the JSON files separately, compare the two reviews and adjudicate disagreements before evaluating retrieval. The [evaluation guide](EVALUATION.md) defines the metrics and limitations.

打开[独立盲标页](https://yubannn.github.io/ScholarVerify/study.html)或本地的 **study.html**。点击“新建论文批次”，选择[模拟论文](https://github.com/Yubannn/ScholarVerify/releases/download/v0.3/survey.pdf)，再用“恢复标注”载入[示例参考答案](https://github.com/Yubannn/ScholarVerify/releases/download/v0.3/survey-labels.json)。展开底部评测区，运行规则与 AI 对比。该示例仅用于软件测试。

## Try it in a minute

1. Download the [two-page survey](examples/survey.pdf). Open the demo in a recent Edge or Chrome and choose **导入 PDF / XML**.
2. Select **60%** and click **AI 语义分析**. Two rows report 60%. Look for *Cycling to campus* and open the source row on page 2. The similarity score measures how closely the wording matches.
3. Select **25%**. The abstract reports 30 out of 100, so the arithmetic check flags a discrepancy. Verify the denominator before drawing a conclusion.
4. Use **导出结果** for CSV or JSON. The export includes all papers in the session, including the built-in synthetic example.

![ScholarVerify ranks the cycling row in the simulated PDF](examples/preview.png)

## 使用范围

ScholarVerify 帮助核对英文调查论文中的百分比。它提供候选证据和可复算的数字，研究对象、统计口径与时间窗仍需人工确认。当前版本为研究原型，模拟样例只用于演示功能。

| 输入 | 可用功能 | 限制 |
| --- | --- | --- |
| 文本型 PDF | 查看逐页提取文本、识别部分双栏排版和简单表格、定位页码 | 单篇最多 30 MB、100 页、200 万字符。加密文件、扫描件、复杂表头和跨页表格可能无法处理 |
| JATS XML / NXML | 读取首个摘要、正文、表头及合并单元格 | 单篇 UTF-8 文件最多 8 MB。暂不支持自定义实体和多篇合集 |

- 先用“查看 PDF 提取文本”检查段落顺序。程序按 Abstract、Summary 或摘要等标题定位，尝试在关键词或引言处停止。标题缺失时使用首页开头，跨页摘要可能被截断。扫描件需要先做 OCR。
- 算术引擎从带百分号的 0–100 数值提取线索，按显式计数、分母、四舍五入和词项重合筛选证据。置信区间、加权比例、重复计数、亚组和多选题可能误判。合并行推算的分母需要确认类别互斥且完整。
- 点击“AI 语义分析”后，浏览器用 [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) 对最多 24 条候选计算余弦相似度，展示得分最高的 3 条。模型使用量化权重和简化的 WordPiece 分词，每次最多编码 128 个词元。分数不能当作正确概率，AI 排名不会改写算术判断。
- “手动核对”支持独立复算、标注和备注。刷新会清空记录，关闭前请导出。导出包含文件名和原文片段，分享前请检查。JSON 保留结构化的 semantic_top3 与页码，CSV 将前三条候选写入同一字段。未运行语义分析的记录没有模型结果。

## Privacy and offline use

Opening the demo uses a synthetic XML paper. The first PDF import loads [PDF.js](https://mozilla.github.io/pdf.js/) from jsDelivr. The first AI request downloads about 35 MB of [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/) and MiniLM assets from jsDelivr and Hugging Face. These hosts receive normal download requests. No manuscript, filename or prompt is sent to them. Files are verified against SHA-256 digests in [assets.js](assets.js). No API key is required. Opening an external article link contacts the publisher or PMC.

To use the app locally, extract the source ZIP and open **index.html**. For a single offline HTML file, run the following with Python 3.10+ while connected once.

~~~sh
python build.py
~~~

Open **local/ScholarVerify-offline.html** for assisted review or **local/ScholarVerify-offline-blind.html** for independent annotation. Each file includes the model, PDF parser and synthetic demo. It needs no network for import or inference. The optional private research corpus and its calibration checks are excluded from the repository.

## Browser tests

Use Node.js 20+ and Microsoft Edge. Set BROWSER_CHANNEL=chrome for Chrome. Build the offline HTML before running the PDF and inference test.

~~~sh
npm install --no-save --no-package-lock playwright-core@1.66.1
node tests/browser.cjs
python build.py
node tests/v02.cjs
node tests/study.cjs
~~~

The tests cover arithmetic, invalid input, two-column reading order, table reconstruction, actual model inference, evidence links, mobile layout and export. They do not estimate performance on unseen papers.
