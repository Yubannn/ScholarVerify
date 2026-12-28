const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const offline = !process.argv[2];
const address =
  process.argv[2] || pathToFileURL(path.join(root, 'local/ScholarVerify-offline.html')).href;

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1250, height: 1080 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url()) && (offline || r.method() !== 'GET'))
        errors.push(r.method() + ' ' + new URL(r.url()).hostname);
    });
    page.on('requestfailed', (r) =>
      console.warn('Request failed', new URL(r.url()).hostname, r.failure()?.errorText),
    );
    await page.goto(address);
    assert.equal(await page.locator('.version').innerText(), 'v0.2');
    await page.setInputFiles('#files', path.join(root, 'examples/survey.pdf'));
    await page.waitForFunction(
      () => document.querySelector('#notice').innerText.startsWith('已添加'),
      null,
      { timeout: 150000 },
    );
    assert.match(await page.innerText('#notice'), /已添加 1 篇，提取 2 条/);
    const data = await page.evaluate(() => ({
      body: selected.doc.bodyText,
      claims: selected.doc.claims.map((a) => [a.v, a.status]),
      row: selected.doc.tables[0].rows[1].cells,
    }));
    assert.deepEqual(data.claims, [
      ['60', 'aligned'],
      ['25', 'flag'],
    ]);
    assert.deepEqual(data.row, ['Cycling to campus', '60', '60']);
    assert.match(data.body[0], /responses about travel/);
    assert.doesNotMatch(data.body.join(' '), /rode bicycles/);
    await page.click('#preview');
    assert.match(await page.innerText('#modalBody'), /第 2 页/);
    await page.click('#close');
    await page.click('#analyze');
    await page.waitForFunction(() => !selected.loading, null, { timeout: 600000 });
    const result = await page.evaluate(() => ({
      err: selected.error,
      ai: selected.ai,
      status: selected.status,
    }));
    assert.ifError(result.err);
    assert.equal(result.status, 'aligned');
    assert.equal(result.ai.rows.length, 3);
    assert.match(result.ai.rows[0].text, /Cycling to campus/);
    assert.equal(result.ai.rows[0].page, 2);
    assert.ok(result.ai.rows[0].score > result.ai.rows[2].score);
    console.log('Top match', result.ai.rows[0].ref, result.ai.rows[0].score);
    if (process.env.SV_PREVIEW) await page.screenshot({ path: process.env.SV_PREVIEW });
    await page.locator('#semantic [data-hit]').first().click();
    assert.match(await page.innerText('dialog .hit'), /Cycling to campus/);
    await page.click('#close');
    await page.locator('#semantic [data-para]').first().click();
    assert.match(await page.innerText('dialog .focus'), /cycled to class/);
    await page.click('#close');
    for (const ext of ['json', 'csv']) {
      await page.click('#export');
      const download = page.waitForEvent('download');
      await page.click('[data-export=' + ext + ']');
      const content = fs.readFileSync(await (await download).path(), 'utf8');
      assert.match(content, /Cycling to campus/);
      assert.match(content, /MiniLM/);
      if (ext === 'json') {
        const record = JSON.parse(content).find((r) => r.id === 'U01-01');
        assert.equal(record.abstract_page, 1);
        assert.equal(record.semantic_top3[0].page, 2);
      }
    }
    await page.setViewportSize({ width: 375, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    await page.setInputFiles('#files', {
      name: 'invalid.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('not pdf'),
    });
    await page.waitForFunction(() => document.querySelector('#notice').innerText.includes('无效'));
    assert.deepEqual(errors, []);
    console.log(
      'PASS PDF, two columns, table, local inference, evidence links, exports, mobile, invalid PDF',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
