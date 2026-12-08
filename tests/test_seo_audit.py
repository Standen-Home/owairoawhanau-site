import importlib.util
import tempfile
import unittest
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
MODULE_PATH = REPO_ROOT / "scripts" / "audit_seo_output.py"
spec = importlib.util.spec_from_file_location("audit_seo_output", MODULE_PATH)
if spec is None or spec.loader is None:
    raise RuntimeError("could not load SEO audit module")
seo_audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(seo_audit)


VALID_JSON_LD = """<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script>"""


def html_page(title, description, canonical, robots=""):
    return f"""<!doctype html>
<html lang="en-NZ"><head>
<title>{title}</title>
<meta name="description" content="{description}">
<link rel="canonical" href="{canonical}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{description}">
<meta property="og:type" content="website">
<meta property="og:url" content="{canonical}">
{robots}
{VALID_JSON_LD}
</head><body><h1>{title}</h1></body></html>"""


class SeoAuditTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory(prefix="seo-audit-test-")
        self.site_dir = Path(self.temp_dir.name)

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_sitemap_template_excludes_all_noindex_policy_states(self):
        template = (REPO_ROOT / "sitemap.xml").read_text(encoding="utf-8")
        self.assertIn("item.public == false", template)
        self.assertIn("item.layout == 'coming-soon'", template)
        self.assertGreaterEqual(template.count("item.public != false"), 2)

    def test_deploy_workflow_runs_tests_and_generated_site_audit(self):
        workflow = (REPO_ROOT / ".github" / "workflows" / "deploy.yml").read_text(encoding="utf-8")
        self.assertIn("python3 -m unittest discover -s tests -p 'test_*.py'", workflow)
        self.assertIn("python3 scripts/audit_seo_output.py _site", workflow)

    def write(self, relative_path, content):
        path = self.site_dir / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")

    def write_sitemap(self, urls):
        entries = "".join(f"<url><loc>{url}</loc></url>" for url in urls)
        self.write(
            "sitemap.xml",
            f'<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{entries}</urlset>',
        )

    def test_valid_site_passes(self):
        self.write(
            "index.html",
            html_page("Home", "Community home page.", "https://example.test/"),
        )
        self.write(
            "about/index.html",
            html_page("About", "About the community.", "https://example.test/about/"),
        )
        self.write_sitemap(["https://example.test/", "https://example.test/about/"])

        self.assertEqual(seo_audit.audit_site(self.site_dir, "https://example.test"), [])

    def test_valid_site_passes_with_percent_encoded_unicode_urls(self):
        self.write(
            "waiata/i-te-tīmatanga/index.html",
            html_page(
                "I te tīmatanga",
                "A waiata page.",
                "https://example.test/waiata/i-te-t%C4%ABmatanga/",
            ),
        )
        self.write_sitemap(["https://example.test/waiata/i-te-t%C4%ABmatanga/"])

        self.assertEqual(seo_audit.audit_site(self.site_dir, "https://example.test"), [])

    def test_reports_missing_metadata_and_sitemap_mismatch(self):
        self.write(
            "index.html",
            "<html lang=\"en-NZ\"><head><title>Home</title></head><body><h1>Home</h1></body></html>",
        )
        self.write_sitemap(["https://example.test/"])

        errors = seo_audit.audit_site(self.site_dir, "https://example.test")

        self.assertTrue(any("description" in error for error in errors))
        self.assertTrue(any("canonical" in error for error in errors))
        self.assertTrue(any("Open Graph" in error for error in errors))
        self.assertTrue(any("JSON-LD" in error for error in errors))

    def test_reports_noindex_url_in_sitemap(self):
        self.write(
            "private/index.html",
            html_page(
                "Private",
                "Private page.",
                "https://example.test/private/",
                '<meta name="robots" content="noindex, follow">',
            ),
        )
        self.write_sitemap(["https://example.test/private/"])

        errors = seo_audit.audit_site(self.site_dir, "https://example.test")

        self.assertTrue(any("noindex" in error for error in errors))


if __name__ == "__main__":
    unittest.main()
