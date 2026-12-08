import json
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from xml.etree import ElementTree


REPO_ROOT = Path(__file__).resolve().parents[1]
SITE_URL = "https://owairoawhanau.co.nz"


class SeoOutputTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.mkdtemp(prefix="owairoa-seo-")
        cls.site_dir = Path(cls._tmpdir) / "_site"
        env = os.environ.copy()
        env["JEKYLL_ENV"] = "production"
        subprocess.run(
            ["bundle", "exec", "jekyll", "build", "--destination", str(cls.site_dir), "--trace"],
            cwd=REPO_ROOT,
            env=env,
            check=True,
            capture_output=True,
            text=True,
        )

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls._tmpdir, ignore_errors=True)

    def read_output(self, relative_path):
        return (self.site_dir / relative_path).read_text(encoding="utf-8")

    def head(self, relative_path):
        html = self.read_output(relative_path)
        match = re.search(r"<head>(.*?)</head>", html, re.IGNORECASE | re.DOTALL)
        if match is None:
            self.fail(f"missing <head> in {relative_path}")
        return match.group(1)

    def sitemap_urls(self):
        xml = self.read_output("sitemap.xml")
        root = ElementTree.fromstring(xml)
        namespace = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        return {
            item.text
            for item in root.findall("sm:url/sm:loc", namespace)
            if item.text is not None
        }

    def test_homepage_has_nonduplicated_title_and_absolute_canonical(self):
        head = self.head("index.html")
        self.assertIn("<title>Ō Wairoa Whānau</title>", head)
        self.assertNotIn("Ō Wairoa Whānau · Ō Wairoa Whānau", head)
        self.assertIn(f'<link rel="canonical" href="{SITE_URL}/">', head)

    def test_home_alias_redirects_to_canonical_homepage_and_is_noindex(self):
        html = self.read_output("home/index.html")
        head = self.head("home/index.html")
        self.assertRegex(html, r'http-equiv=["\']refresh["\'][^>]+url=/?["\']')
        self.assertIn(f'<link rel="canonical" href="{SITE_URL}/">', head)
        self.assertRegex(head, r'<meta name="robots" content="noindex, follow">')

    def test_robots_file_allows_crawling_and_names_sitemap(self):
        robots = self.read_output("robots.txt")
        self.assertIn("User-agent: *", robots)
        self.assertIn("Allow: /", robots)
        self.assertIn(f"Sitemap: {SITE_URL}/sitemap.xml", robots)

    def test_sitemap_includes_public_routes_and_excludes_disallowed_content(self):
        urls = self.sitemap_urls()
        self.assertIn(f"{SITE_URL}/", urls)
        self.assertIn(f"{SITE_URL}/about/", urls)
        self.assertIn(f"{SITE_URL}/resources/", urls)
        self.assertIn(f"{SITE_URL}/waiata/", urls)
        self.assertIn(f"{SITE_URL}/waiata/toia-mai/", urls)
        self.assertIn(f"{SITE_URL}/calendar/featured-events/kaihaka-kapa-haka/", urls)

        self.assertNotIn(f"{SITE_URL}/home/", urls)
        self.assertNotIn(f"{SITE_URL}/calendar/featured-events/matariki-whakanui/", urls)
        self.assertNotIn(f"{SITE_URL}/calendar/featured-events/uenuku-rainbow-wananga/", urls)
        self.assertNotIn(f"{SITE_URL}/uenuku-rainbow-wananga/register/", urls)
        self.assertNotIn(f"{SITE_URL}/waiata-wednesday-whatsapp/", urls)
        self.assertFalse(any("/2026/" in url for url in urls), "raw pānui must not be in sitemap")

    def test_sitemap_excludes_coming_soon_documents_from_every_collection(self):
        with tempfile.TemporaryDirectory(prefix="owairoa-seo-fixture-") as temp_dir:
            fixture_root = Path(temp_dir)
            source_dir = fixture_root / "source"
            output_dir = fixture_root / "site"
            shutil.copytree(
                REPO_ROOT,
                source_dir,
                ignore=shutil.ignore_patterns(".git", ".hermes", "_site", "__pycache__", "*.pyc"),
            )
            fixtures = {
                "coming-soon-page.md": """---\nlayout: coming-soon\ntitle: Coming Soon Page\npermalink: /coming-soon-page/\n---\n""",
                "_groups/coming-soon-group.md": """---\nlayout: coming-soon\ntitle: Coming Soon Group\nslug: coming-soon-group\npermalink: /groups/coming-soon-group/\npublic: true\n---\n""",
                "_resources/coming-soon-resource.md": """---\nlayout: coming-soon\ntitle: Coming Soon Resource\nslug: coming-soon-resource\npermalink: /resources/coming-soon-resource/\npublic: true\n---\n""",
                "_featured_events/coming-soon-event.md": """---\nlayout: coming-soon\ntitle: Coming Soon Event\nslug: coming-soon-event\npermalink: /calendar/featured-events/coming-soon-event/\nevent_date: 2099-12-31\npublic: true\n---\n""",
                "seo-description-page.md": """---\nlayout: page\ntitle: SEO Description Page\npermalink: /seo-description-page/\ndescription: Visible page introduction.\nseo_description: Search-specific description from the CMS.\n---\n""",
            }
            for relative_path, content in fixtures.items():
                fixture_path = source_dir / relative_path
                fixture_path.parent.mkdir(parents=True, exist_ok=True)
                fixture_path.write_text(content, encoding="utf-8")

            env = os.environ.copy()
            env["JEKYLL_ENV"] = "production"
            subprocess.run(
                [
                    "bundle",
                    "exec",
                    "jekyll",
                    "build",
                    "--source",
                    str(source_dir),
                    "--destination",
                    str(output_dir),
                    "--trace",
                ],
                cwd=REPO_ROOT,
                env=env,
                check=True,
                capture_output=True,
                text=True,
            )
            xml = (output_dir / "sitemap.xml").read_text(encoding="utf-8")
            root = ElementTree.fromstring(xml)
            namespace = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
            urls = {
                item.text
                for item in root.findall("sm:url/sm:loc", namespace)
                if item.text is not None
            }
            for disallowed_url in [
                f"{SITE_URL}/coming-soon-page/",
                f"{SITE_URL}/groups/coming-soon-group/",
                f"{SITE_URL}/resources/coming-soon-resource/",
                f"{SITE_URL}/calendar/featured-events/coming-soon-event/",
            ]:
                self.assertNotIn(disallowed_url, urls)

            seo_page = (output_dir / "seo-description-page" / "index.html").read_text(encoding="utf-8")
            self.assertIn(
                '<meta name="description" content="Search-specific description from the CMS.">',
                seo_page,
            )

    def test_sitemap_does_not_use_event_end_dates_as_last_modified_dates(self):
        sitemap = self.read_output("sitemap.xml")
        self.assertNotIn("<lastmod>2099", sitemap)

    def test_public_waiata_are_indexable_while_raw_panui_are_noindex(self):
        waiata_head = self.head("waiata/toia-mai/index.html")
        self.assertNotIn('name="robots" content="noindex', waiata_head)

        post_paths = sorted(self.site_dir.glob("2026/*/*/*/index.html"))
        self.assertTrue(post_paths, "expected at least one generated pānui post")
        post_head = self.head(post_paths[0].relative_to(self.site_dir))
        self.assertRegex(post_head, r'<meta name="robots" content="noindex, follow">')

    def test_cockle_bay_waiata_is_notion_synced_unlisted_and_noindex(self):
        relative = "waiata/hei-konei-ra/cockle-bay-school/index.html"
        html = self.read_output(relative)
        head = self.head(relative)
        url = f"{SITE_URL}/waiata/hei-konei-ra/cockle-bay-school/"
        self.assertRegex(head, r'<meta name="robots" content="noindex, follow">')
        self.assertNotIn(url, self.sitemap_urls())
        self.assertIn("For Cockle Bay Senior Kapa Haka use only.", html)
        self.assertIn("Translation", html)
        self.assertIn('<video controls playsinline preload="metadata"', html)
        self.assertIn('/assets/video/hei-konei-ra-cockle-bay-school.mp4', html)
        self.assertNotIn("Kate’s singing video will be added here", html)
        self.assertNotIn("<iframe", html)
        video_path = self.site_dir / "assets" / "video" / "hei-konei-ra-cockle-bay-school.mp4"
        self.assertTrue(video_path.is_file())
        self.assertGreater(video_path.stat().st_size, 1_000_000)
        self.assertNotIn("cockle-bay-school", self.read_output("waiata/index.html"))
        self.assertNotIn("waiata-groups", html)

    def test_group_pages_are_noindex_and_absent_from_the_sitemap(self):
        group_head = self.head("groups/o-wairoa-waiata-wednesday/index.html")
        self.assertRegex(group_head, r'<meta name="robots" content="noindex, follow">')
        self.assertFalse(any("/groups/" in url for url in self.sitemap_urls()))

    def test_past_featured_events_and_registration_pages_are_noindex(self):
        for relative_path in [
            "calendar/featured-events/matariki-whakanui/index.html",
            "calendar/featured-events/uenuku-rainbow-wananga/index.html",
            "uenuku-rainbow-wananga/register/index.html",
            "waiata-wednesday-whatsapp/index.html",
        ]:
            self.assertRegex(
                self.head(relative_path),
                r'<meta name="robots" content="noindex, follow">',
                relative_path,
            )

        current_event_head = self.head("calendar/featured-events/kaihaka-kapa-haka/index.html")
        self.assertNotIn('name="robots" content="noindex', current_event_head)

    def test_public_pages_have_social_metadata_without_placeholder_image(self):
        head = self.head("about/index.html")
        self.assertIn('<meta property="og:title" content="Mō Mātou · Ō Wairoa Whānau">', head)
        self.assertIn('<meta property="og:type" content="website">', head)
        self.assertIn(f'<meta property="og:url" content="{SITE_URL}/about/">', head)
        self.assertIn('<meta property="og:site_name" content="Ō Wairoa Whānau">', head)
        self.assertIn('<meta property="og:locale" content="en_NZ">', head)
        self.assertIn('<meta name="twitter:card" content="summary">', head)
        self.assertNotIn('property="og:image"', head)

    def test_klaviyo_is_not_loaded_globally_in_the_head(self):
        head = self.head("about/index.html")
        self.assertNotIn("static.klaviyo.com/onsite/js", head)

    def test_homepage_facebook_embed_is_lazy_loaded(self):
        homepage = self.read_output("index.html")
        self.assertRegex(
            homepage,
            r'<iframe[^>]+title="O Wairoa Marae Facebook feed"[^>]+loading="lazy"',
        )

    def test_description_front_matter_is_used_before_generic_fallback(self):
        head = self.head("waiata-wednesday-whatsapp/index.html")
        self.assertIn(
            '<meta name="description" content="Share your phone number to join the Ō Wairoa Waiata Wednesday WhatsApp group.">',
            head,
        )

    def test_approved_landing_page_copy_and_descriptions_are_published(self):
        expectations = {
            "index.html": (
                "Waiata Wednesday, upcoming events and respectful learning resources for the whānau of Ō Wairoa Marae in Howick, East Auckland / Tāmaki Makaurau.",
                "Ō Wairoa Whānau is an unofficial community learning website supporting the Waiata Wednesday rōpū and local whānau of Ō Wairoa Marae in Howick, East Auckland / Tāmaki Makaurau. Explore waiata, upcoming events and respectful learning resources.",
            ),
            "waiata/index.html": (
                "Browse waiata shared for learning and practice by the Ō Wairoa Marae Waiata Wednesday rōpū and local whānau in Tāmaki Makaurau.",
                "Browse the waiata currently shared for learning and practice by our rōpū. Individual pages may include the version, kupu, source notes and learning media available to whānau.",
            ),
            "calendar/index.html": (
                "Upcoming Waiata Wednesday practices, hui, performances and events for the whānau of Ō Wairoa Marae in Howick, East Auckland / Tāmaki Makaurau.",
                "Find upcoming Waiata Wednesday practices, hui, performances and other events for the whānau of Ō Wairoa Marae in Howick, East Auckland / Tāmaki Makaurau.",
            ),
            "calendar/featured-events/index.html": (
                "Current featured events, wānanga and performances shared with the Ō Wairoa Whānau community in East Auckland / Tāmaki Makaurau.",
                "These are current events and opportunities being highlighted for our whānau. Open an event page for the latest details, dates and registration information.",
            ),
            "resources/index.html": (
                "Respectful learning resources, joining information and practical guides for the whānau of Ō Wairoa Marae.",
                "These practical guides support whānau joining and learning through Waiata Wednesday. They include session guidance, pronunciation, pepeha, practice ideas and reminders for using shared resources respectfully.",
            ),
            "about/index.html": (
                "Learn about Ō Wairoa Whānau, an unofficial community learning website supporting Waiata Wednesday and the whānau of Ō Wairoa Marae in Howick, East Auckland /...",
                "This site was started to support the Waiata Wednesday Rōpū and whānau of Ō Wairoa Marae in Howick, East Auckland / Tāmaki Makaurau.",
            ),
            "contact/index.html": (
                "Contact Ō Wairoa Whānau about Waiata Wednesday, learning resources, corrections or community connection for the whānau of Ō Wairoa Marae.",
                "Get in touch with Ō Wairoa Whānau about Waiata Wednesday, learning resources, corrections or community connection. This unofficial whānau website is separate from Ō Wairoa Marae Trust.",
            ),
        }
        for relative_path, (description, visible_copy) in expectations.items():
            html = self.read_output(relative_path)
            match = re.search(r'<meta name="description" content="([^"]+)">', html)
            if match is None:
                self.fail(f"missing description: {relative_path}")
            self.assertEqual(match.group(1), description, relative_path)
            self.assertIn(visible_copy, html, relative_path)

    def test_structured_data_describes_unofficial_community_website(self):
        head = self.head("about/index.html")
        scripts = re.findall(
            r'<script type="application/ld\+json">(.*?)</script>',
            head,
            re.IGNORECASE | re.DOTALL,
        )
        self.assertTrue(scripts, "missing JSON-LD")
        payloads = [json.loads(script) for script in scripts]
        graph = next(payload["@graph"] for payload in payloads if "@graph" in payload)
        by_type = {item["@type"]: item for item in graph}
        self.assertIn("WebSite", by_type)
        self.assertIn("Organization", by_type)
        self.assertIn("unofficial", by_type["Organization"]["description"].lower())
        self.assertIn("community", by_type["Organization"]["description"].lower())
        self.assertNotIn("parentOrganization", by_type["Organization"])

    def test_root_html_uses_new_zealand_language_default(self):
        html = self.read_output("about/index.html")
        self.assertRegex(html, r'<html lang="en-NZ">')


if __name__ == "__main__":
    unittest.main()
