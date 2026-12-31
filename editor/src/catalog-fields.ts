import { hashFields } from './workflows';

type Fields = Record<string, string | string[]>;

export function legacyFields(kind: string): string[] {
  switch (kind) {
    case 'Waiata': return ['Name', 'Artist', 'Website Description'];
    case 'Group': return ['Name', 'Description', 'Website Description'];
    case 'Version': return ['Version Name', 'Website Description', 'Source', 'Kaupapa', 'Kupu', 'Translation', 'Meaning', 'Groups'];
    default: throw new Error('Unknown catalog kind');
  }
}

function allowed(kind: string): string[] {
  const extra = kind === 'Waiata' ? ['Category', 'Tags'] : kind === 'Group' ? ['Image URL'] :
    ['Notes', 'Audio URL', 'Video URL', 'Image URL', 'PDF URL', 'Video File', 'Private Message'];
  return [...legacyFields(kind), ...extra];
}

function content(item: any): string {
  return item.plain_text || item.text?.content || '';
}

function kupu(parts: any[]) {
  const chars: string[] = [];
  const ranges: [number, number][] = [];
  for (const part of parts) {
    const start = chars.length;
    for (const char of content(part)) chars.push(char);
    if (!part.annotations?.bold || start === chars.length) continue;
    const last = ranges.at(-1);
    if (last && last[1] === start) last[1] = chars.length;
    else ranges.push([start, chars.length]);
  }
  let marked = '', cursor = 0;
  for (const [start, end] of ranges) {
    marked += chars.slice(cursor, start).join('') + '**' + chars.slice(start, end).join('') + '**';
    cursor = end;
  }
  return { marked: marked + chars.slice(cursor).join(''), ranges };
}

export type SongOptions = { Category: string[]; Tags: string[] };

function propertyType(name: string) {
  if (name.endsWith(' URL')) return 'url';
  if (name === 'Category' || name === 'Tags') return 'multi_select';
  return name === 'Name' ? 'title' : name === 'Groups' ? 'relation' : 'rich_text';
}

export function catalogFields(page: any, kind: string): Fields {
  const fields: Fields = {};
  for (const name of allowed(kind)) {
    const type = propertyType(name);
    if (type === 'url') {
      fields[name] = page.properties[name]?.url ?? '';
      continue;
    }
    const parts = page.properties[name]?.[type] ?? [];
    fields[name] = name === 'Category' || name === 'Tags' ? parts.map((item: any) => item.name)
      : name === 'Groups' ? parts.map((item: any) => item.id)
      : name === 'Kupu' ? kupu(parts).marked : parts.map(content).join('');
  }
  return fields;
}

export function assertSafe(value: string) {
  if (value.length > 200000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)) throw new Error('Invalid text');
  // Decode for validation only. A literal percent must not mask an encoded scheme.
  let check = value;
  for (let i = 0; i < 4; i++) {
    check = check.replace(/%([\da-f]{2})/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/&#(x[\da-f]+|\d+);?/gi, (_, n) => String.fromCharCode(Number(/^x/i.test(n) ? '0' + n : n)))
      .replace(/&colon;/gi, ':').replace(/&(?:tab|newline);/gi, '')
      .replace(/[\s\x00-\x1f]/g, '');
    if (/[<>]|\{[{%]|(?:javascript|vbscript|data):/i.test(check)) throw new Error('Unsafe catalog text');
  }
}

// Match safe_external_url, but reject browser normalization and HTML attribute escapes.
function assertMedia(value: string) {
  if (!value) return;
  assertSafe(value);
  if (value.length > 2000 || /\s/.test(value) || !/^(?:\/(?!\/)|https?:\/\/[^/?#])/i.test(value)) {
    throw new Error('Invalid media URL');
  }
  const parsed = new URL(value, 'https://catalog.invalid');
  if (parsed.username || parsed.password) throw new Error('Invalid media credentials');
  let check = value;
  for (let i = 0; i < 5; i++) {
    if (/[\x00-\x1f\x7f<>"'`\\{}]|&(?:#|[a-z]+;)|^\/\/|(?:^|\/)\.{1,2}(?:[/?#]|$)/i.test(check)) {
      throw new Error('Unsafe media URL');
    }
    const next = check.replace(/%([\da-f]{2})/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
    if (next === check) return;
    check = next;
  }
  throw new Error('Excessive media encoding');
}

function unsupported(part: any, isKupu: boolean) {
  if ((part.type && part.type !== 'text') || part.href || part.text?.link || part.mention || part.equation) return true;
  return Object.entries(part.annotations ?? {}).some(([key, value]) =>
    !!value && !(key === 'bold' && isKupu) && !(key === 'color' && value === 'default'));
}

function textItems(value: string, isKupu: boolean) {
  assertSafe(value);
  const spans = isKupu ? value.split('**') : [value];
  if (isKupu) {
    if (spans.length % 2 === 0 || /\*{3}/.test(value)) throw new Error('Invalid bold formatting');
    assertSafe(spans.join(''));
  }
  const items = spans.flatMap((span, i) => (span.match(/.{1,2000}/gsu) ?? []).map(content => ({
    type: 'text', text: { content }, ...(i % 2 ? { annotations: { bold: true } } : {}),
  })));
  if (items.length > 100) throw new Error('Too many text spans');
  return items;
}

export function catalogPatch(page: any, kind: string, fields: Fields, groups: { id: string; name: string }[], options?: SongOptions): Record<string, any> {
  const before = catalogFields(page, kind);
  const changes: Record<string, any> = {};
  for (const [name, value] of Object.entries(fields)) {
    if (!Object.hasOwn(before, name)) throw new Error('Field not editable');
    const type = propertyType(name);
    const property = page.properties[name];
    if (type === 'url') {
      if (typeof value !== 'string' || (property && property.url !== null && typeof property.url !== 'string')) {
        throw new Error('Expected URL');
      }
      assertMedia(value);
      if (before[name] !== value) changes[name] = { url: value || null };
      continue;
    }
    if (property?.has_more || (property && !Array.isArray(property[type]))) throw new Error('Incomplete property');
    if (name === 'Category' || name === 'Tags') {
      if (!Array.isArray(value) || value.length > 100 || new Set(value).size !== value.length ||
          value.some(item => !options?.[name].includes(item))) throw new Error('Invalid selection');
      value.forEach(assertSafe);
      if (JSON.stringify(before[name]) !== JSON.stringify(value)) changes[name] = { multi_select: value.map(name => ({ name })) };
    } else if (name === 'Groups') {
      if (!Array.isArray(value) || value.length > 100 || new Set(value).size !== value.length ||
          value.some(id => !id || !groups.some(group => group.id === id))) throw new Error('Invalid group selection');
      if (JSON.stringify(before.Groups) !== JSON.stringify(value)) changes.Groups = { relation: value.map(id => ({ id })) };
    } else {
      if (typeof value !== 'string') throw new Error('Expected text');
      if (name === 'Video File') assertMedia(value);
      if (before[name] === value) continue;
      if (property?.[type].some((item: any) => unsupported(item, name === 'Kupu'))) {
        throw new Error('Unsupported Notion formatting');
      }
      if (name === 'Name' && !value.trim()) throw new Error('Name required');
      changes[name] = { [type]: textItems(value, name === 'Kupu') };
    }
  }
  return changes;
}

// Insertion order is part of scripts/import_notion_waiata.py's catalog_hash contract.
const groupRevision = ['Name', 'Description', 'Website Description', 'Website Slug', 'Display Order', 'Public', 'Image URL'];
const songRevision = [
  'Name', 'Record Type', 'Website Slug', 'Website Path', 'Website Description', 'Website Body Markdown',
  'Website Visibility', 'Public', 'Featured', 'Display Order', 'Tags', 'Category', 'Parent Waiata', 'Groups',
  'Version Name', 'Version Slug', 'Default Version', 'Kaupapa', 'Kupu', 'Everyone Lyrics', 'Translation',
  'Meaning', 'Notes', 'Private Message', 'Artist', 'Source', 'Audio URL', 'Video URL', 'PDF URL', 'Image URL',
  'Video File', 'Content Status',
];

function revisionValue(prop: any = {}) {
  const type = prop.type || ['title', 'rich_text', 'checkbox', 'number', 'url', 'select', 'status', 'multi_select', 'relation']
    .find(key => Object.hasOwn(prop, key));
  const value = prop[type];
  switch (type) {
    case 'title': case 'rich_text': return (value ?? []).map(content).join('');
    case 'number': case 'checkbox': case 'url': return value ?? null;
    case 'status': case 'select': return value?.name ?? '';
    case 'multi_select': return (value ?? []).map((item: any) => item.name ?? '');
    case 'relation': return (value ?? []).map((item: any) => item.id);
    default: return '';
  }
}

export async function catalogHash(page: any, kind: string): Promise<string> {
  allowed(kind);
  const props = page.properties ?? {};
  const revision: Record<string, unknown> = {};
  for (const name of kind === 'Group' ? groupRevision : songRevision) revision[name] = revisionValue(props[name]);
  if (kind !== 'Group') revision['Kupu Bold'] = kupu(props.Kupu?.rich_text ?? []).ranges;
  return hashFields(revision);
}
