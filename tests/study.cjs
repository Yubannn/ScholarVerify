const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path'),
  fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  try {
    const p = await browser.newPage({ viewport: { width: 1330, height: 930 } });
    const errors = [];
    p.on('pageerror', (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url());
    });
    p.setDefaultTimeout(15000);
    const visit = async (file) => {
      await p.goto(pathToFileURL(path.join(root, file)).href);
      await p.evaluate(() => Study.ready);
    };
    const upload = async (id, file) => {
      await p.setInputFiles('#' + id, file);
      await p.waitForFunction(() => !document.querySelector('#lab').inert);
    };
    const json = (data) => ({
      name: 'labels.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    });
    const download = async (id) => {
      const started = p.waitForEvent('download');
      await p.click('#' + id);
      return JSON.parse(fs.readFileSync(await (await started).path(), 'utf8'));
    };
    await visit('study.html');
    assert.equal(await p.innerText('#done'), '已完成 0 / 5');
    const demo = await download('save');
    assert.ok(demo.items.every((x) => !x.decision && !x.eligible && !('machine' in x) && !('ai' in x)));
    assert.equal(await p.locator('#semantic,.badge,#filters,.reason').count(), 0);
    const checks = await p.evaluate(() => {
      const b = Benchmark,
        d = Study.claims()[0].doc;
      const pair = b.compare(
        Study.claims().slice(0, 2),
        ['supported', 'conflict'].map((decision) => ({ ...b.blank(), decision })),
        ['conflict', 'supported'].map((decision) => ({ ...b.blank(), decision })),
      );
      const missing = b.measure([]);
      const score = b.measure([
        {
          gold: ['T1R2+T1R3'],
          equal: ['T1R2'],
          rule: [],
          pool: ['T1R1', 'T1R2+T1R3'],
          ai: ['T1R2+T1R3'],
        },
      ]);
      return [
        b.alternatives('T1R3+T1R2|P1', d),
        pair.decision.kappa,
        pair.eligible.kappa,
        missing.metrics.ai.top1.rate,
        score,
      ];
    });
    assert.deepEqual(checks.slice(0, 4), [['T1R2+T1R3', 'P1'], -1, null, null]);
    assert.equal(checks[4].metrics.rule.abstain.hits, 1);
    assert.equal(checks[4].metrics.equal.top1.hits, 0);
    assert.equal(checks[4].aiWins, 1);
    await visit('local/ScholarVerify-offline-blind.html');
    const pdf = path.join(root, 'examples/survey.pdf');
    await upload('papers', pdf);
    assert.equal(await p.innerText('#done'), '已完成 0 / 2');
    await upload('checkpoint', json(demo));
    assert.match(await p.innerText('#note'), /批次不一致/);
    assert.equal(await p.locator('#evaluate').isDisabled(), true);
    await p.click('#advance');
    assert.match(await p.innerText('#valid'), /适用性/);
    const fill = async (data) => {
      for (const [k, v] of Object.entries(data)) {
        if (['eligible', 'decision', 'operation'].includes(k)) await p.selectOption('#' + k, v);
        else await p.fill('#' + k, v);
      }
    };
    await fill({
      eligible: 'yes',
      decision: 'supported',
      metric: 'Cycling',
      group: 'Students',
      numerator: '60',
      denominator: '100',
      operation: 'direct',
      evidence: 'T1R99',
    });
    await p.click('#advance');
    assert.match(await p.innerText('#valid'), /位置无效/);
    await p.fill('#evidence', '');
    await p.click('[data-loc=T1R2]');
    await p.click('#alternative');
    await p.click('[data-tab=body]');
    await p.click('[data-loc=P4]');
    assert.equal(await p.inputValue('#evidence'), 'T1R2|P4');
    const first = await download('save');
    await visit('local/ScholarVerify-offline-blind.html');
    await upload('papers', pdf);
    await upload('checkpoint', json(first));
    assert.equal(await p.innerText('#done'), '已完成 1 / 2');
    assert.equal(await p.inputValue('#jump'), '1');
    await fill({
      eligible: 'yes',
      decision: 'conflict',
      metric: 'Daily reading',
      group: 'Students',
      numerator: '30',
      denominator: '100',
      operation: 'direct',
    });
    await p.click('[data-loc=T1R3]');
    // Both synthetic claims have one relevant passage and one table row with counts.
    await p.click('#alternative');
    await p.click('[data-tab=body]');
    await p.click('[data-loc=P5]');
    await p.click('#advance');
    const a = await download('save');
    const b = structuredClone(a);
    b.reviewer = 'B';
    b.items[1].decision = 'unclear';
    b.items[1].notes = '<svg onload=alert(1)>';
    await upload('peer', json(b));
    assert.equal(await p.locator('#results svg').count(), 0);
    const compared = await download('report');
    assert.equal(compared.decision.agreement, 0.5);
    assert.equal(compared.decision.kappa, 1 / 3);
    assert.equal(compared.eligible.kappa, null);
    assert.equal(compared.differences[0].id, 'U01-02');
    await p.click('#evaluate');
    await p.waitForFunction(() => !document.querySelector('#lab').inert);
    assert.match(await p.innerText('#busy'), /已完成/);
    const results = await download('report');
    assert.equal(results.all.n, 2);
    assert.equal(results.all.metrics.equal.top1.hits, 0);
    assert.equal(results.cases[0].ai[0], 'T1R2');
    assert.equal(results.conflictRecall.hits, 1);
    assert.equal(results.falseAlerts.hits, 0);
    assert.equal(results.tableOnly.n, 2);
    assert.equal(results.all.metrics.ai.top1.hits, 2);
    assert.equal(results.tableOnly.metrics.ai.top1.hits, 1);
    assert.equal(results.tableOnly.metrics.rule.top1.hits, 2);
    assert.equal(results.tableOnly.metrics.ai.top3.hits, 2);
    if (process.env.STUDY_FIXTURE)
      fs.writeFileSync(process.env.STUDY_FIXTURE, JSON.stringify(a, null, 2));
    console.log(
      'PASS blind entry, resume, batch checks, paired kappa, abstention, exact sets, PDF & AI',
    );
    console.log(
      'Synthetic row or passage hits out of 2',
      Object.fromEntries(Object.entries(results.all.metrics).map(([k, v]) => [k, v.top1.hits])),
    );
    if (process.env.STUDY_REPORT)
      fs.writeFileSync(process.env.STUDY_REPORT, JSON.stringify(results, null, 2));
    if (process.env.STUDY_SCREEN) await p.screenshot({ path: process.env.STUDY_SCREEN, fullPage: true });
    await p.setViewportSize({ width: 375, height: 800 });
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375);
    await p.fill('#notes', 'changed');
    assert.equal(await p.locator('#report').isHidden(), true);
    await upload('papers', pdf);
    assert.match(await p.innerText('#note'), /请先保存/);
    await download('save');
    if (process.argv.includes('--pilot')) {
      await visit('local/ScholarVerify-blind.html');
      const pilot = await download('save');
      const reference = fs
        .readFileSync(path.join(root, '../ScholarVerify-study/review-template.csv'), 'utf8')
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((l) => l.split(','))
        .map(([id, pmcid, , pct, i]) => [id, pmcid, pct, +i]);
      assert.deepEqual(
        pilot.items.map((x) => [x.id, x.pmcid, x.abstract_pct, x.occurrence]),
        reference,
      );
      assert.ok(pilot.items.every((x) => !x.decision && !x.evidence && !x.eligible));
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375);
      console.log('PASS local pilot identities, blank labels and mobile layout');
      if (process.argv.includes('--predict')) {
        const predictions = [];
        for (let i = 0; i < pilot.items.length; i++) {
          predictions.push(await p.evaluate((i) => Benchmark.predict(Study.claims()[i]), i));
        }
        const stats = Object.fromEntries(
          ['equal', 'rule', 'pool', 'ai'].map((k) => [
            k,
            predictions.filter((x) => x[k].length > 0).length,
          ]),
        );
        stats.changed = predictions.filter((x) => x.ai[0] !== x.pool[0]).length;
        console.log('Candidates only, no gold labels', stats);
        fs.writeFileSync(
          path.join(root, 'local/v03-machine-only.json'),
          JSON.stringify(
            { type: 'predictions-only', corpus: pilot.corpus, stats, predictions },
            null,
            2,
          ),
        );
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
