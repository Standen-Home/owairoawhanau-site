#!/usr/bin/env python3
"""Synchronise public waiata between this Jekyll site and Notion.

The repository remains the deployable output. Notion is the editable source once
`--push-existing` has been run and verified.
"""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import yaml

DATA_SOURCE_ID = "298090a1-a19f-8012-91ca-000bb1fe288c"
DATABASE_ID = "298090a1-a19f-807d-b3e3-d3d963b56021"
GROUP_DATA_SOURCE_ID = "41c090a1-a19f-8014-b71c-000b2a73c8cb"
GROUP_DATABASE_ID = "41c090a1-a19f-8042-814a-f42c5bfa75f1"
NOTION_VERSION = "2026-03-11"
MAX_RICH_TEXT_CHARS = 1900

PENDING_REVIEW_STATUSES = {"Draft", "Under Review", "Changes Requested", "Approval in Progress"}
CATALOG_STATUSES = {"Ready", "Needs content review", "Needs group review"}
PUBLISH_REVIEW_STATUS = "Approved"
UNPUBLISH_REVIEW_STATUS = "Approved for Unpublishing"
WEBSITE_VISIBILITIES = {"Public", "Unlisted", "Draft"}
EDITOR_SCHEMA = {
    "Editor Baseline": "rich_text", "Editor Proposal": "rich_text", "Editor State": "rich_text",
    "Submitted Hash": "rich_text", "Submitted By Email": "email", "Submitted At": "date",
}
WAIATA_SCHEMA = {
    "Name": "title", "Record Type": "select", "Review Status": "select", "Website Visibility": "select",
    "Website Slug": "rich_text", "Website Path": "rich_text", "Website Description": "rich_text", "Website Body Markdown": "rich_text",
    "Featured": "checkbox", "Display Order": "number", "Tags": "multi_select", "Category": "multi_select",
    "Parent Waiata": "relation", "Groups": "relation", "Version Name": "rich_text", "Version Slug": "rich_text",
    "Kaupapa": "rich_text", "Kupu": "rich_text", "Translation": "rich_text", "Meaning": "rich_text",
    "Notes": "rich_text", "Private Message": "rich_text", "Artist": "rich_text", "Source": "rich_text",
    "Audio URL": "url", "Video URL": "url", "PDF URL": "url", "Image URL": "url", "Video File": "rich_text",
    "Public": "checkbox", "Default Version": "checkbox", "Content Status": "select", "Everyone Lyrics": "rich_text",
    **EDITOR_SCHEMA,
}
WAIATA_REVISION_PROPERTIES = (
    "Name", "Record Type", "Website Slug", "Website Path", "Website Description", "Website Body Markdown",
    "Website Visibility", "Public", "Featured", "Display Order", "Tags", "Category", "Parent Waiata", "Groups",
    "Version Name", "Version Slug", "Default Version", "Kaupapa", "Kupu", "Everyone Lyrics", "Translation",
    "Meaning", "Notes", "Private Message", "Artist", "Source", "Audio URL", "Video URL", "PDF URL", "Image URL",
    "Video File", "Content Status",
)
GROUP_SCHEMA = {
    "Name": "title", "Description": "rich_text", "Website Description": "rich_text",
    "Website Slug": "rich_text", "Display Order": "number", "Public": "checkbox", "Image URL": "url",
}


def review_action(properties: dict[str, Any]) -> tuple[str, str]:
    review_status = str(property_value(properties, "Review Status") or "").strip()
    if not review_status:
        raise ValueError("missing Review Status")
    if review_status not in PENDING_REVIEW_STATUSES | {PUBLISH_REVIEW_STATUS, UNPUBLISH_REVIEW_STATUS}:
        raise ValueError(f"unknown Review Status: {review_status!r}")
    visibility = str(property_value(properties, "Website Visibility") or "").strip()
    if not visibility:
        raise ValueError("missing Website Visibility")
    if visibility not in WEBSITE_VISIBILITIES:
        raise ValueError(f"unknown Website Visibility: {visibility!r}")
    if review_status in PENDING_REVIEW_STATUSES:
        return "freeze", visibility
    if review_status == PUBLISH_REVIEW_STATUS:
        if visibility == "Draft":
            raise ValueError("inconsistent approval: Approved requires Public or Unlisted visibility")
        return "publish", visibility
    if visibility != "Draft":
        raise ValueError("inconsistent approval: Approved for Unpublishing requires Draft visibility")
    return "unpublish", visibility


def notion_request(path: str, token: str, method: str = "GET", payload: dict[str, Any] | None = None) -> dict[str, Any]:
    request = urllib.request.Request(
        "https://api.notion.com/v1/" + path.lstrip("/"),
        headers={
            "Authorization": f"Bearer {token}",
            "Notion-Version": NOTION_VERSION,
            "Content-Type": "application/json",
        },
        method=method,
        data=json.dumps(payload).encode("utf-8") if payload is not None else None,
    )
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def query_data_source_rows(data_source_id: str, token: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    cursor = None
    while True:
        payload: dict[str, Any] = {"page_size": 100}
        if cursor:
            payload["start_cursor"] = cursor
        response = notion_request(f"data_sources/{data_source_id}/query", token, "POST", payload)
        rows.extend(response.get("results", []))
        if not response.get("has_more"):
            return rows
        cursor = response.get("next_cursor")
        if not cursor:
            return rows


def query_rows(token: str) -> list[dict[str, Any]]:
    return query_data_source_rows(DATA_SOURCE_ID, token)


def validate_data_source_schema(data_source_id: str, token: str, expected: dict[str, str], label: str) -> None:
    schema = notion_request(f"data_sources/{data_source_id}", token)
    properties = schema.get("properties", {})
    for name, expected_type in expected.items():
        actual_type = properties.get(name, {}).get("type")
        if actual_type != expected_type:
            raise ValueError(f"{label} schema mismatch: {name} must be {expected_type}, got {actual_type or 'missing'}")


def rich_text_value(property_value: dict[str, Any] | None) -> str:
    if not property_value:
        return ""
    return "".join(item.get("plain_text") or item.get("text", {}).get("content", "") for item in property_value.get("rich_text", []))


def property_value(properties: dict[str, Any], name: str) -> Any:
    value = properties.get(name, {})
    kind = value.get("type")
    if not kind:
        kind = next((candidate for candidate in ("title", "rich_text", "checkbox", "number", "url", "select", "status", "multi_select", "relation", "email", "date") if candidate in value), None)
    if kind == "title":
        return "".join(item.get("plain_text") or item.get("text", {}).get("content", "") for item in value.get("title", []))
    if kind == "rich_text":
        return rich_text_value(value)
    if kind in {"checkbox", "number", "url"}:
        return value.get(kind)
    if kind in {"select", "status"}:
        selected = value.get(kind)
        return selected.get("name", "") if selected else ""
    if kind == "multi_select":
        return [item.get("name", "") for item in value.get(kind, [])]
    if kind == "relation":
        return [item.get("id") for item in value.get(kind, [])]
    return ""


def single_value(properties: dict[str, Any], name: str) -> str:
    value = property_value(properties, name)
    if isinstance(value, list):
        return str(value[0]) if value else ""
    return str(value or "")


def _revision(row: dict[str, Any], fields: tuple[str, ...]) -> dict[str, Any]:
    properties = row.get("properties", {})
    revision: dict[str, Any] = {}
    for name in fields:
        value = property_value(properties, name)
        if name == "Display Order" and isinstance(value, float) and value.is_integer():
            value = int(value)
        revision[name] = value
    return revision


def waiata_revision(row: dict[str, Any]) -> dict[str, Any]:
    return _revision(row, WAIATA_REVISION_PROPERTIES)


def waiata_revision_hash(row: dict[str, Any]) -> str:
    return _digest(waiata_revision(row))


def catalog_hash(row: dict[str, Any], group: bool = False) -> str:
    if group:
        return _digest(_revision(row, tuple(GROUP_SCHEMA)))
    revision = waiata_revision(row)
    ranges: list[list[int]] = []
    offset = 0
    for item in row.get("properties", {}).get("Kupu", {}).get("rich_text", []):
        end = offset + len(item.get("plain_text") or item.get("text", {}).get("content", ""))
        if end > offset and item.get("annotations", {}).get("bold"):
            if ranges and ranges[-1][1] == offset:
                ranges[-1][1] = end
            else:
                ranges.append([offset, end])
        offset = end
    revision["Kupu Bold"] = ranges
    return _digest(revision)


def _digest(revision: dict[str, Any]) -> str:
    encoded = json.dumps(revision, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def verify_catalog_revision(row: dict[str, Any], group: bool = False) -> None:
    props = row.get("properties", {})
    state = property_value(props, "Editor State")
    if state not in {"", "Draft", "Submitted", "Changes Requested", "Approved"}:
        raise ValueError("unknown Editor State")
    submitted = property_value(props, "Submitted Hash")
    if state == "Approved" and not submitted:
        raise ValueError("Approved Editor State requires Submitted Hash")
    expected = submitted or property_value(props, "Editor Baseline")
    if expected != catalog_hash(row, group):
        raise ValueError(f"catalog revision hash mismatch: {row.get('id') or 'unknown'}")


def publication_action(row: dict[str, Any]) -> tuple[str, str]:
    props = row.get("properties", {})
    if property_value(props, "Review Status") not in CATALOG_STATUSES:
        return review_action(props)
    # Only canonical fields are published. Editor Proposal is never a source.
    verify_catalog_revision(row)
    visibility = property_value(props, "Website Visibility")
    if visibility not in WEBSITE_VISIBILITIES:
        raise ValueError("missing or unknown Website Visibility")
    return ("unpublish" if visibility == "Draft" else "publish"), visibility


def verify_terminal_revision(row: dict[str, Any]) -> None:
    if property_value(row["properties"], "Review Status") in CATALOG_STATUSES:
        return  # Already verified by publication_action, including frozen families.
    submitted_hash = str(property_value(row.get("properties", {}), "Submitted Hash") or "").strip()
    expected_hash = waiata_revision_hash(row)
    if not submitted_hash or submitted_hash != expected_hash:
        raise ValueError(f"approved Waiata revision hash mismatch: {row.get('id') or 'unknown'}")


def website_visibility(properties: dict[str, Any]) -> str:
    visibility = str(property_value(properties, "Website Visibility") or "").strip()
    if not visibility:
        return "Public" if property_value(properties, "Public") is True else "Draft"
    if visibility not in {"Public", "Unlisted", "Draft"}:
        raise ValueError(f"unknown Website Visibility: {visibility!r}")
    return visibility


def build_group_index(rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    groups: dict[str, dict[str, Any]] = {}
    seen_slugs: set[str] = set()
    for row in rows:
        props = row.get("properties", {})
        name = str(property_value(props, "Name") or "").strip()
        if not name:
            continue
        slug = validate_slug(str(property_value(props, "Website Slug") or ""), "group Website Slug")
        if slug in seen_slugs:
            raise ValueError(f"duplicate public group slug: {slug}")
        seen_slugs.add(slug)
        order = property_value(props, "Display Order")
        description = str(property_value(props, "Description") or "")
        groups[row["id"]] = {
            "name": name,
            "slug": slug,
            "description": description,
            "seo_description": str(property_value(props, "Website Description") or description),
            "order": order if order not in (None, "") else 999,
            "public": property_value(props, "Public") is True,
        }
    return groups


def chunk_text(value: str) -> list[dict[str, Any]]:
    return [
        {"type": "text", "text": {"content": value[start : start + MAX_RICH_TEXT_CHARS]}}
        for start in range(0, len(value), MAX_RICH_TEXT_CHARS)
    ] or []


def text_property(value: str) -> dict[str, Any]:
    return {"rich_text": chunk_text(value)}


def title_property(value: str) -> dict[str, Any]:
    return {"title": [{"type": "text", "text": {"content": value}}]}


def select_property(value: str) -> dict[str, Any]:
    return {"select": {"name": value}} if value else {"select": None}


def status_property(value: str) -> dict[str, Any]:
    return {"status": {"name": value}} if value else {"status": None}


def multi_select_property(values: list[str]) -> dict[str, Any]:
    return {"multi_select": [{"name": value} for value in values if value]}


def url_property(value: str) -> dict[str, Any]:
    return {"url": value or None}


def section_property(body: str, heading: str) -> dict[str, Any]:
    return text_property(extract_section(body, heading))


def meaning_text(body: str) -> str:
    match = re.search(r"<div class=[\"']meaning[\"']>(.*?)</div>", body, re.DOTALL | re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return extract_section(body, "Meaning")


def normalise_title(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold())
    return re.sub(
        r"[^a-z0-9]+", "", "".join(character for character in folded if not unicodedata.combining(character))
    )


def validate_slug(value: str, label: str) -> str:
    value = str(value or "").strip()
    if (
        not value
        or value in {".", ".."}
        or value.startswith("-")
        or value.endswith("-")
        or any(not (character.isalnum() or character == "-") for character in value)
    ):
        raise ValueError(f"invalid {label}: {value!r}")
    return value


def safe_markdown_path(value: str) -> Path:
    if "\\" in value:
        raise ValueError(f"invalid Website Path: {value!r}")
    path = Path(value)
    if path.is_absolute() or path.suffix != ".md" or any(part in {"", ".", ".."} for part in path.parts):
        raise ValueError(f"invalid Website Path: {value!r}")
    return path


def safe_external_url(value: Any, label: str) -> str:
    value = str(value or "").strip()
    if not value:
        return ""
    if value.startswith("/") and not value.startswith("//"):
        return value
    parsed = urllib.parse.urlsplit(value)
    if parsed.scheme in {"http", "https"} and parsed.netloc:
        return value
    raise ValueError(f"invalid {label}: {value!r}")


def validate_structured_rows(rows: list[dict[str, Any]]) -> None:
    named_untyped = [
        row
        for row in rows
        if property_value(row.get("properties", {}), "Name")
        and not property_value(row.get("properties", {}), "Record Type")
    ]
    if named_untyped:
        raise ValueError("Waiata database is partially migrated; refusing destructive sync")


def ensure_legacy_push_allowed(rows: list[dict[str, Any]]) -> None:
    if any(property_value(row.get("properties", {}), "Record Type") for row in rows):
        raise ValueError(
            "--push-existing is disabled after the version migration; edit parent and version records in Notion"
        )


def split_front_matter(text: str) -> tuple[dict[str, Any], str]:
    match = re.match(r"\A---[ \t]*\n(.*?)\n---[ \t]*", text, re.DOTALL)
    if not match:
        raise ValueError("waiata file has no YAML front matter")
    metadata = yaml.safe_load(match.group(1)) or {}
    return metadata, text[match.end() :]


def read_existing_waiata(repo_root: Path, public_only: bool = True) -> list[dict[str, Any]]:
    records = []
    for path in sorted((repo_root / "_waiata").rglob("*.md")):
        if path.name == "sample-waiata.md":
            continue
        metadata, body = split_front_matter(path.read_text(encoding="utf-8"))
        if public_only and metadata.get("public") is not True:
            continue
        metadata["_path"] = path
        metadata["_repo_root"] = repo_root
        metadata["_body"] = body
        records.append(metadata)
    return records


def page_properties(record: dict[str, Any]) -> dict[str, Any]:
    tags = record.get("tags") or []
    if isinstance(tags, str):
        tags = [tags]
    properties = {
        "Name": title_property(str(record.get("title") or record.get("name") or "Untitled waiata")),
        "Website Slug": text_property(str(record.get("slug") or "")),
        "Website Path": text_property(str(Path(record["_path"]).relative_to(record["_repo_root"] / "_waiata"))),
        "Public": {"checkbox": bool(record.get("public", False))},
        "Featured": {"checkbox": bool(record.get("featured", False))},
        "Display Order": {"number": record.get("order")},
        "Category": multi_select_property([str(record.get("category"))] if record.get("category") else []),
        "Tags": multi_select_property([str(tag) for tag in tags]),
        "Artist": text_property(str(record.get("composer") or "")),
        "Source": text_property(str(record.get("source") or "")),
        "Audio URL": url_property(str(record.get("audio") or "")),
        "PDF URL": url_property(str(record.get("pdf") or "")),
        "Video URL": url_property(str(record.get("video_url") or "")),
        "Image URL": url_property(str(record.get("image") or "")),
        "Everyone Lyrics": text_property(extract_lyrics(str(record.get("_body") or ""))),
        "Website Body Markdown": text_property(str(record.get("_body") or "")),
        "Kaupapa": section_property(str(record.get("_body") or ""), "Kaupapa"),
        "Kupu": text_property(extract_lyrics(str(record.get("_body") or ""))),
        "Translation": section_property(str(record.get("_body") or ""), "Translation"),
        "Meaning": text_property(meaning_text(str(record.get("_body") or ""))),
        "Notes": section_property(str(record.get("_body") or ""), "Notes"),
        "Review Status": select_property("Approved"),
        "Website Visibility": select_property("Public" if record.get("public") is True else "Draft"),
        "Content Status": select_property("Published" if record.get("public") is True else "Draft"),
        "Submitted By Email": {"email": None},
        "Submitted At": {"date": None},
    }
    properties["Submitted Hash"] = text_property(waiata_revision_hash({"id": "bootstrap", "properties": properties}))
    return properties


def extract_section(body: str, heading: str) -> str:
    match = re.search(rf"^##\s+{re.escape(heading)}\s*$", body, re.MULTILINE | re.IGNORECASE)
    if not match:
        return ""
    rest = body[match.end() :]
    next_heading = re.search(r"^##\s+", rest, re.MULTILINE)
    return rest[: next_heading.start() if next_heading else len(rest)].strip()


def extract_lyrics(body: str) -> str:
    match = re.search(r"<pre class=[\"']lyrics[\"']>(.*?)</pre>", body, re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else extract_section(body, "Kupu")


def push_existing(repo_root: Path, token: str, dry_run: bool = False) -> tuple[int, int]:
    existing = read_existing_waiata(repo_root, public_only=False)
    rows = query_rows(token)
    ensure_legacy_push_allowed(rows)
    by_path = {property_value(row.get("properties", {}), "Website Path"): row for row in rows}
    by_title = {normalise_title(property_value(row.get("properties", {}), "Name")): row for row in rows}
    created = updated = 0
    for record in existing:
        title = str(record.get("title") or "")
        relative_path = str(Path(record["_path"]).relative_to(repo_root / "_waiata"))
        match = by_path.get(relative_path)
        if not match and not relative_path.startswith("_imports/"):
            match = by_title.get(normalise_title(title))
        properties = page_properties(record)
        if match:
            if not dry_run:
                notion_request(f"pages/{match['id']}", token, "PATCH", {"properties": properties})
            updated += 1
        else:
            if not dry_run:
                created_page = notion_request(
                    "pages",
                    token,
                    "POST",
                    {"parent": {"type": "data_source_id", "data_source_id": DATA_SOURCE_ID}, "properties": properties},
                )
                by_title[normalise_title(title)] = created_page
                by_path[relative_path] = created_page
            created += 1
    return created, updated


def yaml_scalar(value: Any) -> str:
    return json.dumps(value if value is not None else "", ensure_ascii=False)


def render_kupu_markdown(value: str) -> str:
    escaped = html.escape(value, quote=False)
    return re.sub(r"\*\*([^*\n]+)\*\*", r"<strong>\1</strong>", escaped)


def render_kupu_property(property_data: dict[str, Any] | None) -> str:
    if not property_data:
        return ""
    output = []
    for item in property_data.get("rich_text", []):
        value = render_kupu_markdown(str(item.get("plain_text", "")))
        if item.get("annotations", {}).get("bold"):
            value = f"<strong>{value}</strong>"
        output.append(value)
    return "".join(output)


def assembled_body(props: dict[str, Any]) -> str:
    sections = [
        ("Kaupapa", property_value(props, "Kaupapa")),
        ("Kupu", render_kupu_property(props.get("Kupu"))),
        ("Translation", property_value(props, "Translation")),
        ("Meaning", property_value(props, "Meaning")),
        ("Notes", property_value(props, "Notes")),
    ]
    if not any(str(value or "").strip() for _, value in sections):
        fallback = html.escape(str(property_value(props, "Website Body Markdown") or ""), quote=False)
        return "\n".join(line.rstrip() for line in fallback.splitlines())
    output = []
    for heading, value in sections:
        value = str(value or "").strip()
        if not value:
            continue
        if heading != "Kupu":
            value = html.escape(value, quote=False)
        if heading == "Kupu" and not value.lstrip().lower().startswith("<pre"):
            value = f'<pre class="lyrics">\n{value}\n</pre>'
        elif heading == "Meaning" and not value.lstrip().lower().startswith("<div"):
            value = f'<div class="meaning">\n{value}\n</div>'
        output.append(f"## {heading}\n{value}")
    return "\n".join(line.rstrip() for line in ("\n\n" + "\n\n".join(output) + "\n").splitlines()) + "\n"


def build_markdown(row: dict[str, Any]) -> tuple[Path, str]:
    props = row.get("properties", {})
    title = str(property_value(props, "Name") or "Untitled waiata")
    slug = validate_slug(str(property_value(props, "Website Slug") or normalise_title(title)), "waiata slug")
    filename = str(property_value(props, "Website Path") or f"{slug}.md")
    if not filename.endswith(".md"):
        filename += ".md"
    relative_path = safe_markdown_path(filename)
    tags = property_value(props, "Tags") or []
    if isinstance(tags, str):
        tags = [tags]
    order = property_value(props, "Display Order")
    front_matter = [
        "---",
        "layout: waiata",
        f"title: {yaml_scalar(title)}",
        f"title_en: {yaml_scalar('')}",
        f"slug: {yaml_scalar(slug)}",
        f"category: {yaml_scalar(single_value(props, 'Category'))}",
        "tags:",
        *[f"  - {yaml_scalar(tag)}" for tag in tags],
        f"composer: {yaml_scalar(property_value(props, 'Artist'))}",
        f"source: {yaml_scalar(property_value(props, 'Source'))}",
        f"featured: {'true' if property_value(props, 'Featured') else 'false'}",
        f"public: {'true' if property_value(props, 'Public') else 'false'}",
        f"audio: {yaml_scalar(safe_external_url(property_value(props, 'Audio URL'), 'Audio URL'))}",
        f"pdf: {yaml_scalar(safe_external_url(property_value(props, 'PDF URL'), 'PDF URL'))}",
        f"video_url: {yaml_scalar(safe_external_url(property_value(props, 'Video URL'), 'Video URL'))}",
        f"image: {yaml_scalar(safe_external_url(property_value(props, 'Image URL'), 'Image URL'))}",
        f"order: {yaml_scalar(order if order is not None else 999)}",
        f"notion_page_id: {yaml_scalar(row['id'])}",
        "source_of_truth: notion",
        "---",
    ]
    body = assembled_body(props)
    return Path("_waiata") / relative_path, "\n".join(front_matter) + body


def build_legacy_outputs(rows: list[dict[str, Any]]) -> dict[Path, str]:
    outputs: dict[Path, str] = {}
    seen_slugs: set[str] = set()
    for row in rows:
        props = row.get("properties", {})
        if property_value(props, "Public") is not True:
            continue
        slug = validate_slug(
            str(property_value(props, "Website Slug") or normalise_title(str(property_value(props, "Name") or ""))),
            "public waiata slug",
        )
        if slug in seen_slugs:
            raise ValueError(f"duplicate public waiata slug: {slug}")
        seen_slugs.add(slug)
        relative_path, content = build_markdown(row)
        if relative_path in outputs:
            raise ValueError(f"duplicate legacy output path: {relative_path}")
        outputs[relative_path] = content
    return outputs


def build_structured_outputs(
    rows: list[dict[str, Any]], groups_by_id: dict[str, dict[str, Any]]
) -> dict[Path, str]:
    parents = {
        row["id"]: row
        for row in rows
        if property_value(row.get("properties", {}), "Record Type") == "Waiata"
        and website_visibility(row.get("properties", {})) != "Draft"
    }
    versions_by_parent: dict[str, list[dict[str, Any]]] = {parent_id: [] for parent_id in parents}
    for row in rows:
        props = row.get("properties", {})
        if property_value(props, "Record Type") != "Version":
            continue
        for parent_id in property_value(props, "Parent Waiata") or []:
            if parent_id in versions_by_parent:
                versions_by_parent[parent_id].append(row)

    outputs: dict[Path, str] = {}
    group_repertoire: dict[str, dict[str, Any]] = {}
    seen_parent_slugs: set[str] = set()

    def add_output(path: Path, content: str) -> None:
        if path in outputs:
            raise ValueError(f"duplicate generated output path: {path}")
        outputs[path] = content

    for parent_id, parent in parents.items():
        parent_props = parent.get("properties", {})
        parent_visibility = website_visibility(parent_props)
        published_versions = [
            version
            for version in versions_by_parent[parent_id]
            if website_visibility(version.get("properties", {})) != "Draft"
        ]
        if parent_visibility == "Unlisted" and any(
            website_visibility(version.get("properties", {})) == "Public"
            for version in published_versions
        ):
            raise ValueError(
                f"Unlisted parent {property_value(parent_props, 'Name')!r} has a Public version"
            )
        if not published_versions:
            continue
        public_versions = [
            version
            for version in published_versions
            if website_visibility(version.get("properties", {})) == "Public"
        ]
        defaults = [
            version
            for version in public_versions
            if property_value(version.get("properties", {}), "Default Version") is True
        ]
        title = str(property_value(parent_props, "Name") or "Untitled waiata")
        if len(defaults) > 1:
            raise ValueError(f"{title} has multiple public default versions")
        if not defaults and len(public_versions) > 1:
            raise ValueError(f"{title} has multiple public versions but no default version")
        default_version = defaults[0] if defaults else (public_versions[0] if public_versions else None)
        parent_slug = validate_slug(
            str(property_value(parent_props, "Website Slug") or ""), "public waiata Website Slug"
        )
        if parent_slug in seen_parent_slugs:
            raise ValueError(f"duplicate public waiata slug: {parent_slug}")
        seen_parent_slugs.add(parent_slug)
        order = property_value(parent_props, "Display Order")
        tags = property_value(parent_props, "Tags") or []
        if isinstance(tags, str):
            tags = [tags]

        version_metadata = []
        for version in published_versions:
            version_props = version.get("properties", {})
            label = str(property_value(version_props, "Version Name") or property_value(version_props, "Name") or "Version")
            version_slug = validate_slug(
                str(property_value(version_props, "Version Slug") or ""), "public Version Slug"
            )
            group_items = [groups_by_id[group_id] for group_id in property_value(version_props, "Groups") or [] if group_id in groups_by_id]
            version_metadata.append(
                {
                    "row": version,
                    "label": label,
                    "slug": version_slug,
                    "url": f"/waiata/{parent_slug}/{version_slug}/",
                    "default": default_version is not None and version["id"] == default_version["id"],
                    "visibility": website_visibility(version_props),
                    "groups": group_items,
                }
            )

        def render(version_item: dict[str, Any], record_type: str, permalink: str | None = None) -> str:
            version = version_item["row"]
            version_props = version.get("properties", {})
            visibility = version_item["visibility"]
            visible_versions = (
                [item for item in version_metadata if item["visibility"] == "Public"]
                if visibility == "Public"
                else [version_item]
            )
            all_groups: list[dict[str, str]] = []
            seen_group_slugs: set[str] = set()
            for item in visible_versions:
                for group in item["groups"]:
                    if visibility == "Public" and group.get("public") is False:
                        continue
                    if group["slug"] not in seen_group_slugs:
                        all_groups.append(group)
                        seen_group_slugs.add(group["slug"])
            if visibility == "Public":
                display_groups = (
                    all_groups
                    if record_type == "waiata"
                    else [group for group in version_item["groups"] if group.get("public") is not False]
                )
            else:
                display_groups = version_item["groups"]
            front_matter = [
                "---",
                "layout: waiata",
                f"title: {yaml_scalar(title)}",
                f"title_en: {yaml_scalar('')}",
                f"slug: {yaml_scalar(parent_slug)}",
                f"record_type: {yaml_scalar(record_type)}",
                f"version_label: {yaml_scalar(version_item['label'])}",
                f"version_slug: {yaml_scalar(version_item['slug'])}",
                f"version_count: {len(visible_versions)}",
                f"website_visibility: {yaml_scalar(visibility)}",
                f"category: {yaml_scalar(property_value(parent_props, 'Category'))}",
                "tags:",
                *[f"  - {yaml_scalar(tag)}" for tag in tags],
                "groups:",
                *[line for group in display_groups for line in (f"  - name: {yaml_scalar(group['name'])}", f"    slug: {yaml_scalar(group['slug'])}")],
                "versions:",
                *[
                    line
                    for item in visible_versions
                    for line in (
                        f"  - label: {yaml_scalar(item['label'])}",
                        f"    slug: {yaml_scalar(item['slug'])}",
                        f"    url: {yaml_scalar(item['url'])}",
                        f"    default: {'true' if item['default'] else 'false'}",
                    )
                ],
                f"composer: {yaml_scalar(property_value(parent_props, 'Artist'))}",
                f"source: {yaml_scalar(property_value(version_props, 'Source'))}",
                f"featured: {'true' if property_value(parent_props, 'Featured') else 'false'}",
                f"public: {'true' if visibility == 'Public' else 'false'}",
                f"seo_description: {yaml_scalar(property_value(version_props, 'Website Description') or property_value(parent_props, 'Website Description'))}",
                f"audio: {yaml_scalar(safe_external_url(property_value(version_props, 'Audio URL'), 'Audio URL'))}",
                f"pdf: {yaml_scalar(safe_external_url(property_value(version_props, 'PDF URL'), 'PDF URL'))}",
                f"video_url: {yaml_scalar(safe_external_url(property_value(version_props, 'Video URL'), 'Video URL'))}",
                f"video_file: {yaml_scalar(safe_external_url(property_value(version_props, 'Video File'), 'Video File'))}",
                f"image: {yaml_scalar(safe_external_url(property_value(version_props, 'Image URL'), 'Image URL'))}",
                f"order: {yaml_scalar(order if order not in (None, '') else 999)}",
                f"notion_page_id: {yaml_scalar(parent_id)}",
                f"notion_version_page_id: {yaml_scalar(version['id'])}",
                "source_of_truth: notion",
            ]
            if visibility == "Unlisted":
                audience = " and ".join(group["name"] for group in version_item["groups"])
                front_matter.extend(
                    [
                        "noindex: true",
                        "sitemap: false",
                        f"private_audience: {yaml_scalar(audience)}",
                        f"private_message: {yaml_scalar(property_value(version_props, 'Private Message') or 'This is an unlisted practice page. Please do not post or share the link publicly.')}",
                    ]
                )
            if permalink:
                front_matter.append(f"permalink: {yaml_scalar(permalink)}")
            front_matter.append("---")
            return "\n".join(front_matter) + assembled_body(version_props)

        default_item = next((item for item in version_metadata if item["default"]), None)
        if default_item is not None:
            add_output(Path("_waiata") / f"{parent_slug}.md", render(default_item, "waiata"))
        for item in version_metadata:
            add_output(
                Path("_waiata") / "versions" / f"{parent_slug}--{item['slug']}.md",
                render(item, "version", item["url"]),
            )
            if item["visibility"] != "Public":
                continue
            for group in item["groups"]:
                if group.get("public") is False:
                    continue
                repertoire = group_repertoire.setdefault(
                    group["slug"], {"group": group, "waiata": []}
                )
                repertoire["waiata"].append(
                    {
                        "title": title,
                        "category": property_value(parent_props, "Category"),
                        "version_label": item["label"],
                        "version_url": item["url"],
                        "order": order if order is not None else 999,
                    }
                )

    for group in groups_by_id.values():
        if group.get("public") is False:
            continue
        group_repertoire.setdefault(group["slug"], {"group": group, "waiata": []})

    ordered_repertoire = sorted(
        group_repertoire.items(),
        key=lambda item: (item[1]["group"].get("order", 999), item[1]["group"]["name"].casefold()),
    )
    for group_slug, repertoire in ordered_repertoire:
        group = repertoire["group"]
        validate_slug(group_slug, "group Website Slug")
        waiata = sorted(repertoire["waiata"], key=lambda item: (item["order"], item["title"].casefold()))
        front_matter = [
            "---",
            "layout: group",
            f"title: {yaml_scalar(group['name'])}",
            f"slug: {yaml_scalar(group_slug)}",
            f"permalink: {yaml_scalar(f'/groups/{group_slug}/')}",
            f"description: {yaml_scalar(group.get('description', ''))}",
            f"seo_description: {yaml_scalar(group.get('seo_description') or group.get('description', ''))}",
            "public: true",
            "noindex: true",
            "sitemap: false",
            "waiata:",
            *[
                line
                for item in waiata
                for line in (
                    f"  - title: {yaml_scalar(item['title'])}",
                    f"    category: {yaml_scalar(item['category'])}",
                    f"    version_label: {yaml_scalar(item['version_label'])}",
                    f"    version_url: {yaml_scalar(item['version_url'])}",
                )
            ],
            "source_of_truth: notion",
            "---",
            "",
        ]
        add_output(Path("_groups") / f"{group_slug}.md", "\n".join(front_matter))
    return outputs


def read_managed_waiata_families(repo_root: Path) -> dict[str, dict[Path, str]]:
    families: dict[str, dict[Path, str]] = {}
    waiata_dir = repo_root / "_waiata"
    if not waiata_dir.exists():
        return families
    for path in sorted(waiata_dir.rglob("*.md")):
        if path.name == "sample-waiata.md":
            continue
        content = path.read_text(encoding="utf-8")
        try:
            metadata, _ = split_front_matter(content)
        except ValueError:
            continue
        if metadata.get("source_of_truth") != "notion":
            continue
        parent_id = str(metadata.get("notion_page_id") or "").strip()
        if not parent_id:
            raise ValueError(f"managed waiata has no notion_page_id: {path.relative_to(repo_root)}")
        families.setdefault(parent_id, {})[path.relative_to(repo_root)] = content
    return families


def read_managed_group_outputs(repo_root: Path) -> dict[Path, str]:
    groups: dict[Path, str] = {}
    group_dir = repo_root / "_groups"
    if not group_dir.exists():
        return groups
    for path in sorted(group_dir.glob("*.md")):
        content = path.read_text(encoding="utf-8")
        try:
            metadata, _ = split_front_matter(content)
        except ValueError:
            continue
        if metadata.get("source_of_truth") == "notion":
            groups[path.relative_to(repo_root)] = content
    return groups


def render_group_output(metadata: dict[str, Any], waiata: list[dict[str, Any]]) -> str:
    front_matter = [
        "---",
        "layout: group",
        f"title: {yaml_scalar(metadata.get('title', ''))}",
        f"slug: {yaml_scalar(metadata.get('slug', ''))}",
        f"permalink: {yaml_scalar(metadata.get('permalink', ''))}",
        f"description: {yaml_scalar(metadata.get('description', ''))}",
        f"seo_description: {yaml_scalar(metadata.get('seo_description') or metadata.get('description', ''))}",
        "public: true",
        "noindex: true",
        "sitemap: false",
        "waiata:",
        *[
            line
            for item in waiata
            for line in (
                f"  - title: {yaml_scalar(item.get('title'))}",
                f"    category: {yaml_scalar(item.get('category'))}",
                f"    version_label: {yaml_scalar(item.get('version_label'))}",
                f"    version_url: {yaml_scalar(item.get('version_url'))}",
            )
        ],
        "source_of_truth: notion",
        "---",
        "",
    ]
    return "\n".join(front_matter)


def merge_frozen_group_contributions(
    generated: dict[Path, str], existing: dict[Path, str], frozen_version_urls: set[str]
) -> dict[Path, str]:
    merged = dict(generated)
    for path, content in existing.items():
        metadata, _ = split_front_matter(content)
        frozen_items = [
            item
            for item in metadata.get("waiata") or []
            if isinstance(item, dict) and str(item.get("version_url") or "") in frozen_version_urls
        ]
        if not frozen_items:
            continue
        if path in merged:
            current_metadata, _ = split_front_matter(merged[path])
            items_by_url = {
                str(item.get("version_url") or ""): item
                for item in current_metadata.get("waiata") or []
                if isinstance(item, dict)
            }
            for item in frozen_items:
                items_by_url[str(item.get("version_url") or "")] = item
            items = sorted(items_by_url.values(), key=lambda item: str(item.get("title") or "").casefold())
            merged[path] = render_group_output(current_metadata, items)
        else:
            merged[path] = render_group_output(metadata, frozen_items)
    return merged


def plan_structured_outputs(
    repo_root: Path, rows: list[dict[str, Any]], groups_by_id: dict[str, dict[str, Any]]
) -> dict[Path, str]:
    decisions: dict[str, tuple[str, str]] = {}
    seen_ids: set[str] = set()
    for row in rows:
        row_id = str(row.get("id") or "").strip()
        if not row_id:
            raise ValueError("Notion waiata row has no page id")
        if row_id in seen_ids:
            raise ValueError(f"duplicate Notion waiata page id: {row_id}")
        seen_ids.add(row_id)
        decisions[row_id] = publication_action(row)

    parents = {
        row["id"]: row
        for row in rows
        if property_value(row.get("properties", {}), "Record Type") == "Waiata"
    }
    versions_by_parent: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        if property_value(row.get("properties", {}), "Record Type") != "Version":
            continue
        for parent_id in property_value(row.get("properties", {}), "Parent Waiata") or []:
            versions_by_parent.setdefault(parent_id, []).append(row)

    existing_families = read_managed_waiata_families(repo_root)
    frozen_parent_ids = set(existing_families) - set(parents)
    for parent_id, existing_outputs in existing_families.items():
        if parent_id not in parents:
            continue
        existing_version_ids = {
            str(split_front_matter(content)[0].get("notion_version_page_id") or "").strip()
            for content in existing_outputs.values()
            if split_front_matter(content)[0].get("record_type") == "version"
        }
        existing_version_ids.discard("")
        current_version_ids = {str(version.get("id") or "").strip() for version in versions_by_parent.get(parent_id, [])}
        if existing_version_ids - current_version_ids:
            frozen_parent_ids.add(parent_id)
    approved_rows: list[dict[str, Any]] = []
    for parent_id, parent in parents.items():
        if parent_id in frozen_parent_ids:
            continue
        parent_action, _ = decisions[parent_id]
        versions = versions_by_parent.get(parent_id, [])
        if parent_action == "freeze" or any(decisions[version["id"]][0] == "freeze" for version in versions):
            frozen_parent_ids.add(parent_id)
            continue
        if parent_action == "unpublish":
            verify_terminal_revision(parent)
            continue
        verify_terminal_revision(parent)
        approved_rows.append(parent)
        for version in versions:
            version_action = decisions[version["id"]][0]
            if version_action in {"publish", "unpublish"}:
                verify_terminal_revision(version)
            if version_action == "publish":
                approved_rows.append(version)

    generated = build_structured_outputs(approved_rows, groups_by_id)
    generated_groups = {path: content for path, content in generated.items() if path.parts[0] == "_groups"}
    outputs = {path: content for path, content in generated.items() if path.parts[0] == "_waiata"}
    frozen_version_urls: set[str] = set()
    for parent_id in frozen_parent_ids:
        for path, content in existing_families.get(parent_id, {}).items():
            if path in outputs:
                raise ValueError(f"duplicate generated output path: {path}")
            outputs[path] = content
            metadata, _ = split_front_matter(content)
            if metadata.get("record_type") == "version" and metadata.get("permalink"):
                frozen_version_urls.add(str(metadata["permalink"]))

    group_outputs = merge_frozen_group_contributions(
        generated_groups, read_managed_group_outputs(repo_root), frozen_version_urls
    )
    for path, content in group_outputs.items():
        if path in outputs:
            raise ValueError(f"duplicate generated output path: {path}")
        outputs[path] = content
    return outputs


def sync_outputs(
    repo_root: Path, outputs: dict[Path, str], dry_run: bool = False
) -> tuple[list[Path], list[Path]]:
    for relative_path in outputs:
        candidate = (repo_root / relative_path).resolve()
        if not candidate.is_relative_to(repo_root.resolve()):
            raise ValueError(f"generated output escapes repository: {relative_path}")
        if relative_path.parts[0] not in {"_waiata", "_groups"}:
            raise ValueError(f"generated output is outside managed collections: {relative_path}")
        if candidate.exists():
            try:
                metadata, _ = split_front_matter(candidate.read_text(encoding="utf-8"))
            except ValueError:
                metadata = {}
            if metadata.get("source_of_truth") != "notion":
                raise ValueError(f"refusing to overwrite handmade file: {relative_path}")
    expected = set(outputs)
    stale: list[Path] = []
    for relative_dir in (Path("_groups"), Path("_waiata")):
        content_dir = repo_root / relative_dir
        if not content_dir.exists():
            continue
        for path in sorted(content_dir.rglob("*.md")):
            relative_path = path.relative_to(repo_root)
            if relative_path in expected or path.name == "sample-waiata.md":
                continue
            try:
                metadata, _ = split_front_matter(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if relative_path.parts[:2] == ("_waiata", "_imports"):
                tags = metadata.get("tags") or []
                if metadata.get("source") == "PowerPoint import" or "ppt-import" in tags:
                    stale.append(relative_path)
                continue
            if metadata.get("source_of_truth") == "notion":
                stale.append(relative_path)
    stale.sort()
    if not dry_run:
        for relative_path in stale:
            (repo_root / relative_path).unlink()
        for relative_path, content in outputs.items():
            path = repo_root / relative_path
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding="utf-8")
    return sorted(outputs), stale


def is_catalog_placeholder(row: dict[str, Any]) -> bool:
    props = row.get("properties", {})
    # The empty Notion template has only default category and review labels.
    return property_value(props, "Review Status") == "Needs content review" and not any(
        property_value(props, name) for name in WAIATA_SCHEMA if name not in {"Category", "Review Status"}
    )


def pull_public(repo_root: Path, token: str, dry_run: bool = False) -> tuple[int, list[Path], list[Path]]:
    validate_data_source_schema(DATA_SOURCE_ID, token, WAIATA_SCHEMA, "Waiata")
    rows = [row for row in query_rows(token) if not is_catalog_placeholder(row)]
    structured = any(property_value(row.get("properties", {}), "Record Type") for row in rows)
    if structured:
        validate_structured_rows(rows)
        validate_data_source_schema(GROUP_DATA_SOURCE_ID, token, {**GROUP_SCHEMA, **EDITOR_SCHEMA}, "Group")
        group_rows = query_data_source_rows(GROUP_DATA_SOURCE_ID, token)
        for group in group_rows:
            verify_catalog_revision(group, group=True)
        outputs = plan_structured_outputs(repo_root, rows, build_group_index(group_rows))
        written, removed = sync_outputs(repo_root, outputs, dry_run)
        canonical_count = sum(
            1
            for path in outputs
            if path.parts[0] == "_waiata" and "versions" not in path.parts
        )
        return canonical_count, written, removed

    raise ValueError("legacy Waiata rows are not approval-safe; migrate to structured Waiata/Version records before pulling")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--push-existing", action="store_true", help="seed/update Notion from public _waiata Markdown")
    parser.add_argument("--pull", action="store_true", help="write public Notion rows into _waiata")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--repo-root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args(argv)
    if not args.push_existing and not args.pull:
        parser.error("choose --push-existing and/or --pull")
    token = os.environ.get("NOTION_API_KEY") or os.environ.get("NOTION_API_TOKEN")
    if not token:
        print("NOTION_API_KEY or NOTION_API_TOKEN is required", file=sys.stderr)
        return 2
    try:
        if args.push_existing:
            created, updated = push_existing(args.repo_root, token, args.dry_run)
            print(f"push_existing: created={created} updated={updated}")
        if args.pull:
            count, paths, removed = pull_public(args.repo_root, token, args.dry_run)
            print(
                f"pull: public={count} files={','.join(str(path) for path in paths)} "
                f"removed={','.join(str(path) for path in removed)}"
            )
    except urllib.error.HTTPError as error:
        print(f"Notion API error {error.code}: {error.read().decode('utf-8', 'replace')}", file=sys.stderr)
        return 1
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
