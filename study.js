'use strict';
const Study = (() => {
  const B = Benchmark,
    $ = (id) => document.getElementById(id);
  const escape = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fields = {
    eligible: '适用性',
    decision: '人工判定',
    metric: '指标',
    group: '人群或分组',
    time: '时间窗',
    operation: '复算方式',
    numerator: '分子人数',
    denominator: '分母人数',
    evidence: '证据位置',
    notes: '备注与判定理由',
  };
  const enums = { eligible: B.eligibility, decision: B.decisions, operation: B.ops };
  let entries = [],
    rows = [],
    hash = '',
    pos = 0,
    tab = 'tables',
    changed = false,
    report = null,
    kind = '';
  const note = (s) => ($('note').textContent = s);
  const say = (e) => note(e.message || String(e));
  const current = () => entries[pos];
  const invalid = (i) => B.validate(entries[i], rows[i]);
  function invalidate() {
    changed = true;
    report = null;
    $('results').replaceChildren();
    $('report').hidden = true;
    $('busy').textContent = '';
  }
  function snapshot() {
    return B.labels(entries, hash, $('reviewer').value, rows);
  }
  function ensureComplete(other = rows) {
    const i = entries.findIndex((a, j) => B.validate(a, other[j]));
    if (i >= 0) throw Error(entries[i].id + ' · ' + B.validate(entries[i], other[i]));
  }
  function refresh() {
    const n = rows.reduce((s, _, i) => s + Number(!invalid(i)), 0);
    $('done').textContent = '已完成 ' + n + ' / ' + entries.length;
    $('progress').max = entries.length;
    $('progress').value = n;
    $('valid').textContent = invalid(pos) ? '待完善' : '已完成';
    $('jump').options[pos].textContent = jumpText(pos);
    $('evaluate').disabled = $('compare').disabled = n !== entries.length;
    $('busy').textContent = n === entries.length ? '' : '还有 ' + (entries.length - n) + ' 条待完成。';
  }
  const jumpText = (i) => (invalid(i) ? '○ ' : '✓ ') + entries[i].id + '　' + entries[i].raw;
  function highlight() {
    const ids = rows[pos].evidence
      .toUpperCase()
      .split(/[+|]/)
      .map((s) => s.trim());
    for (const node of $('original').querySelectorAll('[data-loc]')) {
      const hit = ids.includes(node.dataset.loc);
      node.setAttribute('aria-pressed', hit);
      node.closest('tr,p')?.classList.toggle('hit', hit);
    }
  }
  const loc = (id) => '<button class="loc" data-loc="' + id + '">' + id + '</button>';
  function display() {
    const d = current().doc;
    const tabs = {
      tables: '表格 ' + d.tables.length,
      body: '正文 ' + d.bodyText.length,
      abstract: '完整摘要',
    };
    if (d.pages) tabs.pages = 'PDF 提取文本';
    $('tabs').innerHTML = Object.entries(tabs)
      .map(
        ([k, v]) => '<button aria-pressed="' + (k === tab) + '" data-tab="' + k + '">' + v + '</button>',
      )
      .join('');
    if (tab === 'tables')
      $('original').innerHTML =
        d.tables
          .map(
            (t, i) =>
              '<div class="sourceTable"><h3>' +
              escape(t.title) +
              (t.page ? ' · 第 ' + t.page + ' 页' : '') +
              '</h3><p>' +
              escape(t.caption) +
              '</p><div class="tablebox"><table><thead><tr><th>位置</th>' +
              t.cols.map((s) => '<th>' + escape(s) + '</th>').join('') +
              '</tr></thead><tbody>' +
              t.rows
                .map(
                  (r, j) =>
                    '<tr class="' +
                    (r.group ? 'group' : '') +
                    '"><td>' +
                    loc('T' + (i + 1) + 'R' + (j + 1)) +
                    '</td>' +
                    (r.group
                      ? '<td colspan="' + t.cols.length + '">' + escape(r.cells[0]) + '</td>'
                      : r.cells.map((s) => '<td>' + escape(s) + '</td>').join('')) +
                    '</tr>',
                )
                .join('') +
              '</tbody></table></div><small>' +
              escape(t.foot) +
              '</small></div>',
          )
          .join('') || '未识别表格，请查看正文。';
    if (tab === 'body')
      $('original').innerHTML =
        d.bodyText
          .map(
            (p, i) =>
              '<p>' +
              loc('P' + (i + 1)) +
              ' ' +
              (d.bodyPages ? '第 ' + d.bodyPages[i] + ' 页　' : '') +
              escape(p) +
              '</p>',
          )
          .join('') || '未识别正文段落。';
    if (tab === 'abstract')
      $('original').innerHTML = d.paras.map((p) => '<p>' + escape(p) + '</p>').join('');
    if (tab === 'pages')
      $('original').innerHTML =
        escape(d.warning) +
        d.pages.map((p, i) => '<h3>第 ' + (i + 1) + ' 页</h3><pre>' + escape(p) + '</pre>').join('');
    $('original').scrollTop = 0;
    highlight();
  }
  function show(i) {
    const prev = current();
    pos = i;
    const a = current(),
      d = a.doc;
    if (prev?.doc !== d || (tab === 'pages' && !d.pages)) tab = d.tables.length ? 'tables' : 'body';
    $('jump').value = String(pos);
    $('prev').disabled = !pos;
    $('next').disabled = pos === entries.length - 1;
    $('title').textContent = d.title;
    $('code').textContent = a.id + ' · ' + (d.pmc || d.file);
    $('source').hidden = !d.pmc;
    if (d.pmc) $('source').href = 'https://pmc.ncbi.nlm.nih.gov/articles/' + d.pmc + '/';
    $('quote').innerHTML = escape(a.before) + '<mark>' + escape(a.raw) + '</mark>' + escape(a.after);
    for (const k of Object.keys(fields)) $(k).value = rows[pos][k];
    display();
    refresh();
  }
  function jumpMenu() {
    $('jump').replaceChildren(...entries.map((a, i) => new Option(jumpText(i), String(i))));
  }
  async function start(docs, batch) {
    const claims = docs.flatMap((d) =>
      d.claims.map((a) => Object.assign(a, { id: d.key + '-' + Scholar.seq(a.order), doc: d })),
    );
    if (!claims.length) throw Error('该批次未提取到百分数');
    const fingerprint = await B.fingerprint(docs);
    entries = claims;
    hash = fingerprint;
    rows = entries.map(B.blank);
    kind = batch;
    $('batch').textContent =
      batch + '　/　' + docs.length + ' 篇　/　' + entries.length + ' 条　·　批次 ' + hash.slice(0, 8);
    $('reviewer').value = 'A';
    invalidate();
    changed = false;
    tab = entries[0].doc.tables.length ? 'tables' : 'body';
    jumpMenu();
    show(0);
    $('work').hidden = false;
    note('每位标注人独立完成一份。保存进度会下载 JSON 文件，恢复时需使用相同批次。');
  }
  function nextOpen() {
    for (let j = 1; j <= entries.length; j++) {
      const i = (pos + j) % entries.length;
      if (invalid(i)) {
        show(i);
        return;
      }
    }
    note('全部条目已完成。请保存原始标注，再进行比对和评测。');
    $('studyTools').open = true;
  }
  function update(key, value) {
    rows[pos][key] = value;
    invalidate();
    refresh();
    note('有未保存的更改，请定期保存进度。');
    if (key === 'evidence') highlight();
  }
  function download(data, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    );
    link.download = 'ScholarVerify-' + hash.slice(0, 8) + '-' + name + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 20000);
  }
  function resultTable(headers, values) {
    return (
      '<div class="tablebox"><table><thead><tr>' +
      headers.map((h) => '<th>' + escape(h) + '</th>').join('') +
      '</tr></thead><tbody>' +
      values
        .map((row) => '<tr>' + row.map((v) => '<td>' + escape(v) + '</td>').join('') + '</tr>')
        .join('') +
      '</tbody></table></div>'
    );
  }
  const rate = (r) => (r.total ? r.hits + '/' + r.total + ' · ' + (100 * r.rate).toFixed(1) + '%' : '—');
  function scoreTable(s) {
    return (
      resultTable(
        ['方法', '首位命中', '前三命中', '无候选'],
        Object.keys(B.methods).map((k) => {
          const m = s.metrics[k];
          return [B.methods[k], rate(m.top1), rate(m.top3), rate(m.abstain)];
        }),
      ) +
      '<p>候选集可达 ' +
      rate(s.reachable) +
      '。相对候选原序，MiniLM 首位新增命中 ' +
      s.aiWins +
      ' 条，丢失 ' +
      s.aiLosses +
      ' 条。</p>'
    );
  }
  function agreementTable(s, dict) {
    const names = s.keys.map((k) => dict[k]);
    return (
      '<p>一致 ' +
      s.same +
      ' / ' +
      s.total +
      '　·　Cohen’s κ ' +
      (s.kappa === null ? '无定义' : s.kappa.toFixed(3)) +
      '</p>' +
      resultTable(
        ['本份 ＼ 另一份', ...names],
        s.matrix.map((row, i) => [names[i], ...row]),
      )
    );
  }
  function finishReport(data, html) {
    report = { ...data, corpus: hash, batch: kind, reviewer: $('reviewer').value };
    $('report').hidden = false;
    $('results').innerHTML = html;
  }
  function comparison(data, other) {
    ensureComplete();
    ensureComplete(other);
    if (data.reviewer === $('reviewer').value) throw Error('两份标注使用相同代号，请核对文件');
    const c = B.compare(entries, rows, other);
    const diffs = c.differences.flatMap((item) => {
      const i = entries.findIndex((a) => a.id === item.id);
      return item.fields.map((k) => [item.id, fields[k], rows[i][k], other[i][k]]);
    });
    finishReport(
      { schema: B.schema, type: 'agreement', peer: data.reviewer, ...c, differencesByField: diffs },
      '<h3>适用性</h3>' +
        agreementTable(c.eligible, B.eligibility) +
        '<h3>人工判定</h3>' +
        agreementTable(c.decision, B.decisions) +
        '<h3>待核对的差异 · ' +
        c.differences.length +
        ' 条</h3>' +
        resultTable(['编号', '字段', '本份', '另一份'], diffs),
    );
  }
  async function lock(task) {
    $('lab').inert = true;
    try {
      await task();
    } catch (e) {
      say(e);
      $('busy').textContent = e.message;
    } finally {
      $('lab').inert = false;
    }
  }
  async function run() {
    ensureComplete();
    $('results').replaceChildren();
    report = null;
    $('report').hidden = true;
    const info = await B.evaluate(
      entries,
      rows,
      (i, n) =>
        ($('busy').textContent = '本机评测中　' + i + ' / ' + n + '　·　首次运行需要加载 MiniLM'),
    );
    const labelHash = await B.digest(snapshot());
    $('busy').textContent = '已完成。下载报告可查看逐条预测与参考位置。';
    finishReport(
      { ...info, type: 'evaluation', labelHash },
      '<h3>' +
        escape(kind) +
        ' · ' +
        ($('reviewer').value === 'C' ? '仲裁记录' : '单人试跑') +
        '</h3><p>总计 ' +
        info.total +
        ' 条，排除 ' +
        info.excluded +
        ' 条，待定 ' +
        info.unresolved +
        ' 条。证据按整组行号或段落号精确匹配。空分母显示 —。</p>' +
        '<h3>行或段落命中 · ' +
        info.all.n +
        ' 条</h3>' +
        scoreTable(info.all) +
        '<h3>指定表格行命中 · ' +
        info.tableOnly.n +
        ' 条</h3>' +
        scoreTable(info.tableOnly) +
        '<p>只保留存在完整表格参考答案的条目。沿用原始排名，正文段落仍占用名次。</p>' +
        '<h3>逐条核对首位结果</h3>' +
        resultTable(
          ['编号', '参考位置', '同值', '规则', '候选原序', 'MiniLM'],
          info.cases.map((c) => [
            c.id,
            c.gold.join(' | '),
            ...Object.keys(B.methods).map((k) => c[k][0] || '—'),
          ]),
        ) +
        '<h3>独立的算术规则检查</h3><p>有依据条目中的疑点比例 ' +
        rate(info.falseAlerts) +
        '　·　冲突召回 ' +
        rate(info.conflictRecall) +
        '</p><p>模型仅重排证据，语义相似度不参与算术判定。开发集或模拟结果不能用于估计独立测试性能。</p>',
    );
  }
  function loadFile(id, handler) {
    $(id).onchange = () => {
      const files = Array.from($(id).files);
      $(id).value = '';
      if (files.length) lock(() => handler(files));
    };
  }
  async function readLabels(file) {
    if (file.size > 20_000_000) throw Error('标注文件超过 20 MB');
    const data = JSON.parse(await file.text());
    return [data, B.decode(data, entries, hash)];
  }
  function safeReplace() {
    if (changed) throw Error('请先保存当前标注，再切换批次或恢复文件');
  }
  function init() {
    $('work').hidden = true;
    $('fields').innerHTML = Object.entries(fields)
      .map(([k, label]) => {
        const tag = enums[k]
          ? '<select id="' +
            k +
            '"><option value="">请选择</option>' +
            Object.entries(enums[k])
              .map(([v, s]) => '<option value="' + v + '">' + s + '</option>')
              .join('') +
            '</select>'
          : k === 'notes'
            ? '<textarea id="notes" rows="2" maxlength="10000"></textarea>'
            : '<input maxlength="10000" id="' +
              k +
              '" ' +
              (['numerator', 'denominator'].includes(k) ? 'inputmode="numeric"' : '') +
              '>';
        return '<label>' + label + tag + '</label>';
      })
      .join('');
    $('fields').oninput = (e) => update(e.target.id, e.target.value);
    $('original').onclick = (e) => {
      const id = e.target.closest('[data-loc]')?.dataset.loc;
      if (!id) return;
      const parts = $('evidence').value.split('|');
      const last = parts
        .pop()
        .split('+')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      parts.push(last.includes(id) ? last.filter((x) => x !== id).join('+') : [...last, id].join('+'));
      $('evidence').value = parts.join('|');
      update('evidence', $('evidence').value);
    };
    $('alternative').onclick = () => {
      const v = $('evidence').value.trim();
      if (v && !v.endsWith('|')) {
        $('evidence').value = v + '|';
        update('evidence', v + '|');
      }
      $('evidence').focus();
    };
    $('tabs').onclick = (e) => {
      if (e.target.dataset.tab) {
        tab = e.target.dataset.tab;
        display();
      }
    };
    $('reviewer').onchange = () => {
      invalidate();
      note('已更改标注代号。当前记录保留，独立标注请另开空白页面。');
    };
    $('jump').onchange = () => show(+$('jump').value);
    $('prev').onclick = () => show(pos - 1);
    $('next').onclick = () => show(pos + 1);
    $('todoNext').onclick = nextOpen;
    $('advance').onclick = () => {
      const err = invalid(pos);
      if (err) {
        note(err);
        $('valid').textContent = err;
        return;
      }
      nextOpen();
    };
    $('save').onclick = () => {
      download(snapshot(), 'labels-' + $('reviewer').value);
      changed = false;
      note('已生成标注文件。请保留下载的 JSON，恢复时选用相同的论文批次。');
    };
    $('report').onclick = () => download(report, report.type + '-' + $('reviewer').value);
    $('resume').onclick = () => $('checkpoint').click();
    $('compare').onclick = () => $('peer').click();
    $('evaluate').onclick = () => lock(run);
    $('new').onclick = () => $('papers').click();
    $('guide').onclick = () => $('help').showModal();
    $('close').onclick = () => $('help').close();
    loadFile('checkpoint', async ([file]) => {
      safeReplace();
      const [data, restored] = await readLabels(file);
      rows = restored;
      $('reviewer').value = data.reviewer;
      invalidate();
      changed = false;
      jumpMenu();
      show(
        Math.max(
          0,
          entries.findIndex((_, i) => invalid(i)),
        ),
      );
      note('已恢复 ' + data.reviewer + ' 的标注。');
    });
    loadFile('peer', async ([file]) => comparison(...(await readLabels(file))));
    loadFile('papers', async (files) => {
      safeReplace();
      const docs = [];
      if (new Set(files.map((f) => f.name)).size !== files.length) throw Error('请使用不同文件名');
      for (const f of files.sort((a, b) => (a.name < b.name ? -1 : 1))) {
        note('正在读取 ' + f.name);
        let d;
        if (/\.pdf$/i.test(f.name))
          d = await PDFReader.read(f, (i, n) => note(f.name + ' · ' + i + ' / ' + n));
        else if (/\.n?xml$/i.test(f.name) && f.size <= 8000000)
          d = Scholar.parse(await f.text(), f.name);
        else throw Error('请使用 PDF 或 8 MB 以内的 JATS XML');
        d.key = 'U' + Scholar.seq(docs.length + 1);
        docs.push(d);
      }
      await start(docs, '自选批次');
    });
    window.addEventListener('beforeunload', (e) => {
      if (changed) {
        e.preventDefault();
        e.returnValue = true;
      }
    });
    return lock(() =>
      start(
        sampleFiles.map((s) => {
          const xml =
            s.xml || new TextDecoder().decode(Uint8Array.from(atob(s.data), (c) => c.charCodeAt(0)));
          return { ...Scholar.parse(xml, s.file), key: s.key };
        }),
        sampleFiles[0].key.startsWith('D') ? '模拟练习' : '开发集 · 仅供校准',
      ),
    );
  }
  const ready = init();
  return { ready, snapshot, claims: () => entries };
})();
