import { expect, it } from 'vitest';
import * as catalog from '../src/catalog-fields';

const text = (content: string) => ({ type: 'text', text: { content } });
const bold = (content: string) => ({ ...text(content), annotations: { bold: true } });
const properties = {
  Name: { title: [{ plain_text: 'Sample' }] },
  Kupu: { rich_text: [text('A😀'), bold('B'), bold('C')] },
  Groups: { relation: [{ id: 'g1' }] },
  Notes: { rich_text: [text('Internal')] },
  Public: { checkbox: true },
};
const page = { properties };

it('projects only the rendered human fields by record type', () => {
  expect(catalog.catalogFields(page, 'Waiata')).toEqual({ Name: 'Sample', Artist: '', 'Website Description': '', Category: [], Tags: [] });
  expect(catalog.catalogFields(page, 'Group')).toEqual({ Name: 'Sample', Description: '', 'Website Description': '', 'Image URL': '' });
  expect(catalog.catalogFields(page, 'Version')).toEqual({
    'Version Name': '', 'Website Description': '', Source: '', Kaupapa: '', Kupu: 'A😀**BC**',
    Translation: '', Meaning: '', Groups: ['g1'], Notes: 'Internal', 'Private Message': '',
    'Audio URL': '', 'Video URL': '', 'PDF URL': '', 'Image URL': '', 'Video File': '',
  });
  expect(() => catalog.catalogFields(page, 'constructor')).toThrow();
});

const groups = [{ id: 'g1', name: 'First' }, { id: 'g2', name: 'Second' }];
const edit = (fields: Record<string, string | string[]>, target: any = page, kind = 'Version') =>
  catalog.catalogPatch(target, kind, fields, groups);

it('preserves selection order and validates exact multi-select names', () => {
  const options = { Category: ['A', 'B'], Tags: ['Red', 'Blue'] };
  const fields = { Category: ['B', 'A'], Tags: ['Blue'] };
  const patch = catalog.catalogPatch(page, 'Waiata', fields, groups, options);
  expect(patch).toEqual({ Category: { multi_select: [{ name: 'B' }, { name: 'A' }] }, Tags: { multi_select: [{ name: 'Blue' }] } });
  const target = { properties: patch };
  expect(catalog.catalogFields(target, 'Waiata')).toMatchObject(fields);
  expect(catalog.catalogPatch(target, 'Waiata', fields, groups, options)).toEqual({});
  expect(catalog.catalogPatch(target, 'Waiata', { Tags: [] }, groups, options)).toEqual({ Tags: { multi_select: [] } });
  for (const Tags of ['Red', ['red'], ['Red', 'Red'], ['A'], ['']]) {
    expect(() => catalog.catalogPatch(page, 'Waiata', { Tags }, groups, options)).toThrow();
  }
});

it('maps media, notes and practice notice to the importer property types and clears URLs', () => {
  const media = 'https://example.org/song?a=1&b=2';
  for (const key of ['Audio URL', 'Video URL', 'Image URL', 'PDF URL']) {
    const patch = edit({ [key]: media });
    expect(patch).toEqual({ [key]: { url: media } });
    expect(catalog.catalogFields({ properties: patch }, 'Version')[key]).toBe(media);
    expect(edit({ [key]: '' }, { properties: patch })).toEqual({ [key]: { url: null } });
  }
  expect(edit({ 'Image URL': '/images/a.jpg' }, page, 'Group')).toEqual({ 'Image URL': { url: '/images/a.jpg' } });
  for (const key of ['Notes', 'Video File', 'Private Message']) {
    const value = key === 'Video File' ? '/practice/a%20b.mp4' : 'Kia ora';
    expect(edit({ [key]: value })).toEqual({ [key]: { rich_text: [text(value)] } });
    expect(() => edit({ [key]: '{{ site }}' })).toThrow();
  }
});

it('rejects unsafe media including encoded path escapes', () => {
  for (const value of ['//host', '/\\evil', '/%252fhost', '/..%2fa', '/%2e%2e/x', '/a/../b', '/&#47;evil',
    '/x"onclick=', '/a%0ab', 'https:///foo', 'https://user@host', 'video.mp4', 'javascript:x', 'ftp://x', '/{{site}}']) {
    for (const key of ['Video File', 'Audio URL']) expect(() => edit({ [key]: value }), value).toThrow();
  }
});

it('only emits changed properties and round trips Kupu formatting', () => {
  const fields = catalog.catalogFields(page, 'Version');
  expect(edit(fields)).toEqual({});
  const patch = edit({ ...fields, Kupu: 'D **E**\nF', Groups: ['g2'] });
  expect(patch).toEqual({ Kupu: { rich_text: [text('D '), bold('E'), text('\nF')] }, Groups: { relation: [{ id: 'g2' }] } });
  expect(catalog.catalogFields({ properties: patch }, 'Version').Kupu).toBe('D **E**\nF');
  expect(edit({ Name: 'New' }, page, 'Group')).toEqual({ Name: { title: [text('New')] } });
  expect(edit({ Kupu: '', Groups: [] })).toEqual({ Kupu: { rich_text: [] }, Groups: { relation: [] } });
});

it('rejects out-of-scope fields, invalid selections and incomplete relations', () => {
  for (const key of ['Name', 'Artist', 'Category', 'Tags', 'Website Visibility', 'Version Slug', 'Default Version', 'Everyone Lyrics', '__proto__']) {
    expect(() => edit({ [key]: 'X' })).toThrow();
  }
  for (const Groups of ['g1', ['First'], ['g1', 'g1'], ['g3']]) expect(() => edit({ Groups })).toThrow();
  expect(() => edit({ Groups: [] }, page, 'Waiata')).toThrow();
  expect(() => edit({ Groups: [] }, { properties: { Groups: { ...properties.Groups, has_more: true } } })).toThrow();
  expect(() => edit({ Name: ' ' }, page, 'Group')).toThrow();
  expect(() => edit({ Kupu: ['x'] })).toThrow();
});

it('preserves unsupported spans on unrelated edits but refuses lossy replacements', () => {
  for (const part of [bold('A'), { ...text('A'), href: 'https://example.org' },
    { type: 'mention', plain_text: 'A' }, { ...text('A'), annotations: { italic: true } }]) {
    const target = { properties: { Translation: { rich_text: [part] } } };
    expect(edit({ Translation: 'A', Meaning: 'B' }, target)).toEqual({ Meaning: { rich_text: [text('B')] } });
    expect(() => edit({ Translation: 'C' }, target)).toThrow(/format/i);
  }
  for (const Kupu of ['**open', '****', '***nested***']) expect(() => edit({ Kupu })).toThrow();
});

it('blocks raw and disguised injection without rewriting safe prose', () => {
  for (const Meaning of ['{{ site.x }}', '{% include x %}', '<svg/onload=x>', 'x\0', '[x](java%73cript:1)', 'data&colon;text/html', 'java&#115;cript:1']) {
    expect(() => edit({ Meaning })).toThrow();
  }
  expect(() => edit({ Kupu: '{**{** x }}' })).toThrow();
  const Meaning = '50% discount & 10% extra';
  expect(edit({ Meaning })).toEqual({ Meaning: { rich_text: [text(Meaning)] } });
});

it('matches Python catalog_hash with merged Unicode bold ranges and group schema order', async () => {
  const row = { properties: { ...properties, 'Display Order': { number: 1.0 },
    Tags: { multi_select: [{ name: 'Blue' }] }, 'Record Type': { select: { name: 'Version' } } } };
  const version = '87781710e82ba0e2136550407d9f570cece763d1aaa528a2829ac43c47db340a';
  expect(await catalog.catalogHash(row, 'Version')).toBe(version);
  expect(await catalog.catalogHash(row, 'Group')).toBe('00bdb7064bae3d698224990fabd19baccf25c560a9b209a2c62e06c00ee59f51');
  const withParts = (...rich_text: any[]) => ({ properties: { ...row.properties, Kupu: { type: 'rich_text', rich_text } } });
  expect(await catalog.catalogHash(withParts(text('A😀'), bold('BC')), 'Version')).toBe(version);
  expect(await catalog.catalogHash(withParts(text('A😀BC')), 'Version')).not.toBe(version);
});
