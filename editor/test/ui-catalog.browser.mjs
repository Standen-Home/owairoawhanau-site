// Run from editor with Playwright available locally (or via NODE_PATH).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [360, 1280]) await exercise(width);
} finally {
  await browser.close();
}

async function exercise(width) {
  const page = await browser.newPage({ viewport: { width, height: 800 }, offline: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(2000);
  const errors = [], writes = [], reads = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  const groups = [{ id: 'g', name: 'Tōpū' }, { id: 'h', name: 'Second' }];
  const catalog = {
    waiata: [{ id: 'w', name: 'Original', versions: ['Copy'] },
      { id: 'v', name: 'Copy', parentIds: ['w'], parents: ['Original'], groups: ['Tōpū'], review: 'Draft' }],
    groups: [{ ...groups[0], waiata: ['Original'] }],
  };
  const actor = { role: 'editor', email: 'test@example.org' };
  const detail = id => ({ id, kind: { w: 'Waiata', v: 'Version', g: 'Group' }[id],
    name: id, revision: 'r1', status: 'Draft', visibility: 'Unlisted', groups,
    fields: id === 'g' ? { Description: 'Example' } : { Kupu: 'Test\n\n<img>', Groups: ['g'] },
    current: { Kupu: 'Before', Groups: ['h'] }, history: [{ actor: 'Tester', action: 'Saved', at: 'Today', comment: '<note>' }] });
  let release, failSave = false, delayVersion = false, finishVersion;
  const late = new Promise(resolve => { finishVersion = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  let saved = detail('w');
  let releaseCatalog;
  const refreshing = new Promise(resolve => { releaseCatalog = resolve; });
  await page.route('**/*', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (['/', '/app.js', '/styles.css'].includes(path))
      return route.fulfill({ path: 'public' + (path === '/' ? '/index.html' : path) });
    if (path === '/api/resources') return route.fulfill({ json: { actor, resources: [] } });
    if (path === '/api/catalog') {
      if (saved.status === 'Approved') await refreshing;
      return route.fulfill({ json: catalog });
    }
    assert.match(path, /^\/api\/catalog\/[wvg]$/);
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      assert.match(body.key, /^[a-f0-9-]{36}$/);
      if (actor.role !== 'admin') {
        assert.equal(path, '/api/catalog/v');
        assert.equal(body.action, body.revision === 'r1' ? 'save' : 'submit');
        if (body.action === 'save') assert.equal(body.fields.Kupu, 'Edited text');
        else assert.equal(body.revision, 'saved');
        return route.fulfill({ json: { ...detail('v'), fields: { Kupu: 'Edited text', Groups: ['g'] },
          status: body.action === 'save' ? 'Draft' : 'Submitted', revision: 'saved', history: undefined } });
      }
      if (body.action === 'recover') {
        assert.deepEqual(body, { action: 'recover', recovery: 'pending-id', key: body.key });
        return route.fulfill({ json: detail('w') });
      }
      if (path !== '/api/catalog/w') {
        const original = detail(path.at(-1));
        assert.equal(body.action, 'save');
        assert.equal(body.revision, original.revision);
        assert.deepEqual(body.fields, original.id === 'g' ? { Description: 'Updated' } : { Kupu: 'Version text', Groups: ['g'] });
        return route.fulfill({ json: { ...original, fields: body.fields, revision: 'new', message: 'Saved fixture' } });
      }
      if (failSave) {
        failSave = false;
        return route.fulfill({ json: { refreshRequired: true } });
      }
      assert.equal(body.revision, saved.revision);
      writes.push(body);
      if (writes.length === 1) await pending;
      saved = { ...saved, fields: body.fields ?? saved.fields, revision: `r${writes.length + 1}`,
        status: { save: 'Draft', submit: 'Submitted', approve: 'Approved', changes: 'Changes Requested', retry: 'Approved' }[body.action],
        submittedBy: actor.email.toUpperCase(), message: `Done: ${body.action}` };
      if (body.action === 'approve') {
        Object.assign(catalog.waiata[0], { name: 'Renamed', groups: ['Tōpū', 'Second'], review: 'Approved' });
        catalog.waiata[1].parents = ['Renamed'];
      }
      return route.fulfill({ json: saved });
    }
    const record = detail(path.at(-1));
    if (record.id === 'w' && !reads.includes(path)) record.recovery = 'pending-id';
    reads.push(path);
    if (delayVersion && record.id === 'v') await late;
    return route.fulfill({ json: record });
  });
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto('https://fixture.invalid/');
  await page.getByText('No resources found').waitFor();
  for (const role of ['editor', 'approver']) {
    actor.role = role;
    await page.reload();
    await button('Waiata').click();
    await button('Copy').click();
    await button('Open Copy').click();
    await field('Kupu').fill('Edited text');
    await button('Save draft').click();
    await button('Submit for review').click();
    await page.getByText('Submitted for review.').waitFor();
    assert.equal(await button('Approve').count(), 0);
    assert.equal(await button('Request changes').count(), 0);
    await fits();
    await button('Groups').click();
    await button('Open Tōpū').click();
    await page.locator('#record-content').getByText('Example').waitFor();
    assert.equal(await button('Save draft').count(), 0);
  }
  reads.length = 0;
  const logout = page.getByRole('link', { name: 'Sign out' });
  assert.equal(await logout.getAttribute('href'), '/cdn-cgi/access/logout');
  await fits();
  actor.role = 'admin';
  await page.reload();
  await button('Waiata').click();
  await button('Open Original').waitFor();
  assert.equal(await page.locator('#catalog-list article').count(), 1);
  await button('Copy').click();
  await button('Open Copy').waitFor();
  await button('Main').click();
  await button('Open Original').waitFor();
  await field('Search names and related names').fill('topu');
  await page.getByText('Parent waiata: Original').waitFor();
  await button('Open Copy').click();
  assert.equal(await field('Kupu').inputValue(), 'Test\n\n<img>');
  assert.ok(await field('Tōpū').isChecked());
  assert.deepEqual(reads, ['/api/catalog/v']);
  await field('Kupu').fill('Version text');
  await button('Save draft').click();
  await page.getByText('Saved fixture').waitFor();
  await fits();
  await button('Back to catalog').click();
  assert.equal(await field('Search names and related names').inputValue(), 'topu');
  await button('Groups').click();
  await button('Open Tōpū').click();
  assert.equal(await field('Description').inputValue(), 'Example');
  await field('Description').fill('Updated');
  await button('Save draft').click();
  await page.getByText('Saved fixture').waitFor();
  await button('Waiata').click();
  await button('Open Original').click();
  await button('Recover history').waitFor();
  assert.equal(await button('Save draft').count(), 0);
  await button('Recover history').click();
  await field('Kupu').waitFor();
  assert.equal(reads.at(-1), '/api/catalog/w');
  const kupu = field('Kupu');
  await kupu.evaluate(el => el.setSelectionRange(0, 4));
  await button('Bold selection').click();
  assert.equal(await kupu.inputValue(), '**Test**\n\n<img>');
  const preview = page.locator('#kupu-preview');
  assert.equal(await preview.locator('strong').textContent(), 'Test');
  assert.equal(await preview.textContent(), 'Test\n\n<img>');
  assert.equal(await preview.locator('img').count(), 0);
  await button('Bold selection').click();
  assert.equal(await kupu.inputValue(), 'Test\n\n<img>');
  const submit = button('Submit for review');
  await field('Second').check();
  await kupu.fill('New\n\n**Text**');
  assert.ok(await submit.isDisabled());
  await button('Save draft').click();
  await button('Save draft').evaluate(el => el.click());
  assert.ok(await button('Back to catalog').isDisabled());
  assert.ok(await submit.isDisabled());
  release();
  await page.getByText('Done: save').waitFor();
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0], { action: 'save', revision: 'r1', comment: '', key: writes[0].key,
    fields: { Kupu: 'New\n\n**Text**', Groups: ['g', 'h'] } });
  await submit.click();
  await page.getByText('Done: submit').waitFor();
  assert.deepEqual(writes[1], { action: 'submit', revision: 'r2', comment: '', key: writes[1].key });
  const comparison = page.locator('#record-content .comparison-grid section');
  assert.match(await comparison.first().innerText(), /Current[\s\S]*Before[\s\S]*Second/);
  assert.match(await comparison.last().innerText(), /Proposed[\s\S]*New[\s\S]*Tōpū/);
  await page.getByText(/Tester.*Saved.*<note>/).waitFor();
  await fits();
  const approve = button('Approve'), changes = button('Request changes');
  assert.ok(await approve.isDisabled());
  assert.ok(await changes.isDisabled());
  await field('Review comment or self-approval reason').fill('Please revise');
  await changes.click();
  await page.getByText('Done: changes').waitFor();
  assert.equal(writes[2].comment, 'Please revise');
  await button('Save draft').click();
  await page.getByText('Done: save').waitFor();
  await submit.click();
  await page.getByText('Done: submit').waitFor();
  await field('Review comment or self-approval reason').fill('Checked');
  const refresh = page.waitForRequest('**/api/catalog');
  await approve.click();
  await refresh;
  assert.ok(await button('Back to catalog').isDisabled());
  assert.ok(await button('Groups').isDisabled());
  releaseCatalog();
  await page.getByText('Done: approve').waitFor();
  assert.equal(writes.at(-1).comment, 'Checked');
  const retryPublish = button('Retry publish');
  assert.ok(await kupu.isVisible(), 'Approved records allow a new proposal');
  await kupu.fill('Next proposal');
  assert.ok(await retryPublish.isDisabled());
  await kupu.fill(saved.fields.Kupu);
  await retryPublish.click();
  await page.getByText('Done: retry').waitFor();
  assert.equal(writes.at(-1).action, 'retry');
  await fits();
  const approvedRevision = saved.revision;
  await kupu.fill('Next proposal');
  await button('Save draft').click();
  await page.getByText('Done: save').waitFor();
  assert.equal(writes.at(-1).revision, approvedRevision);
  assert.equal(writes.at(-1).fields.Kupu, 'Next proposal');
  assert.ok(await submit.isEnabled());
  await button('Back to catalog').click();
  await page.getByText('Groups: Tōpū, Second').waitFor();
  await button('Copy').click();
  await page.getByText('Parent waiata: Renamed').waitFor();
  assert.equal(await button('Open Original').count(), 0);
  delayVersion = true;
  await button('Open Copy').click();
  await button('Back to catalog').click();
  await button('Main').click();
  await button('Open Renamed').click();
  await kupu.waitFor();
  const response = page.waitForResponse('**/api/catalog/v');
  finishVersion();
  await (await response).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.locator('#record-title').innerText(), 'Waiata: w');
  failSave = true;
  await kupu.fill('Edited');
  await button('Save draft').click();
  await page.getByText(/Refresh to check/).waitFor();
  assert.equal(await kupu.inputValue(), 'Edited');
  await kupu.fill('Test\n\n<img>');
  assert.ok(await submit.isDisabled(), 'failed save invalidates submission even after undo');
  assert.deepEqual(errors, []);
  console.log(width, 'passed');
  await page.close();
}
