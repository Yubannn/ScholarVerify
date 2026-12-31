'use strict';
// Mean-pooled, L2-normalized embeddings from quantized all-MiniLM-L6-v2.
const Semantic = (() => {
  let ready;
  const cache = new Map();
  function wordpiece(vocab) {
    const dict = new Map(vocab.split(/\r?\n/).map((w, i) => [w, i]));
    return (s) => {
      const result = [dict.get('[CLS]')];
      const words =
        s
          .toLowerCase()
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .match(/\p{Script=Han}|[a-z0-9]+|[^\s]/gu) || [];
      for (const w of words) {
        let pos = 0,
          ids = [];
        while (pos < w.length) {
          let end = Math.min(pos + 100, w.length);
          while (end > pos && !dict.has((pos ? '##' : '') + w.slice(pos, end))) end--;
          if (end === pos) {
            ids = [dict.get('[UNK]')];
            break;
          }
          ids.push(dict.get((pos ? '##' : '') + w.slice(pos, end)));
          pos = end;
        }
        result.push(...ids);
        if (result.length >= 127) break;
      }
      return [...result.slice(0, 127), dict.get('[SEP]')];
    };
  }
  async function init() {
    const [runtime, mod, wasm, vocab, model] = await Promise.all(
      ['ort', 'module', 'wasm', 'vocab', 'model'].map(Assets.get),
    );
    if (!globalThis.ort)
      await new Promise((resolve, reject) => {
        const tag = document.createElement('script');
        tag.src = Assets.js(runtime);
        tag.onload = resolve;
        tag.onerror = () => reject(Error('推理引擎读取失败'));
        document.head.append(tag);
      });
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = {
      mjs: Assets.js(mod),
      wasm: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })),
    };
    const session = await ort.InferenceSession.create(model.slice(), { executionProviders: ['wasm'] });
    return { session, encode: wordpiece(new TextDecoder().decode(vocab)) };
  }
  async function vectors(texts) {
    ready ??= init().catch((err) => {
      ready = null;
      throw err;
    });
    const { session, encode } = await ready;
    const unique = [...new Set(texts)].filter((s) => !cache.has(s));
    const held = new Map(texts.filter((s) => cache.has(s)).map((s) => [s, cache.get(s)]));
    for (let j = 0; j < unique.length; j += 6) {
      const batch = unique.slice(j, j + 6),
        tokens = batch.map(encode),
        n = Math.max(...tokens.map((t) => t.length));
      const dims = [batch.length, n],
        flat = tokens.flatMap((t) => t.concat(Array(n - t.length).fill(0)));
      const tensor = (v) => new ort.Tensor('int64', BigInt64Array.from(v, BigInt), dims);
      const feeds = {
        input_ids: tensor(flat),
        attention_mask: tensor(flat.map((x) => (x ? 1 : 0))),
        token_type_ids: tensor(flat.map(() => 0)),
      };
      const { last_hidden_state: out } = await session.run(feeds);
      const width = out.dims[2];
      tokens.forEach((seq, i) => {
        const v = new Float32Array(width);
        for (let t = 0; t < seq.length; t++)
          for (let k = 0; k < width; k++) v[k] += out.data[(i * n + t) * width + k];
        const norm = Math.hypot(...v) || 1;
        const unit = v.map((x) => x / norm);
        cache.set(batch[i], unit);
        held.set(batch[i], unit);
      });
      out.dispose();
      Object.values(feeds).forEach((t) => t.dispose());
      if (cache.size > 500) cache.clear();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return texts.map((t) => held.get(t));
  }
  function candidates(a) {
    const doc = a.doc,
      set = new Map();
    const add = (c) => {
      const key = c.paragraph ? 'P' + c.paragraph : c.ti + ':' + (c.rows || [c.ri]).join(',');
      if (c.text && !set.has(key)) set.set(key, c);
    };
    function row(ti, ri, group) {
      const t = doc.tables[ti],
        r = t.rows[ri - 1];
      const values = r.cells
        .map((v, j) => v && [t.cols[j], v].filter(Boolean).join(' '))
        .filter(Boolean)
        .join(' · ');
      return {
        ti,
        ri,
        ref: t.title + ' · 行 ' + ri,
        text: [group, values, t.caption.slice(0, 120)].filter(Boolean).join(' | '),
        page: t.page,
      };
    }
    const para = (i) => ({
      paragraph: i,
      ref: '正文 · 段落 ' + i,
      text: doc.bodyText[i - 1],
      page: doc.bodyPages?.[i - 1],
    });
    for (const e of a.matches.slice(0, 8)) {
      if (e.kind === 'body') add(para(e.paragraph));
      else if (e.kind === 'complement')
        add({
          ti: e.ti,
          ri: e.start,
          rows: [e.start, ...e.rows],
          ref: doc.tables[e.ti].title + ' · 分组 ' + e.start,
          text:
            e.group +
            ' | ' +
            e.rows.map((i) => doc.tables[e.ti].rows[i - 1].cells.join(' ')).join(' · '),
          page: doc.tables[e.ti].page,
        });
      else {
        const c = row(e.ti, e.targetRow, e.group);
        c.rows = e.start ? [e.start, ...e.rows] : e.rows;
        add(c);
      }
    }
    const pool = [];
    doc.tables.forEach((t, ti) => {
      let group = '';
      t.rows.forEach((r, i) => {
        if (r.group) group = r.cells[0];
        if (r.cells.some((x) => /\d/.test(x))) pool.push(row(ti, i + 1, group));
      });
    });
    doc.bodyText.forEach((p, i) => {
      if (/\d/.test(p)) pool.push(para(i + 1));
    });
    const words = new Set(a.context.toLowerCase().match(/[a-z]{4,}/g));
    for (const c of pool) {
      const nums = c.text.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
      c.prior =
        (nums.includes(+a.v) ? 10 : 0) +
        (a.n != null && nums.includes(a.n) ? 7 : 0) +
        [...new Set(c.text.toLowerCase().match(/[a-z]{4,}/g))].filter((w) => words.has(w)).length;
    }
    for (const c of pool.sort((x, y) => y.prior - x.prior)) {
      if (set.size >= 24) break;
      add(c);
    }
    return [...set.values()];
  }
  async function rank(a, pool = candidates(a)) {
    if (!pool.length) throw Error('没有可比较的正文或表格。请检查文件解析结果。');
    const focus = a.before.slice(-135) + a.raw + a.after.slice(0, 160);
    const [query, ...embeddings] = await vectors([focus, ...pool.map((c) => c.text.slice(0, 550))]);
    const rows = pool
      .map((c, i) => ({ ...c, score: embeddings[i].reduce((s, x, k) => s + x * query[k], 0) }))
      .sort((a, b) => b.score - a.score);
    return { model: 'all-MiniLM-L6-v2 q8', size: pool.length, rows: rows.slice(0, 3) };
  }
  return { rank, vectors, candidates };
})();
