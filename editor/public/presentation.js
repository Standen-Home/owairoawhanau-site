(() => {
  'use strict';
  function el(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function groupNames(record, ids) {
    return (ids || []).map(id => record.groups?.find(group => group.id === id)?.name).filter(Boolean);
  }

  function kupu(text) {
    const words = el('div', '', 'wp-kupu');
    words.lang = 'mi';
    text.split(/\*\*([\s\S]+?)\*\*/g).forEach((part, i) => words.append(i % 2 ? el('strong', part) : part));
    return words;
  }

  function button(text, action) {
    const control = el('button', text);
    control.type = 'button';
    control.onclick = action;
    return control;
  }

  function mediaURL(value) {
    const raw = value.trim();
    if (!/^(?:https:\/\/[^/]|\/(?!\/))/i.test(raw) || /[\\\x00-\x1f\x7f]/.test(raw)) return;
    try {
      const url = new URL(raw, 'https://owairoawhanau.co.nz');
      if (!url.username && !url.password && url.origin !== location.origin) return url;
    } catch { /* Invalid input remains editable. */ }
  }

  function mediaCard(label, value, tag) {
    const card = el('div', '', 'wp-media');
    const url = mediaURL(value);
    card.append(el('b', label));
    if (!url) {
      card.append(el('div', 'Invalid link. Use HTTPS without credentials or a public site path starting with /.'));
      return card;
    }
    const open = el('a', `Open ${label}`);
    open.href = url.href;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    const actions = el('div', '', 'wp-actions');
    const status = el('div');
    status.role = 'status';
    if (url.origin !== 'https://owairoawhanau.co.nz') {
      actions.append(open);
      card.append(el('div', url.origin + url.pathname), actions, el('div', 'External media · open to verify'));
      return card;
    }
    const check = button(`Check ${label}`, async () => {
      check.disabled = true;
      status.textContent = 'Checking…';
      try {
        const response = await fetch(url.href, { method: 'HEAD', credentials: 'omit', referrerPolicy: 'no-referrer',
          redirect: 'error', signal: AbortSignal.timeout(10000) });
        status.textContent = `HTTP ${response.status}${response.ok ? ' · Reachable' : ' · Open to verify'}`;
      } catch {
        status.textContent = 'Could not verify. Some hosts block checks. Try opening the link.';
      } finally { check.disabled = false; }
    });
    actions.append(open, check);
    card.append(el('div', url.origin + url.pathname), actions, status);
    if (tag) {
      const load = button(`Load ${label}`, () => {
        const media = el(tag);
        media.crossOrigin = 'anonymous';
        if (tag === 'img') {
          media.alt = 'Waiata image';
          media.referrerPolicy = 'no-referrer';
        } else {
          media.controls = true;
          media.preload = 'metadata';
        }
        media.onerror = () => {
          status.textContent = 'Preview unavailable. Try opening the link.';
          load.disabled = false;
        };
        load.disabled = true;
        status.textContent = '';
        card.querySelector('img,audio,video')?.remove();
        card.append(media);
        media.src = url.href;
      });
      actions.prepend(load);
    }
    return card;
  }

  window.waiataPreview = (preview, record, values) => {
    const details = el('details', '', 'wp-details');
    // Keep the generic list, but show raw editorial markers here rather than two formatted copies.
    for (const heading of preview.querySelectorAll('h3')) {
      if (heading.textContent === 'Kupu' && heading.nextElementSibling) heading.nextElementSibling.textContent = values.Kupu || '';
    }
    details.append(el('summary', 'Editorial details'), ...preview.childNodes);
    const article = el('article', '', 'wp-song');
    const title = el('div', '', 'wp-title');
    title.append(el('small', `Waiata · ${values['Website Visibility'] || record.visibility || 'Draft'}`),
      el('h2', values.Name || record.name || 'Untitled waiata'));
    const byline = [values['Version Name'], values.Artist, values.Source].filter(Boolean).join(' · ');
    if (byline) title.append(el('div', byline));
    article.append(title);
    if ((values['Website Visibility'] || record.visibility) === 'Unlisted') {
      const audience = groupNames(record, values.Groups).join(', ');
      const notice = el('aside', '', 'wp-notice');
      notice.append(el('b', `Unlisted · For practice${audience ? ` by ${audience}` : ''}`),
        el('div', 'Anyone with the link can view this page.'));
      if (values['Private Message']) notice.append(el('p', values['Private Message']));
      article.append(notice);
    }
    if (values.Kaupapa) article.append(el('p', values.Kaupapa));
    const media = el('section');
    for (const [key, label, tag] of [['Audio URL','audio','audio'], ['Video File','video','video'],
      ['Video URL','video link'], ['Image URL','image','img'], ['PDF URL','PDF']]) {
      if (values[key]) media.append(mediaCard(label, values[key], tag));
    }
    if (media.childElementCount) {
      media.prepend(el('h3', 'Media'), el('small', 'Load, open or check to contact the listed host. Nothing loads automatically.'));
      article.append(media);
    }
    const columns = el('div', '', 'wp-columns');
    for (const key of ['Kupu', 'Translation', 'Meaning']) {
      if (!values[key]) continue;
      const section = el('section');
      section.append(el('h3', key), key === 'Kupu' ? kupu(values[key]) : el('p', values[key]));
      columns.append(section);
    }
    if (columns.childElementCount) article.append(columns);
    preview.append(article, details);
  };

  function versionLabel(meta, detail = {}, fields = {}) {
    return [fields['Version Name'] || meta.versionName || detail.name || meta.name || 'Untitled',
      fields['Website Visibility'] || detail.visibility || meta.visibility, detail.status || meta.review].filter(Boolean).join(' · ');
  }

  function cell(label, key, value, detail) {
    const box = el('div');
    box.append(el('b', label));
    if (key === 'Groups' && Array.isArray(value)) {
      value = value.map(id => groupNames(detail, [id])[0] || 'Unknown group');
    }
    if (Array.isArray(value)) value = value.join(', ');
    box.append(key === 'Kupu' && value ? kupu(value) : el('div', value || '—'));
    return box;
  }

  window.waiataCompare = (host, record, family, readValues, loadVersion) => {
    const siblings = family.slice(1).filter(item => item.id !== record.id);
    if (!siblings.length) return;
    const current = family.find(item => item.id === record.id) || record;
    const panel = el('details', '', 'wp-compare');
    const select = el('select');
    select.setAttribute('aria-label', 'Compare with');
    select.add(new Option('Choose another version', ''));
    for (const item of siblings) select.add(new Option(versionLabel(item), item.id));
    const status = el('div');
    status.role = 'status';
    const rows = el('div');
    const refresh = button('Refresh comparison', load);
    refresh.disabled = true;
    const controls = el('div', '', 'wp-actions');
    controls.append(select, refresh);
    panel.append(el('summary', 'Compare versions'), controls, status, rows);
    host.replaceChildren(panel);
    let generation = 0, other;

    function render() {
      if (!other || !panel.open) return;
      const left = readValues();
      const right = other.fields;
      const a = `Editing · ${versionLabel(current, record, left)}`;
      const b = versionLabel(siblings.find(item => item.id === select.value), other, right);
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      let count = 0;
      rows.replaceChildren();
      for (const key of keys) {
        if (!left[key]?.length && !right[key]?.length) continue;
        const changed = JSON.stringify(left[key]) !== JSON.stringify(right[key]);
        if (changed) count++;
        const pair = el('div', '', 'wp-pair');
        pair.append(cell(a, key, left[key], record), cell(b, key, right[key], other));
        const row = el('section', '', changed ? 'wp-different' : '');
        row.append(el('h3', changed ? `${key} · Different` : key), pair);
        rows.append(row);
      }
      status.textContent = `${count} difference${count === 1 ? '' : 's'} · Includes unsaved edits`;
    }

    async function load() {
      const request = ++generation;
      const id = select.value;
      other = null;
      rows.replaceChildren();
      refresh.disabled = true;
      status.textContent = id ? 'Loading version…' : '';
      if (!id) return;
      try {
        const result = await loadVersion(id);
        if (request !== generation || !panel.isConnected) return;
        if (!result?.fields || result.id !== id) throw new Error('Unexpected version');
        other = result;
        render();
      } catch {
        if (request !== generation) return;
        other = null;
        rows.replaceChildren();
        status.textContent = 'Could not load this version. Refresh to try again.';
      } finally {
        if (request === generation) refresh.disabled = false;
      }
    }
    select.onchange = load;
    function update(event) {
      if (!panel.isConnected) detach();
      else if (!host.contains(event.target)) render();
    }
    let workspace;
    function detach() {
      workspace?.removeEventListener('input', update);
      workspace?.removeEventListener('change', update);
    }
    panel.ontoggle = () => {
      detach();
      if (panel.open) {
        workspace = host.closest('#record-content') || host.parentElement;
        workspace.addEventListener('input', update);
        workspace.addEventListener('change', update);
      }
      render();
    };
  };
})();
