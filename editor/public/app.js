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
  generation++;
  rows = [];
  results.replaceChildren();
  search.value = '';
  search.disabled = true;
  pages.hidden = true;
  status.textContent = '';
}

const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function renderCatalog(index) {
  const term = fold(search.value.trim());
  const matches = rows.filter(row => Object.values(row).flat().some(name => fold(name).includes(term)));
  page = index;
  const start = page * pageSize;
  const labels = { parents: 'Parent waiata', versions: 'Versions', groups: 'Groups', waiata: 'Waiata' };
  results.replaceChildren();
  for (const row of matches.slice(start, start + pageSize)) {
    const card = document.createElement('article');
    card.className = 'card';
    const heading = document.createElement('h2');
    heading.textContent = row.name;
    card.append(heading);
    for (const [key, label] of Object.entries(labels)) {
      if (!row[key]?.length) continue;
      const relation = document.createElement('p');
      relation.textContent = `${label}: ${row[key].join(', ')}`;
      card.append(relation);
    }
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

async function openCatalog(button) {
  if (actor?.role !== 'admin') return;
  const request = generation;
  show('catalog');
  document.querySelector('#catalog-title').textContent = `${button.textContent} · Read only`;
  status.textContent = 'Loading…';
  try {
    const data = await api('/api/catalog');
    if (request !== generation || actor?.role !== 'admin') return;
    rows = data[button.dataset.go].sort((a, b) => a.name.localeCompare(b.name, 'mi'));
    renderCatalog(0);
    search.disabled = false;
  } catch {
    if (request === generation) status.textContent = 'Could not load the catalog. Select the tab to retry.';
  }
}
document.querySelectorAll('[data-go]').forEach(button => button.addEventListener('click', () => {
  clearCatalog();
  if (catalogTabs.includes(button)) return openCatalog(button);
  show(button.dataset.go);
}));
window.addEventListener('pagehide', clearCatalog);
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
    renderCards();
  } catch (error) {
    actor = null;
    document.querySelector('#list-state').textContent = `Could not load resources. ${error.message}`;
  }
  const admin = actor?.role === 'admin';
  catalogTabs.forEach(button => { button.hidden = !admin; });
  if (!admin) clearCatalog();
}
const visibility = document.querySelector('#visibility');
const visibilityWrap = document.querySelector('#visibility-wrap');
function showChoice(show) {
  visibilityWrap.hidden = !show;
  visibility.disabled = !show;
  visibility.value = '';
}
function draftBody() {
  const choice = !visibilityWrap.hidden && visibility.value;
  return JSON.stringify({ fields: fields(), ...(choice ? { websiteVisibility: choice } : {}) });
}
async function openResource(id){current=null;confirmedBody=null;showChoice(false);saveState.textContent='Loading…';show('edit');try{const data=await api(`/api/resources/${encodeURIComponent(id)}`);current=data;for(const [name,value] of Object.entries(data.fields)){const control=form.elements.namedItem(name);if(control)control.value=Array.isArray(value)?value.join(', '):value;}currentHash=data.hash;showChoice(actor?.role === 'admin' && data.proposed?.websiteVisibility === '');confirmedBody=draftBody();saveState.textContent='No unsaved changes';}catch(error){saveState.textContent=`Could not load this resource. ${error.message}`;}}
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
    if (JSON.parse(body).websiteVisibility) showChoice(false);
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
document.querySelector('#search').addEventListener('input',event=>{const q=event.target.value.toLocaleLowerCase();renderCards(resources.filter(item=>`${item.name} ${item.englishTitle} ${item.summary}`.toLocaleLowerCase().includes(q)));});
function renderReview(){const queue=resources.filter(item=>item.reviewStatus==='Under Review'&&item.submitted);document.querySelector('#review-state').textContent=queue.length?`${queue.length} awaiting review`:'Nothing is waiting for review';reviewList.innerHTML=queue.map(item=>`<article class="card"><h2>${escape(item.name)}</h2><p>${escape(item.summary)}</p><button type="button" data-review="${escape(item.id)}">Review changes</button></article>`).join('');reviewList.querySelectorAll('[data-review]').forEach(button=>button.addEventListener('click',()=>openReview(button.dataset.review)));}
async function openReview(id){try{const data=await api(`/api/resources/${encodeURIComponent(id)}`);current=data;currentHash=data.hash;reviewList.hidden=true;document.querySelector('#comparison').hidden=false;document.querySelector('#comparison-title').textContent=data.fields.name||'Review changes';document.querySelector('#proposed-version').textContent=format(data.proposed);document.querySelector('#current-version').textContent=data.approved?format(data.approved):'This resource has no approved website version yet.';document.querySelector('#approval-reason-wrap').hidden=actor?.role!=='admin';}catch(error){document.querySelector('#review-state').textContent=`Could not open this proposal. ${error.message}`;}}
const format=value=>Object.entries(value).map(([name,text])=>`${name.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase())}\n${Array.isArray(text)?text.join(', '):text||'—'}`).join('\n\n');
document.querySelector('#close-comparison').addEventListener('click',()=>{document.querySelector('#comparison').hidden=true;reviewList.hidden=false;});
async function decision(action,payload){const state=document.querySelector('#review-action-state');state.textContent='Saving decision…';try{await api(`/api/resources/${encodeURIComponent(current.id)}/${action}`,{method:'POST',body:JSON.stringify(payload)});state.textContent=action==='approve'?'Approved':'Changes requested';document.querySelector('#comparison').hidden=true;reviewList.hidden=false;await load();renderReview();}catch(error){state.textContent=`Could not save the decision. ${error.message}`;}}
document.querySelector('#request-changes').addEventListener('click',()=>decision('request-changes',{expectedHash:currentHash,comment:document.querySelector('#review-comment').value}));
document.querySelector('#approve').addEventListener('click',()=>decision('approve',{expectedHash:currentHash,reason:document.querySelector('#approval-reason').value}));
load();
// Tēnā koutou — preserve Unicode and macrons end to end.
