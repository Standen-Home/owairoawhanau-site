#!/usr/bin/env python3
"""Synchronise public resource pages between this Jekyll site and Notion."""
from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import yaml

DATA_SOURCE_ID = "0bee3f8a-bf85-40fe-a36a-14de32553e8c"
DATABASE_ID = "faeb039e-8c4c-488e-8fcc-f213efc11640"
NOTION_VERSION = "2026-03-11"  # Full properties on unfiltered queries, as in the editor.
MAX_RICH_TEXT_CHARS = 1900

PENDING_REVIEW_STATUSES = {"Draft", "Under Review", "Changes Requested", "Approval in Progress"}
PUBLISH_REVIEW_STATUS = "Approved"
UNPUBLISH_REVIEW_STATUS = "Approved for Unpublishing"
WEBSITE_VISIBILITIES = {"Public", "Unlisted", "Draft"}
RESOURCE_SCHEMA = {
    "Name": "title", "English Title": "rich_text", "Summary": "rich_text",
    "Website Description": "rich_text", "Keywords": "rich_text", "Tags": "multi_select",
    "Website Body Markdown": "rich_text", "Website Path": "rich_text", "Website Slug": "rich_text",
    "Website Visibility": "select", "Review Status": "status", "Featured": "checkbox",
    "Display Order": "number", "Submitted Hash": "rich_text", "Submitted By Email": "email",
    "Submitted At": "date",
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


def query_rows(token: str) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    cursor = None
    while True:
        payload: dict[str, Any] = {}
        if cursor:
            payload["start_cursor"] = cursor
        response = notion_request(f"data_sources/{DATA_SOURCE_ID}/query", token, "POST", payload)
        rows.extend(response.get("results", []))
        if not response.get("has_more") or not response.get("next_cursor"):
            return rows
        cursor = response["next_cursor"]


def validate_live_schema(token: str) -> None:
    schema = notion_request(f"data_sources/{DATA_SOURCE_ID}", token)
    properties = schema.get("properties", {})
    for name, expected_type in RESOURCE_SCHEMA.items():
        actual_type = properties.get(name, {}).get("type")
        if name == "Review Status" and actual_type == "select":
            continue
        if actual_type != expected_type:
            raise ValueError(f"Resource schema mismatch: {name} must be {expected_type}, got {actual_type or 'missing'}")


def property_value(properties: dict[str, Any], name: str) -> Any:
    value = properties.get(name, {})
    kind = value.get("type")
    if kind == "title":
        return "".join(item.get("plain_text", "") for item in value.get("title", []))
    if kind == "rich_text":
        return "".join(item.get("plain_text", "") for item in value.get("rich_text", []))
    if kind in {"checkbox", "number", "url"}:
        return value.get(kind)
    if kind in {"select", "status"}:
        selected = value.get(kind)
        return selected.get("name", "") if selected else ""
    if kind == "multi_select":
        return [item.get("name", "") for item in value.get(kind, [])]
    return ""


def resource_revision(row: dict[str, Any]) -> dict[str, Any]:
    props = row.get("properties", {})
    order = property_value(props, "Display Order")
    # Match JSON.stringify for whole numbers returned by Notion as floats.
    if isinstance(order, float) and order.is_integer():
        order = int(order)
    tags = property_value(props, "Tags") or []
    if isinstance(tags, str):
        tags = [tags]
    return {
        "name": str(property_value(props, "Name") or ""),
        "englishTitle": str(property_value(props, "English Title") or ""),
        "summary": str(property_value(props, "Summary") or ""),
        "websiteDescription": str(property_value(props, "Website Description") or ""),
        "keywords": str(property_value(props, "Keywords") or ""),
        "tags": [str(tag) for tag in tags],
        "websiteBodyMarkdown": str(property_value(props, "Website Body Markdown") or ""),
        "websitePath": str(property_value(props, "Website Path") or ""),
        "websiteSlug": str(property_value(props, "Website Slug") or ""),
        "websiteVisibility": str(property_value(props, "Website Visibility") or ""),
        "featured": bool(property_value(props, "Featured")),
        "displayOrder": order,
    }


def resource_revision_hash(row: dict[str, Any]) -> str:
    encoded = json.dumps(resource_revision(row), ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def verify_terminal_revision(row: dict[str, Any]) -> None:
    submitted_hash = str(property_value(row.get("properties", {}), "Submitted Hash") or "").strip()
    expected_hash = resource_revision_hash(row)
    if not submitted_hash or submitted_hash != expected_hash:
        raise ValueError(f"approved Resource revision hash mismatch: {row.get('id') or 'unknown'}")


def chunks(value: str) -> list[dict[str, Any]]:
    return [
        {"type": "text", "text": {"content": value[start : start + MAX_RICH_TEXT_CHARS]}}
        for start in range(0, len(value), MAX_RICH_TEXT_CHARS)
    ] or []


def text_property(value: str) -> dict[str, Any]:
    return {"rich_text": chunks(value)}


def title_property(value: str) -> dict[str, Any]:
    return {"title": [{"type": "text", "text": {"content": value}}]}


def select_property(value: str) -> dict[str, Any]:
    return {"select": {"name": value}} if value else {"select": None}


def status_property(value: str) -> dict[str, Any]:
    return {"status": {"name": value}} if value else {"status": None}


def multi_select_property(values: list[str]) -> dict[str, Any]:
    return {"multi_select": [{"name": value} for value in values if value]}


def normalise_title(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.casefold())


def split_front_matter(text: str) -> tuple[dict[str, Any], str]:
    match = re.match(r"\A---[ \t]*\n(.*?)\n---[ \t]*", text, re.DOTALL)
    if not match:
        raise ValueError("resource file has no YAML front matter")
    return yaml.safe_load(match.group(1)) or {}, text[match.end() :]


def read_existing_resources(repo_root: Path) -> list[dict[str, Any]]:
    records = []
    for path in sorted((repo_root / "_resources").glob("*.md")):
        metadata, body = split_front_matter(path.read_text(encoding="utf-8"))
        metadata["_path"] = path
        metadata["_body"] = body
        metadata.setdefault("public", True)
        records.append(metadata)
    return records


def page_properties(record: dict[str, Any]) -> dict[str, Any]:
    tags = record.get("tags") or []
    if isinstance(tags, str):
        tags = [tags]
    return {
        "Name": title_property(str(record.get("title") or "Untitled resource")),
        "English Title": text_property(str(record.get("title_en") or "")),
        "Website Slug": text_property(str(record.get("slug") or "")),
        "Website Path": text_property(str(Path(record["_path"]).name)),
        "Summary": text_property(str(record.get("summary") or "")),
        "Website Description": text_property(str(record.get("seo_description") or "")),
        "Keywords": text_property(str(record.get("keywords") or "")),
        "Tags": multi_select_property([str(tag) for tag in tags]),
        "Featured": {"checkbox": bool(record.get("featured", False))},
        "Public": {"checkbox": bool(record.get("public", True))},
        "Display Order": {"number": record.get("order")},
        "Website Body Markdown": text_property(str(record.get("_body") or "")),
        "Review Status": status_property("Approved"),
        "Website Visibility": select_property("Public" if record.get("public", True) else "Draft"),
        "Content Status": select_property("Published" if record.get("public", True) else "Draft"),
    }


def push_existing(repo_root: Path, token: str, dry_run: bool = False) -> tuple[int, int]:
    rows = query_rows(token)
    by_title = {normalise_title(property_value(row.get("properties", {}), "Name")): row for row in rows}
    created = updated = 0
    for record in read_existing_resources(repo_root):
        title = str(record.get("title") or "")
        properties = page_properties(record)
        match = by_title.get(normalise_title(title))
        if match:
            if not dry_run:
                notion_request(f"pages/{match['id']}", token, "PATCH", {"properties": properties})
            updated += 1
        else:
            if not dry_run:
                created_page = notion_request(
                    "pages", token, "POST", {"parent": {"database_id": DATABASE_ID}, "properties": properties}
                )
                by_title[normalise_title(title)] = created_page
            created += 1
    return created, updated


def scalar(value: Any) -> str:
    return json.dumps(value if value is not None else "", ensure_ascii=False)


def validate_resource_slug(value: str) -> str:
    value = str(value or "").strip()
    if (
        not value
        or value in {".", ".."}
        or value.startswith("-")
        or value.endswith("-")
        or any(not (character.isalnum() or character == "-") for character in value)
    ):
        raise ValueError(f"invalid Website Slug: {value!r}")
    return value


def safe_resource_path(value: str) -> Path:
    if "\\" in value:
        raise ValueError(f"invalid Website Path: {value!r}")
    path = Path(value)
    if path.is_absolute() or len(path.parts) != 1 or path.suffix != ".md" or path.name in {".", ".."}:
        raise ValueError(f"invalid Website Path: {value!r}")
    return path


def validate_resource_body(body: str) -> str:
    if re.search(r"<\s*/?\s*[A-Za-z][A-Za-z0-9-]*(?:\s|/?>)", body):
        raise ValueError("Website Body Markdown contains raw HTML")
    normalized = html.unescape(body)
    for _ in range(3):
        normalized = urllib.parse.unquote(normalized)
    normalized = re.sub(r"[\s\x00-\x1f\x7f]+", "", normalized)
    if re.search(r"(?:javascript|data|vbscript):", normalized, re.IGNORECASE):
        raise ValueError("Website Body Markdown contains an unsafe link scheme")
    return body


def build_markdown(row: dict[str, Any]) -> tuple[Path, str]:
    props = row.get("properties", {})
    title = str(property_value(props, "Name") or "Untitled resource")
    slug = validate_resource_slug(str(property_value(props, "Website Slug") or normalise_title(title)))
    filename = str(property_value(props, "Website Path") or f"{slug}.md")
    if not filename.endswith(".md"):
        filename += ".md"
    filename_path = safe_resource_path(filename)
    tags = property_value(props, "Tags") or []
    if isinstance(tags, str):
        tags = [tags]
    order = property_value(props, "Display Order")
    summary = str(property_value(props, "Summary") or "")
    seo_description = str(property_value(props, "Website Description") or summary)
    visibility = str(property_value(props, "Website Visibility") or "").strip()
    if visibility:
        if visibility not in WEBSITE_VISIBILITIES:
            raise ValueError(f"unknown Website Visibility: {visibility!r}")
    else:
        visibility = "Public" if property_value(props, "Public") is True else "Draft"
    is_public = visibility == "Public"
    front_matter = [
        "---",
        "layout: resource",
        f"title: {scalar(title)}",
        f"title_en: {scalar(property_value(props, 'English Title'))}",
        f"slug: {scalar(slug)}",
        "tags:",
        *[f"  - {scalar(tag)}" for tag in tags],
        f"summary: {scalar(summary)}",
        f"seo_description: {scalar(seo_description)}",
        f"keywords: {scalar(property_value(props, 'Keywords'))}",
        f"featured: {'true' if property_value(props, 'Featured') else 'false'}",
        f"website_visibility: {scalar(visibility)}",
        f"public: {'true' if is_public else 'false'}",
        f"order: {scalar(order if order is not None else 999)}",
        f"notion_page_id: {scalar(row['id'])}",
        "source_of_truth: notion",
    ]
    if visibility == "Unlisted":
        front_matter.extend(["noindex: true", "sitemap: false"])
    front_matter.append("---")
    body = validate_resource_body(str(property_value(props, "Website Body Markdown") or ""))
    return Path("_resources") / filename_path, "\n".join(front_matter) + "\n" + body


def read_managed_resource_outputs(repo_root: Path) -> dict[str, tuple[Path, str]]:
    managed: dict[str, tuple[Path, str]] = {}
    resource_dir = repo_root / "_resources"
    if not resource_dir.exists():
        return managed
    for path in sorted(resource_dir.glob("*.md")):
        content = path.read_text(encoding="utf-8")
        try:
            metadata, _ = split_front_matter(content)
        except ValueError:
            continue
        if metadata.get("source_of_truth") != "notion":
            continue
        page_id = str(metadata.get("notion_page_id") or "").strip()
        if not page_id:
            raise ValueError(f"managed resource has no notion_page_id: {path.relative_to(repo_root)}")
        if page_id in managed:
            raise ValueError(f"duplicate managed resource notion_page_id: {page_id}")
        managed[page_id] = (path.relative_to(repo_root), content)
    return managed


def plan_resource_outputs(repo_root: Path, rows: list[dict[str, Any]]) -> dict[Path, str]:
    managed = read_managed_resource_outputs(repo_root)
    decisions: list[tuple[dict[str, Any], str, str]] = []
    seen_ids: set[str] = set()
    for row in rows:
        page_id = str(row.get("id") or "").strip()
        if not page_id:
            raise ValueError("Notion resource row has no page id")
        if page_id in seen_ids:
            raise ValueError(f"duplicate Notion resource page id: {page_id}")
        seen_ids.add(page_id)
        props = row.get("properties", {})
        review = props.get("Review Status", {})
        kind = review.get("type")
        visibility_prop = props.get("Website Visibility", {})
        # Explicitly empty legacy selects cannot replace the last approved file.
        if (visibility_prop.get("type") == "select" and visibility_prop.get("select", False) is None
                and kind in ("select", "status") and kind in review):
            state = review[kind]
            if state is None or (isinstance(state, dict) and state.get("name") in PENDING_REVIEW_STATUSES):
                continue
        action, visibility = review_action(props)
        if action in {"publish", "unpublish"}:
            verify_terminal_revision(row)
        decisions.append((row, action, visibility))

    by_id = dict(managed)
    for row, action, _visibility in decisions:
        page_id = row["id"]
        if action == "freeze":
            continue
        if action == "unpublish":
            by_id.pop(page_id, None)
            continue
        by_id.pop(page_id, None)
        by_id[page_id] = build_markdown(row)

    outputs: dict[Path, str] = {}
    owner_by_path: dict[Path, str] = {}
    for page_id, (path, content) in by_id.items():
        if path in outputs:
            raise ValueError(
                f"duplicate resource output path: {path} ({owner_by_path[path]} and {page_id})"
            )
        outputs[path] = content
        owner_by_path[path] = page_id
    return outputs


def sync_resource_outputs(
    repo_root: Path, outputs: dict[Path, str], dry_run: bool = False
) -> tuple[list[Path], list[Path]]:
    resource_root = (repo_root / "_resources").resolve()
    for relative_path in outputs:
        candidate = (repo_root / relative_path).resolve()
        if relative_path.parts[0] != "_resources" or candidate.parent != resource_root:
            raise ValueError(f"generated resource output is outside _resources: {relative_path}")
        if candidate.exists():
            try:
                metadata, _ = split_front_matter(candidate.read_text(encoding="utf-8"))
            except ValueError:
                metadata = {}
            if metadata.get("source_of_truth") != "notion":
                raise ValueError(f"refusing to overwrite handmade file: {relative_path}")

    existing = read_managed_resource_outputs(repo_root)
    stale = sorted(path for path, _content in existing.values() if path not in outputs)
    written = sorted(outputs)
    if not dry_run:
        resource_root.mkdir(parents=True, exist_ok=True)
        for relative_path in stale:
            (repo_root / relative_path).unlink()
        for relative_path, content in outputs.items():
            (repo_root / relative_path).write_text(content, encoding="utf-8")
    return written, stale


def pull_public(
    repo_root: Path, token: str, dry_run: bool = False
) -> tuple[int, list[Path], list[Path]]:
    validate_live_schema(token)
    outputs = plan_resource_outputs(repo_root, query_rows(token))
    written, removed = sync_resource_outputs(repo_root, outputs, dry_run)
    return len(outputs), written, removed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--push-existing", action="store_true")
    parser.add_argument("--pull", action="store_true")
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
                f"pull: published={count} files={','.join(str(path) for path in paths)} "
                f"removed={','.join(str(path) for path in removed)}"
            )
    except urllib.error.HTTPError as error:
        print(f"Notion API error {error.code}: {error.read().decode('utf-8', 'replace')}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
