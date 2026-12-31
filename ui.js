'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[x],
  );
const types = {
  all: '全部',
  review: '需复核',
  aligned: '算术相符',
  flag: '算术疑点',
  unclear: '证据不足',
  excluded: '范围外',
};
const verdicts = {
  '': '未标注',
  supported: '有依据',
  conflict: '数值冲突',
  unclear: '暂不确定',
  excluded: '不适用',
};
const op = { manual: '手动复算', body: '正文线索', direct: '表格计数', complement: '补集复算' };
const docs = [],
  entries = [],
  reviews = new Map();
let selected = null,
  filter = 'all',
  todo = false,
  dirty = false,
  uploadId = 0;
const badge = (s) => '<span class="badge ' + s + '">' + types[s] + '</span>';
const options = (values, choice) =>
  Object.entries(values)
    .map(
      ([k, v]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (k === choice ? 'selected' : '') +
        '>' +
        esc(v) +
        '</option>',
    )
    .join('');
function register(xml, key, file) {
  const doc = typeof xml === 'string' ? Scholar.parse(xml, file) : xml;
  doc.key = key;
  docs.push(doc);
  doc.claims.forEach((a) => {
    a.id = key + '-' + Scholar.seq(a.order);
    a.doc = doc;
    entries.push(a);
  });
}
function documentOptions() {
  const labels = { '': '所有论文 · ' + docs.length + ' 篇' };
  for (const d of docs) labels[d.key] = d.key + ' · ' + d.title + ' (' + d.claims.length + ')';
  $('paper').innerHTML = options(labels, '');
}
function filtered() {
  const q = $('search').value.toLowerCase().trim();
  return entries.filter(
    (a) =>
      (!$('paper').value || a.doc.key === $('paper').value) &&
      (!todo || !reviews.get(a.id)?.decision) &&
      (!q ||
        [a.id, a.context, a.doc.title, a.doc.pmc, a.doc.doi, a.doc.file]
          .join(' ')
          .toLowerCase()
          .includes(q)),
  );
}
function render(reset = false) {
  const set = filtered(),
    list = set.filter((a) => filter === 'all' || a.status === filter);
  const total = docs.reduce((s, d) => s + d.tables.length, 0);
  const done = [...reviews.values()].filter((r) => r.decision).length;
  $('summary').textContent =
    docs.length +
    ' 篇文献　/　' +
    total +
    ' 张表格　/　' +
    entries.length +
    ' 个百分数　·　已标注 ' +
    done +
    ' 项';
  $('filters').innerHTML = Object.keys(types)
    .map(
      (k) =>
        '<button class="chip ' +
        k +
        '" data-status="' +
        k +
        '" aria-pressed="' +
        (k === filter) +
        '">' +
        types[k] +
        ' <b>' +
        (k === 'all' ? set.length : set.filter((a) => a.status === k).length) +
        '</b></button>',
    )
    .join('');
  if (!list.includes(selected)) selected = list[0] || null;
  $('found').textContent = '核验列表 · ' + list.length;
  $('todo').setAttribute('aria-pressed', todo);
  const scroll = $('list').scrollTop;
  $('list').innerHTML =
    list
      .map(
        (a) =>
          '<button class="entry" data-id="' +
          a.id +
          '" aria-current="' +
          (a === selected) +
          '"><span class="between"><b>' +
          esc(a.raw) +
          '</b>' +
          badge(a.status) +
          '</span><span class="clip">' +
          esc((a.before.length > 18 ? '…' : '') + a.before.slice(-18) + a.raw + a.after.slice(0, 55)) +
          '</span><span class="code">' +
          a.id +
          ' · ' +
          esc(a.doc.pmc || a.doc.file) +
          (reviews.get(a.id)?.decision ? '　✓ 已标注' : '') +
          '</span></button>',
      )
      .join('') || '<p class="empty">没有匹配项</p>';
  $('list').scrollTop = reset ? 0 : scroll;
  const active = $('list').querySelector('[aria-current=true]');
  if (active && reset) $('list').scrollTop = Math.max(0, active.offsetTop - 20);
  showDetail();
}
const pageLabel = (p) => (p ? ' · 第 ' + p + ' 页' : '');
function source(a, e) {
  if (e.kind === 'body')
    return '正文 · 段落 ' + e.paragraph + pageLabel(a.doc.bodyPages?.[e.paragraph - 1]);
  const t = a.doc.tables[e.ti];
  return (
    t.title +
    pageLabel(t.page) +
    ' · 行 ' +
    [e.start ?? e.rows[0], e.rows.at(-1)].filter((v, i, arr) => arr.indexOf(v) === i).join('–')
  );
}
function formula(e) {
  if (e.n == null || e.d == null || e.d <= 0) return '';
  const expr = e.kind === 'complement' ? '(' + e.d + ' − ' + e.subtract + ')' : e.n;
  return expr + ' ÷ ' + e.d + ' ≈ ' + Number(((e.n / e.d) * 100).toFixed(4)) + '%';
}
function calcBlock(a, e) {
  if (!e || !formula(e)) return '';
  const check = Scholar.check(e.n, e.d, a.v);
  return (
    '<div class="calc ' +
    check +
    '"><div><div class="eyebrow">' +
    (e.kind ? op[e.kind] : '摘要内复算') +
    ' · ' +
    esc(e.source || '分数') +
    '</div><strong>' +
    esc(formula(e)) +
    '</strong>' +
    (e.denomTerms
      ? '<small>推定分母　' +
        e.denomTerms.join(' + ') +
        ' = ' +
        e.d +
        '　·　取第 ' +
        e.targetRow +
        ' 行</small>'
      : '') +
    (e.terms ? '<small>其余类别合计　' + e.terms.join(' + ') + ' = ' + e.n + '</small>' : '') +
    '</div><div class="result">' +
    { match: '算术相符', different: '数值不同', boundary: '舍入边界', invalid: '无效计数' }[check] +
    '</div></div>'
  );
}
function tableHTML(t, focus = [], compact = false) {
  const lines = t.rows
    .map((r, i) => {
      const n = i + 1,
        hit = focus.includes(n);
      if (compact && !hit) return '';
      const cells = r.group
        ? '<td colspan="' + Math.max(1, t.cols.length) + '">' + esc(r.cells[0]) + '</td>'
        : Array.from({ length: t.cols.length }, (_, c) => '<td>' + esc(r.cells[c]) + '</td>').join('');
      return (
        '<tr class="' +
        (hit ? 'hit ' : '') +
        (r.group ? 'group' : '') +
        '"><td>' +
        n +
        '</td>' +
        cells +
        '</tr>'
      );
    })
    .join('');
  return (
    '<div class="tablebox"><table><thead><tr><th>行</th>' +
    t.cols.map((x) => '<th>' + esc(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    lines +
    '</tbody></table></div>'
  );
}
function evidence(a, e, i) {
  let body = '';
  if (e.kind === 'body') {
    body = '<p class="excerpt">' + esc(e.excerpt) + '</p>';
  } else {
    const t = a.doc.tables[e.ti];
    body = '<p class="caption">' + esc(t.caption) + '</p>' + tableHTML(t, [e.start, ...e.rows], true);
  }
  return (
    '<div class="evidence"><div class="between"><strong>' +
    esc(source(a, e)) +
    '</strong><button class="link" data-see="' +
    i +
    '">' +
    (e.kind === 'body' ? '定位段落' : '查看整表') +
    ' ↗</button></div>' +
    body +
    (e.alternative
      ? '<p class="caution"><b>另一个分组</b>　' +
        esc(e.alternative) +
        ' <button class="link" data-hit="' +
        e.ti +
        ',' +
        e.altRow +
        '">行 ' +
        e.altRow +
        ' ↗</button></p>'
      : '') +
    (i === 0 ? '' : calcBlock(a, e)) +
    '</div>'
  );
}
function preview(d, a) {
  if (!d?.pages) return '';
  return (
    '<div class="pdfInfo"><button class="link" id="preview">查看 PDF 提取文本 ↗</button>　' +
    d.pages.length +
    ' 页' +
    (a ? ' · 摘要第 ' + d.abstractPages[a.p - 1] + ' 页' : '') +
    '<br>' +
    esc(d.warning || '请核对分栏顺序、摘要边界及表格。') +
    '</div>'
  );
}
function semanticView(a) {
  if (a.loading)
    return (
      '<strong>正在本机分析…</strong>　<small id="aiProgress">' +
      (globalThis.offlineAssets ? '正在加载本地模型' : '首次加载约 35 MB') +
      '</small>'
    );
  if (!a.ai)
    return (
      '<div class="between"><button id="analyze">AI 语义分析</button><small>' +
      esc(
        a.error ||
          (globalThis.offlineAssets ? '已内置 MiniLM · 本机推理' : '首次按需下载约 35 MB · 本机推理'),
      ) +
      '</small></div>'
    );
  return (
    '<div class="between"><strong>AI 语义分析</strong><small>MiniLM · 从 ' +
    a.ai.size +
    ' 条候选中选取</small></div>' +
    a.ai.rows
      .map(
        (r) =>
          '<div class="similar"><button class="link" ' +
          (r.paragraph
            ? 'data-para="' + r.paragraph + '"'
            : 'data-hit="' + r.ti + ',' + (r.rows || [r.ri]).join(',') + '"') +
          '>' +
          esc(r.ref + pageLabel(r.page)) +
          ' ↗</button>　<b>' +
          r.score.toFixed(3) +
          '</b><div>' +
          esc(r.text.slice(0, 260)) +
          (r.text.length > 260 ? '…' : '') +
          '</div></div>',
      )
      .join('') +
    '<small>余弦相似度越高，表述越接近。仍需核对人群、时间和分母。</small>'
  );
}
async function analyzeClaim(a) {
  if (a.loading) return;
  a.loading = true;
  $('semantic').innerHTML = semanticView(a);
  const timer = globalThis.offlineAssets
    ? null
    : setInterval(() => {
        const label = $('aiProgress');
        if (selected === a && label)
          label.textContent = '已读取 ' + Assets.aiMB() + ' MB · 总计约 35 MB';
      }, 500);
  try {
    a.ai = await Semantic.rank(a);
  } catch (e) {
    a.error = e.message;
  } finally {
    clearInterval(timer);
    a.loading = false;
    if (selected === a) $('semantic').innerHTML = semanticView(a);
  }
}
function showDetail() {
  const a = selected;
  if (!a) {
    const d = docs.find((d) => d.key === $('paper').value);
    $('detail').innerHTML =
      '<div class="empty">' +
      (d && !d.claims.length ? '该篇摘要未提取到 0–100% 的百分数。' : '当前条件下没有核验项。') +
      preview(d) +
      '<p><button class="link" id="all">查看全部</button></p></div>';
    return;
  }
  const d = a.doc,
    e = a.matches[0],
    first = a.hits[0],
    rev = reviews.get(a.id) || {};
  const url = d.pmc
    ? 'https://pmc.ncbi.nlm.nih.gov/articles/' + d.pmc + '/'
    : d.doi
      ? 'https://doi.org/' + encodeURI(d.doi)
      : '';
  const title = url
    ? '<a href="' +
      esc(url) +
      '" target="_blank" rel="noopener noreferrer">' +
      esc(d.pmc || d.doi) +
      ' ↗</a>'
    : esc(d.file);
  const summary =
    '<div class="between"><div class="ref">' +
    a.id +
    '　/　' +
    title +
    '</div>' +
    badge(a.status) +
    '</div><h2>' +
    esc(d.title) +
    '</h2>' +
    preview(d, a) +
    '<div class="between"><h3>摘要原句</h3><button class="link" id="abstract">摘要全文 ↗</button></div>' +
    '<p class="quote">' +
    esc(a.before) +
    '<mark>' +
    esc(a.raw) +
    '</mark>' +
    esc(a.after) +
    '</p>';
  const compare = first
    ? '<details class="baseline"><summary>仅按数字查找　·　' +
      a.hits.length +
      ' 个同值单元格</summary>' +
      '<p>按原文顺序排列。数字相同可能只是巧合，以下位置未核对统计范围。</p>' +
      a.hits
        .map(
          (h) =>
            '<button class="link" data-hit="' +
            h.ti +
            ',' +
            h.row +
            '">' +
            esc(d.tables[h.ti].title) +
            ' · 行 ' +
            h.row +
            ' · 格 ' +
            h.col +
            ' ↗</button>',
        )
        .join(' ') +
      '</details>'
    : '';
  $('detail').innerHTML =
    summary +
    calcBlock(a, formula(e || {}) ? e : a) +
    (e && formula(e) && formula(a) && (a.n !== e.n || a.d !== e.d) ? calcBlock(a, a) : '') +
    '<p class="reason ' +
    a.status +
    '">' +
    esc(a.reason) +
    '</p><section id="semantic" aria-live="polite">' +
    semanticView(a) +
    '</section>' +
    (e
      ? '<div class="between sectiontitle"><h3>候选证据</h3><small>按规则排序 · ' +
        a.matches.length +
        ' 条</small></div>' +
        evidence(a, e, 0) +
        (a.matches.length > 1
          ? '<details><summary>其他候选（' +
            (a.matches.length - 1) +
            '）</summary>' +
            a.matches
              .slice(1)
              .map((x, i) => evidence(a, x, i + 1))
              .join('') +
            '</details>'
          : '')
      : '') +
    compare +
    '<button class="link" id="tables">浏览本篇全部表格（' +
    d.tables.length +
    '）</button>' +
    '<details ' +
    (rev.n || rev.d ? 'open' : '') +
    '><summary>手动核对分子与分母</summary><div class="fraction"><input id="manualN" type="number" min="0" placeholder="分子" aria-label="手动分子" value="' +
    esc(rev.n) +
    '"> ÷ <input id="manualD" type="number" min="1" placeholder="分母" aria-label="手动分母" value="' +
    esc(rev.d) +
    '"></div><div id="manualResult"></div></details>' +
    '<div class="reviewer"><div class="between"><h3>人工标注</h3><small>关闭前请导出</small></div><div class="fields"><select aria-label="人工判断" id="decision">' +
    options(verdicts, rev.decision || '') +
    '</select><input id="notes" aria-label="复核备注" maxlength="1000" placeholder="记录证据位置、分母或疑问" value="' +
    esc(rev.notes) +
    '"><button id="save">记录并继续</button></div></div>';
  function recompute() {
    const n = $('manualN').valueAsNumber,
      d = $('manualD').valueAsNumber;
    const result = $('manualResult');
    if (!Number.isFinite(n) || !Number.isFinite(d))
      result.textContent = '输入两项整数后，与 ' + a.raw + ' 比较。';
    else if (Scholar.check(n, d, a.v) === 'invalid')
      result.textContent = '分母应为正整数，分子应为 0 至分母间的整数。';
    else result.innerHTML = calcBlock(a, { n, d, kind: 'manual', source: '人工输入' });
  }
  recompute();
  $('manualN').oninput =
    $('manualD').oninput =
    $('notes').oninput =
    $('decision').onchange =
      () => {
        recompute();
        dirty = true;
        reviews.set(a.id, {
          decision: $('decision').value,
          notes: $('notes').value,
          n: $('manualN').value,
          d: $('manualD').value,
        });
        $('summary').textContent = $('summary').textContent.replace(
          /已标注 .+$/,
          '已标注 ' + [...reviews.values()].filter((r) => r.decision).length + ' 项',
        );
      };
}

function modal(title, body) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = body;
  $('modal').showModal();
  $('modalBody').scrollTop = 0;
}
function showTable(t, rows) {
  modal(t.title, '<p>' + esc(t.caption) + '</p>' + tableHTML(t, rows) + '<p>' + esc(t.foot) + '</p>');
  $('modalBody').querySelector('.hit')?.scrollIntoView({ block: 'center' });
}
$('detail').onclick = (event) => {
  const b = event.target.closest('button');
  if (!b) return;
  if (b.id === 'all') {
    reset();
    return;
  }
  if (b.id === 'preview') {
    const doc = selected?.doc || docs.find((d) => d.key === $('paper').value);
    return modal(
      'PDF 提取文本',
      doc.pages
        .map((s, i) => '<h3>第 ' + (i + 1) + ' 页</h3><pre>' + esc(s || '无文本层') + '</pre>')
        .join(''),
    );
  }
  const a = selected,
    d = a.doc;
  if (b.id === 'analyze') return analyzeClaim(a);
  if (b.dataset.see || b.dataset.para) {
    const e = b.dataset.para ? { kind: 'body', paragraph: +b.dataset.para } : a.matches[+b.dataset.see];
    if (e.kind === 'body') {
      modal(
        '正文 · 段落 ' + e.paragraph,
        d.bodyText
          .map(
            (p, i) =>
              '<p class="' +
              (i + 1 === e.paragraph ? 'focus' : '') +
              '">' +
              (i + 1) +
              '　' +
              esc(p) +
              '</p>',
          )
          .join(''),
      );
      $('modalBody').querySelector('.focus').scrollIntoView({ block: 'center' });
    } else showTable(d.tables[e.ti], [e.start, ...e.rows]);
  }
  if (b.dataset.hit) {
    const [ti, ...rows] = b.dataset.hit.split(',').map(Number);
    showTable(d.tables[ti], rows);
  }
  if (b.id === 'abstract')
    modal(
      '论文摘要',
      d.paras
        .map((p, i) => '<p class="' + (i + 1 === a.p ? 'focus' : '') + '">' + esc(p) + '</p>')
        .join(''),
    );
  if (b.id === 'tables') {
    modal(
      '本篇表格',
      d.tables
        .map(
          (t, i) =>
            '<p><button class="link" data-index="' +
            i +
            '">' +
            esc(t.title) +
            '　' +
            esc(t.caption) +
            ' ↗</button></p>',
        )
        .join('') || '没有找到可读的正文表格。',
    );
  }
  if (b.id === 'save') {
    const list = Array.from($('list').querySelectorAll('.entry')),
      pos = list.findIndex((item) => item.dataset.id === a.id);
    const next = list[pos + 1] || list[0];
    selected = entries.find((x) => x.id === next?.dataset.id);
    render(true);
    $('detail').scrollIntoView({ block: 'start' });
  }
};
$('close').onclick = () => $('modal').close();
$('filters').onclick = (e) => {
  const btn = e.target.closest('[data-status]');
  if (btn) {
    selected = null;
    filter = btn.dataset.status;
    render(true);
  }
};
$('list').onclick = (e) => {
  const btn = e.target.closest('.entry');
  if (!btn) return;
  selected = entries.find((a) => a.id === btn.dataset.id);
  render();
  if (innerWidth < 800) $('detail').scrollIntoView({ block: 'start' });
};
$('search').oninput = () => render(true);
$('paper').onchange = () => {
  filter = 'all';
  todo = false;
  $('search').value = '';
  selected = null;
  render(true);
};
$('todo').onclick = () => {
  todo = !todo;
  render(true);
};
function reset() {
  filter = 'all';
  todo = false;
  $('search').value = '';
  $('paper').value = '';
  selected = null;
  render(true);
}
$('help').onclick = () =>
  modal(
    '核验说明',
    [
      [
        '导入',
        '支持 UTF-8 编码的 JATS XML / NXML（8 MB）与文本型 PDF（30 MB、100 页）。首次读取 PDF 将加载解析器。扫描件需先做 OCR。刷新将清空导入和标注。输入文件只在本机读取。',
      ],
      [
        'AI 语义分析',
        '点击后在浏览器中使用英文 MiniLM 对最多 24 条候选排序，展示前三条和余弦相似度。分数不能解释为正确概率。网页版按需从 jsDelivr、Hugging Face 下载依赖。AI 不修改算术判定。',
      ],
      [
        '选取范围',
        '只提取首个摘要内明确带 % 或 ％ 的 0–100 数字。英文规则筛除常见置信水平、区间端点和相对效应。范围外记录仍保留。表格行号按 tbody，从 1 开始。',
      ],
      [
        '证据排序',
        '从正文段落与表格找候选。优先考虑显式人数、分母、舍入结果和共同词。补集要求分组总人数等于列出的人数之和。类别互斥性、缺失数据与研究范围需要人工检查。',
      ],
      [
        '结果含义',
        '算术相符仅表示候选计数与摘要数值相容。算术疑点需要人工确认。证据不足不代表论文错误。多列复杂表格、加权比例、扫描件和未明确表达的分母可能漏检。',
      ],
      [
        '人工标注',
        '选择判断或填写备注即临时记录。导出结果包含全部论文的百分数，不受筛选限制。CSV 含原句和证据，分享前请检查敏感内容。此模式展示算法建议，不适合独立盲标。',
      ],
      [
        '数据',
        'D 为自制模拟材料，S 为本地研究样本，U 为手动导入。S 样本取自 2024 年 BMC Public Health 开放论文（CC BY 4.0），可点击文章编号查看作者与原文。',
      ],
    ]
      .map(([h, p]) => '<h3>' + h + '</h3><p>' + p + '</p>')
      .join(''),
  );
function output() {
  return entries.map((a) => {
    const e = a.matches[0],
      d = a.doc,
      r = reviews.get(a.id) || {},
      h = a.hits[0];
    return {
      id: a.id,
      file: d.file,
      pmcid: d.pmc,
      doi: d.doi,
      abstract_pct: a.v,
      abstract_page: d.abstractPages?.[a.p - 1],
      pdf_warning: d.warning,
      semantic_model: a.ai?.model,
      semantic_candidates: a.ai?.size,
      semantic_top3: a.ai?.rows.map(({ ref, page, text, score, rows }) => ({
        ref,
        page,
        text,
        score,
        rows,
      })),
      occurrence: a.order,
      context: a.context,
      abstract_n: a.n,
      abstract_d: a.d,
      machine: a.status,
      reason: a.reason,
      baseline: h ? d.tables[h.ti].id + ':' + h.row + ':' + h.col : '',
      operation: e?.kind || '',
      evidence: e ? source(a, e) : '',
      table_id: e?.ti != null ? d.tables[e.ti].id : '',
      rows: e ? [e.start, ...(e.rows || [])].filter(Boolean).join('|') : '',
      column: e?.col != null ? e.col + 1 : '',
      candidate_label: e?.excerpt || [e?.group, e?.label].filter(Boolean).join(' / '),
      alternate_group: e?.alternative,
      target_row: e?.targetRow,
      denominator_source: e?.source,
      denominator_sum: e?.denomTerms?.join('+'),
      complement_sum: e?.terms?.join('+'),
      numerator: e?.n,
      denominator: e?.d,
      calculation: e ? formula(e) : '',
      abstract_calculation: formula(a),
      manual: r.decision || '',
      manual_n: r.n,
      manual_d: r.d,
      notes: r.notes || '',
    };
  });
}
function exportFile(format) {
  const rows = output();
  if (!rows.length) return;
  const quote = (value) => {
    let s = String(Array.isArray(value) ? JSON.stringify(value) : (value ?? '')).replace(
      /[\r\n\t]/g,
      ' ',
    );
    if (/^\s*[-=+@]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const content =
    format === 'json'
      ? JSON.stringify(rows, null, 2)
      : '\uFEFF' +
        [Object.keys(rows[0]), ...rows.map(Object.values)]
          .map((row) => row.map(quote).join(','))
          .join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(
    new Blob([content], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' }),
  );
  link.download = 'ScholarVerify-' + rows.length + '.' + format;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 20000);
  dirty = false;
  $('modal').close();
}
$('modalBody').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.index) showTable(selected.doc.tables[+b.dataset.index], []);
  if (b.dataset.export) exportFile(b.dataset.export);
};
$('export').onclick = () =>
  modal(
    '导出全部 ' + entries.length + ' 条记录',
    '<p>文件包含原句、候选坐标、计数、系统建议及人工备注。筛选条件不影响导出。</p><div class="actions"><button class="primary" data-export="csv">下载 CSV</button><button data-export="json">下载 JSON</button></div>',
  );
$('load').onclick = () => $('files').click();
$('files').onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  if (!files.length) return;
  $('load').disabled = true;
  $('export').disabled = true;
  const errors = [];
  let count = 0;
  const before = entries.length;
  for (const f of files) {
    try {
      let input;
      if (/\.pdf$/i.test(f.name)) {
        $('notice').textContent = '正在加载 PDF 解析器…';
        input = await PDFReader.read(
          f,
          (p, n) => ($('notice').textContent = '正在解析 ' + f.name + ' · ' + p + ' / ' + n),
        );
      } else {
        if (!/\.(n?xml)$/i.test(f.name) || f.size > 8000000)
          throw Error('请使用 PDF 或 8 MB 以内的 XML / NXML');
        input = await f.text();
      }
      register(input, 'U' + Scholar.seq(++uploadId), f.name);
      count++;
    } catch (err) {
      errors.push(f.name + ' · ' + err.message);
    }
  }
  $('notice').textContent =
    '已添加 ' + count + ' 篇，提取 ' + (entries.length - before) + ' 条百分数。' + errors.join(' / ');
  if (count) {
    documentOptions();
    filter = 'all';
    todo = false;
    $('search').value = '';
    selected = entries[before] || null;
    if (count === 1) $('paper').value = docs.at(-1).key;
    render(true);
  }
  $('load').disabled = false;
  $('export').disabled = !entries.length;
};
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
for (const sample of sampleFiles) {
  const xml =
    sample.xml || new TextDecoder().decode(Uint8Array.from(atob(sample.data), (c) => c.charCodeAt(0)));
  register(xml, sample.key, sample.file);
}
documentOptions();
selected = entries.find((a) => a.matches[0]?.alternative) || entries[0];
render(true);
