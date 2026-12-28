# Ō Wairoa Whānau Website — Admin & Volunteer Editor Subsite

**Status:** Proposed project brief
**Prepared:** 27 December 2026
**Working name:** Whānau Website Editor
**Proposed address:** `manage.owairoawhanau.co.nz`

## 1. Project summary

Build a private, very simple editing subsite where approved admins and volunteers can update website content without opening Notion, editing Markdown/YAML, or using GitHub.

The public website remains a Jekyll site hosted from GitHub. Notion remains the canonical content database. The new subsite provides a friendly editing and approval layer in front of Notion, while Cloudflare protects access and runs the application backend.

### Recommended technical shape

- **Private editor app:** Cloudflare Workers with static assets, at `manage.owairoawhanau.co.nz`.
- **Login:** Cloudflare Access, initially using email one-time PIN and an exact email allow-list.
- **Application backend:** Cloudflare Worker API.
- **Content, proposals, review state and human-readable audit history:** existing and expanded Notion databases.
- **Application roles:** a small server-side configuration bound to approved Access email addresses; no separate database in the MVP.
- **Sensitive credentials:** Cloudflare Worker secrets; never placed in browser code.
- **Publishing:** after approval, the Worker writes the approved content to Notion and requests the appropriate GitHub Actions import/deploy workflow.
- **Public site:** unchanged in principle—GitHub remains the deployable archive and GitHub Pages remains the public host.

This separates three concerns cleanly:

1. **Notion:** current proposed content, review state, reviewer decisions and the human editing log.
2. **GitHub:** the last approved generated website files, tests, deployment history and rollback safety.
3. **Cloudflare:** authenticated access, server-side role checks and the simple editing interface.

## 2. Why this approach

### Cloudflare Access is a good login gate

Cloudflare Access can protect a self-hosted web application and can use one-time PIN login by email. Access provides a signed identity token to the protected application. This avoids building password storage, password reset and account recovery ourselves.

Use an **exact email allow-list**, not merely “anyone who can receive a PIN.” Access proves identity; the application still needs its own role checks for volunteer, approver and admin permissions.

### Access does not provide editorial approvals

Cloudflare Access controls who may open the application. It does not provide the content workflow required here. Draft submission, comparison, approval, rejection, comments and restoration must be implemented in the editor application.

### Notion alone cannot provide the required person-level audit trail

The Worker will write to Notion using one integration token. Notion will therefore see the integration as the API actor rather than reliably recording the individual volunteer’s identity for every change. The application must record the Cloudflare-authenticated person’s email and name in its own append-only audit log.

### Do not write unapproved edits into live Notion fields

The existing scheduled GitHub workflows import publishable Notion records. If a volunteer edits a currently public Notion record before approval, the scheduled importer could publish that unapproved change.

Therefore the importer must distinguish **review state** from **website visibility**. When an existing page is `Under Review` or `Changes Requested`, the importer preserves the exact last approved Git-generated output instead of rewriting or deleting it. A new record under review generates nothing. Only `Approved` records replace website output, and `Approved for Unpublishing` is allowed to remove previously approved output.

The Worker sets `Under Review` before writing proposed fields, records the authenticated person in a Notion **Website Editing Log**, and sets `Approved` last after review. This keeps the first release within Notion and GitHub without adding D1.

## 3. Project goals

1. Let a volunteer find and edit a page without knowing Notion, GitHub, Markdown, YAML or Jekyll.
2. Require login by approved email address.
3. Record who performed every meaningful action and when.
4. Prevent volunteer changes from reaching the public site before approval.
5. Give approvers a clear before/after comparison and one obvious decision.
6. Preserve the current Notion → GitHub → Jekyll publishing pipeline.
7. Make failures visible and recoverable rather than silently losing edits.
8. Keep the interface comfortable on phones as well as computers.
9. Preserve Māori macrons, line breaks, bold kāea text and culturally sensitive source wording exactly.
10. Allow future expansion to pānui, events and ordinary pages without rebuilding the platform.

## 4. Non-goals for the first release

- Replacing Notion as the canonical approved content source.
- Replacing GitHub Pages or the Jekyll public site.
- Giving volunteers direct GitHub or Notion access.
- A general-purpose page builder with arbitrary layouts.
- Simultaneous Google-Docs-style co-editing.
- Editing site templates, navigation code, CSS or deployment workflows through the volunteer interface.
- Sending pānui emails or managing Klaviyo campaigns.
- Treating `noindex` or an obscure URL as privacy protection.

## 5. Users and permissions

### Volunteer / Editor

Can:

- sign in;
- browse allowed content types;
- create a draft;
- edit their own draft;
- preview it;
- submit it for approval;
- view the status and reviewer comments for their drafts;
- withdraw a submitted draft before review, returning it to draft state.

Cannot:

- write directly to canonical Notion records;
- approve their own work;
- publish;
- change user access or roles;
- edit schema-sensitive fields unless explicitly enabled for that content type.

### Approver

Can do everything an editor can, plus:

- view the review queue;
- compare the current approved Git output with the proposed Notion fields;
- approve or reject with a comment;
- publish an approved proposal;
- restore prior approved Git content through a new approval event.

Default rule: an approver may not approve their own submitted change. An admin may override this only when the action is explicitly labelled and audited.

### Admin

Can:

- manage application roles for already Access-allowed email addresses;
- enable or disable users;
- configure which content types and fields volunteers may edit;
- inspect the audit log and failed publication jobs;
- retry safe failed jobs;
- archive abandoned drafts;
- perform an emergency self-approval with a required reason;
- manage application settings.

Cloudflare Access policy membership and application roles are separate. Removing either must remove effective access.

## 6. Content scope

### Existing Notion-backed content

#### Waiata

The existing Waiata database already has a structured parent/version model, including fields such as:

- `Record Type`
- `Name`
- `Website Slug`
- `Website Visibility`
- `Category`
- `Tags`
- `Artist`
- `Featured`
- `Display Order`
- `Parent Waiata`
- `Version Name`
- `Version Slug`
- `Groups`
- `Default Version`
- `Kaupapa`
- `Kupu`
- `Translation`
- `Meaning`
- `Notes`
- media URLs and Notion `Files`

The editor must understand the distinction between a waiata and its versions. Volunteers should see this as a simple page with shared details and one or more clearly labelled arrangements/versions—not as database relations.

Before approval-aware Waiata imports are enabled, the live data source must include `Website Path`, `Submitted Hash`, `Submitted By Email`, and `Submitted At`; `Review Status` remains a select and `Category` remains a multi-select. Both parent and version terminal approvals must carry a hash of every publication-affecting property. The importer fails closed on schema drift, missing hashes, or legacy flat rows rather than regenerating or deleting output from an incomplete approval state.

#### Resources

The existing resource database includes:

- title and English title;
- slug/path;
- summary and website description;
- keywords and tags;
- featured/public state;
- display order;
- body content.

The resource importer is older and should be upgraded to the same current Notion API version and safety conventions used by the waiata importer before the editor is allowed to publish resources.

### Content currently held mainly in GitHub

These need a deliberate migration into Notion before they can be safely edited through this subsite:

- ordinary pages such as About and Contact;
- pānui/news posts;
- featured event pages;
- page-level SEO text;
- selected navigation labels or contact details, if management wants these editable.

Recommended new databases:

1. **Website Pages** — ordinary managed pages.
2. **Pānui** — website news posts only; separate from Klaviyo campaign workflow.
3. **Featured Events** — long-form event pages and calendar-matching metadata.

Navigation structure, Jekyll layouts and site-wide technical configuration should remain code-managed in the first release.

### Recommended MVP scope

Build the platform around all content types, but release them in this order:

1. **Resources** — simpler form and good end-to-end proving ground.
2. **Waiata versions** — highest-value structured editing, with stricter cultural and formatting safeguards.
3. **Ordinary website pages.**
4. **Featured events.**
5. **Pānui posts.**

## 7. Required user experience

The interface must be designed for a person who does not know the underlying systems.

### Global design rules

- One primary action per screen.
- Plain labels: “Save draft”, “Send for approval”, “Approve and publish”.
- No database terminology, API IDs, YAML, Markdown or Git language in ordinary screens.
- Large touch targets, clear focus states and readable text.
- Mobile-first responsive layout.
- Autosave with a visible state: `Saving…`, `Draft saved`, or `Could not save`.
- Never discard entered text after a validation or network error.
- Use calm confirmation messages that say what happened and what happens next.
- Warn before leaving with unsaved changes.
- Show dates in Pacific/Auckland time and store timestamps in UTC.
- Preserve macrons and all Unicode text end to end.
- Meet WCAG 2.2 AA for contrast, keyboard use, focus, labels and error messages.

### Home screen

Show only the choices relevant to the user:

- **Edit website content**
- **My drafts**
- **Needs approval** — approvers/admins only, with a count
- **Recently published**

Then show large content-type cards:

- Waiata
- Resources
- Pages
- Events
- Pānui

Search should match title, alternate title, slug and group where appropriate.

### Content list

Each row/card should show:

- title;
- content type;
- current public state: Public, Unlisted or Draft;
- current workflow state if an edit exists;
- who last changed it through the editor;
- last changed date;
- one obvious `Edit` or `Continue draft` button.

Provide filters only when they solve a real task: `All`, `My drafts`, `Needs review`, `Published`.

### Editing form

Use content-specific guided forms rather than a universal raw editor.

Common behaviour:

- clearly saved proposal with optional debounced autosave;
- required fields clearly marked;
- short help text beside unfamiliar fields;
- safe dropdowns populated from the live Notion schema;
- preview available without submitting;
- sticky bottom action bar on narrow screens;
- destructive actions separated and confirmed;
- fields grouped into short sections.

For waiata:

- shared waiata details appear separately from version details;
- `Kupu` uses a line-break-preserving editor;
- direct bold formatting is available for kāea lines or labels;
- the preview must use the real website rendering rules;
- group selection uses names, never page IDs;
- only approved roles may change public visibility, default version or slugs.

For ordinary pages/resources:

- provide a constrained rich-text editor supporting headings, paragraphs, lists, links, bold and italic;
- do not allow arbitrary HTML;
- show a page preview using the public site’s CSS or a shared preview component.

### Submission screen

Before submission show:

- a concise summary of changed fields;
- validation warnings;
- preview link/button;
- optional note to the reviewer;
- `Send for approval` as the primary action.

After submission, keep the record `Under Review`. If an editor changes it again, append a new Editing Log event and require the approver to review the latest proposal hash.

### Review screen

Show:

- content title and type;
- submitter and submission time;
- submitter’s note;
- current canonical content on the left/top;
- proposed content on the right/bottom;
- field-level changes highlighted;
- rendered preview;
- conflict warning if Notion changed since the draft began;
- `Approve` and `Request changes`/`Reject` actions;
- required comment when rejecting or overriding a conflict.

For phone screens, use a clear `Current` / `Proposed` toggle instead of squeezing two columns together.

### Publication status screen

After approval, show a simple progress sequence:

1. Approved
2. Saved to Notion
3. Website build started
4. Tests passed
5. Live

If a step fails, preserve the approved Git output and show a clear retry/escalation state. Do not tell the user it is live until the exact public URL has been checked successfully.

## 8. Workflow and state model

### Review states

- `Draft`
- `Under Review`
- `Changes Requested`
- `Approval in Progress`
- `Approved`
- `Approved for Unpublishing`

Review state is independent of `Website Visibility` (`Public`, `Unlisted`, or `Draft`). A public page may be under review while its last approved public output remains live.

### Normal flow

1. User opens a Notion record through the editor.
2. Application reads and normalises the record and its current Git-generated approved output.
3. On every save, the Worker sets `Review Status` to `Under Review`, clears all prior submission metadata, and reads that state back before changing content fields.
4. User edits; saves update the Notion proposal fields while the importer continues serving the prior approved Git output.
5. Worker reads back every publishable field and appends an Editing Log event containing actor email, action, target page ID, timestamp and a field-change summary.
6. Submit stores `Submitted Hash`, `Submitted By Email`, and `Submitted At`. The SHA-256 hash covers content, path, slug, visibility, featured state and display order.
7. Approver compares the complete Notion proposal with the last approved generated output. The queue includes only proposals whose stored submission hash still matches the current publishable revision.
8. A rejection sets `Changes Requested` and records the reviewer comment.
9. Approval first moves the record to `Approval in Progress`, re-reads the locked proposal and submission metadata, enforces separation of duties, and sets `Approved` only after every check passes.
10. Backend dispatches the relevant GitHub import workflow and returns a searchable publication trace ID.
11. The importer validates the complete live schema and independently recalculates the terminal revision hash before generating, committing and deploying approved output.
12. Post-deployment URL verification and a publication-complete audit event remain a later operational enhancement; GitHub Actions and Pages currently provide deployment status.

### Rejection / changes requested

- reviewer comment is required;
- the record becomes `Changes Requested`;
- the existing approved website output remains unchanged;
- subsequent edits return the record to `Under Review` and append a new Editing Log event.

### Restore

A restore is not a hidden database rollback. Restore the prior approved content from Git into Notion as a new `Under Review` proposal, then follow the normal review process. Emergency admin restore may be faster but must require a reason and remain fully audited.

## 9. Data design

### Notion: canonical content

Continue using Notion page IDs as stable content identifiers. Do not match records only by title or slug.

Every managed content type needs:

- stable page ID;
- explicit record/content type;
- explicit publication state;
- stable website slug/path;
- fields used by the Jekyll generator;
- `Review Status` and review metadata;
- `Submitted Hash`, `Submitted By Email`, and `Submitted At` for revision-bound approval;
- optional `Last website publication` timestamp and approved Git commit for support visibility;
- schema documentation and exact allowed options.

For publication state, prefer one explicit select:

- `Public`
- `Unlisted`
- `Draft`

Keep `Website Visibility`, `Content Status` and `Review Status` semantically separate and documented. The importer and editor must share the same decision table.

### Website Editing Log database

Create a Notion data source whose records are append-only from the editor application. Each event contains:

- event/action type;
- target Notion page relation or stable page ID;
- target title and content type;
- authenticated actor email and role;
- timestamp;
- reviewer comment where applicable;
- before/after field hashes;
- safe field-change summary;
- GitHub workflow run ID and approved commit when applicable;
- live verification result.

Do not store Access tokens, Notion tokens or GitHub tokens in the log. Ordinary editor routes may create log records but may not alter or delete earlier log records.

### Application role configuration

For the MVP, keep a small JSON mapping of lowercased email addresses to `editor`, `approver`, or `admin` in a Worker secret. Cloudflare Access remains the outer allow-list. Updating roles requires a configuration deployment and is intentionally an admin operation. Move roles into a database only if administration becomes frequent enough to justify it.

### Optional R2 storage

Add Cloudflare R2 only if the first release includes direct file/image uploads. Use it for temporary and approved media objects, with file type/size checks and orphan cleanup. If uploads are deferred, keep MVP media editing to validated existing URLs and Notion file selections.

## 10. Application architecture

### Frontend

Recommended:

- small TypeScript application;
- server-rendered HTML or a lightweight component framework;
- avoid a heavy CMS framework unless a prototype proves it reduces complexity;
- static assets served by the Worker;
- accessible native form controls;
- shared design tokens matching the public site without copying its whole Jekyll runtime.

The product should feel like a set of simple forms, not an enterprise CMS.

### Worker API

Suggested routes:

- `GET /api/me`
- `GET /api/content?type=&query=&status=`
- `GET /api/content/:type/:id`
- `PATCH /api/content/:type/:id` — enter review first, then save managed fields
- `POST /api/content/:type/:id/submit`
- `POST /api/content/:type/:id/request-changes`
- `POST /api/content/:type/:id/approve`
- `POST /api/content/:type/:id/unpublish`
- `POST /api/content/:type/:id/publish`
- `GET /api/content/:type/:id/preview`
- `GET /api/audit`

Every state-changing route must:

1. authenticate the Access identity;
2. authorise the application role;
3. validate request and current state;
4. use an idempotency key where retries could duplicate work;
5. use the safe Notion write order and read back every managed field;
6. append a Website Editing Log event;
7. return the new canonical application state.

### Access identity handling

- Protect the production hostname with Cloudflare Access.
- Validate the Access JWT in the Worker, including issuer/audience/signature and expiry.
- Use the validated email as the external identity key.
- Do not trust a browser-supplied email header or request body field.
- Reject authenticated Access users who are absent from the server-side role configuration.
- Configure a short, practical session duration and document offboarding.

### Notion adapter

Create one backend adapter per content type. Each adapter owns:

- live schema retrieval and validation;
- Notion-to-form normalisation;
- form-to-Notion payload construction;
- exact managed field list;
- rich-text annotation mapping;
- relation resolution;
- publication-state rules;
- read-back comparison;
- public URL calculation.

Never expose the Notion integration token to the browser.

Populate select choices from the live schema where practical. Fail closed when a required property is missing, renamed or has the wrong type.

### GitHub publisher

Use a fine-grained credential or GitHub App with only the permissions required to dispatch and inspect workflows. Do not give the browser GitHub credentials.

Preferred flow:

- approved Notion write succeeds and is verified;
- dispatch the content-type import workflow;
- capture/identify the resulting workflow run;
- monitor import and deploy runs;
- expose progress to the editor;
- verify the public page after deployment.

The current GitHub workflow-dispatch endpoint returns the workflow run ID and run URLs. Capture those directly. Also pass a unique `publication_job_id` input into the workflow and include it in the run name, commit message and logs so support staff can trace the application job through GitHub without relying only on timestamps.

## 11. Changes required in the existing repository

### Importers

- Add a shared, documented content publication contract.
- Upgrade the resource importer to the current Notion API version and current database/data-source parent conventions.
- Add strict schema checks before generating files.
- Preserve Notion rich-text formatting required by each content type.
- Fail closed on unknown publication states.
- Keep generated-path collision and safe-cleanup protections.
- Add importers for Website Pages, Pānui and Featured Events when those content types are migrated.
- Ensure stale generated files are removed only when the complete source state is valid.

### Workflows

For each content type:

- retain scheduled fallback imports;
- support manual/API `workflow_dispatch`;
- accept a publication trace ID input;
- run focused importer tests;
- commit only generator-owned paths;
- include the publication trace ID in commit messages where available;
- dispatch or naturally trigger the existing deploy workflow;
- expose useful failure logs;
- keep concurrency rules so one publication cannot overwrite another unexpectedly.

### Deployment verification

The editor backend should not mark a job `published` only because GitHub reports success. It must also verify:

- expected public URL returns success;
- expected canonical/slug is present;
- expected approval marker or content hash is represented in the deployed output;
- an unpublished/draft page is absent when the approved change removes it.

A non-visible generated approval marker can be added to page metadata or HTML comments for reliable verification.

### Repository safety

- Generated content remains clearly marked.
- Human-authored and generator-owned paths remain separate.
- Workflows use least privilege.
- Existing tests, Jekyll build and SEO audit remain release gates.
- Publication commits remain reversible through Git history.

## 12. Security and privacy requirements

- Protect the exact production hostname, not only a temporary Cloudflare URL.
- Use an exact email allow-list in Access.
- Keep a second application role check in server-side Worker configuration.
- Store Notion and GitHub credentials only as Worker secrets or GitHub secrets.
- Validate Access JWTs server-side.
- Enforce authorisation on every API route; hiding a button is not authorisation.
- Apply CSRF protection or strict same-site/origin checks to state-changing requests.
- Set secure, HTTP-only, same-site cookies only if the app adds its own session.
- Use Content Security Policy and other standard security headers.
- Sanitize rich text and allowlist URL schemes.
- Limit accepted upload types and sizes.
- Add rate limits to write, login-sensitive and publication endpoints.
- Do not log tokens, full JWTs, sensitive Notion data or uploaded private files.
- Define audit retention and who may view it.
- Back up affected Notion schemas and rows before schema migrations.
- Document user offboarding: remove Access allowance and disable the app user.
- Treat unlisted website pages as shareable, not private.

## 13. Reliability and conflict controls

- Saves must be idempotent and must never set `Approved` implicitly.
- Set `Under Review` before proposed fields and `Approved` last.
- Approval must re-read the live Notion record, schema and expected review state.
- Use optimistic concurrency based on page ID, `last_edited_time` and proposal hash.
- Schema drift blocks publishing and alerts an admin.
- A Notion write is successful only after read-back verification.
- A GitHub workflow request is successful only after the exact run is identified.
- A publication is successful only after live URL verification.
- Safe retries must not duplicate records, comments, audit events or workflow jobs.
- If GitHub fails after Notion succeeds, retain the verified canonical state and retry publication without rewriting Notion unnecessarily.
- If Notion partially updates, stop, show a support state and compare every managed field before any retry.

## 14. Testing and acceptance criteria

### Automated tests

#### Authentication and permissions

- invalid/missing Access identity is rejected;
- disabled app user is rejected;
- editor cannot approve or publish;
- approver cannot approve own submission by default;
- admin override requires a reason and creates an audit event.

#### Workflow

- Draft → Under Review → Approved → imported → published;
- Changes Requested preserves the prior approved website output;
- Approved for Unpublishing removes only verified generator-owned output;
- invalid state transitions are rejected;
- retries are idempotent.

#### Notion contracts

- exact live schema names/types/options are checked;
- exact write payloads are asserted;
- relation page IDs, not labels, are submitted;
- Unicode, macrons, line breaks and bold annotations round-trip;
- an unexpected proposal change since review causes a conflict;
- read-back mismatch prevents publication.

#### Import and deploy

- approved fields generate expected Jekyll files;
- an existing under-review record preserves byte-equivalent approved output;
- a new under-review record generates no output;
- a related waiata record under review freezes the complete aggregate;
- unknown review states fail closed without cleanup;
- changed slug removes safe stale generated output and creates the new path;
- generated output passes tests, Jekyll build and SEO audit;
- public/unlisted/draft rules are consistent across pages, listings and sitemap.

#### Audit

- every state change records actor, time, action, target and proposal hash;
- audit events cannot be edited through normal application routes;
- no secret values appear in logs or audit records.

### Browser testing

At desktop and narrow-phone sizes verify:

- login redirects correctly;
- home and content lists are readable without horizontal scrolling;
- first field receives useful focus;
- autosave state is visible;
- entered text survives errors;
- preview matches website formatting;
- Current/Proposed comparison works on phone;
- controls are keyboard accessible;
- focus order and error summaries are sensible;
- publishing progress updates without requiring technical knowledge;
- browser console is clean.

### MVP acceptance criteria

The first production release is complete when:

1. an allow-listed volunteer can log in by email;
2. the volunteer can edit a supported record and save a draft;
3. the volunteer can submit it;
4. an approver sees an accurate before/after comparison;
5. the approver can request changes or approve;
6. approval writes the exact content to Notion and verifies it;
7. the correct GitHub workflow runs;
8. the public site deploys successfully;
9. the exact live page is verified;
10. the audit view shows the volunteer, approver and publication events;
11. unapproved content never appears on the public website;
12. the complete flow works on a phone.

## 15. Delivery phases

### Phase 0 — Discovery and contracts

Deliverables:

- inventory of every website content type and current source;
- live Notion schema snapshots and representative records;
- field ownership matrix: volunteer-editable, approver-only, code-only;
- publication-state contract;
- Access/login decision;
- wireframes for editor and reviewer flows;
- threat model and privacy review;
- exact MVP content type decision.

### Phase 1 — Platform foundation

Deliverables:

- Cloudflare Worker project and custom hostname;
- Access application and exact email policy;
- JWT validation;
- Notion Review Status and Website Editing Log schemas;
- server-side users/roles configuration;
- audit-event infrastructure;
- Notion read-only adapter;
- content list/search and record view;
- deployment environments: local, preview/staging and production.

### Phase 2 — Draft editing

Deliverables:

- first content-type form;
- safe in-place proposal saving and editing history;
- validation;
- preview;
- conflict base capture;
- My Drafts screen;
- responsive/accessibility pass.

### Phase 3 — Approval workflow

Deliverables:

- submit/withdraw;
- review queue;
- proposal hashes and last-approved Git comparison;
- field-level diff;
- comments and changes requested;
- role separation;
- approval audit trail.

### Phase 4 — Publishing

Deliverables:

- verified Notion write;
- workflow dispatch integration;
- publication job tracking;
- importer/workflow changes;
- GitHub run monitoring;
- live URL verification;
- retry and support states.

### Phase 5 — Pilot and hardening

Deliverables:

- pilot with one or two real volunteers and one approver;
- usability observations and simplified wording;
- security review;
- phone/desktop browser matrix;
- backup and restore test;
- operational runbook;
- onboarding guide;
- production launch.

### Phase 6 — Additional content types

Add one content type at a time, including its schema contract, form, preview, tests, importer, workflow and live verification. Do not expose a generic raw editor as a shortcut.

## 16. Operational ownership

### Admin routine

- maintain Access allow-list;
- maintain app roles;
- review failed publication runs;
- respond to schema drift;
- review audit events when needed;
- periodically test backup restoration;
- disable departed volunteers promptly.

### Monitoring/alerts

Alert admins for:

- repeated Notion API failures;
- schema mismatch;
- publication job failure;
- GitHub workflow failure;
- live verification failure;
- unexpected authentication/authorisation failures;
- Notion review-state or audit-log write errors.

Routine successful publication should remain low-noise. The editor should show status in-app, with consolidated alerts for exceptions.

### Runbooks required

- add/remove a volunteer;
- change a user role;
- recover a stuck draft;
- resolve a Notion conflict;
- retry a failed GitHub publication;
- roll back a bad website publication;
- restore Notion schema/records from backup;
- rotate Notion/GitHub credentials;
- respond to a suspected account compromise.

## 17. Decisions needed before implementation

1. **MVP content type:** recommended Resources first, then Waiata Versions.
2. **Login method:** recommended email one-time PIN first; add Google/Microsoft sign-in later only if it meaningfully reduces friction.
3. **Approver rule:** recommended no self-approval except audited admin emergency override.
4. **Who may change slugs and visibility:** recommended approver/admin only.
5. **File uploads in MVP:** recommended defer; support existing/validated URLs and Notion files first.
6. **Ordinary pages migration:** decide which pages should become editable and which remain code-managed.
7. **Pānui boundary:** confirm the subsite edits website posts only and does not send Klaviyo campaigns.
8. **Audit retention:** choose retention period and who may view/export it.
9. **Production notification:** choose whether successful publication needs email/Discord notification or only in-app status. Recommended: exceptions plus an optional concise completion message, not every autosave/update.

## 18. Recommended first slice

The safest useful first slice is:

- `manage.owairoawhanau.co.nz` protected by Access email login;
- editor, approver and admin roles;
- Resource records only;
- safe proposal editing in Notion while Git preserves the approved live output;
- submit, compare, request changes and approve;
- verified write to Notion;
- dispatch the Resource import workflow;
- monitor deployment and verify the resource page live;
- append-only Notion editing history.

This proves every difficult boundary with the least complicated content model. Once stable, reuse the platform for Waiata while adding the stricter parent/version, rich-text, relation, visibility and cultural-source protections.

## 19. Official references reviewed

### Cloudflare

- Self-hosted Access applications: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/
- One-time PIN login: https://developers.cloudflare.com/cloudflare-one/identity/one-time-pin/
- Access authorization cookie/JWT: https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/
- Validate Access JWTs: https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
- Workers static assets: https://developers.cloudflare.com/workers/static-assets/
- Worker secrets: https://developers.cloudflare.com/workers/configuration/secrets/

### Notion

- API authentication: https://developers.notion.com/reference/authentication
- Page property values: https://developers.notion.com/reference/page-property-values
- Update page properties: https://developers.notion.com/reference/update-page
- Query a data source: https://developers.notion.com/reference/post-database-query

### GitHub

- Create a workflow dispatch event: https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event
- Manually run a workflow: https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow
- Workflow runs API: https://docs.github.com/en/rest/actions/workflow-runs

## 20. Final recommendation

Proceed with **Cloudflare Access + Worker + Notion review states and editing log**, while preserving the existing GitHub/Jekyll deployment path and adding no D1 dependency to the MVP.

The crucial design decision is importer preservation: proposed fields may live in Notion, but `Under Review` and `Changes Requested` records must retain their exact last approved Git-generated output. Only `Approved` replaces output, and only `Approved for Unpublishing` removes it. Add D1 later only if simultaneous drafts, immutable full snapshots, complex queues or resumable application-owned jobs become genuine requirements.
