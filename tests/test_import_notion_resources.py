import importlib.util
from copy import deepcopy
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "import_notion_resources.py"
spec = importlib.util.spec_from_file_location("import_notion_resources", MODULE_PATH)
assert spec is not None and spec.loader is not None
resources = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)


class NotionResourceTests(unittest.TestCase):
    def test_whole_number_order_matches_worker_json(self):
        def revision(value):
            return resources.resource_revision_hash({'properties': {'Display Order': {'type': 'number', 'number': value}}})
        self.assertEqual(revision(1.0), revision(1))
        self.assertNotEqual(revision(1.5), revision(1))

    def test_full_property_query_version_matches_editor(self):
        # 2026-12-01 returns only Name for the unfiltered list endpoint.
        self.assertEqual(resources.NOTION_VERSION, "2026-03-11")
        config = (Path(__file__).resolve().parents[1] / 'editor/wrangler.toml').read_text()
        self.assertIn(f'NOTION_VERSION = "{resources.NOTION_VERSION}"', config)

    def test_review_select_is_supported_but_plain_text_is_rejected(self):
        from unittest.mock import patch
        props = {key: {'type': kind} for key, kind in resources.RESOURCE_SCHEMA.items()}
        with patch.object(resources, 'notion_request', return_value={'properties': props}):
            props['Review Status']['type'] = 'select'
            resources.validate_live_schema('test')
            props['Review Status']['type'] = 'rich_text'
            with self.assertRaisesRegex(ValueError, 'Review Status'):
                resources.validate_live_schema('test')

    def test_missing_review_status_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "missing Review Status"):
            resources.review_action({})

    def test_unknown_review_status_is_rejected(self):
        props = {"Review Status": {"type": "status", "status": {"name": "Published-ish"}}}
        with self.assertRaisesRegex(ValueError, "unknown Review Status"):
            resources.review_action(props)

    def test_validate_live_schema_fails_closed_on_type_drift(self):
        schema = {"properties": {name: {"type": kind} for name, kind in resources.RESOURCE_SCHEMA.items()}}
        original_request = resources.notion_request
        setattr(resources, "notion_request", lambda *args, **kwargs: schema)
        try:
            resources.validate_live_schema("token")
            schema["properties"]["Display Order"]["type"] = "rich_text"
            with self.assertRaisesRegex(ValueError, "Display Order must be number"):
                resources.validate_live_schema("token")
        finally:
            setattr(resources, "notion_request", original_request)

    def test_missing_website_visibility_is_rejected(self):
        props = {"Review Status": {"type": "status", "status": {"name": "Approved"}}}
        with self.assertRaisesRegex(ValueError, "missing Website Visibility"):
            resources.review_action(props)

    def test_review_action_enforces_publish_and_unpublish_combinations(self):
        def props(review, visibility):
            return {
                "Review Status": {"type": "status", "status": {"name": review}},
                "Website Visibility": {"type": "select", "select": {"name": visibility}},
            }

        self.assertEqual(resources.review_action(props("Draft", "Draft")), ("freeze", "Draft"))
        self.assertEqual(resources.review_action(props("Under Review", "Public")), ("freeze", "Public"))
        self.assertEqual(resources.review_action(props("Approval in Progress", "Public")), ("freeze", "Public"))
        self.assertEqual(resources.review_action(props("Approved", "Public")), ("publish", "Public"))
        self.assertEqual(resources.review_action(props("Approved", "Unlisted")), ("publish", "Unlisted"))
        self.assertEqual(resources.review_action(props("Approved for Unpublishing", "Draft")), ("unpublish", "Draft"))
        with self.assertRaisesRegex(ValueError, "unknown Website Visibility"):
            resources.review_action(props("Draft", "Members"))
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            resources.review_action(props("Approved", "Draft"))
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            resources.review_action(props("Approved for Unpublishing", "Public"))

    def test_read_existing_resources_defaults_to_public(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "_resources").mkdir()
            (root / "_resources" / "guide.md").write_text(
                "---\ntitle: Guide\ntitle_en: Help\nslug: guide\ntags:\n  - info\nsummary: A guide\n---\n\n## Start\nKia ora\n",
                encoding="utf-8",
            )
            records = resources.read_existing_resources(root)
            self.assertEqual(len(records), 1)
            self.assertTrue(records[0]["public"])
            self.assertEqual(records[0]["_body"], "\n\n## Start\nKia ora\n")

    def test_page_properties_include_resource_metadata_and_full_body(self):
        record = {
            "title": "Guide",
            "title_en": "Help",
            "slug": "guide",
            "tags": ["info"],
            "summary": "A guide",
            "seo_description": "A search description for the guide.",
            "keywords": "guide help",
            "featured": True,
            "public": True,
            "_path": Path("_resources/guide.md"),
            "_body": "x" * 4000,
        }
        properties = resources.page_properties(record)
        self.assertEqual(properties["English Title"]["rich_text"][0]["text"]["content"], "Help")
        self.assertTrue(properties["Featured"]["checkbox"])
        self.assertEqual(properties["Website Path"]["rich_text"][0]["text"]["content"], "guide.md")
        self.assertEqual(
            properties["Website Description"]["rich_text"][0]["text"]["content"],
            "A search description for the guide.",
        )
        self.assertGreater(len(properties["Website Body Markdown"]["rich_text"]), 1)
        self.assertEqual(properties["Review Status"]["status"]["name"], "Approved")
        self.assertEqual(properties["Website Visibility"]["select"]["name"], "Public")

    def test_build_markdown_uses_stable_path_and_source_id(self):
        row = {
            "id": "resource-page-123",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Guide"}]},
                "English Title": {"type": "rich_text", "rich_text": [{"plain_text": "Help"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "guide"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "guide.md"}]},
                "Summary": {"type": "rich_text", "rich_text": [{"plain_text": "A guide"}]},
                "Website Description": {"type": "rich_text", "rich_text": [{"plain_text": "A focused search description."}]},
                "Keywords": {"type": "rich_text", "rich_text": []},
                "Tags": {"type": "multi_select", "multi_select": [{"name": "info"}]},
                "Featured": {"type": "checkbox", "checkbox": True},
                "Public": {"type": "checkbox", "checkbox": True},
                "Display Order": {"type": "number", "number": 1},
                "Website Body Markdown": {"type": "rich_text", "rich_text": [{"plain_text": "\n\n## Start\nKia ora\n"}]},
            },
        }
        path, content = resources.build_markdown(row)
        self.assertEqual(path, Path("_resources/guide.md"))
        self.assertIn('title_en: "Help"', content)
        self.assertIn('seo_description: "A focused search description."', content)
        self.assertIn('notion_page_id: "resource-page-123"', content)
        self.assertIn("## Start\nKia ora", content)

    def test_build_markdown_separates_front_matter_from_body_without_leading_newline(self):
        row = {
            "id": "resource-page-front-matter",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Guide"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "guide"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "guide.md"}]},
                "Website Visibility": {"type": "select", "select": {"name": "Public"}},
                "Website Body Markdown": {"type": "rich_text", "rich_text": [{"plain_text": "# Heading\nBody"}]},
            },
        }

        _, content = resources.build_markdown(row)

        self.assertIn("\n---\n# Heading\nBody", content)
        metadata, body = resources.split_front_matter(content)
        self.assertEqual(metadata["notion_page_id"], "resource-page-front-matter")
        self.assertEqual(body, "\n# Heading\nBody")

    def test_build_markdown_rejects_raw_html_and_unsafe_link_schemes(self):
        def row(body):
            return {
                "id": "unsafe-body",
                "properties": {
                    "Name": {"type": "title", "title": [{"plain_text": "Unsafe"}]},
                    "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "unsafe"}]},
                    "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "unsafe.md"}]},
                    "Website Visibility": {"type": "select", "select": {"name": "Public"}},
                    "Website Body Markdown": {"type": "rich_text", "rich_text": [{"plain_text": body}]},
                },
            }

        with self.assertRaisesRegex(ValueError, "raw HTML"):
            resources.build_markdown(row("<script>alert(1)</script>"))
        with self.assertRaisesRegex(ValueError, "unsafe link"):
            resources.build_markdown(row("[click](javascript:alert(1))"))
        with self.assertRaisesRegex(ValueError, "unsafe link"):
            resources.build_markdown(row("[click][x]\n\n[x]: javascript:alert(1)"))
        with self.assertRaisesRegex(ValueError, "unsafe link"):
            resources.build_markdown(row("[click][x]\n\n[x]: java&#x73;cript:alert(1)"))

    def test_build_markdown_rejects_unsafe_website_path(self):
        row = {
            "id": "unsafe",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Unsafe"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "unsafe"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "../escape.md"}]},
                "Public": {"type": "checkbox", "checkbox": True},
            },
        }
        with self.assertRaisesRegex(ValueError, "Website Path"):
            resources.build_markdown(row)

    def test_build_markdown_rejects_unsafe_website_slug(self):
        row = {
            "id": "unsafe-slug",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Unsafe"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "../escape"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "safe.md"}]},
                "Public": {"type": "checkbox", "checkbox": True},
            },
        }
        with self.assertRaisesRegex(ValueError, "Website Slug"):
            resources.build_markdown(row)

    def test_pull_freezes_pending_preserves_absent_and_requires_explicit_unpublish(self):
        def prop(kind, value):
            if kind == "title":
                return {"type": kind, kind: [{"plain_text": value}]}
            if kind == "rich_text":
                return {"type": kind, kind: [{"plain_text": value}] if value else []}
            if kind in {"select", "status"}:
                return {"type": kind, kind: {"name": value} if value else None}
            if kind == "multi_select":
                return {"type": kind, kind: [{"name": item} for item in value]}
            return {"type": kind, kind: value}

        def row(row_id, review, visibility, path, name="Resource"):
            result = {
                "id": row_id,
                "properties": {
                    "Name": prop("title", name),
                    "English Title": prop("rich_text", ""),
                    "Summary": prop("rich_text", "Summary"),
                    "Website Description": prop("rich_text", "Description"),
                    "Keywords": prop("rich_text", "keywords"),
                    "Tags": prop("multi_select", ["info"]),
                    "Featured": prop("checkbox", False),
                    "Display Order": prop("number", 1),
                    "Review Status": prop("status", review),
                    "Website Visibility": prop("select", visibility),
                    "Website Slug": prop("rich_text", "resource"),
                    "Website Path": prop("rich_text", path),
                    "Website Body Markdown": prop("rich_text", "New body"),
                },
            }
            if review in {"Approved", "Approved for Unpublishing"}:
                result["properties"]["Submitted Hash"] = prop("rich_text", resources.resource_revision_hash(result))
            return result

        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            resource_dir = root / "_resources"
            resource_dir.mkdir()
            frozen = "---\nnotion_page_id: pending-existing\nsource_of_truth: notion\n---\nApproved body"
            absent = "---\nnotion_page_id: absent\nsource_of_truth: notion\n---\nAbsent body"
            old_slug = "---\nnotion_page_id: renamed\nsource_of_truth: notion\n---\nOld slug"
            unpublished = "---\nnotion_page_id: remove-me\nsource_of_truth: notion\n---\nRemove"
            (resource_dir / "frozen.md").write_text(frozen, encoding="utf-8")
            (resource_dir / "absent.md").write_text(absent, encoding="utf-8")
            (resource_dir / "old-name.md").write_text(old_slug, encoding="utf-8")
            (resource_dir / "remove.md").write_text(unpublished, encoding="utf-8")
            rows = [
                row("pending-existing", "Under Review", "Public", "../malformed.md"),
                row("pending-new", "Draft", "Draft", "../also-malformed.md"),
                row("renamed", "Approved", "Public", "new-name.md", "Renamed"),
                row("unlisted-new", "Approved", "Unlisted", "private.md", "Private"),
                row("remove-me", "Approved for Unpublishing", "Draft", "remove.md"),
            ]
            legacy = row("legacy", None, None, "changed.md")
            legacy["properties"]["Review Status"] = prop("select", None)
            legacy["properties"]["Public"] = prop("checkbox", True)
            previous = "---\nnotion_page_id: legacy\nsource_of_truth: notion\n---\nOriginal body"
            (resource_dir / "original.md").write_text(previous, encoding="utf-8")
            pending = row("legacy-pending", "Under Review", None, "pending.md")
            pending["properties"]["Review Status"] = prop("select", "Under Review")
            rows.extend([legacy, pending, row("legacy-new", None, None, "never.md")])
            snapshot = deepcopy(rows)
            original_query = resources.query_rows
            original_schema = resources.validate_live_schema
            resources.query_rows = lambda token: rows
            resources.validate_live_schema = lambda token: None
            try:
                count, written, removed = resources.pull_public(root, "token")
            finally:
                resources.query_rows = original_query
                resources.validate_live_schema = original_schema

            self.assertEqual(rows, snapshot)
            self.assertEqual((resource_dir / "original.md").read_text(encoding="utf-8"), previous)
            self.assertEqual(count, 5)
            self.assertEqual(
                set(written),
                {
                    Path("_resources/original.md"),
                    Path("_resources/frozen.md"),
                    Path("_resources/absent.md"),
                    Path("_resources/new-name.md"),
                    Path("_resources/private.md"),
                },
            )
            self.assertEqual(set(removed), {Path("_resources/old-name.md"), Path("_resources/remove.md")})
            self.assertEqual((resource_dir / "frozen.md").read_text(encoding="utf-8"), frozen)
            self.assertEqual((resource_dir / "absent.md").read_text(encoding="utf-8"), absent)
            self.assertFalse((resource_dir / "old-name.md").exists())
            self.assertFalse((resource_dir / "remove.md").exists())
            self.assertFalse((resource_dir / "also-malformed.md").exists())
            private = (resource_dir / "private.md").read_text(encoding="utf-8")
            self.assertIn('website_visibility: "Unlisted"', private)
            self.assertIn("public: false", private)
            self.assertIn("noindex: true", private)
            self.assertIn("sitemap: false", private)

            tampered = row("tampered-id", review="Approved", visibility="Public", path="tampered.md")
            tampered["properties"]["Website Slug"] = prop("rich_text", "changed-after-approval")
            with self.assertRaisesRegex(ValueError, "revision hash mismatch"):
                resources.plan_resource_outputs(root, [tampered])

    def test_build_markdown_falls_back_to_summary_for_search_description(self):
        row = {
            "id": "resource-page-456",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Fallback guide"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "fallback-guide"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "fallback-guide.md"}]},
                "Summary": {"type": "rich_text", "rich_text": [{"plain_text": "The existing resource summary."}]},
                "Website Description": {"type": "rich_text", "rich_text": []},
                "Public": {"type": "checkbox", "checkbox": True},
            },
        }

        _, content = resources.build_markdown(row)

        self.assertIn('seo_description: "The existing resource summary."', content)


if __name__ == "__main__":
    unittest.main()
