import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class WaiataTemplateTests(unittest.TestCase):
    def test_config_publishes_group_collection(self):
        config = (ROOT / "_config.yml").read_text(encoding="utf-8")
        self.assertIn("groups:", config)
        self.assertIn("output: true", config)

    def test_waiata_index_lists_only_parent_waiata_and_filters_groups(self):
        page = (ROOT / "waiata.md").read_text(encoding="utf-8")
        card = (ROOT / "_includes" / "waiata-card.html").read_text(encoding="utf-8")
        script = (ROOT / "assets" / "js" / "waiata-filter.js").read_text(encoding="utf-8")
        self.assertIn('where: "record_type", "waiata"', page)
        self.assertIn('id="waiata-group"', page)
        self.assertIn("data-groups=", card)
        self.assertIn("version_count", card)
        self.assertIn("waiata-group", script)
        self.assertIn("data-groups", script)

    def test_home_featured_waiata_lists_only_parent_waiata(self):
        layout = (ROOT / "_layouts" / "home.html").read_text(encoding="utf-8")
        self.assertIn('where: "record_type", "waiata"', layout)

    def test_waiata_layout_has_accessible_version_navigation(self):
        layout = (ROOT / "_layouts" / "waiata.html").read_text(encoding="utf-8")
        self.assertIn('aria-label="Waiata versions"', layout)
        self.assertIn("page.version_label", layout)
        self.assertIn("page.versions", layout)
        self.assertIn("version.url", layout)
        self.assertIn("page.record_type == 'version'", layout)
        self.assertIn("version.label | escape", layout)

    def test_group_layout_lists_the_groups_version_links(self):
        layout = (ROOT / "_layouts" / "group.html").read_text(encoding="utf-8")
        self.assertIn("page.waiata", layout)
        self.assertIn("item.version_url", layout)
        self.assertIn("item.version_label", layout)


if __name__ == "__main__":
    unittest.main()
