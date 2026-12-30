import hashlib
import importlib.util
import json
from unittest.mock import patch
import tempfile
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "import_notion_waiata.py"
spec = importlib.util.spec_from_file_location("import_notion_waiata", MODULE_PATH)
assert spec is not None and spec.loader is not None
notion_waiata = importlib.util.module_from_spec(spec)
spec.loader.exec_module(notion_waiata)


class NotionWaiataTests(unittest.TestCase):
    def test_pull_validates_group_before_sync_and_ignores_blank_placeholder(self):
        group = self.catalog_row("group")
        props = group["properties"]
        props["Editor State"] = notion_waiata.text_property("Submitted")
        props["Editor Proposal"] = notion_waiata.text_property("private edit")
        rows = [self.catalog_row("parent"), self.catalog_row("version")]
        with tempfile.TemporaryDirectory() as temp_dir, \
                patch.object(notion_waiata, "validate_data_source_schema"), \
                patch.object(notion_waiata, "query_rows", return_value=rows), \
                patch.object(notion_waiata, "query_data_source_rows", return_value=[group]):
            root = Path(temp_dir)
            props["Submitted Hash"] = notion_waiata.text_property("invalid")
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                notion_waiata.pull_public(root, "token")
            self.assertFalse(list(root.iterdir()))
            del props["Submitted Hash"]
            rows.append({"id": "blank", "properties": {
                "Review Status": notion_waiata.select_property("Needs content review"),
                "Category": notion_waiata.multi_select_property(["waiata"]),
            }})
            count, paths, removed = notion_waiata.pull_public(root, "token")
            self.assertEqual((count, len(paths), removed), (1, 3, []))
            self.assertNotIn("private edit", (root / "_groups/canonical.md").read_text())
            props["Public"] = {"checkbox": False}
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                notion_waiata.pull_public(root, "token")
            props["Public"] = {"checkbox": True}
            props["Editor State"] = notion_waiata.text_property("unexpected")
            with self.assertRaisesRegex(ValueError, "unknown Editor State"):
                notion_waiata.pull_public(root, "token")

    def test_pull_requires_editor_schema_on_both_sources(self):
        for source, schema in [(notion_waiata.DATA_SOURCE_ID, notion_waiata.WAIATA_SCHEMA),
                               (notion_waiata.GROUP_DATA_SOURCE_ID, notion_waiata.GROUP_SCHEMA)]:
            def schema_response(path, token):
                fields = schema if path.endswith(source) else notion_waiata.WAIATA_SCHEMA
                return {"properties": {k: {"type": v} for k, v in fields.items()
                                       if not path.endswith(source) or k != "Editor Baseline"}}

            with self.subTest(source=source), patch.object(notion_waiata, "notion_request", schema_response), \
                    patch.object(notion_waiata, "query_rows", return_value=[self.catalog_row("parent")]):
                with self.assertRaisesRegex(ValueError, "Editor Baseline"):
                    notion_waiata.pull_public(Path("."), "token")

    def catalog_row(self, row_id, status="Ready", visibility="Public"):
        props = {
            "Name": notion_waiata.title_property("Canonical"),
            "Website Slug": notion_waiata.text_property("canonical"),
            "Public": {"checkbox": visibility == "Public"},
        }
        if row_id != "group":
            props.update({
                "Record Type": notion_waiata.select_property("Waiata" if row_id == "parent" else "Version"),
                "Review Status": notion_waiata.select_property(status),
                "Website Visibility": notion_waiata.select_property(visibility),
            })
        if row_id == "version":
            props.update({
                "Parent Waiata": {"relation": [{"id": "parent"}]},
                "Version Slug": notion_waiata.text_property("one"),
                "Kupu": {"rich_text": [{"plain_text": "Canonical"}]},
            })
        row = {"id": row_id, "properties": props}
        props["Editor Baseline"] = notion_waiata.text_property(notion_waiata.catalog_hash(row, group=row_id == "group"))
        return row

    def test_catalog_retains_canonical_while_proposals_are_separate(self):
        parent = self.catalog_row("parent", "Needs content review")
        version = self.catalog_row("version", "Needs group review")
        with tempfile.TemporaryDirectory() as temp_dir:
            def plan():
                return notion_waiata.plan_structured_outputs(Path(temp_dir), [parent, version], {})

            expected = notion_waiata.build_structured_outputs([parent, version], {})
            self.assertEqual(len(expected), 2)
            self.assertEqual(plan(), expected)
            props = version["properties"]
            props["Editor Proposal"] = notion_waiata.text_property("private edit")
            for state in ("Draft", "Submitted", "Changes Requested"):
                props["Editor State"] = notion_waiata.text_property(state)
                self.assertEqual(plan(), expected)
            props["Editor State"] = notion_waiata.text_property("Approved")
            with self.assertRaisesRegex(ValueError, "Submitted Hash"):
                plan()
            props["Submitted Hash"] = props["Editor Baseline"]
            props["Editor Baseline"] = notion_waiata.text_property("old")
            self.assertEqual(plan(), expected)
            props["Kupu"]["rich_text"][0]["annotations"] = {"bold": True}
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                plan()
            version = self.catalog_row("version", visibility="Draft")
            self.assertEqual(plan(), {})
            del version["properties"]["Editor Baseline"]
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                plan()

    def test_catalog_hash_binds_merged_unicode_bold_ranges_and_ordered_group_fields(self):
        row = {"properties": {
            "Display Order": {"number": 2.0},
            "Editor Proposal": notion_waiata.text_property("private"),
            "Kupu": {"rich_text": [
                {"plain_text": text, "annotations": {"bold": bold}}
                for text, bold in [("🌿", False), ("ā", True), ("bc", True), (" ", False), ("d", True)]
            ]},
        }}
        def digest(value):
            raw = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
            return hashlib.sha256(raw.encode()).hexdigest()

        expected = notion_waiata.waiata_revision(row)
        expected["Kupu Bold"] = [[1, 4], [5, 6]]
        self.assertEqual(notion_waiata.catalog_hash(row), digest(expected))
        self.assertEqual(notion_waiata.catalog_hash(row, group=True), digest({
            "Name": "", "Description": "", "Website Description": "", "Website Slug": "",
            "Display Order": 2, "Public": "", "Image URL": "",
        }))

    def test_validate_data_source_schema_fails_closed_on_type_drift(self):
        schema = {"properties": {name: {"type": kind} for name, kind in notion_waiata.WAIATA_SCHEMA.items()}}
        original_request = notion_waiata.notion_request
        setattr(notion_waiata, "notion_request", lambda *args, **kwargs: schema)
        try:
            notion_waiata.validate_data_source_schema(notion_waiata.DATA_SOURCE_ID, "token", notion_waiata.WAIATA_SCHEMA, "Waiata")
            schema["properties"]["Display Order"]["type"] = "rich_text"
            with self.assertRaisesRegex(ValueError, "Display Order must be number"):
                notion_waiata.validate_data_source_schema(notion_waiata.DATA_SOURCE_ID, "token", notion_waiata.WAIATA_SCHEMA, "Waiata")
        finally:
            setattr(notion_waiata, "notion_request", original_request)

    def test_review_action_requires_known_consistent_statuses(self):
        def props(review, visibility):
            return {
                "Review Status": {"type": "status", "status": {"name": review} if review else None},
                "Website Visibility": {"type": "select", "select": {"name": visibility} if visibility else None},
            }

        self.assertEqual(notion_waiata.review_action(props("Draft", "Draft")), ("freeze", "Draft"))
        self.assertEqual(notion_waiata.review_action(props("Approval in Progress", "Public")), ("freeze", "Public"))
        self.assertEqual(notion_waiata.review_action(props("Approved", "Public")), ("publish", "Public"))
        self.assertEqual(
            notion_waiata.review_action(props("Approved for Unpublishing", "Draft")),
            ("unpublish", "Draft"),
        )
        with self.assertRaisesRegex(ValueError, "missing Review Status"):
            notion_waiata.review_action(props("", "Draft"))
        with self.assertRaisesRegex(ValueError, "unknown Review Status"):
            notion_waiata.review_action(props("Ready", "Public"))
        with self.assertRaisesRegex(ValueError, "unknown Website Visibility"):
            notion_waiata.review_action(props("Draft", "Members"))
        with self.assertRaisesRegex(ValueError, "inconsistent"):
            notion_waiata.review_action(props("Approved", "Draft"))

    def test_build_group_index_uses_optional_website_description_with_fallback(self):
        def group_row(row_id, name, slug, description, website_description=""):
            return {
                "id": row_id,
                "properties": {
                    "Name": {"type": "title", "title": [{"plain_text": name}]},
                    "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": slug}]},
                    "Description": {"type": "rich_text", "rich_text": [{"plain_text": description}]},
                    "Website Description": {
                        "type": "rich_text",
                        "rich_text": [{"plain_text": website_description}] if website_description else [],
                    },
                    "Public": {"type": "checkbox", "checkbox": True},
                    "Display Order": {"type": "number", "number": 10},
                },
            }

        groups = notion_waiata.build_group_index(
            [
                group_row("group-1", "Primary", "primary", "Visible description.", "Search description."),
                group_row("group-2", "Fallback", "fallback", "Fallback description."),
            ]
        )

        self.assertEqual(groups["group-1"]["description"], "Visible description.")
        self.assertEqual(groups["group-1"]["seo_description"], "Search description.")
        self.assertEqual(groups["group-2"]["seo_description"], "Fallback description.")

    def test_split_front_matter_preserves_markdown_body(self):
        metadata, body = notion_waiata.split_front_matter(
            "---\ntitle: He hōnore\npublic: true\n---\n\n## Kupu\nKia ora\n"
        )
        self.assertEqual(metadata["title"], "He hōnore")
        self.assertTrue(metadata["public"])
        self.assertEqual(body, "\n\n## Kupu\nKia ora\n")

    def test_page_properties_map_site_fields_and_chunk_long_body(self):
        record = {
            "title": "Test waiata",
            "slug": "test-waiata",
            "public": True,
            "featured": True,
            "order": 7,
            "category": "waiata",
            "tags": ["beginner"],
            "composer": "A Composer",
            "source": "Local",
            "audio": "/audio/test.mp3",
            "pdf": "/pdf/test.pdf",
            "video_url": "https://youtu.be/example",
            "image": "/images/test.jpg",
            "_path": Path("/_waiata/test-waiata.md"),
            "_repo_root": Path("/"),
            "_body": "x" * 4000,
        }
        properties = notion_waiata.page_properties(record)
        self.assertEqual(properties["Name"]["title"][0]["text"]["content"], "Test waiata")
        self.assertTrue(properties["Public"]["checkbox"])
        self.assertEqual(properties["Video URL"]["url"], "https://youtu.be/example")
        self.assertGreater(len(properties["Website Body Markdown"]["rich_text"]), 1)
        self.assertEqual(properties["Review Status"]["select"]["name"], "Approved")
        self.assertEqual(properties["Category"]["multi_select"], [{"name": "waiata"}])
        self.assertTrue(properties["Submitted Hash"]["rich_text"][0]["text"]["content"])
        self.assertEqual(properties["Website Visibility"]["select"]["name"], "Public")
        self.assertEqual(properties["Website Path"]["rich_text"][0]["text"]["content"], "test-waiata.md")

    def test_build_markdown_uses_stable_website_path_and_source_id(self):
        row = {
            "id": "notion-page-123",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "He hōnore"}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "he-honore"}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": "he-honore.md"}]},
                "Public": {"type": "checkbox", "checkbox": True},
                "Featured": {"type": "checkbox", "checkbox": False},
                "Display Order": {"type": "number", "number": 25},
                "Category": {"type": "select", "select": {"name": "waiata"}},
                "Tags": {"type": "multi_select", "multi_select": [{"name": "beginner"}]},
                "Artist": {"type": "rich_text", "rich_text": []},
                "Source": {"type": "rich_text", "rich_text": []},
                "Audio URL": {"type": "url", "url": None},
                "PDF URL": {"type": "url", "url": None},
                "Video URL": {"type": "url", "url": "https://youtu.be/example"},
                "Image URL": {"type": "url", "url": None},
                "Website Body Markdown": {"type": "rich_text", "rich_text": [{"plain_text": "## Kupu\n\nKia ora\n"}]},
            },
        }
        path, content = notion_waiata.build_markdown(row)
        self.assertEqual(path, Path("_waiata/he-honore.md"))
        self.assertIn('notion_page_id: "notion-page-123"', content)
        self.assertIn('source_of_truth: notion', content)
        self.assertIn("## Kupu\n\nKia ora", content)

    def test_assembled_body_rebuilds_editable_sections(self):
        props = {
            "Kaupapa": {"type": "rich_text", "rich_text": [{"plain_text": "A welcome waiata."}]},
            "Kupu": {"type": "rich_text", "rich_text": [{"plain_text": "Kia ora  \nKia ora "}]},
            "Translation": {"type": "rich_text", "rich_text": [{"plain_text": "Hello."}]},
            "Meaning": {"type": "rich_text", "rich_text": [{"plain_text": "Welcome."}]},
            "Notes": {"type": "rich_text", "rich_text": [{"plain_text": "Repeat twice."}]},
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("## Kaupapa\nA welcome waiata.", body)
        self.assertNotIn(" \n", body)
        self.assertIn('<pre class="lyrics">\nKia ora\nKia ora\n</pre>', body)
        self.assertIn("## Translation\nHello.", body)
        self.assertIn('<div class="meaning">\nWelcome.\n</div>', body)
        self.assertIn("## Notes\nRepeat twice.", body)

    def test_assembled_body_renders_bold_markdown_in_kupu_for_kaea(self):
        props = {
            "Kaupapa": {"type": "rich_text", "rich_text": []},
            "Kupu": {
                "type": "rich_text",
                "rich_text": [{"plain_text": "**Kāea: Tīhei mauri ora**\nKatoa: Tīhei mauri ora"}],
            },
            "Translation": {"type": "rich_text", "rich_text": []},
            "Meaning": {"type": "rich_text", "rich_text": []},
            "Notes": {"type": "rich_text", "rich_text": []},
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("<strong>Kāea: Tīhei mauri ora</strong>", body)
        self.assertNotIn("**Kāea", body)

    def test_assembled_body_preserves_notion_bold_annotations_in_kupu(self):
        props = {
            "Kaupapa": {"type": "rich_text", "rich_text": []},
            "Kupu": {
                "type": "rich_text",
                "rich_text": [
                    {
                        "plain_text": "Mā te rāpa ka kitea",
                        "annotations": {"bold": True},
                    },
                    {
                        "plain_text": "\nTe Tuhi a Manawatere",
                        "annotations": {"bold": False},
                    },
                ],
            },
            "Translation": {"type": "rich_text", "rich_text": []},
            "Meaning": {"type": "rich_text", "rich_text": []},
            "Notes": {"type": "rich_text", "rich_text": []},
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("<strong>Mā te rāpa ka kitea</strong>\nTe Tuhi a Manawatere", body)

    def test_assembled_body_escapes_html_in_non_lyric_sections(self):
        props = {
            "Kaupapa": {"type": "rich_text", "rich_text": [{"plain_text": "<script>alert(1)</script>"}]},
            "Kupu": {"type": "rich_text", "rich_text": [{"plain_text": "Kia ora"}]},
            "Translation": {"type": "rich_text", "rich_text": []},
            "Meaning": {"type": "rich_text", "rich_text": []},
            "Notes": {"type": "rich_text", "rich_text": []},
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", body)
        self.assertNotIn("<script>", body)

    def test_assembled_body_escapes_legacy_body_fallback(self):
        props = {
            "Website Body Markdown": {
                "type": "rich_text",
                "rich_text": [{"plain_text": "## Notes\n<script>alert(1)</script>"}],
            }
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("## Notes", body)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", body)
        self.assertNotIn("<script>", body)

    def test_validate_slug_and_markdown_path_reject_traversal(self):
        self.assertEqual(notion_waiata.normalise_title("Mā wai rā"), notion_waiata.normalise_title("Ma wai ra"))
        self.assertEqual(notion_waiata.validate_slug("i-te-tīmatanga", "waiata slug"), "i-te-tīmatanga")
        with self.assertRaisesRegex(ValueError, "waiata slug"):
            notion_waiata.validate_slug("../escape", "waiata slug")
        with self.assertRaisesRegex(ValueError, "Website Path"):
            notion_waiata.safe_markdown_path("../escape.md")
        self.assertEqual(notion_waiata.safe_markdown_path("_imports/safe.md"), Path("_imports/safe.md"))

    def test_assembled_body_omits_empty_sections(self):
        props = {
            "Kaupapa": {"type": "rich_text", "rich_text": []},
            "Kupu": {"type": "rich_text", "rich_text": [{"plain_text": "Kia ora"}]},
            "Translation": {"type": "rich_text", "rich_text": []},
            "Meaning": {"type": "rich_text", "rich_text": []},
            "Notes": {"type": "rich_text", "rich_text": []},
        }
        body = notion_waiata.assembled_body(props)
        self.assertIn("## Kupu", body)
        self.assertNotIn("## Kaupapa", body)
        self.assertNotIn("## Translation", body)
        self.assertNotIn("## Meaning", body)
        self.assertNotIn("## Notes", body)

    def test_read_existing_waiata_excludes_sample_and_private_records(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "_waiata").mkdir()
            (root / "_waiata" / "sample-waiata.md").write_text("---\npublic: true\n---\n", encoding="utf-8")
            (root / "_waiata" / "private.md").write_text("---\ntitle: Private\npublic: false\n---\nbody", encoding="utf-8")
            (root / "_waiata" / "public.md").write_text("---\ntitle: Public\npublic: true\n---\nbody", encoding="utf-8")
            records = notion_waiata.read_existing_waiata(root)
            self.assertEqual([record["title"] for record in records], ["Public"])

    def test_read_existing_waiata_can_include_nested_private_records(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "_waiata" / "_imports").mkdir(parents=True)
            (root / "_waiata" / "_imports" / "private.md").write_text(
                "---\ntitle: Private\npublic: false\n---\nbody", encoding="utf-8"
            )
            records = notion_waiata.read_existing_waiata(root, public_only=False)
            self.assertEqual([record["title"] for record in records], ["Private"])

    def test_build_structured_outputs_creates_canonical_and_version_pages(self):
        parent = {
            "id": "parent-1",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Toia Mai"}]},
                "Record Type": {"type": "select", "select": {"name": "Waiata"}},
                "Public": {"type": "checkbox", "checkbox": True},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "toia-mai"}]},
                "Category": {"type": "select", "select": {"name": "waiata-tautoko"}},
                "Artist": {"type": "rich_text", "rich_text": []},
                "Featured": {"type": "checkbox", "checkbox": True},
                "Display Order": {"type": "number", "number": 10},
            },
        }
        version = {
            "id": "version-1",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Ō Wairoa version"}]},
                "Record Type": {"type": "select", "select": {"name": "Version"}},
                "Parent Waiata": {"type": "relation", "relation": [{"id": "parent-1"}]},
                "Version Name": {"type": "rich_text", "rich_text": [{"plain_text": "Ō Wairoa"}]},
                "Version Slug": {"type": "rich_text", "rich_text": [{"plain_text": "o-wairoa"}]},
                "Default Version": {"type": "checkbox", "checkbox": True},
                "Groups": {"type": "relation", "relation": [{"id": "group-1"}]},
                "Public": {"type": "checkbox", "checkbox": True},
                "Kupu": {"type": "rich_text", "rich_text": [{"plain_text": "Tōia mai te waka"}]},
                "Kaupapa": {"type": "rich_text", "rich_text": []},
                "Translation": {"type": "rich_text", "rich_text": []},
                "Meaning": {"type": "rich_text", "rich_text": []},
                "Notes": {"type": "rich_text", "rich_text": []},
                "Source": {"type": "rich_text", "rich_text": []},
                "Audio URL": {"type": "url", "url": None},
                "PDF URL": {"type": "url", "url": None},
                "Video URL": {"type": "url", "url": None},
                "Image URL": {"type": "url", "url": None},
            },
        }

        outputs = notion_waiata.build_structured_outputs(
            [parent, version],
            {
                "group-1": {
                    "name": "Ō Wairoa Marae Waiata Wednesday",
                    "slug": "o-wairoa-waiata-wednesday",
                    "description": "Wednesday evening waiata practice.",
                    "seo_description": "Search copy for the Wednesday rōpū.",
                    "order": 10,
                },
                "group-2": {
                    "name": "Group without public waiata",
                    "slug": "empty-group",
                    "description": "Ready for future repertoire.",
                    "order": 20,
                },
            },
        )

        self.assertEqual(
            set(outputs),
            {
                Path("_waiata/toia-mai.md"),
                Path("_waiata/versions/toia-mai--o-wairoa.md"),
                Path("_groups/o-wairoa-waiata-wednesday.md"),
                Path("_groups/empty-group.md"),
            },
        )
        canonical = outputs[Path("_waiata/toia-mai.md")]
        version_page = outputs[Path("_waiata/versions/toia-mai--o-wairoa.md")]
        group_page = outputs[Path("_groups/o-wairoa-waiata-wednesday.md")]
        self.assertIn('record_type: "waiata"', canonical)
        self.assertIn('version_count: 1', canonical)
        self.assertIn('version_label: "Ō Wairoa"', canonical)
        self.assertIn('groups:', canonical)
        self.assertIn('name: "Ō Wairoa Marae Waiata Wednesday"', canonical)
        self.assertIn("Tōia mai te waka", canonical)
        self.assertIn('record_type: "version"', version_page)
        self.assertIn('permalink: "/waiata/toia-mai/o-wairoa/"', version_page)
        self.assertIn('layout: group', group_page)
        self.assertIn('title: "Ō Wairoa Marae Waiata Wednesday"', group_page)
        self.assertIn('description: "Wednesday evening waiata practice."', group_page)
        self.assertIn('seo_description: "Search copy for the Wednesday rōpū."', group_page)
        self.assertIn('noindex: true', group_page)
        self.assertIn('sitemap: false', group_page)
        self.assertIn('version_url: "/waiata/toia-mai/o-wairoa/"', group_page)
        self.assertIn(
            'title: "Group without public waiata"',
            outputs[Path("_groups/empty-group.md")],
        )

    def test_version_pages_include_only_their_own_groups(self):
        def prop(kind, value):
            if kind == "title":
                return {"type": kind, kind: [{"plain_text": value}]}
            if kind == "rich_text":
                return {"type": kind, kind: [{"plain_text": value}] if value else []}
            return {"type": kind, kind: value}

        parent = {"id": "parent", "properties": {
            "Name": prop("title", "Two versions"), "Record Type": prop("select", {"name": "Waiata"}),
            "Public": prop("checkbox", True), "Website Slug": prop("rich_text", "two-versions"),
        }}
        versions = []
        for number, group_id in ((1, "group-1"), (2, "group-2")):
            versions.append({"id": f"version-{number}", "properties": {
                "Name": prop("title", f"Version {number}"), "Record Type": prop("select", {"name": "Version"}),
                "Parent Waiata": prop("relation", [{"id": "parent"}]),
                "Version Name": prop("rich_text", f"Version {number}"),
                "Version Slug": prop("rich_text", f"version-{number}"),
                "Default Version": prop("checkbox", number == 1), "Public": prop("checkbox", True),
                "Groups": prop("relation", [{"id": group_id}]),
            }})
        groups = {
            "group-1": {"name": "First group", "slug": "first-group", "description": "", "order": 1},
            "group-2": {"name": "Second group", "slug": "second-group", "description": "", "order": 2},
        }
        outputs = notion_waiata.build_structured_outputs([parent, *versions], groups)
        canonical = outputs[Path("_waiata/two-versions.md")]
        first = outputs[Path("_waiata/versions/two-versions--version-1.md")]
        second = outputs[Path("_waiata/versions/two-versions--version-2.md")]
        self.assertIn('name: "First group"', canonical)
        self.assertIn('name: "Second group"', canonical)
        self.assertIn('name: "First group"', first)
        self.assertNotIn('name: "Second group"', first)
        self.assertIn('name: "Second group"', second)
        self.assertNotIn('name: "First group"', second)

    def test_build_structured_outputs_separates_public_unlisted_and_draft_versions(self):
        def prop(kind, value):
            if kind == "title":
                return {"type": kind, kind: [{"plain_text": value}]}
            if kind == "rich_text":
                return {"type": kind, kind: [{"plain_text": value}] if value else []}
            if kind == "select":
                return {"type": kind, kind: {"name": value} if value else None}
            return {"type": kind, kind: value}

        parent = {
            "id": "parent",
            "properties": {
                "Name": prop("title", "Hei Konei Rā"),
                "Record Type": prop("select", "Waiata"),
                "Website Visibility": prop("select", "Public"),
                "Public": prop("checkbox", True),
                "Website Slug": prop("rich_text", "hei-konei-ra"),
                "Category": prop("select", "poroporoaki"),
            },
        }

        def version(row_id, label, slug, visibility, default=False):
            return {
                "id": row_id,
                "properties": {
                    "Name": prop("title", label),
                    "Record Type": prop("select", "Version"),
                    "Parent Waiata": prop("relation", [{"id": "parent"}]),
                    "Version Name": prop("rich_text", label),
                    "Version Slug": prop("rich_text", slug),
                    "Website Visibility": prop("select", visibility),
                    "Public": prop("checkbox", visibility == "Public"),
                    "Default Version": prop("checkbox", default),
                    "Groups": prop(
                        "relation",
                        (
                            [{"id": "group-public"}, {"id": "group-private"}]
                            if visibility == "Public"
                            else [{"id": "group-private"}]
                        ),
                    ),
                    "Kupu": prop("rich_text", f"Kupu for {label}"),
                    "Private Message": prop("rich_text", "Please keep this within the group."),
                    "Website Description": prop("rich_text", f"Description for {label}"),
                    "Video File": prop("rich_text", "/assets/video/hei-konei-ra.mp4"),
                },
            }

        outputs = notion_waiata.build_structured_outputs(
            [
                parent,
                version("public", "Ō Wairoa", "o-wairoa", "Public", default=True),
                version("unlisted", "Cockle Bay Senior", "cockle-bay", "Unlisted"),
                version("draft", "Working copy", "working-copy", "Draft"),
            ],
            {
                "group-public": {
                    "name": "Cockle Bay Senior Kapa Haka",
                    "slug": "cockle-bay-senior-kapa-haka",
                    "description": "Senior kapa haka group.",
                    "seo_description": "Senior kapa haka group.",
                    "order": 10,
                    "public": True,
                },
                "group-private": {
                    "name": "Private Practice Group",
                    "slug": "private-practice-group",
                    "description": "Private group.",
                    "seo_description": "Private group.",
                    "order": 20,
                    "public": False,
                },
            },
        )

        self.assertIn(Path("_waiata/hei-konei-ra.md"), outputs)
        self.assertIn(Path("_waiata/versions/hei-konei-ra--o-wairoa.md"), outputs)
        self.assertIn(Path("_waiata/versions/hei-konei-ra--cockle-bay.md"), outputs)
        self.assertNotIn(Path("_waiata/versions/hei-konei-ra--working-copy.md"), outputs)

        canonical = outputs[Path("_waiata/hei-konei-ra.md")]
        public_version = outputs[Path("_waiata/versions/hei-konei-ra--o-wairoa.md")]
        self.assertIn("version_count: 1", canonical)
        self.assertIn('label: "Ō Wairoa"', canonical)
        self.assertNotIn('label: "Cockle Bay Senior"', canonical)
        self.assertNotIn("Private Practice Group", public_version)
        self.assertNotIn("private-practice-group", public_version)

        unlisted = outputs[Path("_waiata/versions/hei-konei-ra--cockle-bay.md")]
        self.assertIn('website_visibility: "Unlisted"', unlisted)
        self.assertIn("public: false", unlisted)
        self.assertIn("noindex: true", unlisted)
        self.assertIn("sitemap: false", unlisted)
        self.assertIn('private_audience: "Private Practice Group"', unlisted)
        self.assertIn('private_message: "Please keep this within the group."', unlisted)
        self.assertIn('seo_description: "Description for Cockle Bay Senior"', unlisted)
        self.assertIn('video_file: "/assets/video/hei-konei-ra.mp4"', unlisted)
        self.assertNotIn('label: "Ō Wairoa"', unlisted)

        group_page = outputs[Path("_groups/cockle-bay-senior-kapa-haka.md")]
        self.assertIn('version_label: "Ō Wairoa"', group_page)
        self.assertNotIn('version_label: "Cockle Bay Senior"', group_page)
        self.assertNotIn(Path("_groups/private-practice-group.md"), outputs)

    def test_website_visibility_rejects_unknown_value_even_when_public_checked(self):
        props = {
            "Website Visibility": {
                "type": "select",
                "select": {"name": "Members only"},
            },
            "Public": {"type": "checkbox", "checkbox": True},
        }

        with self.assertRaisesRegex(ValueError, "unknown Website Visibility"):
            notion_waiata.website_visibility(props)

    def test_build_structured_outputs_rejects_unlisted_parent_with_public_version(self):
        parent = {
            "id": "parent",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Mixed visibility"}]},
                "Record Type": {"type": "select", "select": {"name": "Waiata"}},
                "Website Visibility": {"type": "select", "select": {"name": "Unlisted"}},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "mixed-visibility"}]},
            },
        }
        version = {
            "id": "version",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Public child"}]},
                "Record Type": {"type": "select", "select": {"name": "Version"}},
                "Parent Waiata": {"type": "relation", "relation": [{"id": "parent"}]},
                "Version Name": {"type": "rich_text", "rich_text": [{"plain_text": "Public child"}]},
                "Version Slug": {"type": "rich_text", "rich_text": [{"plain_text": "public-child"}]},
                "Website Visibility": {"type": "select", "select": {"name": "Public"}},
                "Default Version": {"type": "checkbox", "checkbox": True},
            },
        }

        with self.assertRaisesRegex(ValueError, "Unlisted parent.*Public version"):
            notion_waiata.build_structured_outputs([parent, version], {})

    def test_build_structured_outputs_rejects_multiple_public_defaults(self):
        parent = {
            "id": "parent-1",
            "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Toia Mai"}]},
                "Record Type": {"type": "select", "select": {"name": "Waiata"}},
                "Public": {"type": "checkbox", "checkbox": True},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "toia-mai"}]},
            },
        }
        versions = []
        for number in (1, 2):
            versions.append(
                {
                    "id": f"version-{number}",
                    "properties": {
                        "Name": {"type": "title", "title": [{"plain_text": f"Version {number}"}]},
                        "Record Type": {"type": "select", "select": {"name": "Version"}},
                        "Parent Waiata": {"type": "relation", "relation": [{"id": "parent-1"}]},
                        "Version Name": {"type": "rich_text", "rich_text": [{"plain_text": f"Version {number}"}]},
                        "Version Slug": {"type": "rich_text", "rich_text": [{"plain_text": f"version-{number}"}]},
                        "Default Version": {"type": "checkbox", "checkbox": True},
                        "Groups": {"type": "relation", "relation": []},
                        "Public": {"type": "checkbox", "checkbox": True},
                    },
                }
            )

        with self.assertRaisesRegex(ValueError, "Toia Mai.*multiple public default versions"):
            notion_waiata.build_structured_outputs([parent, *versions], {})

    def test_build_structured_outputs_requires_public_parent_and_version(self):
        def row(row_id, record_type, public, **extra):
            properties = {
                "Name": {"type": "title", "title": [{"plain_text": extra.pop("name", row_id)}]},
                "Record Type": {"type": "select", "select": {"name": record_type}},
                "Public": {"type": "checkbox", "checkbox": public},
            }
            properties.update(extra)
            return {"id": row_id, "properties": properties}

        private_parent = row(
            "private-parent",
            "Waiata",
            False,
            name="Private parent",
            **{"Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "private-parent"}]}},
        )
        private_parent_version = row(
            "private-parent-version",
            "Version",
            True,
            **{
                "Parent Waiata": {"type": "relation", "relation": [{"id": "private-parent"}]},
                "Version Name": {"type": "rich_text", "rich_text": [{"plain_text": "Public child"}]},
                "Default Version": {"type": "checkbox", "checkbox": True},
            },
        )
        public_parent = row(
            "public-parent",
            "Waiata",
            True,
            name="No public version",
            **{"Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "no-public-version"}]}},
        )
        private_version = row(
            "private-version",
            "Version",
            False,
            **{
                "Parent Waiata": {"type": "relation", "relation": [{"id": "public-parent"}]},
                "Version Name": {"type": "rich_text", "rich_text": [{"plain_text": "Private child"}]},
                "Default Version": {"type": "checkbox", "checkbox": True},
            },
        )

        outputs = notion_waiata.build_structured_outputs(
            [private_parent, private_parent_version, public_parent, private_version], {}
        )

        self.assertEqual(outputs, {})

    def test_structured_plan_freezes_pending_family_and_updates_unrelated_approved_family(self):
        def prop(kind, value):
            if kind == "title":
                return {"type": kind, kind: [{"plain_text": value}]}
            if kind == "rich_text":
                return {"type": kind, kind: [{"plain_text": value}] if value else []}
            if kind in {"select", "status"}:
                return {"type": kind, kind: {"name": value} if value else None}
            return {"type": kind, kind: value}

        def parent(row_id, name, slug, review="Approved", visibility="Public"):
            row = {"id": row_id, "properties": {
                "Name": prop("title", name), "Record Type": prop("select", "Waiata"),
                "Review Status": prop("status", review), "Website Visibility": prop("select", visibility),
                "Website Slug": prop("rich_text", slug), "Category": {"type": "multi_select", "multi_select": [{"name": "waiata"}]},
            }}
            if review in {"Approved", "Approved for Unpublishing"}:
                row["properties"]["Submitted Hash"] = prop("rich_text", notion_waiata.waiata_revision_hash(row))
            return row

        def version(row_id, parent_id, label, slug, review="Approved", visibility="Public"):
            row = {"id": row_id, "properties": {
                "Name": prop("title", label), "Record Type": prop("select", "Version"),
                "Review Status": prop("status", review), "Website Visibility": prop("select", visibility),
                "Parent Waiata": prop("relation", [{"id": parent_id}]),
                "Version Name": prop("rich_text", label), "Version Slug": prop("rich_text", slug),
                "Default Version": prop("checkbox", True), "Groups": prop("relation", [{"id": "group"}]),
                "Kupu": prop("rich_text", f"New {label}"),
            }}
            if review in {"Approved", "Approved for Unpublishing"}:
                row["properties"]["Submitted Hash"] = prop("rich_text", notion_waiata.waiata_revision_hash(row))
            return row

        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            versions_dir = root / "_waiata" / "versions"
            groups_dir = root / "_groups"
            versions_dir.mkdir(parents=True)
            groups_dir.mkdir()
            frozen_canonical = "---\nrecord_type: waiata\nnotion_page_id: parent-a\nnotion_version_page_id: version-a\nsource_of_truth: notion\n---\nFrozen canonical"
            frozen_version = "---\nrecord_type: version\npermalink: /waiata/a-old/a-version/\nnotion_page_id: parent-a\nnotion_version_page_id: version-a\nsource_of_truth: notion\n---\nFrozen version"
            (root / "_waiata" / "a-old.md").write_text(frozen_canonical, encoding="utf-8")
            (versions_dir / "a-old--a-version.md").write_text(frozen_version, encoding="utf-8")
            for parent_id, version_id, slug in (("parent-b", "version-b", "b-old"), ("parent-c", "version-c", "c-old")):
                (root / "_waiata" / f"{slug}.md").write_text(
                    f"---\nrecord_type: waiata\nnotion_page_id: {parent_id}\nnotion_version_page_id: {version_id}\nsource_of_truth: notion\n---\nOld",
                    encoding="utf-8",
                )
                (versions_dir / f"{slug}--old.md").write_text(
                    f"---\nrecord_type: version\npermalink: /waiata/{slug}/old/\nnotion_page_id: {parent_id}\nnotion_version_page_id: {version_id}\nsource_of_truth: notion\n---\nOld",
                    encoding="utf-8",
                )
            (groups_dir / "practice.md").write_text(
                "---\nlayout: group\ntitle: Practice\nslug: practice\npermalink: /groups/practice/\npublic: true\nwaiata:\n"
                "  - title: Frozen A\n    category: waiata\n    version_label: A version\n    version_url: /waiata/a-old/a-version/\n"
                "  - title: Old B\n    category: waiata\n    version_label: Old B\n    version_url: /waiata/b-old/old/\n"
                "source_of_truth: notion\n---\n",
                encoding="utf-8",
            )
            rows = [
                parent("parent-a", "Changed A", "../malformed", "Under Review", "Public"),
                version("version-a", "parent-a", "Changed A version", "../malformed"),
                parent("parent-b", "Approved B", "b-new"),
                version("version-b", "parent-b", "New B", "new"),
                parent("parent-c", "Remove C", "c-old", "Approved for Unpublishing", "Draft"),
                version("version-c", "parent-c", "C", "old"),
                parent("parent-d", "New pending", "../malformed", "Draft", "Draft"),
                version("version-d", "parent-d", "Pending", "../malformed", "Draft", "Draft"),
            ]
            outputs = notion_waiata.plan_structured_outputs(
                root,
                rows,
                {"group": {"name": "Practice", "slug": "practice", "description": "", "seo_description": "", "order": 1, "public": True}},
            )

            self.assertEqual(outputs[Path("_waiata/a-old.md")], frozen_canonical)
            self.assertEqual(outputs[Path("_waiata/versions/a-old--a-version.md")], frozen_version)
            self.assertIn(Path("_waiata/b-new.md"), outputs)
            self.assertIn('category: ["waiata"]', outputs[Path("_waiata/b-new.md")])
            self.assertIn(Path("_waiata/versions/b-new--new.md"), outputs)
            self.assertNotIn(Path("_waiata/b-old.md"), outputs)
            self.assertNotIn(Path("_waiata/c-old.md"), outputs)
            self.assertFalse(any("parent-d" in content for content in outputs.values()))
            group = outputs[Path("_groups/practice.md")]
            self.assertIn('version_url: "/waiata/a-old/a-version/"', group)
            self.assertIn('version_url: "/waiata/b-new/new/"', group)
            self.assertNotIn('/waiata/b-old/old/', group)

            tampered_parent = parent("parent-t", "Tampered", "tampered")
            tampered_version = version("version-t", "parent-t", "Tampered version", "default")
            tampered_version["properties"]["Kupu"] = prop("rich_text", "Changed after approval")
            with self.assertRaisesRegex(ValueError, "revision hash mismatch"):
                notion_waiata.plan_structured_outputs(root, [tampered_parent, tampered_version], {})

    def test_pull_public_uses_approval_aware_structured_plan(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "_waiata").mkdir()
            frozen = "---\nrecord_type: waiata\nnotion_page_id: parent\nsource_of_truth: notion\n---\nFrozen"
            (root / "_waiata" / "frozen.md").write_text(frozen, encoding="utf-8")
            rows = [{"id": "parent", "properties": {
                "Name": {"type": "title", "title": [{"plain_text": "Changed"}]},
                "Record Type": {"type": "select", "select": {"name": "Waiata"}},
                "Review Status": {"type": "status", "status": {"name": "Under Review"}},
                "Website Visibility": {"type": "select", "select": {"name": "Public"}},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "../bad"}]},
            }}]
            original_rows = notion_waiata.query_rows
            original_groups = notion_waiata.query_data_source_rows
            original_schema = notion_waiata.validate_data_source_schema
            notion_waiata.query_rows = lambda token: rows
            notion_waiata.query_data_source_rows = lambda data_source_id, token: []
            setattr(notion_waiata, "validate_data_source_schema", lambda *args: None)
            try:
                count, written, removed = notion_waiata.pull_public(root, "token")
            finally:
                notion_waiata.query_rows = original_rows
                notion_waiata.query_data_source_rows = original_groups
                setattr(notion_waiata, "validate_data_source_schema", original_schema)

            self.assertEqual(count, 1)
            self.assertEqual(written, [Path("_waiata/frozen.md")])
            self.assertEqual(removed, [])
            self.assertEqual((root / "_waiata" / "frozen.md").read_text(encoding="utf-8"), frozen)

    def test_structured_plan_freezes_family_when_a_previously_published_version_is_absent(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            versions_dir = root / "_waiata" / "versions"
            versions_dir.mkdir(parents=True)
            canonical = (
                "---\nrecord_type: waiata\nnotion_page_id: parent\n"
                "notion_version_page_id: version-old\nsource_of_truth: notion\n---\nApproved canonical"
            )
            version = (
                "---\nrecord_type: version\npermalink: /waiata/old-slug/old-version/\n"
                "notion_page_id: parent\nnotion_version_page_id: version-old\n"
                "source_of_truth: notion\n---\nApproved version"
            )
            (root / "_waiata" / "old-slug.md").write_text(canonical, encoding="utf-8")
            (versions_dir / "old-slug--old-version.md").write_text(version, encoding="utf-8")
            rows = [{
                "id": "parent",
                "properties": {
                    "Name": {"type": "title", "title": [{"plain_text": "Changed parent"}]},
                    "Record Type": {"type": "select", "select": {"name": "Waiata"}},
                    "Review Status": {"type": "status", "status": {"name": "Approved"}},
                    "Website Visibility": {"type": "select", "select": {"name": "Public"}},
                    "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "changed-slug"}]},
                },
            }]

            outputs = notion_waiata.plan_structured_outputs(root, rows, {})

            self.assertEqual(outputs[Path("_waiata/old-slug.md")], canonical)
            self.assertEqual(outputs[Path("_waiata/versions/old-slug--old-version.md")], version)
            self.assertNotIn(Path("_waiata/changed-slug.md"), outputs)

    def test_sync_outputs_removes_only_stale_notion_generated_files(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            waiata_dir = root / "_waiata"
            waiata_dir.mkdir()
            stale = waiata_dir / "stale.md"
            stale.write_text("---\nsource_of_truth: notion\n---\nOld", encoding="utf-8")
            handmade = waiata_dir / "handmade.md"
            handmade.write_text("---\ntitle: Handmade\n---\nKeep", encoding="utf-8")
            groups_dir = root / "_groups"
            groups_dir.mkdir()
            stale_group = groups_dir / "stale-group.md"
            stale_group.write_text("---\nsource_of_truth: notion\n---\nOld group", encoding="utf-8")
            imports_dir = waiata_dir / "_imports"
            imports_dir.mkdir()
            legacy_import = imports_dir / "legacy.md"
            legacy_import.write_text(
                "---\npublic: false\nsource: PowerPoint import\ntags: [ppt-import]\n---\nLegacy import",
                encoding="utf-8",
            )
            unmanaged_import = imports_dir / "unmanaged.md"
            unmanaged_import.write_text("---\npublic: false\n---\nKeep", encoding="utf-8")
            expected = Path("_waiata/current.md")

            written, removed = notion_waiata.sync_outputs(
                root,
                {expected: "---\nsource_of_truth: notion\n---\nCurrent"},
            )

            self.assertEqual(written, [expected])
            self.assertEqual(
                removed,
                [
                    Path("_groups/stale-group.md"),
                    Path("_waiata/_imports/legacy.md"),
                    Path("_waiata/stale.md"),
                ],
            )
            self.assertFalse(stale.exists())
            self.assertFalse(stale_group.exists())
            self.assertFalse(legacy_import.exists())
            self.assertTrue(unmanaged_import.exists())
            self.assertTrue(handmade.exists())
            self.assertTrue((root / expected).exists())

    def test_sync_outputs_refuses_to_overwrite_handmade_file(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            target = root / "_waiata" / "same.md"
            target.parent.mkdir()
            target.write_text("---\ntitle: Handmade\n---\nKeep", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "handmade"):
                notion_waiata.sync_outputs(
                    root,
                    {Path("_waiata/same.md"): "---\nsource_of_truth: notion\n---\nGenerated"},
                )
            self.assertIn("Keep", target.read_text(encoding="utf-8"))

    def test_validate_structured_rows_rejects_partial_migration(self):
        rows = [
            {"id": "typed", "properties": {"Name": {"type": "title", "title": [{"plain_text": "Typed"}]}, "Record Type": {"type": "select", "select": {"name": "Waiata"}}}},
            {"id": "untyped", "properties": {"Name": {"type": "title", "title": [{"plain_text": "Untyped"}]}, "Record Type": {"type": "select", "select": None}}},
        ]
        with self.assertRaisesRegex(ValueError, "partially migrated"):
            notion_waiata.validate_structured_rows(rows)
        with self.assertRaisesRegex(ValueError, "disabled after the version migration"):
            notion_waiata.ensure_legacy_push_allowed([rows[0]])

    def test_build_legacy_outputs_rejects_duplicate_paths_and_slugs(self):
        def legacy_row(row_id, path, slug):
            return {"id": row_id, "properties": {
                "Name": {"type": "title", "title": [{"plain_text": row_id}]},
                "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": slug}]},
                "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": path}]},
                "Public": {"type": "checkbox", "checkbox": True},
            }}
        with self.assertRaisesRegex(ValueError, "duplicate legacy output path"):
            notion_waiata.build_legacy_outputs([
                legacy_row("one", "same.md", "one"), legacy_row("two", "same.md", "two")
            ])
        with self.assertRaisesRegex(ValueError, "duplicate public waiata slug"):
            notion_waiata.build_legacy_outputs([
                legacy_row("one", "one.md", "same"), legacy_row("two", "two.md", "same")
            ])

    def test_build_group_index_keeps_private_groups_for_unlisted_audiences(self):
        rows = [
            {
                "id": "public-group",
                "properties": {
                    "Name": {"type": "title", "title": [{"plain_text": "Ō Wairoa"}]},
                    "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "o-wairoa"}]},
                    "Public": {"type": "checkbox", "checkbox": True},
                },
            },
            {
                "id": "private-group",
                "properties": {
                    "Name": {"type": "title", "title": [{"plain_text": "Private"}]},
                    "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": "private"}]},
                    "Public": {"type": "checkbox", "checkbox": False},
                },
            },
        ]

        self.assertEqual(
            notion_waiata.build_group_index(rows),
            {
                "public-group": {
                    "name": "Ō Wairoa",
                    "slug": "o-wairoa",
                    "description": "",
                    "seo_description": "",
                    "order": 999,
                    "public": True,
                },
                "private-group": {
                    "name": "Private",
                    "slug": "private",
                    "description": "",
                    "seo_description": "",
                    "order": 999,
                    "public": False,
                },
            },
        )


if __name__ == "__main__":
    unittest.main()
