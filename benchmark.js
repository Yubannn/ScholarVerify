'use strict';
// Evaluation units are sets of table rows or body paragraphs, never numeric values alone.
const Benchmark = (() => {
  const schema = 'scholarverify/0.3';
  const eligibility = { yes: '适用', no: '不适用', unsure: '范围待定' };
  const decisions = {
    supported: '有依据',
    conflict: '数值冲突',
    unclear: '暂不确定',
    excluded: '范围外',
  };
  const ops = { direct: '直接复算', complement: '补集', sum: '互斥类别相加', none: '未复算' };
  const methods = { equal: '同值表格行', rule: '核验规则', pool: '候选原序', ai: 'MiniLM 重排' };
  const blank = () => ({
    eligible: '',
    decision: '',
    metric: '',
    group: '',
    time: '',
    numerator: '',
    denominator: '',
    operation: '',
    evidence: '',
    notes: '',
  });
  const identity = (a) => ({ id: a.id, pmcid: a.doc.pmc || '', abstract_pct: a.v, occurrence: a.order });
  const canonical = (ids) => [...new Set(ids)].sort().join('+');
  const table = (ti, rows) => canonical(rows.map((r) => 'T' + (ti + 1) + 'R' + r));
  const coord = (c) => (c.paragraph ? 'P' + c.paragraph : table(c.ti, c.rows || [c.ri]));
  const unique = (items) => [...new Set(items)];
  function alternatives(s, doc) {
    if (!s.trim()) return [];
    return unique(
      s.split('|').map((set) => {
        const ids = set.split('+').map((x) => x.trim().toUpperCase());
        for (const id of ids) {
          const p = /^P([1-9]\d*)$/.exec(id),
            t = /^T([1-9]\d*)R([1-9]\d*)$/.exec(id);
          if (!((p && doc.bodyText[p[1] - 1]) || (t && doc.tables[t[1] - 1]?.rows[t[2] - 1])))
            throw Error('证据位置无效，请检查 ' + id);
        }
        return canonical(ids);
      }),
    );
  }
  function validate(a, r) {
    if (!Object.hasOwn(eligibility, r.eligible) || !Object.hasOwn(decisions, r.decision))
      return '请完成适用性和判定';
    if (!Object.hasOwn(ops, r.operation)) return '请选择复算方式';
    if (
      (r.eligible === 'no' && r.decision !== 'excluded') ||
      (r.eligible === 'unsure' && r.decision !== 'unclear') ||
      (r.eligible === 'yes' && r.decision === 'excluded')
    )
      return '适用性与判定不一致';
    if (r.eligible !== 'yes' && !r.notes.trim()) return '请备注排除或待定的原因';
    if (r.numerator || r.denominator || r.operation !== 'none') {
      const n = Number(r.numerator),
        d = Number(r.denominator);
      if (
        ![r.numerator, r.denominator].every((x) => /^\d+$/.test(x) && Number.isSafeInteger(+x)) ||
        n > d ||
        d < 1
      )
        return '请检查人数，要求 0 ≤ 分子 ≤ 分母且分母为正';
    }
    try {
      alternatives(r.evidence, a.doc);
    } catch (e) {
      return e.message;
    }
    if (
      ['supported', 'conflict'].includes(r.decision) &&
      (!r.evidence.trim() || !r.metric.trim() || !r.group.trim() || r.operation === 'none')
    )
      return '有依据或冲突需填写指标、人群、证据和复算方式';
    return '';
  }
  async function digest(value) {
    const data = new TextEncoder().encode(JSON.stringify(value));
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (v) =>
      v.toString(16).padStart(2, '0'),
    ).join('');
  }
  async function fingerprint(docs) {
    return digest(
      await Promise.all(
        docs.map((d) =>
          digest([d.key, d.pmc, d.doi, d.title, d.paras, d.bodyText, d.tables, d.claims.map(identity)]),
        ),
      ),
    );
  }
  function labels(entries, hash, reviewer, rows) {
    return {
      schema,
      type: 'annotations',
      corpus: hash,
      reviewer,
      items: entries.map((a, i) => ({ ...identity(a), ...rows[i] })),
    };
  }
  function decode(data, entries, hash) {
    if (
      data?.type !== 'annotations' ||
      data.schema !== schema ||
      data.corpus !== hash ||
      !['A', 'B', 'C'].includes(data.reviewer) ||
      data.items?.length !== entries.length ||
      !Array.isArray(data.items)
    )
      throw Error('文件版本、任务或论文批次不一致');
    return entries.map((a, i) => {
      const item = data.items[i];
      if (!item || !Object.entries(identity(a)).every(([k, v]) => item[k] === v))
        throw Error(a.id + ' 编号或原文不符');
      const row = blank();
      for (const k of Object.keys(row)) {
        if (typeof item[k] !== 'string' || item[k].length > 10000) throw Error(a.id + ' 字段无效');
        row[k] = item[k];
      }
      for (const [k, dict] of [
        ['eligible', eligibility],
        ['decision', decisions],
        ['operation', ops],
      ]) {
        if (row[k] && !Object.hasOwn(dict, row[k])) throw Error(a.id + ' 分类值无效');
      }
      return row;
    });
  }
  function agreement(rows, other, key, categories) {
    const keys = Object.keys(categories);
    const matrix = keys.map(() => keys.map(() => 0));
    let total = 0,
      same = 0;
    for (const [i, r] of rows.entries()) {
      const x = keys.indexOf(r[key]),
        y = keys.indexOf(other[i][key]);
      if (x < 0 || y < 0) continue;
      matrix[x][y]++;
      total++;
      if (x === y) same++;
    }
    const sum = (xs) => xs.reduce((a, b) => a + b, 0);
    const chance = sum(matrix.map((row, i) => sum(row) * sum(matrix.map((r) => r[i]))));
    return {
      keys,
      matrix,
      total,
      same,
      agreement: total ? same / total : null,
      kappa: total * total === chance ? null : (same * total - chance) / (total * total - chance),
    };
  }
  function compare(entries, rows, other) {
    const differences = [];
    for (const [i, a] of entries.entries()) {
      const fields = Object.keys(blank()).filter((k) =>
        k === 'evidence'
          ? alternatives(rows[i][k], a.doc).sort().join('|') !==
            alternatives(other[i][k], a.doc).sort().join('|')
          : rows[i][k] !== other[i][k],
      );
      if (fields.length) differences.push({ id: a.id, fields });
    }
    return {
      eligible: agreement(rows, other, 'eligible', eligibility),
      decision: agreement(rows, other, 'decision', decisions),
      differences,
    };
  }
  async function predict(a) {
    const pool = Semantic.candidates(a);
    const ai = pool.length ? await Semantic.rank(a, pool) : null;
    const equal = unique(a.hits.map((h) => table(h.ti, [h.row])));
    const rule = unique(
      a.matches.map((e) =>
        e.kind === 'body' ? 'P' + e.paragraph : table(e.ti, e.start ? [e.start, ...e.rows] : e.rows),
      ),
    );
    return {
      ...identity(a),
      machine: a.status,
      equal: equal.slice(0, 3),
      rule: rule.slice(0, 3),
      pool: pool.map(coord),
      ai: ai?.rows.map(coord) || [],
      scores: ai?.rows.map((c) => c.score) || [],
    };
  }
  function measure(cases) {
    const n = cases.length;
    const count = (fn) => cases.filter(fn).length;
    const ratio = (value) => ({ hits: value, total: n, rate: n ? value / n : null });
    const metrics = {};
    for (const k of Object.keys(methods)) {
      const hits = (limit) => ratio(count((c) => c[k].slice(0, limit).some((v) => c.gold.includes(v))));
      metrics[k] = { top1: hits(1), top3: hits(3), abstain: ratio(count((c) => !c[k].length)) };
    }
    const wins = (a, b) => count((c) => c.gold.includes(c[a][0]) && !c.gold.includes(c[b][0]));
    return {
      n,
      metrics,
      reachable: ratio(count((c) => c.pool.some((v) => c.gold.includes(v)))),
      aiWins: wins('ai', 'pool'),
      aiLosses: wins('pool', 'ai'),
    };
  }
  async function evaluate(entries, rows, progress = () => {}) {
    if (!entries.length || rows.length !== entries.length) throw Error('批次为空或数量不符');
    const selected = [];
    let excluded = 0,
      unresolved = 0;
    for (const [i, a] of entries.entries()) {
      const r = rows[i],
        error = validate(a, r);
      if (error) throw Error(a.id + ' · ' + error);
      if (r.eligible === 'no') {
        excluded++;
        continue;
      }
      if (r.decision === 'unclear') {
        unresolved++;
        continue;
      }
      selected.push({ a, r });
    }
    const cases = [];
    for (const { a, r } of selected) {
      progress(cases.length + 1, selected.length);
      const gold = alternatives(r.evidence, a.doc);
      const predicted = await predict(a);
      cases.push({
        ...predicted,
        gold,
        decision: r.decision,
        arithmetic: Scholar.check(+r.numerator, +r.denominator, a.v),
      });
    }
    const tableCases = cases.filter((c) =>
      c.gold.some((s) => s.split('+').every((x) => x.startsWith('T'))),
    );
    const stats = (label, flag) => {
      const base = cases.filter((c) => c.decision === label);
      const hits = base.filter((c) => c.machine === flag).length;
      return { hits, total: base.length, rate: base.length ? hits / base.length : null };
    };
    return {
      schema,
      model: 'all-MiniLM-L6-v2 q8',
      total: entries.length,
      excluded,
      unresolved,
      all: measure(cases),
      tableOnly: measure(
        tableCases.map((c) => ({ ...c, gold: c.gold.filter((s) => !s.includes('P')) })),
      ),
      falseAlerts: stats('supported', 'flag'),
      conflictRecall: stats('conflict', 'flag'),
      cases,
    };
  }
  return {
    schema,
    eligibility,
    decisions,
    ops,
    methods,
    blank,
    identity,
    validate,
    alternatives,
    digest,
    fingerprint,
    labels,
    decode,
    compare,
    predict,
    measure,
    evaluate,
  };
})();
