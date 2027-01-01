import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [360, 1280]) await exercise(width);
} finally { await browser.close(); }

async function exercise(width) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(2500);
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.setContent('<header>Editor</header><main><textarea></textarea><div class="preview"></div><div id="compare"></div></main>');
  for (const path of ['public/styles.css', 'public/presentation.css']) await page.addStyleTag({ path });
  await page.addScriptTag({ path: 'public/presentation.js' });
  assert.equal(await page.evaluate(() => typeof window.waiataPreview), 'function');
  await page.evaluate(() => {
    window.record = { id: 'v', name: 'Song', visibility: 'Unlisted', status: 'Draft', groups: [{ id: 'g', name: 'Audience' }],
      fields: { 'Version Name': 'Practice', Groups: ['g'], 'Private Message': '<img> notice', Kupu: '**Ō**\n\n<img>', Translation: 'First\nSecond', Meaning: 'Context' } };
    window.render = (fields = record.fields) => {
      const preview = document.querySelector('.preview');
      preview.innerHTML = '<h3>Kupu</h3><p><strong>Ō</strong></p><h3>Notes</h3><p>Editorial</p>';
      waiataPreview(preview, record, fields);
    };
    render();
  });
  const article = page.locator('.preview > article:first-child');
  assert.match(await article.innerText(), /Audience/);
  assert.match(await article.innerText(), /<img> notice/);
  assert.match(await article.innerText(), /First\nSecond/);
  assert.match(await article.innerText(), /Context/);
  assert.equal(await page.locator('.preview strong').textContent(), 'Ō');
  assert.equal(await article.locator('[lang=mi]').textContent(), 'Ō\n\n<img>');
  await page.getByText('Editorial details', { exact: true }).click();
  assert.match(await page.locator('.preview details').innerText(), /Editorial/);
  await page.evaluate(() => { record.visibility = 'Public'; render(); });
  assert.doesNotMatch(await article.innerText(), /Audience|notice/);
  await page.evaluate(() => render({ ...record.fields, 'Audio URL': '/a.mp3', 'Video File': '/v.mp4', 'Image URL': '/cover.jpg', 'Video URL': 'https://example.org/watch', 'PDF URL': '/book.pdf' }));
  assert.equal(await article.locator('a[rel~="noreferrer"][target="_blank"]').count(), 5);
  assert.equal(await article.getByText('Open PDF').getAttribute('href'), 'https://owairoawhanau.co.nz/book.pdf');
  assert.equal(await article.locator('img,audio,video,iframe').count(), 0);
  assert.equal(await article.getByText('Check video link', { exact: false }).count(), 0);
  assert.equal(await article.getByText('External media · open to verify').count(), 1);
  assert.deepEqual(requests, []);
  await page.evaluate(() => {
    window.fetch = async (url, options) => { window.checked = { url, options }; return { ok: true, status: 200 }; };
  });
  await article.getByText('Check PDF').click();
  assert.match(await article.innerText(), /200/);
  assert.equal(await page.evaluate(() => checked.options.credentials), 'omit');
  for (const [type, tag] of [['audio','audio'], ['video','video'], ['image','img']]) {
    await article.getByText(`Load ${type}`, { exact: true }).click();
    assert.match(await article.locator(tag).getAttribute('src'), /^https:\/\/owairoawhanau\.co\.nz\//);
  }
  await page.evaluate(() => render({ 'Image URL': 'javascript:alert(1)', 'Video File': '//evil.invalid', 'PDF URL': 'https://user@evil.invalid', 'Audio URL': '/\\evil.invalid', 'Video URL': 'http://example.org' }));
  assert.equal(await article.locator('a,button').count(), 0);
  assert.match(await article.innerText(), /Invalid/);
  await page.evaluate(() => {
    const family = [{ id: 'w', name: 'Main' }, record, { id: 'a', name: 'A' }, { id: 'b', versionName: 'Second', review: 'Approved', visibility: 'Public' }];
    const input = document.querySelector('textarea');
    input.value = 'Live';
    window.pending = {};
    waiataCompare(document.querySelector('#compare'), record, family, () => ({ Kupu: input.value, Meaning: 'Same' }),
      id => new Promise((resolve, reject) => { pending[id] = { resolve, reject }; }));
  });
  const compare = page.locator('#compare');
  await compare.locator('summary').click();
  const select = compare.locator('select');
  assert.deepEqual(await select.locator('option').evaluateAll(nodes => nodes.map(n => n.value)), ['', 'a', 'b']);
  await select.selectOption('a');
  await select.selectOption('b');
  await page.evaluate(() => {
    pending.b.resolve({ id: 'b', fields: { Kupu: 'Overlay', Meaning: 'Same', Notes: 'X'.repeat(200) } });
    pending.a.resolve({ id: 'a', fields: { Kupu: 'Stale' } });
  });
  assert.match(await compare.innerText(), /Overlay/);
  assert.doesNotMatch(await compare.innerText(), /Stale/);
  assert.match(await compare.innerText(), /2 differences/);
  await page.locator('textarea').fill('New live');
  await compare.getByText('New live', { exact: true }).waitFor();
  const [left, right] = await compare.locator('.wp-pair').first().locator(':scope > div').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
  assert.equal(left === right, width === 1280);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await select.selectOption('a');
  await page.evaluate(() => pending.a.reject(new Error('private error')));
  assert.match(await compare.innerText(), /Could not load/);
  assert.doesNotMatch(await compare.innerText(), /Overlay|private error/);
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`presentation ${width} OK`);
}
