# Ō Wairoa Resource editor

A no-D1 Cloudflare Worker for editing the existing Notion Resource records under review. It serves a phone-first static interface and dedicated API routes; it is not a general Notion proxy.

## Prerequisites

- Node.js 22+
- A Cloudflare account, Worker domain, and Cloudflare Access application protecting the editor hostname
- A Notion integration shared with the Resource and Editing Log data sources

## Local setup

```bash
cd editor
npm install
cp role-config.example.json role-config.local.json
npm test
npm run typecheck
npx wrangler dev
```

For local development only, add `ENVIRONMENT=development` and `LOCAL_TEST_BYPASS=true` to `.dev.vars`, then send `X-Local-Test-Email` with an address present in the role config. The bypass fails closed in production and must never be configured on a deployed Worker.

## Cloudflare Access

Create a Cloudflare Access self-hosted application for the exact editor hostname. Set `ACCESS_TEAM_DOMAIN` to the team domain (for example `team.cloudflareaccess.com`) and `ACCESS_AUD` to the application audience tag. The Worker validates the JWT issuer, audience, expiry, email, key ID, and RS256 signature against the team JWKS. Access policy and the Worker role map are both required.

## Worker configuration

Set non-secret vars in `wrangler.toml`, the Cloudflare dashboard, or deployment automation:

- `APP_ORIGIN` — exact editor origin, with no trailing slash
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`
- `NOTION_VERSION` — `2026-12-01`
- `NOTION_RESOURCE_DATA_SOURCE_ID`
- `NOTION_EDIT_LOG_DATA_SOURCE_ID`
- `PUBLIC_SITE_BASE_URL`
- Optional: `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_WORKFLOW` to dispatch the approved import
- Set `ENVIRONMENT=production` in production

Set secrets without committing their values:

```bash
npx wrangler secret put NOTION_API_TOKEN
npx wrangler secret put ROLE_CONFIG_JSON
# Optional, only for import workflow dispatch:
npx wrangler secret put GITHUB_TOKEN
```

`ROLE_CONFIG_JSON` uses exact, lowercased emails in `editor`, `approver`, and `admin` arrays. Start from `role-config.example.json`.

## Required Notion schema

The Resource data source must have: `Name` (title), `English Title`, `Summary`, `Website Description`, `Keywords`, and `Website Body Markdown` (rich text), `Tags` (multi-select), and `Review Status` (status). Review options are `Under Review`, `Changes Requested`, `Approved`, and `Approved for Unpublishing`.

The Editing Log data source must accept: `Action` (title), `Resource` (relation to Resource), `Actor Email` (email), `Actor Role` (select), `Timestamp` (date), `Before Hash`, `After Hash`, `Change Summary`, and `Comment` (rich text). The log is append-only for the Worker integration.

## Verification and deployment

```bash
npm test
npm run typecheck
npx wrangler deploy --dry-run
npm run deploy
```

After deployment, confirm Cloudflare Access challenges an unauthenticated browser, then sign in as one editor and one approver. Save a harmless macron-bearing change, confirm the record is `Under Review`, inspect the Editing Log, request changes, and approve. If GitHub dispatch is configured, verify the returned Actions link and workflow run.

## Security notes

All writes require the exact same origin, JSON content type, a body no larger than 64 KiB, and an idempotency key. Responses use `no-store`, CSP, clickjacking, MIME-sniffing, referrer, and permissions protections. There is no CORS allowance. Approval is restricted to approver/admin; approvers cannot approve their own proposal, while admins must give an explicit self-approval reason. Unpublishing uses a separate explicit endpoint.
