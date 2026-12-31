# Ō Wairoa Resource editor

`VISIBILITY_CLAIMS` is a private SQLite-backed Durable Object binding, not D1. Deploy the `visibility-v1` migration with the Worker. Only the first explicit admin visibility selection uses it. A per-page opaque claim survives restarts and ambiguous writes. A known rejection releases it; ordinary edits never require it. If a conflict persists, reopen and inspect Notion and the editing log. If still blank, pause writes and reconcile outstanding requests before an operator clears that page’s claim. Never auto-expire or bulk-reset claims. Do not edit visibility directly in Notion during initialization.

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

Create a Cloudflare Access self-hosted application for the exact editor hostname. Set `ACCESS_TEAM_DOMAIN` to the team domain (for example `team.cloudflareaccess.com`) and `ACCESS_AUD` to the application audience tag. The Worker validates the JWT issuer, audience, expiry, email, key ID, and RS256 signature against the team JWKS. Restrict the Access policy to invited volunteers: every verified email admitted to this application receives Editor permissions, including Resource edits and submissions. Remove volunteers in Access, not just in the Worker role map.

## Worker configuration

Set non-secret vars in `wrangler.toml`, the Cloudflare dashboard, or deployment automation:

- `APP_ORIGIN` — exact editor origin, with no trailing slash
- `ACCESS_TEAM_DOMAIN`
- `ACCESS_AUD`
- `NOTION_VERSION` — `2026-03-11` (full properties for list and review queries; verify fields, not just counts, before changing).
- `NOTION_RESOURCE_DATA_SOURCE_ID`
- `NOTION_EDIT_LOG_DATA_SOURCE_ID`
- `PUBLIC_SITE_BASE_URL`
- `GITHUB_OWNER` and `GITHUB_REPO` — set in `wrangler.toml` with `GITHUB_WORKFLOW` so the approved comparison does not depend on dashboard variables. Keep `GITHUB_TOKEN` only in Worker secrets.
- `GITHUB_WORKFLOW` — import workflow filename to dispatch after approval (normally `import-notion-resources.yml`)
- Set `ENVIRONMENT=production` in production

Set secrets without committing their values:

```bash
npx wrangler secret put NOTION_API_TOKEN
npx wrangler secret put ROLE_CONFIG_JSON
# Optional, only for import workflow dispatch:
npx wrangler secret put GITHUB_TOKEN
```

`ROLE_CONFIG_JSON` uses exact, lowercased emails in `editor`, `approver`, and `admin` arrays. Only elevated roles need individual entries in production. The local test bypass still requires an explicit entry. Start from `role-config.example.json`.

## Editing content

- On the main Waiata page, set the shared name, artist, categories, tags and website description. Categories and tags come from the Waiata data source, not the Resources list.
- Choose the relevant version to edit its name, source, kaupapa, kupu, translation, meaning, notes, groups, practice notice, website description and media links. Notes are website content, not private editorial comments. The unlisted notice is for visitors with the link. Unlisted pages are not secure.
- Use the audio, video, PDF and image fields for links to existing media. Video File refers to a hosted video, not a device file or an upload. Image URL is metadata and does not by itself add an image to the public page layout.
- Save the draft before submitting. Admin approval is still required for Waiata and version changes. Only admins edit Groups. Resources keep their separate review workflow. The editor does not grant access to internal workflow properties, change destination paths or move versions between Waiata.

## Required Notion schema

The Resource data source must have: `Name` (title); `English Title`, `Summary`, `Website Description`, `Keywords`, `Website Body Markdown`, `Website Path`, `Website Slug`, and `Submitted Hash` (rich text); `Tags` (multi-select); `Website Visibility` (select); `Review Status` (select or status); `Featured` (checkbox); `Display Order` (number); `Submitted By Email` (email); and `Submitted At` (date). The submitted SHA-256 hash covers every publishable field, including path, slug, visibility, featured state, and display order. The importer independently recalculates this hash and refuses to publish any terminal approval whose stored hash does not match.

The live `Review Status` is a select; legacy status properties are also accepted. Review options are `Draft`, `Under Review`, `Changes Requested`, `Approval in Progress`, `Approved`, and `Approved for Unpublishing`. `Approval in Progress` is a short server-owned lock; importers freeze the prior approved output while it is present. Visibility options are `Public`, `Unlisted`, and `Draft`. Verify each existing record's visibility and review state before publishing. Do not use `--push-existing` to initialise approval data.

Share the Website Editing Log with the same internal connection as Waiata Resources. It needs read and insert permissions on the log, and read and update on Resources. Never share the log publicly: it contains actor emails. Keep access to its parent page restricted. The Worker checks the log before saving, so resource listing alone cannot establish write readiness.

The Editing Log data source must accept: `Action` (title), `Resource` (relation to Resource), `Actor Email` (email), `Actor Role` (select), `Timestamp` (date), and `Before Hash`, `After Hash`, `Change Summary`, `Comment`, `Idempotency Key`, and `Request ID` (rich text). The log is append-only for the Worker integration.

## Verification and deployment

```bash
npm test
npm run typecheck
npx wrangler deploy --dry-run
npm run deploy
```

After deployment, confirm Cloudflare Access challenges an unauthenticated browser, then sign in as one editor and one approver. Save a harmless macron-bearing change, submit it, confirm only the submitted revision appears in the review queue, and verify the approved/proposed comparison against GitHub. Request changes, resubmit, approve, and confirm the importer workflow and public page. Use the approver-only `publish` retry endpoint if dispatch fails after Notion has already reached an approved terminal state.

## Security notes

All writes require the exact same origin, JSON content type, a body no larger than 64 KiB, and an idempotency key. Responses use `no-store`, CSP, clickjacking, MIME-sniffing, referrer, and permissions protections. There is no CORS allowance. Resource bodies reject raw HTML and unsafe Markdown link schemes. Every page ID is checked against the configured Resource data source. Saving invalidates prior submission metadata; approval requires the exact submitted hash, takes a temporary lock, and prevents approver self-approval. Admin self-approval requires an explicit reason. Unpublishing uses a separate exact-hash transition.
