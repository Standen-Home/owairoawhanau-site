import importlib.util
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "import_notion_resources.py"
spec = importlib.util.spec_from_file_location("import_notion_resources", MODULE_PATH)
assert spec is not None and spec.loader is not None
resources = importlib.util.module_from_spec(spec)
spec.loader.exec_module(resources)


class NotionResourceTests(unittest.TestCase):
    def test_uses_current_notion_api_version(self):
        self.assertEqual(resources.NOTION_VERSION, "2026-12-01")

    def test_missing_review_status_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "missing Review Status"):
            resources.review_action({})

    def test_unknown_review_status_is_rejected(self):
        props = {"Review Status": {"type": "status", "status": {"name": "Published-ish"}}}
        with self.assertRaisesRegex(ValueError, "unknown Review Status"):
            resources.review_action(props)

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
            return {"type": kind, kind: value}

        def row(row_id, review, visibility, path, name="Resource"):
            return {
                "id": row_id,
                "properties": {
                    "Name": prop("title", name),
                    "Review Status": prop("status", review),
                    "Website Visibility": prop("select", visibility),
                    "Website Slug": prop("rich_text", "resource"),
                    "Website Path": prop("rich_text", path),
                    "Website Body Markdown": prop("rich_text", "New body"),
                },
            }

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
            original_query = resources.query_rows
            resources.query_rows = lambda token: rows
            try:
                count, written, removed = resources.pull_public(root, "token")
            finally:
                resources.query_rows = original_query

            self.assertEqual(count, 4)
            self.assertEqual(
                set(written),
                {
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
