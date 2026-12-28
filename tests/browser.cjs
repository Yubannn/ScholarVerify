// Run with Node >= 20 and playwright-core. No account, test server or API key.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
function read(file) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
(async () => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 930 } });
    page.setDefaultTimeout(4500);
    const problems = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) problems.push(r.url());
    });
    page.on('pageerror', (e) => problems.push(e.message));
    const visit = async (file) => page.goto(pathToFileURL(path.join(root, file)).href);
    const download = async (ext) => {
      await page.click('#export');
      let ready = page.waitForEvent('download');
      await page.click('[data-export=' + ext + ']');
      return fs.readFileSync(await (await ready).path(), 'utf8');
    };
    await visit('index.html');
    const demo = await page.evaluate(() => output());
    assert.deepEqual(
      demo.map((r) => r.machine),
      ['aligned', 'review', 'flag', 'unclear', 'excluded'],
    );
    assert.equal(demo[1].denominator, 150);
    assert.equal(demo[1].numerator, 60);
    assert.deepEqual(
      await page.evaluate(() => [
        Scholar.check(1, 8, '12'),
        Scholar.check(1, 8, '12.5'),
        Scholar.check(1, 3, '33.30'),
        Scholar.check(10, 0, '0'),
        Scholar.check(325, 469, '69.3'),
        Scholar.check(1, 3, '33.3'),
        Scholar.mentions(['Full 95% (19/20), 95% CI.']).map((x) => !!x.excluded),
      ]),
      ['boundary', 'match', 'different', 'invalid', 'match', 'match', [false, true]],
    );
    await page.click('[data-status=flag]');
    assert.equal(await page.locator('.entry').count(), 1);
    assert.match(await page.locator('#detail').innerText(), /70%/);
    await page.click('[data-status=all]');
    await page.fill('#search', 'D01-02');
    await page.click('.baseline summary');
    await page.click('.baseline [data-hit]');
    assert.match(await page.locator('dialog .hit').innerText(), /80/);
    await page.click('#close');
    await page.click('#detail details:has(#manualN) summary');
    await page.fill('#manualN', '60');
    await page.fill('#manualD', '150');
    assert.match(await page.locator('#manualResult').innerText(), /算术相符/);
    await page.selectOption('#decision', 'unclear');
    await page.fill('#notes', '=1+1');
    await page.click('#save');
    const csv = await download('csv');
    assert.match(csv, /"'=1\+1"/);
    assert.equal(csv.trim().split('\n').length, 6);
    let out = JSON.parse(await download('json'));
    assert.equal(out[1].manual, 'unclear');
    assert.equal(out[1].manual_d, '150');
    await page.click('#todo');
    assert.equal(await page.locator('.entry').count(), 0);
    await page.click('#all');
    const xml =
      '<article xmlns="urn:test"><front><article-meta><title-group><article-title>&lt;svg onload=alert(1)&gt;</article-title></title-group><abstract><p>In total 98.0％ (49/50).</p></abstract></article-meta></front><body><p>In total 98.0% (49/50).</p></body></article>';
    await page.setInputFiles('#files', [
      { name: 'a.nxml', mimeType: 'application/xml', buffer: Buffer.from(xml) },
      { name: 'bad.xml', mimeType: 'application/xml', buffer: Buffer.from('<broken>') },
      {
        name: 'custom.xml',
        mimeType: 'application/xml',
        buffer: Buffer.from('<!DOCTYPE article [<!ENTITY a "no">]>' + xml),
      },
    ]);
    await page.waitForFunction(() => document.querySelector('#notice').textContent.includes('bad.xml'));
    assert.match(await page.locator('#notice').innerText(), /custom.xml/);
    assert.equal(await page.locator('article svg').count(), 0);
    assert.equal(await page.locator('#detail mark').textContent(), '98.0％');
    assert.equal(await page.evaluate(() => output().length), 6);
    console.log('PASS demo, rounding, scope, comparison, review, CSV/JSON, import and invalid XML');
    if (process.argv.includes('--pilot')) {
      await require('../local/pilot-checks.cjs')({
        page,
        download,
        visit,
        read,
        assert,
        fs,
        path,
        root,
      });
    }
    assert.deepEqual(problems, []);
    console.log('PASS no external requests and no browser errors');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
