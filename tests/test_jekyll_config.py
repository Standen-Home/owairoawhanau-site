from pathlib import Path
import unittest

import yaml


REPO_ROOT = Path(__file__).resolve().parents[1]


class JekyllConfigTests(unittest.TestCase):
    def test_cloudflare_editor_source_is_excluded_from_public_site_build(self):
        config = yaml.safe_load((REPO_ROOT / "_config.yml").read_text(encoding="utf-8"))

        self.assertIn("editor", config.get("exclude", []))


if __name__ == "__main__":
    unittest.main()
