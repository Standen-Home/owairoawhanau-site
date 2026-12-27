import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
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

  it('exposes only the MVP editor fields and keeps macron text intact', () => {
    for (const label of ['Name', 'English title', 'Summary', 'Website description', 'Keywords', 'Tags', 'Website body']) expect(html).toContain(label);
    expect(html).not.toMatch(/Featured|Display order|Website slug|Website path/);
    expect(html).toContain('Rauemi');
    expect(script).toContain('Tēnā');
  });
});
