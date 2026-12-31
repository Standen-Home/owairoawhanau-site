const screens=[...document.querySelectorAll('.screen')];
const list=document.querySelector('#resource-list');
const reviewList=document.querySelector('#review-list');
const form=document.querySelector('#resource-form');
const saveState=document.querySelector('#save-state');
let resources=[];let current=null;let actor=null;let currentHash='';const operationKeys=new Map();

const show=name=>{screens.forEach(s=>s.classList.toggle('active',s.dataset.screen===name));if(name==='review')renderReview();};
const catalogTabs = [...document.querySelectorAll('[data-go="waiata"], [data-go="groups"]')];
const search = document.querySelector('#catalog-search');
const results = document.querySelector('#catalog-list');
const status = document.querySelector('#catalog-state');
const pages = document.querySelector('#catalog-pages');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const pageSize = 20;
let rows = [], page = 0, generation = 0;

function clearCatalog() {
  clearRecord();
  rows = [];
  results.replaceChildren();
  search.value = '';
  search.disabled = true;
  pages.hidden = true;
  status.textContent = '';
}

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function catalogFamilies() {
  if (catalogKind !== 'waiata') return rows.map(row => [row]);
  const mains = rows.filter(row => !row.parents?.length);
  const families = mains.map(row => [row]);
  for (const row of rows) {
    if (!row.parents?.length) continue;
    // Never guess between duplicate names or hide unresolved versions.
    const matches = families.filter(([main]) => !main.parents?.length && row.parentIds?.includes(main.id));
    if (matches.length === 1 && row.parents.length === 1) matches[0].push(row);
    else families.push([row]);
  }
  return families;
}
const catalogFilter = document.querySelector('#catalog-filter');
const resourceFilter = document.querySelector('#resource-filter');
function statuses(select, values) {
  if (!select.options) return;
  const previous = select.value;
  const options = [...new Set(values.filter(Boolean))].sort();
  select.replaceChildren(new Option('All statuses',''), ...options.map(v => new Option(v,v)));
  select.value = options.includes(previous) ? previous : '';
}
catalogFilter.onchange = () => renderCatalog(0);
function renderCatalog(index) {
  statuses(catalogFilter, rows.map(row => row.review));
  const term = fold(search.value.trim());
  const matchesTerm = row => (!catalogFilter.value || row.review === catalogFilter.value) && Object.values(row).flat().some(name => fold(String(name)).includes(term));
  const matches = catalogFamilies().filter(family => family.some(matchesTerm));
  page = Math.min(index, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  const start = page * pageSize;
  const labels = { parents: 'Parent waiata', versions: 'Versions', groups: 'Groups', waiata: 'Waiata' };
  results.replaceChildren();
  for (const family of matches.slice(start, start + pageSize)) {
    const card = document.createElement('article');
    card.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = family[0].name;
    card.append(heading);
    const panel = node('div');
    const tabs = node('div', null, 'versions');
    if (family.length > 1) {
      tabs.setAttribute('role', 'group');
      tabs.setAttribute('aria-label', `Versions of ${family[0].name}`);
      family.forEach((item, i) => tabs.append(action(i ? item.name : 'Main', () => select(item))));
      card.append(tabs);
    }
    card.append(panel);
    function select(row) {
      [...tabs.children].forEach((button, i) => button.setAttribute('aria-pressed', String(family[i] === row)));
      panel.replaceChildren();
      for (const [key, label] of Object.entries(labels)) {
        if (!row[key]?.length) continue;
        const relation = document.createElement('p');
        relation.textContent = `${label}: ${row[key].join(', ')}`;
        panel.append(relation);
      }
      if (row.review) panel.append(node('span', row.review, 'badge'));
      if (row.id) panel.append(action(`Open ${row.name}`, () => openRecord(row.id)));
    }
    select(family.find(matchesTerm));
    results.append(card);
  }
  status.textContent = matches.length ? `${start + 1}–${start + results.childElementCount} of ${matches.length}` : 'No results found';
  pages.hidden = matches.length <= pageSize;
  previous.disabled = page === 0;
  next.disabled = start + pageSize >= matches.length;
}
search.addEventListener('input', () => renderCatalog(0));
previous.onclick = () => { renderCatalog(page - 1); search.focus(); };
next.onclick = () => { renderCatalog(page + 1); search.focus(); };

let catalogKind;
function openCatalog(button) {
  if (!actor) return;
  catalogFilter.value = '';
  catalogKind = button.dataset.go;
  show('catalog');
  document.querySelector('#catalog-title').textContent = button.textContent;
  return loadCatalog(0);
}
async function loadCatalog(index) {
  const request = generation;
  status.textContent = 'Loading…';
  try {
    const data = await api('/api/catalog');
    if (request !== generation || !actor) return;
    rows = data[catalogKind].sort((a, b) => a.name.localeCompare(b.name, 'mi'));
    renderCatalog(index);
    search.disabled = false;
  } catch {
    if (request !== generation) return;
    rows = [];
    results.replaceChildren();
    pages.hidden = search.disabled = true;
    status.textContent = 'Could not load the catalog. Select the tab to retry.';
  }
}
document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => {
  if (writingRecord) return;
  clearCatalog();
  if (catalogTabs.includes(button)) return openCatalog(button);
  show(button.dataset.go);
}));
window.addEventListener('pagehide', clearCatalog);
const content = document.querySelector('#record-content');
const recordState = document.querySelector('#record-state');
const title = document.querySelector('#record-title');
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function action(label, handler, style) {
  const button = node('button', label, style);
  button.type = 'button';
  button.onclick = handler;
  return button;
}
function addKupuTools(panel, input) {
  const preview = node('div', '', 'card');
  preview.id = 'kupu-preview';
  function update() {
    preview.replaceChildren();
    input.value.split(/\*\*([\s\S]+?)\*\*/g).forEach((part, i) => {
      preview.append(i % 2 ? node('strong', part) : part);
    });
  }
  function toggle() {
    let { selectionStart: start, selectionEnd: end, value } = input;
    input.focus();
    if (start === end) return;
    const selected = value.slice(start, end);
    if (selected.startsWith('**') && selected.endsWith('**') && selected.length > 4) {
      input.setRangeText(selected.slice(2, -2), start, end, 'select');
    } else if (start >= 2 && value.slice(start - 2, start) === '**' && value.startsWith('**', end)) {
      input.setRangeText(selected, start - 2, end + 2, 'select');
    } else {
      input.setRangeText(`**${selected}**`, start, end);
      input.setSelectionRange(start + 2, end + 2);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  panel.append(action('Bold selection', toggle, 'secondary'),
    node('p', 'Select text to toggle **bold**. Line breaks are preserved.'), node('h2', 'Kupu preview'), preview);
  input.addEventListener('input', update);
  update();
}
function workspace(panel, prefix, layout, controls, read, baseline, groups = new Map()) {
  const tabs = node('div', '', 'views');
  const edit = node('div', '', 'editing');
  const jump = node('aside', '', 'jump');
  const sections = node('div');
  const preview = node('div', '', 'preview');
  const changes = node('div', '', 'changes comparison-grid');
  const names = new Map();
  for (const [heading, keys] of Object.entries(layout)) {
    const section = node('section', '', 'block');
    section.id = `${prefix}-${sections.childElementCount}`;
    section.tabIndex = -1;
    section.append(node('h2', heading));
    for (const key of keys) {
      const control = controls.get(key);
      if (!control) continue;
      names.set(key, control.querySelector('legend')?.textContent || control.firstChild.textContent);
      section.append(control);
      if (key === 'Kupu') addKupuTools(section, control.querySelector('textarea'));
      if (key === 'Notes') section.append(node('small', 'Website content, not private notes.'));
      if (key === 'Private Message') section.append(node('small', 'Practice notice for anyone with the unlisted link.'));
      if (key === 'Video File') section.append(node('small', 'Use a hosted video link or site path, not a file on your device.'));
    }
    if (section.childElementCount === 1) continue;
    const link = node('a', heading);
    link.href = '#' + section.id;
    link.onclick = event => { event.preventDefault(); section.focus({preventScroll:true}); section.scrollIntoView(); };
    jump.append(link);
    sections.append(section);
  }
  edit.append(jump, sections);
  panel.replaceChildren(tabs, edit, preview, changes);
  function valueNode(key, value) {
    const out = node('p');
    const text = Array.isArray(value) ? value.map(v => key === 'Groups' ? groups.get(v) || 'Unavailable group' : v).join(', ') : value;
    if (key === 'Kupu' && text) text.split(/\*\*([\s\S]+?)\*\*/g).forEach((s,i) => out.append(i % 2 ? node('strong',s) : s));
    else out.textContent = text || '—';
    return out;
  }
  function showView(view) {
    for (const button of tabs.children) button.setAttribute('aria-pressed', String(button.textContent === view));
    edit.hidden = view !== 'Edit';
    preview.hidden = view !== 'Preview';
    changes.hidden = view !== 'Changes';
    preview.replaceChildren();
    changes.replaceChildren();
    if (!edit.hidden) return;
    const values = read();
    const before = node('section'), after = node('section');
    before.append(node('h2', prefix === 'resource' ? 'When opened' : 'Current'));
    after.append(node('h2', 'Your draft'));
    const labels = prefix === 'resource' && !changes.hidden ? [...names, ['websiteVisibility', 'Website Visibility']] : names;
    for (const [key, label] of labels) {
      if (!preview.hidden && values[key]?.length) preview.append(node('h3', label), valueNode(key, values[key]));
      if (!changes.hidden && JSON.stringify(values[key]) !== JSON.stringify(baseline[key])) {
        before.append(node('h3', label), valueNode(key, baseline[key]));
        after.append(node('h3', label), valueNode(key, values[key]));
      }
    }
    if (!changes.hidden) {
      if (before.childElementCount > 1) changes.append(before, after);
      else changes.append(node('p', 'No changes.'));
    }
  }
  for (const view of ['Edit','Preview','Changes']) tabs.append(action(view, () => showView(view)));
  showView('Edit');
  return showView;
}
function clearRecord() {
  generation++;
  content.replaceChildren();
  title.textContent = recordState.textContent = '';
}
let writingRecord = false;
function lockRecord(value) {
  writingRecord = value;
  document.querySelector('#catalog-back').disabled = value;
  document.querySelectorAll('[data-go]').forEach(button => { button.disabled = value; });
}
document.querySelector('#catalog-back').onclick = () => {
  if (writingRecord) return;
  clearRecord();
  show('catalog');
  search.focus();
};
async function openRecord(id) {
  if (!actor || writingRecord) return;
  clearRecord();
  const ticket = generation;
  const viewer = actor;
  const active = () => ticket === generation && actor === viewer;
  const path = `/api/catalog/${encodeURIComponent(id)}`;
  show('record');
  recordState.textContent = 'Loading…';
  try {
    const record = await api(path);
    if (active()) renderRecord(record, path, active);
  } catch (error) {
    if (active()) recordState.textContent = `Could not open record. ${error.message}`;
  }
}
function renderRecord(record, path, active) {
  title.textContent = `${record.kind}: ${record.name}`;
  title.focus();
  window.scrollTo(0, 0);
  content.replaceChildren(node('p', `${record.status} · Website visibility: ${record.visibility || 'Not set'}`, 'badge'));
  recordState.textContent = record.message || '';
  const admin = actor?.role === 'admin';
  if (!admin && record.kind === 'Group') {
    recordState.textContent = 'Read only · Current content';
    for (const [label, value] of Object.entries(record.fields)) {
      if (label === 'Image URL') continue;
      const text = label === 'Groups'
        ? record.groups.filter(group => value.includes(group.id)).map(group => group.name).join(', ')
        : value;
      const display = node('p', text || '—');
      display.style.whiteSpace = 'pre-wrap';
      content.append(node('h2', label), display);
    }
    return;
  }
  const fieldsPanel = node('div');
  const readers = new Map();
  const controls = new Map();
  content.append(fieldsPanel);
  for (const [name, value] of Object.entries(record.fields)) {
    if (Array.isArray(value)) {
      const set = node('fieldset');
      set.append(node('legend', name));
      const choices = new Map(value.map(id => [id, name === 'Groups' ? 'Unavailable group' : id]));
      if (name === 'Groups') {
        for (const group of record.groups) choices.set(group.id, group.name);
      } else {
        for (const option of record.options?.[name] ?? []) choices.set(option, option);
      }
      const boxes = [];
      for (const [id, text] of choices) {
        const box = node('input');
        box.type = 'checkbox';
        box.value = id;
        box.checked = value.includes(id);
        boxes.push(box);
        const label = node('label');
        label.append(box, text);
        set.append(label);
      }
      readers.set(name, () => boxes.filter(box => box.checked).map(box => box.value));
      controls.set(name, set);
      continue;
    }
    const label = node('label', name);
    const input = node('textarea');
    input.rows = name === 'Kupu' ? 12 : name.endsWith(' URL') || ['Video File','Name','Artist','Version Name','Source'].includes(name) ? 1 : 3;
    input.value = value;
    label.append(input);
    controls.set(name, label);
    readers.set(name, () => input.value);

  }
  const readFields = () => Object.fromEntries([...readers].map(([name, read]) => [name, read()]));
  const snapshot = JSON.stringify(readFields());
  const dirty = () => snapshot !== JSON.stringify(readFields());
  const actions = node('div', '', 'sticky-actions');
  const buttons = new Map();
  function add(label, op, style) {
    const button = action(label, () => send(op), style);
    buttons.set(op, button);
    actions.append(button);
  }
  const groupNames = new Map(record.groups.map(group => [group.id, group.name]));
  function version(label, fields) {
    const section = node('section');
    section.append(node('h3', label));
    for (const [name, value] of Object.entries(fields)) {
      const text = Array.isArray(value) ? value.map(id => name === 'Groups' ? groupNames.get(id) || 'Unavailable group' : id).join(', ') : value;
      section.append(node('h4', name), node('pre', text || '—'));
    }
    return section;
  }
  const comparison = node('div', '', 'comparison-grid');
  comparison.append(version('Current', record.current), version('Proposed (saved)', record.fields));
  if (record.recovery || record.status === 'Submitted') content.append(comparison);
  else workspace(fieldsPanel, 'catalog', {
    [record.kind === 'Version' ? 'Version details' : record.kind === 'Group' ? 'Group details' : 'Shared details']:
      ['Name', 'Artist', 'Version Name', 'Source', 'Kaupapa', 'Description'],
    Classification: ['Category', 'Tags'], Words: ['Kupu', 'Translation', 'Meaning', 'Notes'],
    Audience: ['Groups', 'Private Message'], Media: ['Audio URL', 'Video URL', 'Video File', 'PDF URL', 'Image URL'],
    Website: ['Website Description']
  }, controls, readFields, record.current, groupNames);
  const comment = node('textarea');
  comment.rows = 3;
  const self = !actor.email || !record.submittedBy || actor.email.toLowerCase() === record.submittedBy.toLowerCase();
  if (record.recovery) {
    fieldsPanel.hidden = true;
    content.append(node('p', 'Your change was saved, but its history needs checking. Recover history before editing again. This will not repeat the edit.'));
    add('Recover history', 'recover');
  } else if (!admin && record.status === 'Submitted') {
    fieldsPanel.hidden = true;
    recordState.textContent = 'Submitted for review.';
  } else if (record.status === 'Submitted') {
    fieldsPanel.hidden = true;
    const label = node('label', 'Review comment or self-approval reason');
    label.append(comment);
    content.append(node('p', `Submitted by ${record.submittedBy || 'unknown'}. A comment is required to request changes.`), label);
    if (self) content.append(node('p', 'A reason is required to approve your own submission.'));
    comment.oninput = sync;
    add('Request changes', 'changes', 'secondary danger');
    add('Approve', 'approve');
  } else {
    add('Save draft', 'save');
    if (admin && record.status === 'Approved') add('Retry publish', 'retry', 'secondary');
    if (record.status === 'Draft') add('Submit for review', 'submit', 'secondary');
  }
  if (admin) {
    content.append(node('h2', 'History'));
    for (const event of record.history) {
      content.append(node('p', [event.at, event.actor, event.action, event.comment].filter(Boolean).join(' · ')));
    }
    if (!record.history.length) content.append(node('p', 'No history yet.'));
  }
  content.append(actions);
  let confirmed = true;
  function allowed(op) {
    if ((op === 'changes' || (op === 'approve' && self)) && !comment.value.trim()) return false;
    return !!record.revision && !writingRecord && active() && actions.isConnected &&
      (op === 'save' || (confirmed && !dirty()));
  }
  function sync() {
    for (const [op, button] of buttons) button.disabled = !allowed(op);
  }
  fieldsPanel.oninput = () => {
    recordState.textContent = dirty() ? 'Unsaved changes' : '';
    sync();
  };
  sync();
  let retry;
  async function send(op) {
    if (!allowed(op)) return;
    const payload = op === 'recover' ? { action: op, recovery: record.recovery }
      : { action: op, revision: record.revision, comment: comment.value.trim() };
    if (op === 'save') {
      confirmed = false;
      payload.fields = readFields();
    }
    const body = JSON.stringify(payload);
    if (retry?.body !== body) retry = { body, key: key() };
    lockRecord(true);
    sync();
    comment.disabled = fieldsPanel.inert = true;
    recordState.textContent = 'Saving…';
    try {
      const result = await api(path, { method: 'POST', headers: { 'Idempotency-Key': retry.key },
        body: JSON.stringify({ ...payload, key: retry.key }) });
      if (!active()) return;
      if (result.id !== record.id || !result.revision) throw new Error('Reopen the record to check the result.');
      if (op === 'approve') {
        // Approval can change names and relationships on other cards too.
        await loadCatalog(page);
        if (!active()) return;
      } else {
        const row = rows.find(item => item.id === result.id);
        if (row) {
          row.review = result.status;
          renderCatalog(page);
        }
      }
      lockRecord(false);
      renderRecord(result, path, active);
    } catch (error) {
      if (active()) recordState.textContent = `Could not complete action. ${error.message}`;
    } finally {
      if (writingRecord) lockRecord(false);
      comment.disabled = fieldsPanel.inert = false;
      sync();
    }
  }
}

const key=()=>crypto.randomUUID();
async function api(path, options = {}) {
  const operation = `${options.method || 'GET'}:${path}`;
  // Saving clears submission even when the publication hash stays the same.
  // Discard superseded retries before fetch, since a response can be lost.
  if (options.method === 'PATCH') operationKeys.delete(`POST:${path}/submit`);
  if (options.method === 'POST' && path.endsWith('/submit')) {
    operationKeys.delete(`PATCH:${path.slice(0, -'/submit'.length)}`);
  }
  let retry = operationKeys.get(operation);
  if (options.body && retry?.body !== options.body) {
    retry = { body: options.body, key: key() };
    operationKeys.set(operation, retry);
  }
  const response = await fetch(path, { ...options, headers: {
    ...(options.body ? { 'Content-Type': 'application/json', 'Idempotency-Key': retry.key } : {}),
    ...options.headers,
  } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Something went wrong');
  if (data.refreshRequired) throw new Error('Refresh to check the result before retrying');
  if (options.body && operationKeys.get(operation) === retry) operationKeys.delete(operation);
  return data;
}
function escape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function renderCards(items=resources){list.innerHTML=items.map(item=>`<article class="card"><h2>${escape(item.name||'Untitled resource')}</h2><p>${escape(item.summary||'No summary yet')}</p><span class="badge">${escape(item.reviewStatus||'Draft')}</span><button type="button" data-edit="${escape(item.id)}">Edit</button></article>`).join('');list.querySelectorAll('[data-edit]').forEach(button=>button.addEventListener('click',()=>openResource(button.dataset.edit)));document.querySelector('#list-state').textContent=items.length?`${items.length} resource${items.length===1?'':'s'}`:'No resources found';}
async function load() {
  try {
    const data = await api('/api/resources');
    resources = data.resources;
    actor = data.actor;
    statuses(resourceFilter, resources.map(item => item.reviewStatus || 'Draft'));
    filterResources();
  } catch (error) {
    actor = null;
    document.querySelector('#list-state').textContent = `Could not load resources. ${error.message}`;
  }
  catalogTabs.forEach(button => { button.hidden = !actor; });
  if (!actor) clearCatalog();
}
const visibility = document.querySelector('#visibility');
const visibilityWrap = document.querySelector('#visibility-wrap');
const savedVisibility = document.querySelector('#saved-visibility');
let proposalVisibility;
function renderVisibility(value) {
  proposalVisibility = value;
  savedVisibility.hidden = !value;
  savedVisibility.textContent = value ? `Saved proposal visibility: ${value}` : '';
  const show = actor?.role === 'admin' && value === '';
  visibilityWrap.hidden = !show;
  visibility.disabled = !show;
  visibility.value = '';
}
function draftBody() {
  const choice = !visibilityWrap.hidden && visibility.value;
  return JSON.stringify({ fields: fields(), ...(choice ? { websiteVisibility: choice } : {}) });
}
let resourceRequest = 0;
async function openResource(id) {
  const request = ++resourceRequest;
  current = confirmedBody = null;
  document.querySelector('#edit-title').textContent = 'Edit resource';
  renderVisibility();
  const panel = document.querySelector('#resource-fields');
  panel.hidden = true;
  saveState.textContent = 'Loading…';
  show('edit');
  try {
    const data = await api(`/api/resources/${encodeURIComponent(id)}?view=edit`);
    if (request !== resourceRequest) return;
    const controls = new Map();
    for (const name of Object.keys(fields())) {
      const control = form.elements.namedItem(name);
      const value = data.fields[name] ?? '';
      control.value = Array.isArray(value) ? value.join(', ') : value;
      if (control.closest) controls.set(name, control.closest('label'));
    }
    renderVisibility(data.proposed?.websiteVisibility);
    if (controls.size) {
      const readResource = () => ({ ...fields(), websiteVisibility: visibility.value || proposalVisibility });
      const select = workspace(panel, 'resource', {
        'Resource details': ['name','englishTitle','summary'], Content: ['websiteBodyMarkdown'],
        Website: ['websiteDescription','keywords','tags']
      }, controls, readResource, readResource());
      visibility.onchange = () => {
        if (!panel.querySelector('.changes').hidden) select('Changes');
      };
      form.elements.namedItem('name').oninvalid = () => select('Edit');
      document.querySelector('#edit-title').textContent = data.fields.name || 'Edit resource';
    }
    panel.hidden = false;
    current = data;
    currentHash = data.hash;
    confirmedBody = draftBody();
    saveState.textContent = 'No unsaved changes';
  } catch (error) {
    if (request === resourceRequest) saveState.textContent = `Could not load this resource. ${error.message}`;
  }
}
const fields=()=>({name:form.name.value,englishTitle:form.englishTitle.value,summary:form.summary.value,websiteDescription:form.websiteDescription.value,keywords:form.keywords.value,tags:form.tags.value.split(',').map(v=>v.trim()).filter(Boolean),websiteBodyMarkdown:form.websiteBodyMarkdown.value});
let confirmedBody = null;
form.addEventListener('input',()=>saveState.textContent='Unsaved changes');
const saveButton = document.querySelector('#save');
const submitButton = document.querySelector('#submit');
let saving = false;
function setSaving(value) {
  saving = value;
  visibility.disabled = value || visibilityWrap.hidden;
  saveButton.disabled = value;
  submitButton.disabled = value;
}
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!current || saving) return;
  const resource = current;
  const body = draftBody();
  saveState.textContent = 'Saving…';
  confirmedBody = null;
  setSaving(true);
  try {
    const result = await api(`/api/resources/${encodeURIComponent(resource.id)}`, { method: 'PATCH', body });
    if (resource !== current) return;
    const edited = body !== draftBody();
    const choice = JSON.parse(body).websiteVisibility;
    if (choice) renderVisibility(choice);
    if (edited) {
      saveState.textContent = 'Unsaved changes';
      return;
    }
    confirmedBody = draftBody();
    currentHash = result.hash;
    saveState.textContent = 'Saved — under review';
    await load();
  } catch (error) {
    if (resource !== current) return;
    saveState.textContent=`Could not save. ${error.message}. Your changes are still here.`;
  } finally {
    setSaving(false);
  }
});
submitButton.addEventListener('click', async () => {
  if (!current || saving) return;
  const resource = current;
  const body = draftBody();
  if (!currentHash || confirmedBody !== body) {
    saveState.textContent = 'Save your changes first, then submit for review.';
    return;
  }
  setSaving(true);
  saveState.textContent = 'Submitting…';
  try {
    await api(`/api/resources/${encodeURIComponent(resource.id)}/submit`, {
      method: 'POST', body: JSON.stringify({ expectedHash: currentHash }),
    });
    if (resource !== current) return;
    saveState.textContent = body === draftBody()
      ? 'Submitted for review' : 'Saved version submitted. Newer changes are unsaved.';
    await load();
  } catch (error) {
    if (resource === current) saveState.textContent = `Could not submit. ${error.message}. Your changes are still here.`;
  } finally {
    setSaving(false);
  }
});
function filterResources() {
  const query = (document.querySelector('#search').value || '').toLocaleLowerCase();
  renderCards(resources.filter(item => (!resourceFilter.value || (item.reviewStatus || 'Draft') === resourceFilter.value) &&
    `${item.name} ${item.englishTitle} ${item.summary}`.toLocaleLowerCase().includes(query)));
}
resourceFilter.onchange = filterResources;
document.querySelector('#search').addEventListener('input', filterResources);
function renderReview(){const queue=resources.filter(item=>item.reviewStatus==='Under Review'&&item.submitted);document.querySelector('#review-state').textContent=queue.length?`${queue.length} awaiting review`:'Nothing is waiting for review';reviewList.innerHTML=queue.map(item=>`<article class="card"><h2>${escape(item.name)}</h2><p>${escape(item.summary)}</p><button type="button" data-review="${escape(item.id)}">Review changes</button></article>`).join('');reviewList.querySelectorAll('[data-review]').forEach(button=>button.addEventListener('click',()=>openReview(button.dataset.review)));}
async function openReview(id) {
  try {
    const data = await api(`/api/resources/${encodeURIComponent(id)}`);
    current = data;
    currentHash = data.hash;
    reviewList.hidden = true;
    document.querySelector('#comparison').hidden = false;
    document.querySelector('#comparison-title').textContent = data.fields.name || 'Review changes';
    document.querySelector('#proposed-version').textContent = formatVersion('Proposed', data.proposed);
    document.querySelector('#current-version').textContent = data.approved
      ? formatVersion('Current website', data.approved) : 'This resource has no approved website version yet.';
    document.querySelector('#review-action-state').textContent = '';
    document.querySelector('#approval-reason').value = '';
    document.querySelector('#review-comment').value = '';
    const selfApproval = actor?.role === 'admin' && actor.email &&
      actor.email.toLowerCase() === data.submission?.email?.toLowerCase();
    document.querySelector('#approval-reason-wrap').hidden = !selfApproval;
  } catch (error) {
    document.querySelector('#review-state').textContent = `Could not open this proposal. ${error.message}`;
  }
}
function formatVersion(label, { websiteVisibility, ...details }) {
  return `${label} visibility: ${websiteVisibility || 'Not set'}\n\n${format(details)}`;
}
const format=value=>Object.entries(value).map(([name,text])=>`${name.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())}\n${Array.isArray(text)?text.join(', '):text||'—'}`).join('\n\n');
document.querySelector('#close-comparison').addEventListener('click',()=>{document.querySelector('#comparison').hidden=true;reviewList.hidden=false;});
async function decision(action,payload){const state=document.querySelector('#review-action-state');state.textContent='Saving decision…';try{await api(`/api/resources/${encodeURIComponent(current.id)}/${action}`,{method:'POST',body:JSON.stringify(payload)});state.textContent=action==='approve'?'Approved':'Changes requested';document.querySelector('#comparison').hidden=true;reviewList.hidden=false;await load();renderReview();}catch(error){state.textContent=`Could not save the decision. ${error.message}`;}}
document.querySelector('#request-changes').addEventListener('click',()=>decision('request-changes',{expectedHash:currentHash,comment:document.querySelector('#review-comment').value}));
document.querySelector('#approve').addEventListener('click',()=>decision('approve',{expectedHash:currentHash,reason:document.querySelector('#approval-reason').value}));
load();
// Tēnā koutou — preserve Unicode and macrons end to end.
