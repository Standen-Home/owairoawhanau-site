import { describe, expect, it } from 'vitest';
import readme from '../README.md?raw';
import sample from '../role-config.example.json?raw';
import wrangler from '../wrangler.toml?raw';

describe('operator documentation', () => {
  it('documents local setup, Cloudflare Access, secrets, vars, testing, and deployment', () => {
    for (const phrase of ['npm install', 'npm test', 'npm run typecheck', 'wrangler secret put NOTION_API_TOKEN', 'wrangler secret put ROLE_CONFIG_JSON', 'Cloudflare Access', 'npm run deploy']) expect(readme).toContain(phrase);
    for (const name of ['APP_ORIGIN', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'NOTION_RESOURCE_DATA_SOURCE_ID', 'NOTION_EDIT_LOG_DATA_SOURCE_ID', 'PUBLIC_SITE_BASE_URL']) expect(readme).toContain(name);
  });

  it('ships a secret-free lowercased role sample and static asset configuration', () => {
    const roles = JSON.parse(sample);
    expect(roles).toEqual({ editor: ['editor@example.com'], approver: ['approver@example.com'], admin: ['admin@example.com'] });
    expect(sample).not.toMatch(/token|secret|password/i);
    expect(wrangler).toContain('[assets]');
    expect(wrangler).toContain('run_worker_first = true');
  });
});
