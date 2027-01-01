const screens=[...document.querySelectorAll('.screen')];
const list=document.querySelector('#resource-list');
const reviewList=document.querySelector('#review-list');
const form=document.querySelector('#resource-form');
const saveState=document.querySelector('#save-state');
let resources=[];let current=null;let actor=null;let currentHash='';const operationKeys=new Map();

const show=name=>{
  screens.forEach(s=>s.classList.toggle('active',s.dataset.screen===name));
  const current = ['catalog','record'].includes(name) ? catalogKind : name === 'edit' ? 'list' : name;
  document.querySelectorAll('header [data-go]').forEach(button => {
    if (button.dataset.go === current) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  if(name==='review')renderReview();
};
const catalogTabs = [...document.querySelectorAll('[data-go="waiata"], [data-go="groups"]')];
const search = document.querySelector('#catalog-search');
const results = document.querySelector('#catalog-list');
const status = document.querySelector('#catalog-state');
const pages = document.querySelector('#catalog-pages');
const previous = document.querySelector('#previous');
const next = document.querySelector('#next');
const pageSize = 20;
let rows = [], page = 0, generation = 0;
const drafts = new Map();
const identity = user => JSON.stringify([user?.email, user?.role]);
const draftKey = id => JSON.stringify([identity(actor), id]);
const versionName = row => row.versionName?.trim() || row.name;
window.addEventListener('beforeunload', event => {
  if (!drafts.size && !writingRecord) return;
  event.preventDefault();
  event.returnValue = true;
});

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
  const matchesTerm = row => (!catalogFilter.value || row.review === catalogFilter.value) &&
    [row.name, row.versionName, row.parents, row.groups, row.waiata, row.visibility, row.review].flat()
      .some(name => name && fold(name).includes(term));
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
      family.forEach((item, i) => tabs.append(action(i ? versionName(item) : 'Main', () => select(item))));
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
      if (row.review) panel.append(node('span', `Review: ${row.review}`, 'badge'));
      if (catalogKind === 'waiata') panel.append(node('span', `Website visibility: ${row.visibility || 'Not set'}`, 'badge'));
      if (row.id) panel.append(action(`Open ${row.parents?.length ? versionName(row) : row.name}`, () => openRecord(row.id)));
    }
    select(family.find(matchesTerm));
    results.append(card);
  }
  status.textContent = matches.length ? `${start + 1}–${start + results.childElementCount} of ${matches.length}` : 'No results found';
  if (matches.length && catalogKind === 'waiata') {
    const count = matches.flat().filter(row => row.parents?.length && matchesTerm(row)).length;
    status.textContent += ` waiata · ${count} matching version${count === 1 ? '' : 's'}`;
  }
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
window.addEventListener('pagehide', () => {
  drafts.clear();
  operationKeys.clear();
  reviewList.replaceChildren();
  clearCatalog();
});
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
function workspace(panel, prefix, layout, controls, read, baseline, groups = new Map(), record) {
  const tabs = node('div', '', 'views');
  const edit = node('div', '', 'editing');
  const jump = node('aside', '', 'jump');
  const toggle = action('Jump to section', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'));
  }, 'secondary');
  toggle.setAttribute('aria-expanded','false');
  jump.append(node('strong','On this page'), toggle);
  const sections = node('div');
  const preview = node('div', '', 'preview');
  const changes = node('div', '', 'changes comparison-grid');
  const names = new Map();
  for (const [heading, keys] of Object.entries(layout)) {
    const section = node('section', '', 'block');
    section.id = `${prefix}-${sections.childElementCount}`;
    section.tabIndex = -1;
    section.append(node('h2', heading));
    if (['Version details','Shared details','Resource details'].includes(heading)) section.classList.add('short-fields');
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
    link.onclick = event => {
      event.preventDefault();
      toggle.setAttribute('aria-expanded','false');
      section.focus({preventScroll:true});
      section.scrollIntoView();
    };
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
    for (const button of tabs.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.textContent === view));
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
    if (!preview.hidden && record?.kind === 'Version') window.waiataPreview?.(preview, record, values);
    if (!changes.hidden) {
      if (before.childElementCount > 1) changes.append(before, after);
      else changes.append(node('p', 'No changes.'));
    }
  }
  for (const view of ['Edit','Preview','Changes']) {
    const button = action(view, () => showView(view));
    button.dataset.view = view;
    tabs.append(button);
  }
  showView('Edit');
  return showView;
}
function clearRecord() {
  generation++;
  content.replaceChildren();
  title.textContent = recordState.textContent = '';
  document.querySelector('#record-badge').textContent = '';
  document.querySelector('#catalog-back').textContent = '← Back to catalog';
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
async function openRecord(id, notice = '') {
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
    if (record.id !== id) throw new Error('Unexpected record.');
    if (active()) {
      renderRecord(record, path, active);
      if (notice) recordState.textContent = notice;
    }
  } catch (error) {
    if (active()) recordState.textContent = `${notice} Could not open record. ${error.message}`.trim();
  }
}
function renderRecord(record, path, active) {
  const isVersion = record.kind === 'Version';
  const family = catalogFamilies().find(items => items.some(row => row.id === record.id)) || [record];
  title.textContent = isVersion ? family[0].parents?.[0] || family[0].name : record.name;
  document.querySelector('#catalog-back').textContent = record.kind === 'Group' ? '← Groups / Group' :
    isVersion ? '← Waiata / Version' : '← Waiata / Main page';
  const badge = document.querySelector('#record-badge');
  const visibilityLabel = record.visibility === 'Draft' ? 'Website draft' : record.visibility || 'Not set';
  badge.textContent = `${record.status || 'Current'} · ${visibilityLabel}`;
  badge.title = `Review: ${record.status || 'Current'} · Website visibility: ${record.visibility || 'Not set'}`;
  title.focus();
  window.scrollTo(0, 0);
  content.replaceChildren();
  const cacheKey = draftKey(record.id);
  const draft = drafts.get(cacheKey);
  const stale = draft && (!record.revision || draft.revision !== record.revision || record.recovery || record.status === 'Submitted');
  const host = node('div');
  if (record.kind !== 'Group') {
    const tabs = node('div', '', 'versions');
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', 'Waiata pages');
    for (const row of family) {
      const selected = row.id === record.id;
      const label = row.parents?.length || (selected && isVersion) ? versionName(row) : 'Main page';
      const tab = action(label, () => { if (!selected && active()) openRecord(row.id); });
      tab.setAttribute('aria-label', label);
      tab.setAttribute('aria-pressed', String(selected));
      tab.title = selected ? badge.title : `Review: ${row.review || 'Current'} · Website visibility: ${row.visibility || 'Not set'}`;
      tab.setAttribute('aria-description', tab.title);
      if (!selected && drafts.has(draftKey(row.id))) tab.append(node('small', 'Unsaved changes'));
      tabs.append(tab);
    }
    content.append(tabs, node('p', isVersion ? 'Changes affect only this version.' : 'These details are shared across all versions.', 'scope'), host);
    const selected = tabs.querySelector('[aria-pressed=true]');
    if (selected) tabs.scrollLeft = selected.offsetLeft;
  }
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
  if (stale) {
    const old = node('details');
    old.append(node('summary', 'Copy your unsaved changes'), node('pre', JSON.stringify(draft.fields, null, 2)));
    content.append(node('p', 'The revision changed. Copy your unsaved changes before discarding them.'), old,
      action('Discard unsaved changes', () => {
        if (!active() || writingRecord) return;
        drafts.delete(cacheKey);
        openRecord(record.id);
      }, 'secondary danger'));
    fieldsPanel.inert = true;
  }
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
        box.checked = (!stale && draft ? draft.fields[name] : value).includes(id);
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
    input.rows = name === 'Kupu' ? 12 : name.endsWith(' URL') || ['Video File','Name','Artist','Version Name','Source','Kaupapa'].includes(name) ? 1 : 3;
    input.placeholder = name === 'Kupu' ? 'Enter kupu here, keeping the line breaks…' : `Add ${name.toLowerCase()}…`;
    input.value = !stale && draft ? draft.fields[name] : value;
    label.append(input);
    controls.set(name, label);
    // Textareas expose LF, even when the stored value uses CR or CRLF.
    const normalized = value.replace(/\r\n?/g, '\n');
    readers.set(name, () => input.value === normalized ? value : input.value);

  }
  const readFields = () => Object.fromEntries([...readers].map(([name, read]) => [name, read()]));
  const snapshot = JSON.stringify(record.fields);
  const dirty = () => snapshot !== JSON.stringify(readFields());
  const actions = node('div', '', 'sticky-actions');
  const buttons = new Map();
  function add(label, op, style, target = actions) {
    const button = action(label, () => send(op), style);
    buttons.set(op, button);
    target.append(button);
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
  }, controls, readFields, record.current, groupNames, record);
  if (isVersion) {
    const loadVersion = async id => {
      const other = await api(`/api/catalog/${encodeURIComponent(id)}`);
      if (!active() || other.id !== id || other.kind !== 'Version') throw new Error('Unexpected version');
      const local = drafts.get(draftKey(id));
      return local && local.revision === other.revision && !other.recovery && other.status !== 'Submitted'
        ? { ...other, fields: local.fields } : other;
    };
    window.waiataCompare?.(host, record, family, readFields, loadVersion);
  }
  const comment = node('textarea');
  const publishUnlisted = isVersion && record.visibility === 'Draft' && record.status === 'Submitted' && admin;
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
    if (publishUnlisted) content.append(node('p', 'Approval publishes this version as Unlisted. Anyone with the link can view it.'));
    add(publishUnlisted ? 'Approve and publish unlisted' : 'Approve', 'approve');
  } else {
    if (isVersion || record.kind === 'Waiata') {
      const tools = node('div', '', 'version-actions');
      if (isVersion) {
        const views = fieldsPanel.querySelector('.views');
        const more = action('More', () => {
          host.hidden = !host.hidden;
          more.setAttribute('aria-expanded', String(!host.hidden));
        }, 'more');
        host.hidden = true;
        host.id = 'version-options';
        more.setAttribute('aria-controls',host.id);
        more.setAttribute('aria-expanded','false');
        if (stale) host.before(more);
        else {
          views.append(more);
          views.after(host);
        }
        host.prepend(node('p',badge.title), tools);
        host.onkeydown = event => {
          if (event.key === 'Escape') { more.click(); more.focus(); }
        };
        add('Duplicate', 'duplicate', 'secondary', tools);
        if (admin && ['Current','Approved'].includes(record.status) && record.visibility !== 'Draft') {
          add('Archive version', 'archive', 'secondary danger', tools);
        }
        tools.append(node('small', 'Duplicate copies the saved original, not pending edits.'));
      } else {
        add('Add version', 'create', 'secondary', content.querySelector('.versions'));
        const create = buttons.get('create');
        create.setAttribute('aria-label','Add version');
        create.title = 'Add version';
        create.textContent = '+';
      }
    }
    const draftState = node('span', '', 'state');
    actions.append(draftState);
    const updateState = () => {
      draftState.textContent = stale ? 'Check unsaved changes' : dirty() ? 'Unsaved changes' :
        `${record.status || 'Current'} · No unsaved changes`;
    };
    fieldsPanel.addEventListener('input',updateState);
    updateState();
    add('Save draft', 'save', 'secondary');
    if (record.initialChild) content.append(node('p', 'Choose Save draft before submitting this new version for review.'));
    if (admin && record.status === 'Approved') add('Retry publish', 'retry', 'secondary');
    if (record.status === 'Draft') add('Submit for review', 'submit');
  }
  if (admin) {
    content.append(node('h2', 'History'));
    for (const event of record.history) {
      content.append(node('p', [event.at, event.actor, event.action, event.comment].filter(Boolean).join(' · ')));
    }
    if (!record.history.length) content.append(node('p', 'No history yet.'));
  }
  content.append(actions);
  let confirmed = true, conflict = false;
  function allowed(op) {
    if ((op === 'changes' || (op === 'approve' && self)) && !comment.value.trim()) return false;
    if (op === 'submit' && record.initialChild) return false;
    if (stale && op !== 'recover') return false;
    return !conflict && !!record.revision && !writingRecord && active() && actions.isConnected &&
      (op === 'save' || (confirmed && !dirty()));
  }
  function sync() {
    for (const [op, button] of buttons) button.disabled = !allowed(op);
  }
  fieldsPanel.oninput = event => {
    if (host.contains(event.target)) return;
    if (!active() || !actions.isConnected || stale || writingRecord) return;
    if (dirty()) drafts.set(cacheKey, {revision:record.revision, fields:readFields()});
    else drafts.delete(cacheKey);
    if (!conflict) recordState.textContent = dirty() ? 'Unsaved changes' : '';
    sync();
  };
  sync();
  if (draft && !stale) recordState.textContent = 'Unsaved changes';
  let retry;
  async function send(op) {
    if (!allowed(op)) return;
    let payload = op === 'recover' ? { action: op, recovery: record.recovery }
      : { action: op, revision: record.revision, comment: comment.value.trim() };
    if (op === 'create' || op === 'duplicate') {
      const name = window.prompt('Name the new version')?.trim();
      if (!name) return;
      payload = { action: op, revision: record.revision, versionName: name };
    }
    if (op === 'archive') {
      const reason = window.prompt('Why are you archiving this version?')?.trim();
      if (!reason || !window.confirm(`Archive ${record.fields['Version Name'] || record.name}? This will unpublish the version and set its website visibility to Draft.`)) return;
      payload.comment = reason;
    }
    if (op === 'approve' && publishUnlisted) {
      if (!window.confirm('Approve and publish this version as Unlisted? Anyone with the link can view it.')) return;
      payload.visibility = 'Unlisted';
    }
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
      let result = await api(path, { method: 'POST', headers: { 'Idempotency-Key': retry.key },
        body: JSON.stringify({ ...payload, key: retry.key }) });
      if (!active()) return;
      if (op === 'recover' && result.action === 'check' && result.id === record.id && result.absence) {
        recordState.textContent = 'No Version found. Recovery is still open.';
        if (!confirm('No Version found. If you have checked that the version is missing, close this request? A delayed version may still appear. This will not create another copy.')) return;
        const confirmationKey = key();
        result = await api(path, { method:'POST', headers:{'Idempotency-Key':confirmationKey},
          body:JSON.stringify({ ...payload, confirmAbsent:result.absence, key:confirmationKey }) });
        if (!active()) return;
      }
      const completed = op === 'recover' ? result.action : op;
      if (completed === 'absent' && result.id === record.id) {
        lockRecord(false);
        return openRecord(record.id, 'Request closed. No creation retried. Check the catalogue before adding another version.');
      }
      if (['create', 'duplicate', 'archive'].includes(completed)) {
        if (!result.id || (completed === 'archive') !== (result.id === record.id)) {
          throw new Error('Refresh the catalogue to check the result.');
        }
        const notice = completed !== 'archive' ? '' : result.publication?.dispatched
          ? 'Archived. Unpublishing requested.'
          : 'Archived, but unpublishing was not confirmed. The website may still be live. Use Retry publish.';
        await loadCatalog(page);
        if (!active()) return;
        lockRecord(false);
        if (!rows.some(row => row.id === result.id)) {
          clearRecord();
          show('catalog');
          status.textContent = notice || 'Action completed. Reopen the catalogue to check the result.';
          return;
        }
        return openRecord(result.id, notice);
      }
      if (result.id !== record.id || !result.revision) throw new Error('Reopen the record to check the result.');
      if (op === 'save') drafts.delete(cacheKey);
      if (completed === 'approve') {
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
      conflict = error.status === 409 || error.cause === 'refreshRequired';
      if (active()) recordState.textContent = `Could not complete action. ${error.message}${conflict ? ' Reopen this record before trying again.' : ''}`;
    } finally {
      if (writingRecord) lockRecord(false);
      comment.disabled = false;
      fieldsPanel.inert = !!stale;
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
  if (!response.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), {status:response.status});
  if (data.refreshRequired) throw new Error('Refresh to check the result before retrying', {cause:'refreshRequired'});
  if (options.body && operationKeys.get(operation) === retry) operationKeys.delete(operation);
  return data;
}
function escape(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function renderCards(items=resources){list.innerHTML=items.map(item=>`<article class="card"><h2>${escape(item.name||'Untitled resource')}</h2><p>${escape(item.summary||'No summary yet')}</p><span class="badge">${escape(item.reviewStatus||'Draft')}</span><button type="button" data-edit="${escape(item.id)}">Edit</button></article>`).join('');list.querySelectorAll('[data-edit]').forEach(button=>button.addEventListener('click',()=>openResource(button.dataset.edit)));document.querySelector('#list-state').textContent=items.length?`${items.length} resource${items.length===1?'':'s'}`:'No resources found';}
async function load() {
  const previousActor = identity(actor);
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
  document.querySelector('#viewer').textContent = actor ? `${actor.email || ''} · ${actor.role}` : '';
  catalogTabs.forEach(button => { button.hidden = !actor; });
  if (!actor || previousActor !== identity(actor)) {
    reviewList.replaceChildren();
    drafts.clear();
    operationKeys.clear();
    clearCatalog();
  }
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
async function renderReview() {
  const ticket = generation;
  const queue = resources.filter(item => item.reviewStatus === 'Under Review' && item.submitted);
  const state = document.querySelector('#review-state');
  reviewList.hidden = false;
  document.querySelector('#comparison').hidden = true;
  reviewList.innerHTML = queue.map(item => `<article class="card"><h2>${escape(item.name)}</h2><p>${escape(item.summary)}</p><button type="button" data-review="${escape(item.id)}">Review changes</button></article>`).join('');
  reviewList.querySelectorAll('[data-review]').forEach(button => button.addEventListener('click', () => openReview(button.dataset.review)));
  const count = n => n ? `${n} awaiting review` : 'Nothing is waiting for review';
  state.textContent = count(queue.length);
  if (actor?.role !== 'admin') return;
  state.textContent = 'Checking catalogue submissions…';
  try {
    const data = await api('/api/catalog');
    if (ticket !== generation) return;
    let total = queue.length;
    for (const kind of ['waiata', 'groups']) {
      for (const row of data[kind].filter(item => item.review === 'Submitted')) {
        const name = row.parents?.length ? `${row.parents[0]} · ${versionName(row)}` : row.name;
        const card = node('article', '', 'card');
        card.append(node('h2', kind === 'waiata' ? 'Waiata' : 'Group'), action(`Review ${name}`, () => {
          if (ticket !== generation || writingRecord || actor?.role !== 'admin') return;
          clearCatalog();
          catalogKind = kind;
          rows = data[kind];
          document.querySelector('#catalog-title').textContent = kind === 'waiata' ? 'Waiata' : 'Groups';
          statuses(catalogFilter, rows.map(item => item.review));
          catalogFilter.value = 'Submitted';
          search.disabled = false;
          renderCatalog(0);
          openRecord(row.id);
        }));
        reviewList.append(card);
        total++;
      }
    }
    state.textContent = count(total);
  } catch {
    if (ticket === generation) state.textContent = 'Could not check catalogue submissions. Select Review queue to retry.';
  }
}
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
