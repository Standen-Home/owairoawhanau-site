# Owairoa Whānau — Website (GitHub Pages)

This repo is a simple Jekyll site designed so whānau can add waiata and pānui easily.

## Editing content (the common tasks)

### Waiata source of truth

Public waiata are now maintained in the shared Notion **Waiata Songs** database and
imported into `_waiata/` for the Jekyll build. The generated files retain the Notion
page ID in front matter so records can be matched safely.

The one-time Markdown-to-Notion seed completed before the parent/version migration.
`--push-existing` is now deliberately disabled for waiata because generated canonical
and version files must not write back over the structured Notion records.

To pull public Notion records into the repository:

```bash
NOTION_API_KEY=... python3 scripts/import_notion_waiata.py --pull
```

The scheduled GitHub Action requires a repository secret named `NOTION_API_KEY`.
It commits generated changes and dispatches the Pages deployment workflow.

### Resource source of truth

Public resource pages are maintained in the shared Notion **Waiata Resources**
database and imported into `_resources/`:

```bash
NOTION_API_KEY=... python3 scripts/import_notion_resources.py --push-existing
NOTION_API_KEY=... python3 scripts/import_notion_resources.py --pull
```

The resource importer preserves the page body Markdown, website path, and stable
Notion page ID in generated front matter.

### Add a new waiata or version
1. Create a parent row in the Notion **Waiata Songs** database and set `Record Type` to `Waiata`.
2. Put shared information on the parent: `Name`, category, artist/composer, tags, website slug, featured setting, public setting, and display order.
3. Add a sub-item beneath the parent and set its `Record Type` to `Version`. Every waiata needs at least one version sub-item, even when only one version is currently known.
4. On the version, set:
   - `Parent Waiata`
   - `Version Name` and `Version Slug`
   - `Groups`
   - `Review Status`
   - `Public`
   - exactly one public version as `Default Version`
5. Fill the version content fields: `Kaupapa`, `Kupu`, `Translation`, `Meaning`, and `Notes`.
   `Kupu` is the lyrics field; the importer adds the website formatting around it.
   Format kāea/caller text as **bold directly in Notion**, for example:

   ```text
   Kāea: Tīhei mauri ora
   Katoa: Tīhei mauri ora
   ```

   Select the kāea line (or only the `Kāea:` label) and apply Notion's **Bold** formatting. Typing double asterisks may cause Notion to apply the bold formatting and remove the visible asterisks; that is expected, and the importer preserves the resulting Notion bold annotation on the website.
6. Add version-specific media URLs in the matching Notion fields:
   - `Audio URL`
   - `PDF URL`
   - `Video URL`
   - `Image URL`
7. Run the Notion import, or wait for the scheduled GitHub Action.

The website creates one canonical page for each public parent, a direct page for each public version, and a landing page for every public group. A waiata is published only when both its parent and at least one version have `Public` checked. Unpublishing a parent or version removes its generated website file during the next import.

Group records are maintained in the shared Notion **Waiata Groups** database. Relate groups to version sub-items rather than using tags for group membership.

The Markdown files in `_waiata/`, `_waiata/versions/`, and `_groups/` are generated deploy output; edit the Notion records rather than editing those files directly.

### Add a pānui (news post)
1. Add a file to `_posts/` named like `YYYY-MM-DD-title.md`.
2. Include front matter like:

```yaml
---
title: "Practice update"
date: 2026-03-20
---
```

3. Write your update and commit.

### Add a featured event page
1. Add a file to `_featured_events/` named like `YYYY-MM-DD-title.md`.
2. Include front matter like:

```yaml
---
title: "Matariki Whakanui"
event_date: 2026-07-18
calendar_summary: "Matariki O Wairoa Marae"
calendar_start: "2026-07-18"
---
```

3. Write the full event details in the body.
4. If you want the calendar card to link to this page automatically, make sure `calendar_summary` and `calendar_start` match the calendar event, or use `calendar_uid` instead. For a recurring event that has more than one calendar UID, use:

```yaml
calendar_uids:
  - "first-series-uid@google.com"
  - "next-series-uid@google.com"
```

5. Featured events normally disappear from the Featured Events list and nav after `event_date`. For evergreen/recurring pages, set `event_end_date` to the last date the page should stay listed.
6. Featured event pages automatically show a "Next event" card when their calendar matching fields find an upcoming Google Calendar event.

### Edit navigation
Edit `_data/navigation.yml`.

## Weekly maintainer checklist

1. Add or update the latest pānui in `_posts/`.
2. Check the public Google Calendar has the next practice/event details.
3. Feature any waiata the group is currently learning by setting `featured: true`.
4. Keep any whānau-only waiata as `public: false`.
5. Push to `main`, then check the GitHub Pages deploy completed successfully.

## Waiata fields
Each waiata supports front matter like:

```yaml
---
layout: waiata
title: "Toia Mai"
slug: toia-mai
category: waiata-tira
tags:
  - beginner
composer: ""
featured: false
public: true
audio: "/assets/audio/toia-mai.mp3"
pdf: "/assets/pdfs/toia-mai.pdf"
video_url: ""
image: ""
order: 10
---
```

## Calendar events
The site reads the public Google Calendar ICS feed during the Jekyll build using `_plugins/calendar_reader.rb`.

Recurring events are expanded at build time so future instances from repeating calendar entries appear on the home page and calendar page.

## Local preview (optional)
If you have Ruby/Jekyll installed:

```bash
bundle install
bundle exec jekyll serve
```

(If you don’t, you can still edit files directly on GitHub and let Pages build it.)
