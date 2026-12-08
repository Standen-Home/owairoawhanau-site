#!/usr/bin/env python3
"""Audit generated Jekyll output for core SEO regressions."""

from __future__ import annotations

import argparse
import json
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urlparse
from xml.etree import ElementTree


SITEMAP_NAMESPACE = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
REQUIRED_OPEN_GRAPH = {"og:title", "og:description", "og:type", "og:url"}


class HeadParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.in_head = False
        self.in_title = False
        self.in_json_ld = False
        self.title_parts: list[str] = []
        self.metas: list[dict[str, str]] = []
        self.links: list[dict[str, str]] = []
        self.json_ld_parts: list[str] = []
        self.json_ld_scripts: list[str] = []

    @staticmethod
    def attributes(attrs: list[tuple[str, str | None]]) -> dict[str, str]:
        return {name.lower(): value or "" for name, value in attrs}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        attributes = self.attributes(attrs)
        if tag == "head":
            self.in_head = True
        if not self.in_head:
            return
        if tag == "title":
            self.in_title = True
        elif tag == "meta":
            self.metas.append(attributes)
        elif tag == "link":
            self.links.append(attributes)
        elif tag == "script" and attributes.get("type", "").lower() == "application/ld+json":
            self.in_json_ld = True
            self.json_ld_parts = []

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "title":
            self.in_title = False
        elif tag == "script" and self.in_json_ld:
            self.json_ld_scripts.append("".join(self.json_ld_parts).strip())
            self.in_json_ld = False
            self.json_ld_parts = []
        elif tag == "head":
            self.in_head = False

    def handle_data(self, data: str) -> None:
        if self.in_title:
            self.title_parts.append(data)
        if self.in_json_ld:
            self.json_ld_parts.append(data)

    @property
    def title(self) -> str:
        return "".join(self.title_parts).strip()

    def meta(self, key: str, value: str) -> str | None:
        for attributes in self.metas:
            if attributes.get(key, "").lower() == value.lower():
                return attributes.get("content", "").strip()
        return None

    def canonical(self) -> str | None:
        for attributes in self.links:
            rel_values = attributes.get("rel", "").lower().split()
            if "canonical" in rel_values:
                return attributes.get("href", "").strip()
        return None


def parse_html(path: Path) -> HeadParser:
    parser = HeadParser()
    parser.feed(path.read_text(encoding="utf-8"))
    return parser


def normalise_site_url(site_url: str) -> str:
    return site_url.rstrip("/")


def output_path_for_url(site_dir: Path, url: str, site_url: str) -> Path | None:
    parsed = urlparse(url)
    expected = urlparse(normalise_site_url(site_url))
    if parsed.scheme != expected.scheme or parsed.netloc != expected.netloc:
        return None
    path = unquote(parsed.path)
    if path.endswith("/"):
        path += "index.html"
    return site_dir / path.lstrip("/")


def output_url_for_path(path: Path, site_dir: Path, site_url: str) -> str:
    relative = path.relative_to(site_dir).as_posix()
    if relative == "index.html":
        suffix = "/"
    elif relative.endswith("/index.html"):
        suffix = "/" + relative[: -len("index.html")]
    else:
        suffix = "/" + relative
    return normalise_site_url(site_url) + quote(suffix, safe="/")


def read_sitemap_urls(site_dir: Path) -> tuple[set[str], list[str]]:
    sitemap_path = site_dir / "sitemap.xml"
    if not sitemap_path.exists():
        return set(), ["missing sitemap.xml"]
    try:
        root = ElementTree.fromstring(sitemap_path.read_text(encoding="utf-8"))
    except ElementTree.ParseError as exc:
        return set(), [f"invalid sitemap.xml: {exc}"]
    urls = {
        item.text.strip()
        for item in root.findall("sm:url/sm:loc", SITEMAP_NAMESPACE)
        if item.text and item.text.strip()
    }
    return urls, []


def audit_parser(parser: HeadParser, url: str) -> list[str]:
    errors: list[str] = []
    if not parser.title:
        errors.append(f"{url}: missing title")
    description = parser.meta("name", "description")
    if not description:
        errors.append(f"{url}: missing meta description")
    canonical = parser.canonical()
    if not canonical:
        errors.append(f"{url}: missing canonical URL")
    elif canonical != url:
        errors.append(f"{url}: canonical mismatch ({canonical})")
    robots = (parser.meta("name", "robots") or "").lower()
    if "noindex" in robots:
        errors.append(f"{url}: noindex URL appears in sitemap")
    missing_og = sorted(
        property_name
        for property_name in REQUIRED_OPEN_GRAPH
        if not parser.meta("property", property_name)
    )
    if missing_og:
        errors.append(f"{url}: missing Open Graph metadata: {', '.join(missing_og)}")
    if not parser.json_ld_scripts:
        errors.append(f"{url}: missing JSON-LD")
    for index, script in enumerate(parser.json_ld_scripts, start=1):
        try:
            json.loads(script)
        except json.JSONDecodeError as exc:
            errors.append(f"{url}: invalid JSON-LD script {index}: {exc}")
    return errors


def audit_site(site_dir: Path, site_url: str) -> list[str]:
    site_dir = Path(site_dir)
    site_url = normalise_site_url(site_url)
    sitemap_urls, errors = read_sitemap_urls(site_dir)
    titles: dict[str, str] = {}
    canonicals: dict[str, str] = {}

    for url in sorted(sitemap_urls):
        output_path = output_path_for_url(site_dir, url, site_url)
        if output_path is None:
            errors.append(f"{url}: sitemap URL is outside {site_url}")
            continue
        if not output_path.exists():
            errors.append(f"{url}: generated HTML file is missing")
            continue
        parser = parse_html(output_path)
        errors.extend(audit_parser(parser, url))
        if parser.title:
            previous = titles.get(parser.title)
            if previous and previous != url:
                errors.append(f"{url}: duplicate title also used by {previous}")
            else:
                titles[parser.title] = url
        canonical = parser.canonical()
        if canonical:
            previous = canonicals.get(canonical)
            if previous and previous != url:
                errors.append(f"{url}: duplicate canonical also used by {previous}")
            else:
                canonicals[canonical] = url

    for html_path in site_dir.rglob("*.html"):
        own_url = output_url_for_path(html_path, site_dir, site_url)
        parser = parse_html(html_path)
        robots = (parser.meta("name", "robots") or "").lower()
        if "noindex" in robots and own_url in sitemap_urls:
            errors.append(f"{own_url}: noindex page is included in sitemap")
        if "noindex" not in robots and own_url not in sitemap_urls:
            errors.append(f"{own_url}: indexable generated page is missing from sitemap")

    return sorted(set(errors))


def main() -> int:
    argument_parser = argparse.ArgumentParser(description=__doc__)
    argument_parser.add_argument("site_dir", type=Path)
    argument_parser.add_argument("--site-url", default="https://owairoawhanau.co.nz")
    args = argument_parser.parse_args()

    errors = audit_site(args.site_dir, args.site_url)
    if errors:
        print("SEO audit failed:")
        for error in errors:
            print(f"- {error}")
        return 1
    print(f"SEO audit passed for {args.site_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
