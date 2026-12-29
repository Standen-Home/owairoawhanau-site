import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import html from '../public/index.html?raw';
import script from '../public/app.js?raw';

async function styles() {
  const response = await (env as unknown as { ASSETS: Fetcher }).ASSETS.fetch('https://editor.example.com/styles.css');
  return response.text();
}

describe('phone-first editor UI', () => {
  it('provides resource list/search, edit, and review queue screens in plain language', () => {
    expect(html).toContain('data-screen="list"');
    expect(html).toContain('data-screen="edit"');
    expect(html).toContain('data-screen="review"');
    expect(html).toContain('Search resources');
    expect(html).toContain('Current website version');
    expect(html).toContain('Proposed changes');
    expect(html).not.toMatch(/data source|page id|notion id/i);
  });

  it('has 44px controls, sticky actions, visible save state, and preserves forms on errors', async () => {
    const css = await styles();
    expect(css).toMatch(/min-height:\s*44px/);
    expect(css).toMatch(/\.sticky-actions[\s\S]*position:\s*sticky/);
    expect(html).toContain('id="save-state"');
    expect(script).not.toMatch(/form\.reset\(\)[\s\S]*catch/);
    expect(script).toMatch(/saveState\.textContent=`Could not save/);
  });

  it('binds retry keys and save confirmations to the submitted body', () => {
    expect(html).toContain('/app.js?v=visibility1');
    expect(html).toContain('id="visibility-wrap" hidden');
    expect(html).toContain('value="Unlisted"');
    expect(script).toContain('retry?.body !== options.body');
    expect(script).toContain('body !== draftBody()');
    expect(script).toMatch(/if \(data.refreshRequired\) throw new Error\('Refresh/);
  });

  afterEach(() => vi.unstubAllGlobals());

  async function editor(role = 'editor', websiteVisibility = 'Public') {
    function element() {
      const listeners = new Map<string, (event: Event) => unknown>();
      return {
        disabled: false, textContent: '', replaceChildren() {}, querySelectorAll: () => [edit],
        addEventListener: listeners.set.bind(listeners),
        fire: (type: string) => listeners.get(type)!(new Event(type, { cancelable: true })),
      };
    }
    const edit = { ...element(), dataset: { edit: 'r' } };
    const controls = Object.fromEntries(Array.from(html.matchAll(/<(?:input|textarea) name="(\w+)"/g),
      ([, name]) => [name, { value: '' }]));
    const form = { ...element(), ...controls, elements: { namedItem: (name: string) => controls[name] } };
    const save = element(), submit = element(), state = element();
    const visibility = { ...element(), value: '' }, wrap = { hidden: true };
    const nodes: Record<string, unknown> = {
      '#visibility': visibility, '#visibility-wrap': wrap,
      '#resource-form': form, '#save': save, '#submit': submit, '#save-state': state,
    };
    vi.stubGlobal('window', element());
    vi.stubGlobal('document', { querySelectorAll: () => [], querySelector: (s: string) => nodes[s] ?? element() });
    const writes: RequestInit[] = [];
    let resolve!: (response: Response) => void, reject!: (error: Error) => void;
    vi.stubGlobal('fetch', (path: string, options: RequestInit) => {
      if (!options.body) return Response.json(path === '/api/resources'
        ? { resources: [{ id: 'r' }], actor: { role } }
        : { id: 'r', fields: { name: 'Original' }, proposed: { websiteVisibility }, hash: 'original' });
      writes.push(options);
      return new Promise<Response>((ok, fail) => { resolve = ok; reject = fail; });
    });
    vi.resetModules();
    // @ts-expect-error Plain browser script registers listeners on import.
    await import('../public/app.js');
    await edit.fire('click');
    return {
      writes, state, controls, visibility, wrap, buttons: () => [save.disabled, submit.disabled],
      change(name: string) { controls.name.value = name; form.fire('input'); },
      save: () => form.fire('submit'), review: () => submit.fire('click'),
      succeed: (hash: string) => resolve(Response.json({ hash })), fail: () => reject(new Error('offline')),
    };
  }

  it('sends an explicit admin choice only once and requires a new submission', async () => {
    const ui = await editor('admin', '');
    expect(ui.wrap.hidden).toBe(false);
    expect(ui.visibility.value).toBe('');
    ui.visibility.value = 'Unlisted';
    ui.review();
    expect(ui.writes).toHaveLength(0);
    const save = ui.save();
    expect(JSON.parse(String(ui.writes[0].body)).websiteVisibility).toBe('Unlisted');
    ui.succeed('updated');
    await save;
    expect(ui.wrap.hidden).toBe(true);
    const review = ui.review();
    expect(JSON.parse(String(ui.writes[1].body))).toEqual({ expectedHash: 'updated' });
    ui.succeed('updated');
    await review;
    const again = ui.save();
    expect(JSON.parse(String(ui.writes[2].body))).not.toHaveProperty('websiteVisibility');
    ui.succeed('updated');
    await again;
  });

  it.each([['editor', ''], ['admin', 'Public']])('hides initial visibility for %s with %s', async (role, value) => {
    const ui = await editor(role, value);
    expect(ui.wrap.hidden).toBe(true);
    expect(ui.visibility.disabled).toBe(true);
  });

  it('blocks overlapping form submissions and lets the newer draft retry after completion', async () => {
    const ui = await editor();
    ui.change('A');
    const first = ui.save();
    ui.change('B');
    ui.save(); // Dispatch directly, bypassing the disabled button.
    expect(ui.writes).toHaveLength(1);
    expect(ui.buttons()).toEqual([true, true]);
    ui.review();
    expect(ui.writes).toHaveLength(1);
    ui.succeed('a');
    await first;
    expect(ui.controls.name.value).toBe('B');
    expect(ui.state.textContent).toBe('Unsaved changes');
    expect(ui.buttons()).toEqual([false, false]);
    const second = ui.save();
    expect(ui.writes.map(w => JSON.parse(String(w.body)).fields.name)).toEqual(['A', 'B']);
    ui.succeed('b');
    await second;
    expect(ui.state.textContent).toMatch(/^Saved/);
    expect(ui.buttons()).toEqual([false, false]);
  });

  it('requires a confirmed save before submitting edited fields, including after failure', async () => {
    const ui = await editor();
    ui.change('Changed');
    const attempt = ui.save();
    ui.fail();
    await attempt;
    expect(ui.buttons()).toEqual([false, false]);
    ui.review();
    expect(ui.writes).toHaveLength(1);
    expect(ui.state.textContent).toMatch(/save.*first/i);
    const retry = ui.save();
    ui.succeed('confirmed');
    await retry;
    const review = ui.review();
    expect(JSON.parse(String(ui.writes[2].body))).toEqual({ expectedHash: 'confirmed' });
    ui.change('Newer');
    ui.save();
    ui.review();
    expect(ui.writes).toHaveLength(3);
    ui.succeed('confirmed');
    await review;
    expect(ui.state.textContent).toMatch(/unsaved/i);
    expect(ui.buttons()).toEqual([false, false]);
  });

  it('starts a new submission after saving identical fields following a lost submit response', async () => {
    const ui = await editor();
    const first = ui.review();
    ui.fail();
    await first;
    const save = ui.save();
    ui.succeed('original');
    await save;
    const next = ui.review();
    ui.succeed('original');
    await next;
    expect(ui.writes.map(w => w.method)).toEqual(['POST', 'PATCH', 'POST']);
    const keys = ui.writes.map(w => new Headers(w.headers).get('Idempotency-Key'));
    expect(keys[0]).toBeTruthy();
    expect(keys[2]).toBeTruthy();
    expect(keys[2]).not.toBe(keys[0]);
  });

  it('exposes only the MVP editor fields and keeps macron text intact', () => {
    for (const label of ['Name', 'English title', 'Summary', 'Website description', 'Keywords', 'Tags', 'Website body']) expect(html).toContain(label);
    expect(html).not.toMatch(/Featured|Display order|Website slug|Website path/);
    expect(html).toContain('Rauemi');
    expect(script).toContain('Tēnā');
  });
});
