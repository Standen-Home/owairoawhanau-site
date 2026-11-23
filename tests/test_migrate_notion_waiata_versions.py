import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

MODULE_PATH = Path(__file__).resolve().parents[1] / "scripts" / "migrate_notion_waiata_versions.py"
spec = importlib.util.spec_from_file_location("migrate_notion_waiata_versions", MODULE_PATH)
assert spec is not None and spec.loader is not None
migration = importlib.util.module_from_spec(spec)
spec.loader.exec_module(migration)


def row(row_id, name, public, order, tags):
    return {
        "id": row_id,
        "properties": {
            "Name": {"type": "title", "title": [{"plain_text": name}]},
            "Public": {"type": "checkbox", "checkbox": public},
            "Featured": {"type": "checkbox", "checkbox": public},
            "Display Order": {"type": "number", "number": order},
            "Website Slug": {"type": "rich_text", "rich_text": [{"plain_text": f"ka-waiata-{order}"}]},
            "Website Path": {"type": "rich_text", "rich_text": [{"plain_text": f"version-{order}.md"}]},
            "Category": {"type": "select", "select": {"name": "hīmene"}},
            "Tags": {"type": "multi_select", "multi_select": [{"name": tag} for tag in tags]},
            "Artist": {"type": "rich_text", "rich_text": [{"plain_text": "Composer"}]},
            "Group": {"type": "relation", "relation": []},
        },
    }


class MigrationPlanTests(unittest.TestCase):
    def test_write_private_json_creates_file_with_mode_0600(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "backup.json"
            migration.write_private_json(path, {"private": True})
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), {"private": True})

    def test_plan_groups_duplicate_titles_and_prefers_public_version(self):
        rows = [
            row("imported", "Ka waiata", False, 4, ["ppt-import"]),
            row("public", "Ka Waiata", True, 68, ["hīmene", "Waiata Wednesday Rōpū"]),
        ]
        groups = {
            "o-wairoa": "group-o-wairoa",
            "cockle-bay-unconfirmed": "group-cockle-unconfirmed",
        }

        plan = migration.build_migration_plan(rows, groups)

        self.assertEqual(len(plan["parents"]), 1)
        parent = plan["parents"][0]
        self.assertEqual(parent["title"], "Ka Waiata")
        self.assertEqual(parent["slug"], "ka-waiata-68")
        self.assertTrue(parent["public"])
        self.assertEqual(parent["tags"], ["hīmene"])
        self.assertEqual(len(plan["versions"]), 2)
        versions = {item["page_id"]: item for item in plan["versions"]}
        self.assertEqual(versions["public"]["version_name"], "Ō Wairoa version")
        self.assertEqual(versions["public"]["version_slug"], "o-wairoa")
        self.assertEqual(versions["public"]["group_ids"], ["group-o-wairoa"])
        self.assertTrue(versions["public"]["default"])
        self.assertEqual(versions["imported"]["version_name"], "Imported PowerPoint version 4")
        self.assertEqual(versions["imported"]["version_slug"], "powerpoint-4")
        self.assertFalse(versions["imported"]["default"])
        self.assertEqual(versions["imported"]["review_status"], "Needs content review")

    def test_normalise_title_groups_macron_and_plain_vowels(self):
        self.assertEqual(migration.normalise_title("Mā wai rā"), migration.normalise_title("Ma wai ra"))

    def test_partial_migration_state_is_rejected_before_retry(self):
        typed = row("typed", "Typed", True, 1, [])
        typed["properties"]["Record Type"] = {"type": "select", "select": {"name": "Waiata"}}
        untyped = row("untyped", "Untyped", False, 2, [])
        with self.assertRaisesRegex(RuntimeError, "partially applied"):
            migration.validate_migration_state([typed, untyped])

    def test_verify_migration_rejects_parent_relation_to_non_parent(self):
        version = row("version", "Version", True, 1, [])
        version["properties"].update({
            "Record Type": {"type": "select", "select": {"name": "Version"}},
            "Parent Waiata": {"type": "relation", "relation": [{"id": "missing-parent"}]},
            "Default Version": {"type": "checkbox", "checkbox": True},
        })
        with mock.patch.object(migration, "query_rows", return_value=[version]):
            with self.assertRaisesRegex(RuntimeError, "migration verification failed"):
                migration.verify_migration("token")

    def test_plan_preserves_ambiguous_cockle_bay_as_reviewable_group(self):
        plan = migration.build_migration_plan(
            [row("cockle", "Toia Mai", True, 10, ["cockle bay school kapa haka rōpū"])],
            {"cockle-bay-unconfirmed": "group-cockle-unconfirmed"},
        )

        version = plan["versions"][0]
        self.assertEqual(version["group_ids"], ["group-cockle-unconfirmed"])
        self.assertEqual(version["review_status"], "Needs group review")
        self.assertEqual(version["version_name"], "Cockle Bay School version — group to confirm")


if __name__ == "__main__":
    unittest.main()
