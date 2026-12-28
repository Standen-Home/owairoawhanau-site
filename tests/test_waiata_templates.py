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

    def test_unlisted_waiata_derives_its_audience_from_the_group(self):
        layout = (ROOT / "_layouts" / "waiata.html").read_text(encoding="utf-8")
        page = (ROOT / "_waiata" / "versions" / "hei-konei-ra--cockle-bay-school.md").read_text(encoding="utf-8")
        self.assertIn("page.private_audience", layout)
        self.assertIn('private_audience: "Cockle Bay Senior Kapa Haka"', page)
        self.assertIn('website_visibility: "Unlisted"', page)
        self.assertIn("source_of_truth: notion", page)
        self.assertIn("public: false", page)
        self.assertIn("noindex: true", page)
        self.assertIn('video_file: "/assets/video/hei-konei-ra-cockle-bay-school.mp4"', page)
        self.assertIn("## Translation", page)
        self.assertEqual(page.count("Tama: Hei Hei, Hei Konei Rā x3"), 2)
        self.assertEqual(page.count("Kōtiro: Hei e kui e koro mā"), 2)
        self.assertNotIn("WĀHINE:", page)
        self.assertIn("Hei hei, hei konei rā x3  — Katoa", page)
        self.assertIn("page.video_file", layout)
        self.assertIn("<video controls playsinline", layout)

    def test_resource_indexes_list_only_public_resources(self):
        index = (ROOT / "_layouts" / "resources-index.html").read_text(encoding="utf-8")
        resource = (ROOT / "_layouts" / "resource.html").read_text(encoding="utf-8")
        header = (ROOT / "_includes" / "header.html").read_text(encoding="utf-8")
        self.assertIn('site.resources | where: "public", true', index)
        self.assertIn('site.resources | where: "public", true', resource)
        self.assertIn('{{ page.title | escape }}', resource)
        self.assertIn('{{ page.title_en | escape }}', resource)
        self.assertIn('{{ t | escape }}', resource)
        self.assertIn('{{ rel_tag | escape }}', resource)
        resource_card = (ROOT / "_includes" / "resource-card.html").read_text(encoding="utf-8")
        self.assertIn('{{ r.title | escape }}', resource_card)
        self.assertIn('{{ r.summary | escape }}', resource_card)
        self.assertIn('{{ t | escape }}', resource_card)
        self.assertIn('value="{{ t | escape }}"', index)
        self.assertIn('{{ t | escape }}</option>', index)
        self.assertIn('where: "public", true', header)

    def test_group_layout_lists_the_groups_version_links(self):
        layout = (ROOT / "_layouts" / "group.html").read_text(encoding="utf-8")
        self.assertIn("page.waiata", layout)
        self.assertIn("item.version_url", layout)
        self.assertIn("item.version_label", layout)


if __name__ == "__main__":
    unittest.main()
