'use strict';
// XML is used as a data source only. No input nodes enter the visible DOM.
const Scholar = (() => {
  const text = (node) => (node?.textContent || '').replace(/\s+/g, ' ').trim();
  const all = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
  const kids = (node, name) => Array.from(node?.children || []).filter((c) => c.localName === name);
  const first = (node, name) => kids(node, name)[0];
  const seq = (n) => String(n).padStart(2, '0');
  const digits = (s) => Number(s.replaceAll(',', ''));
  const pctRE = /(?<![\d.])(\d{1,3}(?:\.\d+)?)\s*[%％]/g;
  function check(n, d, reported) {
    if (
      !Number.isSafeInteger(n) ||
      !Number.isSafeInteger(d) ||
      d < 1 ||
      n < 0 ||
      n > d ||
      !/^\d+(\.\d{1,10})?$/.test(reported)
    )
      return 'invalid';
    const scale = 10n ** BigInt((reported.split('.')[1] || '').length);
    const gap = 2n * (BigInt(n) * 100n * scale - BigInt(reported.replace('.', '')) * BigInt(d));
    const dist = gap < 0n ? -gap : gap;
    return dist === BigInt(d) ? 'boundary' : dist < BigInt(d) ? 'match' : 'different';
  }
  function tokenSet(s) {
    const ignore = new Set(
      'the with and were that their among from this have they more had these than those total students participants last past did for who was our respondents into which all are year using participant study reported'.split(
        ' ',
      ),
    );
    return new Set(
      (s.toLowerCase().match(/[a-z]{3,}/g) || [])
        .filter((t) => !ignore.has(t))
        .map((w) => w.replace(/s$/, '')),
    );
  }
  function common(a, b) {
    return [...tokenSet(b)].filter((x) => a.has(x));
  }
  function paragraphs(el, body = false) {
    const ps = all(el, 'p').filter(
      (p) => !p.closest('table-wrap,fig,ref-list,boxed-text') && !p.parentElement.closest('p'),
    );
    if (!ps.length && !body) return [text(el)];
    return ps
      .map((p) => {
        const copy = p.cloneNode(true);
        for (const part of copy.querySelectorAll('table-wrap,fig,ref-list,boxed-text')) part.remove();
        return text(copy);
      })
      .filter(Boolean);
  }
  function mentions(paras) {
    const out = [];
    for (const [p, block] of paras.entries()) {
      for (const m of block.matchAll(pctRE)) {
        if (Number(m[1]) > 100) continue;
        const end = m.index + m[0].length;
        const before = block
          .slice(0, m.index)
          .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
          .at(-1)
          .slice(-450);
        const after = block
          .slice(end)
          .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)[0]
          .slice(0, 450);
        const context = before + m[0] + after;
        const explicit = after.match(/^\s*[\[(]?\s*(\d[\d,]*)\s*[/／]\s*(\d[\d,]*)/);
        const prior = before.match(/(\d[\d,]*)\s*[/／]\s*(\d[\d,]*)\s*[\[(]?\s*$/);
        const count = before.match(
          /(?:^|[^\d.,])(\d[\d,]*)(?:\s+(?:males?|females?|men|women|participants|students|respondents))?\s*[\[(]\s*$/i,
        );
        const post = after.match(/^\s*[\[(]\s*n\s*=\s*(\d[\d,]*)\s*[)\]]/i);
        const base = before.match(/\bn\s*=\s*(\d[\d,]*)\)[^.()]{0,24}$/i);
        const response = context.match(
          /(?:out of|of)\s+(?:the\s+)?(\d[\d,]*)\b[^%]{0,100}?(\d[\d,]*)\s+(?:responded|completed|participated|returned)/i,
        );
        const isResponse = /response rate/i.test(context);
        let n = null,
          d = null;
        const pair = explicit || prior;
        if (pair) {
          n = digits(pair[1]);
          d = digits(pair[2]);
        } else if (response && isResponse) {
          n = digits(response[2]);
          d = digits(response[1]);
        } else {
          if (count || post) n = digits((count || post)[1]);
          if (base && n !== null) d = digits(base[1]);
        }
        let excluded = '';
        if (
          /^\s*(?:CI(?:s)?\b|confidence|credible|prediction interval|置信区间)/i.test(after) ||
          /(?:\bCI|\bCIs|confidence interval)\s*[:=]?\s*[\[(]?\s*(?:\d+(?:\.\d+)?\s*%\s*[-–~∼,]\s*)?$/i.test(
            before,
          )
        )
          excluded = '区间或置信水平';
        else if (
          /^\s*(?:of (?:the )?(?:total effect|variance)|(?:increase|reduction|decrease) in odds|more\b)/i.test(
            after,
          ) ||
          /explained?\s*$/i.test(before) ||
          /\b(?:increased|decreased) by\s*$/i.test(before)
        )
          excluded = '效应或相对变化';
        out.push({ p: p + 1, before, raw: m[0], after, v: m[1], n, d, excluded, context, isResponse });
      }
    }
    return out;
  }

  // Expand rowspans for context but retain row numbers in the original tbody.
  function grid(nodes) {
    const rows = [],
      carry = [];
    for (const tr of nodes) {
      const cells = [];
      for (let col = 0; col < carry.length; col++) {
        const obj = carry[col];
        if (obj?.left > 0) {
          cells[col] = obj.value;
          obj.left--;
        }
      }
      const direct = Array.from(tr.children).filter((c) => ['td', 'th'].includes(c.localName));
      let pos = 0;
      for (const cell of direct) {
        while (cells[pos] !== undefined) pos++;
        const w = Math.max(1, Number.parseInt(cell.getAttribute('colspan')) || 1);
        const h = Math.max(1, Number.parseInt(cell.getAttribute('rowspan')) || 1);
        if (pos + w > 128) throw Error('表格超过 128 列');
        const value = text(cell);
        for (let i = 0; i < w; i++, pos++) {
          cells[pos] = i ? '' : value;
          carry[pos] = { value: cells[pos], left: h - 1 };
        }
      }
      rows.push({
        cells,
        group: direct.length === 1 && cells.length > 1,
        span: Number(direct[0]?.getAttribute('rowspan') || 1),
        raw: direct.map(text),
      });
    }
    return rows;
  }
  function readTables(body) {
    const tables = [];
    for (const wrap of all(body, 'table-wrap')) {
      for (const t of all(wrap, 'table')) {
        if (t.parentElement.closest('table')) continue;
        const heads = grid(kids(t, 'thead').flatMap((x) => kids(x, 'tr')));
        const rows = grid([...kids(t, 'tbody').flatMap((x) => kids(x, 'tr')), ...kids(t, 'tr')]);
        if (!rows.length) continue;
        const width = Math.max(...rows.map((x) => x.cells.length), 0);
        const cols = Array.from({ length: width }, (_, i) =>
          [...new Set(heads.map((r) => r.cells[i]).filter(Boolean))].join(' · '),
        );
        tables.push({
          id: wrap.id || 'T' + (tables.length + 1),
          title: text(first(wrap, 'label')) || '表 ' + (tables.length + 1),
          caption: text(first(wrap, 'caption')),
          cols,
          rows,
          foot: text(first(wrap, 'table-wrap-foot')),
        });
      }
    }
    return tables;
  }
  function indexRows(tables) {
    const index = [];
    for (const [ti, t] of tables.entries()) {
      let group = '',
        start = null,
        base = null,
        parts = [];
      const captionCounts = [...t.caption.matchAll(/\bn\s*=\s*(\d[\d,]*)/gi)];
      const captionN = captionCounts.length === 1 ? digits(captionCounts[0][1]) : null;
      // Infer a possible denominator only for a complete, merged frequency block.
      // Never present a sum as a denominator explicitly stated by the authors.
      const blocks = new Map();
      for (const [j, row] of t.rows.entries()) {
        if (row.span < 2 || row.span > t.rows.length - j || !row.cells[0]) continue;
        const block = t.rows.slice(j, j + row.span);
        if (block.some((x) => x.cells[0] !== row.cells[0])) continue;
        const col = t.cols.findIndex(
          (head, i) => i > 1 && /percent|%/i.test(head) && /frequency|count|^n$/i.test(t.cols[i - 1]),
        );
        if (
          col < 0 ||
          block.some(
            (x) => !/^\d[\d,]*$/.test(x.cells[col - 1]) || !/^\d+(\.\d+)?%?$/.test(x.cells[col]),
          )
        )
          continue;
        const terms = block.map((x) => digits(x.cells[col - 1]));
        const d = terms.reduce((a, b) => a + b, 0);
        if (!d || block.some((x, k) => check(terms[k], d, x.cells[col].replace('%', '')) !== 'match'))
          continue;
        const denomRows = block.map((x, k) => j + 1 + k);
        for (const ri of denomRows) blocks.set(ri, { d, denomRows, denomTerms: terms, col });
      }
      function closeGroup() {
        if (base && parts.length >= 2 && parts.reduce((sum, x) => sum + x.n, 0) === base) {
          for (const a of parts) {
            if (!/^(always|yes|no|never|regularly|none|all|every day)$/i.test(a.label)) continue;
            const others = parts.filter((x) => x !== a);
            index.push({
              ti,
              group,
              start,
              rows: parts.map((x) => x.row),
              label: a.label,
              kind: 'complement',
              n: base - a.n,
              d: base,
              subtract: a.n,
              terms: others.map((x) => x.n),
              col: a.col,
              source: '组标题',
            });
          }
        }
        parts = [];
      }
      for (const [idx, r] of t.rows.entries()) {
        const cells = r.cells,
          row = idx + 1;
        const gmatch = cells[0]?.match(/\bn\s*=\s*(\d[\d,]*)/i);
        if (r.group || (gmatch && cells.slice(1).every((c) => !c))) {
          closeGroup();
          group = cells[0] || '';
          start = row;
          base = gmatch ? digits(gmatch[1]) : null;
          continue;
        }
        const totalIdx = cells.findIndex(
          (c, i) =>
            i > 0 &&
            /^(?:overall|total)\b/i.test(t.cols[i]) &&
            /^\d[\d,]*\s*\(\s*100(?:\.0+)?\s*%?\s*\)$/.test(c),
        );
        const total = totalIdx > 0 ? digits(cells[totalIdx].split('(')[0]) : null;
        for (let i = 1; i < cells.length; i++) {
          const cell = cells[i] || '',
            head = t.cols[i] || '';
          const packed = cell.match(/^(\d[\d,]*)\s*\(\s*(\d+(?:\.\d+)?)\s*%?\s*\)$/);
          const prev = cells[i - 1] || '';
          const split =
            /(?:percent|%)/i.test(head) &&
            /^\d[\d,]*$/.test(prev) &&
            /^(\d+(?:\.\d+)?)\s*%?$/.exec(cell);
          const frac = cell.match(/^(\d[\d,]*)\s*[/／]\s*(\d[\d,]*)$/);
          if (!packed && !split && !frac) continue;
          if (packed && !cell.includes('%') && !/[%]|percent|overall|total|^n\b/i.test(head) && !total)
            continue;
          const n = digits(packed?.[1] ?? frac?.[1] ?? prev);
          const stated = packed?.[2] ?? split?.[1] ?? null;
          const merged = !frac && !base && !total && blocks.get(row)?.col === i ? blocks.get(row) : null;
          const cap =
            !group && captionN && stated && check(n, captionN, stated) === 'match' ? captionN : null;
          const d = frac ? digits(frac[2]) : (base ?? total ?? merged?.d ?? cap);
          const label =
            cells
              .slice(0, split ? i - 1 : i)
              .filter((s) => s && /[a-zA-Z\u4e00-\u9fa5]/.test(s))
              .join(' · ') || cells[0];
          const part = {
            ti,
            group,
            start,
            rows: merged?.denomRows || [row],
            targetRow: row,
            denomTerms: merged?.denomTerms,
            label,
            kind: 'direct',
            n,
            d,
            stated,
            col: i,
            source: frac
              ? '单元格分数'
              : base
                ? '组标题'
                : total
                  ? '同行合计'
                  : merged
                    ? '组内合计（推定）'
                    : cap
                      ? '表题样本量（候选）'
                      : '',
          };
          index.push(part);
          if (base && split && !/missing|unknown|no response/i.test(label)) parts.push({ ...part, row });
        }
      }
      closeGroup();
    }
    return index;
  }

  function findEvidence(claim, tables, index, body) {
    const a = claim,
      words = tokenSet(a.context),
      hits = [],
      matches = [];
    const negative = a.context.match(
      /\b(?:not|never|without|no)\s+(always|regularly|every day|yes|no|never|all|none)\b/i,
    );
    const localWords = tokenSet(
      a.before
        .split(/\)\s*,/)
        .at(-1)
        .split('(')[0]
        .slice(-52) +
        ' ' +
        a.after.split(/[),;%]/)[0].slice(0, 30),
    );
    for (const [ti, t] of tables.entries()) {
      for (const [ri, r] of t.rows.entries()) {
        r.raw.forEach((s, ci) => {
          const tokens = s.match(/(?<![\w.])\d{1,3}(?:\.\d+)?(?![\w.])/g) || [];
          if (tokens.some((v) => +v === +a.v)) hits.push({ ti, row: ri + 1, col: ci + 1 });
        });
      }
    }
    if (a.excluded) return { hits, matches, status: 'excluded', reason: a.excluded };
    for (const b of body) {
      if (b.excluded) continue;
      const same = +b.v === +a.v;
      const overlap = common(words, b.context);
      const anchor = a.n !== null && b.n === a.n;
      if (!same && !anchor) continue;
      if (!anchor && !overlap.length) continue;
      matches.push({
        kind: 'body',
        n: b.n,
        d: b.d,
        source: '正文',
        paragraph: b.p,
        excerpt: b.context,
        stated: b.v,
        score:
          (anchor ? 9 : 0) +
          (same ? 4 : 0) +
          (b.d && b.n !== null ? 6 : 0) +
          Math.min(3, overlap.length),
        overlap,
      });
    }
    for (const part of index) {
      const t = tables[part.ti],
        comp = part.kind === 'complement';
      if (comp && (!negative || negative[1].toLowerCase() !== part.label.toLowerCase())) continue;
      const anchor = a.n !== null && part.n === a.n;
      const same = part.stated !== null && part.stated !== undefined && +part.stated === +a.v;
      const math = part.d ? check(part.n, part.d, a.v) : null;
      const overlap = common(words, [part.group, part.label, t.cols[part.col]].join(' '));
      const local = common(localWords, part.label);
      const strongLabel = part.d && local.length >= 2 && local.length === tokenSet(part.label).size;
      if (!same && math !== 'match' && (!anchor || !overlap.length) && !strongLabel) continue;
      const contrary =
        (a.n !== null && part.n !== a.n) || (a.d !== null && part.d !== null && a.d !== part.d);
      let score =
        (same ? 4 : 0) +
        (anchor ? 9 : 0) +
        (math === 'match' ? 6 : 0) +
        (a.d === part.d && a.d ? 3 : 0) +
        Math.min(overlap.length, 4) +
        (comp ? 4 : 0) -
        (contrary ? 14 : 0);
      if (strongLabel) score += 13;
      if (
        a.isResponse &&
        !/response|participation/i.test(part.group + ' ' + part.label + ' ' + t.caption)
      )
        score -= 6;
      const altRow = comp
        ? t.rows.findIndex(
            (r) =>
              r.group &&
              r.cells[0] !== part.group &&
              common(words, r.cells[0]).some(
                (w) =>
                  ['new', 'baseline', 'prior', 'previous', 'current'].includes(w) &&
                  !tokenSet(part.group).has(w),
              ),
          )
        : -1;
      matches.push({
        ...part,
        score,
        overlap,
        contrary,
        alternative: t.rows[altRow]?.cells[0],
        altRow: altRow + 1,
      });
    }
    matches.sort((x, y) => y.score - x.score || Number(x.kind === 'body') - Number(y.kind === 'body'));
    const top = matches[0];
    const calc = a.n !== null && a.d !== null ? check(a.n, a.d, a.v) : null;
    let status = 'unclear',
      reason = '暂未找到可复算的独立计数。不能据此认定原文有误。';
    const decision = (s, r) => {
      status = s;
      reason = r;
    };
    if (calc === 'different')
      decision('flag', '摘要中可识别的计数与所报百分比不相符，请核对范围和录入。');
    else if (calc === 'boundary' || calc === 'invalid')
      decision('review', '摘要计数无效或刚好在舍入边界，请核对原文。');
    else if (top) {
      const math = top.n !== null && top.d !== null ? check(top.n, top.d, a.v) : null;
      if (top.alternative)
        decision(
          'review',
          '数值可以复算，但摘要中的限定词出现在另一组表头中。请对照两组的对象和时间窗。',
        );
      else if (top.denomTerms)
        decision(
          'review',
          math === 'different'
            ? '分组名称与附近表述相近，但按组内人数合计复算存在差异，请核对行名、分母和舍入方式。'
            : '分母由合并行内的计数求和推定。请确认类别互斥、穷尽且没有漏答。',
        );
      else if (top.contrary || top.score < 4)
        decision('review', '发现同值或近似线索，但计数或研究对象未能对齐。');
      else if (math === 'different' && a.n !== null && a.n === top.n && top.overlap.length)
        decision('flag', '候选证据复算结果与摘要不同，请先确认两处是否属于同一人群。');
      else if (
        math === 'match' &&
        top.n === a.n &&
        top.overlap.length &&
        (!top.stated || check(top.n, top.d, top.stated) === 'match') &&
        top.kind !== 'complement'
      )
        decision('aligned', '候选计数支持摘要的舍入值。指标、对象和时间窗仍需人工核实。');
      else if (math === 'boundary') decision('review', '复算恰在舍入边界，需确认舍入方法。');
      else
        decision(
          'review',
          math === 'match'
            ? '算术相符，请核对分母及类别定义。'
            : '有候选位置，但证据不完整或统计口径仍有疑问。',
        );
    } else if (calc === 'match') decision('review', '摘要内部可复算，尚未找到独立的正文或表格证据。');
    return { hits, matches, status, reason, calc };
  }
  function parse(xml, file = 'article.xml') {
    if (xml.length > 8_000_000) throw Error('单篇上限 8 MB');
    if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(xml)) throw Error('不支持自定义 XML 实体');
    xml = xml.replace(/<!DOCTYPE[^>]*>/i, '').replace(/<\?xml-stylesheet[\s\S]*?\?>/gi, '');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    let root = doc.documentElement;
    if (root.localName === 'pmc-articleset' && kids(root, 'article').length === 1)
      root = first(root, 'article');
    if (root.localName !== 'article' || doc.querySelector('parsererror'))
      throw Error('需要单篇有效的 JATS XML');
    const meta = first(first(root, 'front'), 'article-meta'),
      abstract = first(meta, 'abstract'),
      body = first(root, 'body');
    if (!abstract || !body) throw Error('缺少 abstract 或 body');
    const id = (key) =>
      text(kids(meta, 'article-id').find((n) => n.getAttribute('pub-id-type') === key));
    const raw = id('pmcid') || id('pmc');
    const pmc = /^(?:PMC)?\d+$/i.test(raw) ? 'PMC' + raw.replace(/^PMC/i, '') : '';
    const title = text(first(first(meta, 'title-group'), 'article-title')) || file;
    const paras = paragraphs(abstract),
      bodyText = paragraphs(body, true);
    return analyze({ pmc, doi: id('doi'), title, file, paras, bodyText, tables: readTables(body) });
  }
  function analyze(doc) {
    const { paras, bodyText, tables } = doc;
    const claims = mentions(paras),
      papers = mentions(bodyText);
    const index = indexRows(tables);
    if (claims.length > 500 || tables.reduce((s, t) => s + t.rows.length, 0) > 20000)
      throw Error('文档过大，建议拆分');
    claims.forEach((a, i) => Object.assign(a, { order: i + 1 }, findEvidence(a, tables, index, papers)));
    return { ...doc, claims };
  }
  return { parse, analyze, check, seq, mentions };
})();
