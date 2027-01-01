import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  for (const width of [360, 1280]) await exercise(width);
} finally { await browser.close(); }

async function exercise(width) {
  const page = await browser.newPage({ viewport: {width, height:800}, offline:true, serviceWorkers:'block' });
  page.setDefaultTimeout(2500);
  const errors = [], posts = [];
  page.on('pageerror', error => errors.push(error.message));
  const actor = {role:'editor', email:'a@example.org'};
  const main = {id:'w', name:'Song', versions:['Tahi','Rūa'], review:'Current', visibility:'Public'};
  const child = (id, versionName) => ({id, versionName, name:'Song', parents:['Song'], parentIds:['w'], review:'Draft', visibility:'Unlisted'});
  const waiata = [main, child('a','Tahi'), child('b','Rūa')];
  const revisions = {}, saved = {};
  const notes = 'one\r\ntwo\rthree';
  let checks = 0;
  await page.route('**/*', route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (['/', '/app.js', '/presentation.js', '/presentation.css', '/styles.css'].includes(path))
      return route.fulfill({path:'public' + (path === '/' ? '/index.html' : path)});
    if (path === '/api/resources') return route.fulfill({json:{actor, resources:[]}});
    if (path === '/api/catalog') return route.fulfill({json:{waiata, groups:[]}});
    const id = path.split('/').pop(), row = waiata.find(item => item.id === id);
    assert.ok(row, path);
    if (req.method() === 'POST') {
      const body = req.postDataJSON();
      assert.ok(body.key && body.key === req.headers()['idempotency-key']);
      if (body.action === 'recover') {
        if (row.recovery === 'missing') {
          assert.equal(body.recovery, 'missing');
          checks++;
          if (!body.confirmAbsent) return route.fulfill({json:{id,action:'check',absence:'nonce'}});
          assert.equal(body.confirmAbsent,'nonce');
          delete row.recovery;
          return route.fulfill({json:{id,action:'absent'}});
        }
        assert.deepEqual(Object.keys(body).sort(), ['action','key','recovery']);
        assert.equal(body.recovery, row.recovery);
        delete row.recovery;
        const action = body.recovery;
        if (action === 'approve') {
          Object.assign(row, {visibility:'Unlisted', review:'Approved', versionName:'Restored'});
          return route.fulfill({json:{...row, action, kind:'Version', status:'Approved', revision:'new', message:'Retry publish',
            current:{Kupu:id}, fields:{Kupu:id}, groups:[], history:[]}});
        }
        if (action === 'save') return route.fulfill({json:{...row, kind:'Version', status:'Draft', revision:'remote',
          current:{Kupu:id}, fields:{Kupu:'remote edit'}, groups:[], history:[]}});
        if (action === 'archive') {
          Object.assign(row, {visibility:'Draft', review:'Approved'});
          return route.fulfill({json:{id, action, publication:{dispatched:false}}});
        }
        waiata.push(child(action, 'Recovered ' + action));
        return route.fulfill({json:{id:action, action}});
      }
      assert.equal(body.revision, revisions[id] || 'r1');
      posts.push({id, ...body});
      if (['create','duplicate'].includes(body.action)) {
        const next = 'v' + posts.length;
        assert.deepEqual(Object.keys(body).sort(), ['action','key','revision','versionName']);
        waiata.push(child(next, body.versionName));
        return route.fulfill({json:{id:next}});
      }
      if (body.action === 'archive') {
        Object.assign(row, {visibility:'Draft', review:'Approved'});
        return route.fulfill({json:{id, action:'archive', publication:{dispatched:false}}});
      }
      if (body.action === 'approve') {
        row.review = 'Approved';
        row.visibility = body.visibility;
        return route.fulfill({json:{...row, kind:'Version', status:row.review, revision:'new', fields:{Kupu:'OK'}, current:{}, groups:[], history:[]}});
      }
      assert.equal(body.action, 'save');
      saved[id] = body.fields;
      revisions[id] = 'saved';
    }
    const current = id === 'w' ? {Name:'Song'} : {Kupu:id, 'Version Name':row.versionName, Notes:notes};
    return route.fulfill({json:{...row, kind:id === 'w' ? 'Waiata' : 'Version', status:row.review,
      initialChild:id.startsWith('v') && !saved[id], revision:revisions[id] || 'r1', current, fields:saved[id] || current, groups:[], history:[]}});
  });
  const button = name => page.getByRole('button', {name, exact:true});
  const click = name => button(name).click();
  const kupu = page.getByLabel('Kupu', {exact:true});
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const warning = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', {cancelable:true})));
  await page.goto('https://fixture.invalid/');
  await click('Waiata');
  const search = page.locator('#catalog-search');
  await search.fill('rua');
  await button('Open Rūa').waitFor();
  assert.match(await page.locator('#catalog-state').innerText(), /1 waiata.*1 matching version\b/i);
  await click('Open Rūa');
  await kupu.waitFor();
  assert.equal(await page.locator('#record-title').innerText(), 'Waiata: Song');
  const tabs = page.locator('#record-content .versions');
  assert.match(await tabs.innerText(), /Review: Draft[\s\S]*Website visibility: Unlisted/);
  assert.ok(await button('Submit for review').isEnabled());
  const note = page.getByLabel('Notes',{exact:true});
  await note.fill('changed');
  assert.ok(await button('Submit for review').isDisabled());
  await note.fill('one\ntwo\nthree');
  assert.ok(await button('Submit for review').isEnabled());
  await kupu.fill('local B');
  await click('Preview');
  await page.locator('.wp-kupu').filter({hasText:'local B'}).waitFor();
  await click('Changes');
  await click('Tahi');
  assert.equal(await kupu.inputValue(), 'a');
  await kupu.fill('local A');
  await page.getByText('Compare versions').click();
  await page.getByLabel('Compare with').selectOption('b');
  await page.locator('.wp-compare').getByText('local B').waitFor();
  await fits();
  await click('Save draft');
  await button('Submit for review').waitFor();
  await page.waitForFunction(() => !document.querySelector('.sticky-actions button').disabled);
  assert.equal(posts[0].fields.Kupu, 'local A');
  assert.equal(posts[0].fields.Notes, notes);
  await click('Back to catalog');
  assert.ok(await warning());
  await click('Open Rūa');
  assert.equal(await kupu.inputValue(), 'local B');
  assert.ok(await button('Submit for review').isDisabled());
  await click('Main page');
  await page.getByText(/shared across all versions/i).waitFor();
  revisions.b = 'remote';
  waiata[2].recovery = 'save';
  await click('Rūa');
  assert.ok(await button('Recover history').isEnabled());
  await click('Recover history');
  await kupu.waitFor();
  assert.ok(await warning());
  assert.match(await page.locator('#record-content details pre').first().textContent(), /local B/);
  await page.getByText(/revision changed/i).waitFor();
  assert.equal(await kupu.inputValue(), 'remote edit');
  assert.ok(await button('Save draft').isDisabled());
  await click('Discard unsaved changes');
  assert.equal(await warning(), false);
  await click('Main page');
  const dialog = value => page.once('dialog', d => value === null ? d.dismiss() : d.accept(value));
  dialog('Three');
  await click('Add version');
  await button('Three').waitFor();
  assert.ok(await button('Submit for review').isDisabled());
  await page.getByText(/Save draft before/i).waitFor();
  assert.equal(posts.at(-1).id, 'w');
  assert.equal(posts.at(-1).action, 'create');
  assert.equal(await button('Archive version').count(), 0);
  await kupu.fill('not saved');
  assert.ok(await button('Duplicate').isDisabled());
  await kupu.fill('v2');
  dialog('Four');
  await click('Duplicate');
  await button('Four').waitFor();
  assert.equal(posts.at(-1).id, 'v2');
  assert.equal(posts.at(-1).action, 'duplicate');
  assert.ok(await button('Submit for review').isDisabled());
  actor.role = 'admin';
  waiata.at(-1).review = 'Current';
  Object.assign(waiata[2], {review:'Submitted', visibility:'Draft'});
  await page.reload();
  await button('Waiata').waitFor();
  await click('Review queue');
  await click('Review Song · Rūa');
  await page.getByLabel('Review comment or self-approval reason').fill('Checked');
  dialog(null);
  await click('Approve and publish unlisted');
  assert.equal(posts.length, 3);
  dialog('');
  await click('Approve and publish unlisted');
  await button('Retry publish').waitFor();
  assert.equal(posts.at(-1).visibility, 'Unlisted');
  await click('Four');
  dialog('  ');
  await click('Archive version');
  assert.equal(posts.length, 4);
  page.once('dialog', async d => { dialog(''); await d.accept('Superseded'); });
  await click('Archive version');
  await button('Retry publish').waitFor();
  assert.equal(posts.at(-1).comment, 'Superseded');
  assert.equal(posts.at(-1).id, 'v3');
  assert.match(await button('Four').innerText(), /Website visibility: Draft/);
  const archiveWarning = page.getByText(/website may still be live.*retry publish/i);
  await archiveWarning.waitFor();
  waiata[1].recovery = 'archive';
  await click('Tahi');
  await click('Recover history');
  await button('Retry publish').waitFor();
  await archiveWarning.waitFor();
  assert.match(await button('Tahi').innerText(), /Website visibility: Draft/);
  await click('Three');
  await click('Save draft');
  await page.locator('#record-content .sticky-actions button:enabled').filter({hasText:'Submit for review'}).waitFor();
  for (const [source, tab, action] of [[main,'Main page','create'], [waiata[1],'Tahi','duplicate']]) {
    source.recovery = action;
    await click(tab);
    await click('Recover history');
    await button('Recovered ' + action).waitFor();
    assert.equal(await kupu.inputValue(), action);
  }
  main.recovery = 'missing';
  await click('Main page');
  dialog(null);
  await click('Recover history');
  await page.getByText(/no version found/i).waitFor();
  assert.equal(checks,1);
  dialog('');
  await click('Recover history');
  await button('Add version').waitFor();
  assert.equal(checks,3);
  await page.getByText(/no creation retried/i).waitFor();
  waiata[1].recovery = 'approve';
  await click('Tahi');
  await click('Recover history');
  await button('Restored').waitFor();
  assert.match(await page.locator('#record-state').innerText(), /Retry publish/);
  await click('Four');
  await kupu.fill('conflicting edit');
  await page.route('**/api/catalog/v3', route => route.fulfill({status:409, json:{error:'Revision conflict'}}), {times:1});
  await click('Save draft');
  await page.getByText(/Revision conflict/).waitFor();
  assert.ok(await button('Save draft').isDisabled());
  assert.ok(await warning());
  await fits();
  assert.deepEqual(errors, []);
  console.log(width, 'versions passed');
  await page.close();
}
