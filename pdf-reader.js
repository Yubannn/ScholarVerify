'use strict';
const PDFReader = (() => {
  let library;
  async function load() {
    const [main, worker] = await Promise.all(['pdf', 'worker'].map(Assets.get));
    const pdf = await import(Assets.js(main));
    pdf.GlobalWorkerOptions.workerSrc = Assets.js(worker);
    return pdf;
  }
  // Cluster glyph runs by baseline, preserving wide gaps as cell boundaries.
  function layout(items, width) {
    const words = items
      .filter((i) => i.str?.trim())
      .map((i) => ({
        x: i.transform[4],
        y: i.transform[5],
        w: i.width,
        h: i.height || 10,
        s: i.str.trim(),
      }))
      .sort((a, b) => b.y - a.y);
    const lines = [];
    for (const w of words) {
      let line = lines.at(-1);
      if (!line || Math.abs(line.y - w.y) > Math.max(2, w.h * 0.24)) {
        line = { y: w.y, words: [] };
        lines.push(line);
      }
      line.words.push(w);
    }
    const rows = lines.map((l) => {
      const cells = [];
      for (const w of l.words.sort((a, b) => a.x - b.x)) {
        const prev = cells.at(-1),
          gap = prev ? w.x - prev.end : Infinity;
        if (gap > Math.max(8, w.h * 1.15)) cells.push({ ...w, end: w.x + w.w });
        else {
          prev.s += (gap > w.h * 0.13 ? ' ' : '') + w.s;
          prev.end = Math.max(prev.end, w.x + w.w);
        }
      }
      return cells;
    });
    // Reorder blocks with a recurring central gutter, leaving full width lines intact.
    const result = [];
    const emit = (cells) =>
      result.push({ cells: cells.map((c) => c.s), text: cells.map((c) => c.s).join(' ') });
    let block = [];
    function flush() {
      const paired = block.filter(
        (r) => r.length === 2 && r[1].x < width * 0.65 && r.every((c) => /[a-z]{3}/i.test(c.s)),
      );
      if (paired.length >= 3) {
        for (const side of [true, false])
          for (const r of block) {
            const line = r.filter((c) => c.x < width / 2 === side);
            if (line.length) emit(line);
          }
      } else block.forEach(emit);
      block = [];
    }
    for (const r of rows) {
      if (
        r.length > 2 ||
        r.some((c) => c.x < width * 0.49 && c.end > width * 0.51) ||
        /^Table\s+\d/i.test(r[0].s)
      ) {
        flush();
        emit(r);
      } else block.push(r);
    }
    flush();
    return result;
  }
  function extract(pages, file) {
    const start = /^(?:abstract\b|summary\b|摘\s*要)[\s:：.‐–—-]*/i;
    const stop =
      /^(?:\d+\.?\s*)?(?:key\s*words?\b|index terms\b|introduction\b|引言|前言|关键词|绪论|references\b)/i;
    const paras = [],
      abstractPages = [],
      bodyText = [],
      bodyPages = [],
      tables = [];
    const first = pages.findIndex((rs) => rs.some((r) => start.test(r.text)));
    const warnings = [];
    let mode = first < 0 ? 'abstract' : 'front';
    if (first < 0) warnings.push('未识别摘要标题，使用首页开头作为候选摘要。');
    let endFound = false;
    for (const [idx, lines] of pages.entries()) {
      const page = idx + 1;
      if (mode === 'abstract' && idx > Math.max(0, first)) mode = 'body';
      let block = '';
      function finish() {
        if (block) {
          if (mode === 'abstract') {
            paras.push(block);
            abstractPages.push(page);
          }
          if (mode === 'body') {
            bodyText.push(block);
            bodyPages.push(page);
          }
          block = '';
        }
      }
      for (let j = 0; j < lines.length; j++) {
        let s = lines[j].text;
        if (mode === 'front') {
          if (!start.test(s)) continue;
          mode = 'abstract';
          s = s.replace(start, '');
        }
        if (!s) continue;
        const table = s.match(/^(Table\s+[A-Z]?\d+|表\s*\d+)\b[.:\s：-]*(.*)/i);
        if (mode === 'abstract' && (stop.test(s) || table)) {
          finish();
          mode = 'body';
          endFound = true;
          if (/^key\s*words?|^关键词/i.test(s)) continue;
        }
        if (table && lines[j + 1]?.cells.length >= 2) {
          const cols = lines[j + 1].cells,
            rows = [];
          for (const r of lines.slice(j + 2)) {
            const group = r.cells.length === 1 && /\bn\s*=\s*\d+/i.test(r.text);
            if (
              !group &&
              (r.cells.length !== cols.length || !r.cells.slice(1).some((c) => /\d/.test(c)))
            )
              break;
            rows.push({ cells: r.cells, raw: r.cells, group, span: 1 });
          }
          if (rows.length) {
            finish();
            tables.push({
              id: 'pdf-' + (tables.length + 1),
              title: table[1],
              caption: table[2],
              cols,
              rows,
              page,
              foot: '',
            });
            j += rows.length + 1;
            continue;
          }
        }
        if (/^(\d+\.?\s*)?(results|discussion|methods|conclusions?|introduction|references)$/i.test(s)) {
          finish();
          continue;
        }
        if (block.length > 900) finish();
        block =
          block.endsWith('-') && /^[a-z]/.test(s)
            ? block.slice(0, -1) + s
            : [block, s].filter(Boolean).join(' ');
        if (/[.!?。！？]$/.test(s)) finish();
      }
      finish();
    }
    if (!endFound) warnings.push('未识别摘要结束标记，已按页截断。');
    if (pages.some((p) => !p.length)) warnings.push('部分页面无文本层。');
    return Scholar.analyze({
      file,
      title: file.replace(/\.pdf$/i, ''),
      pmc: '',
      doi: '',
      paras,
      abstractPages,
      bodyText,
      bodyPages,
      tables,
      pages: pages.map((rs) => rs.map((r) => r.cells.join('    ')).join('\n')),
      warning: warnings.join(' '),
    });
  }
  async function read(file, progress) {
    if (file.size > 30_000_000) throw Error('PDF 上限 30 MB');
    const data = new Uint8Array(await file.arrayBuffer());
    if (!new TextDecoder().decode(data.subarray(0, 1024)).includes('%PDF-'))
      throw Error('无效的 PDF 文件');
    library ??= load().catch((err) => {
      library = null;
      throw err;
    });
    const pdf = await library;
    const task = pdf.getDocument({
      data,
      isEvalSupported: false,
      disableFontFace: true,
      useWorkerFetch: false,
    });
    try {
      const doc = await task.promise;
      if (doc.numPages > 100) throw Error('PDF 上限 100 页');
      const pages = [];
      let size = 0;
      for (let i = 1; i <= doc.numPages; i++) {
        progress(i, doc.numPages);
        const page = await doc.getPage(i),
          { items } = await page.getTextContent();
        size += items.reduce((n, t) => n + t.str.length, 0);
        if (size > 2_000_000) throw Error('PDF 文本过长，请拆分');
        pages.push(layout(items, page.view[2] - page.view[0]));
        page.cleanup();
      }
      if (!pages.some((p) => p.length)) throw Error('未找到文本层，请先对扫描件做 OCR');
      return extract(pages, file.name);
    } catch (e) {
      if (e.name === 'PasswordException') throw Error('无法读取加密 PDF');
      throw e;
    } finally {
      await task.destroy();
    }
  }
  return { read, extract, layout };
})();
