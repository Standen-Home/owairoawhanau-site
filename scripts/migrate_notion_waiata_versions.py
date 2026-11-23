#!/usr/bin/env python3
"""Migrate the production Waiata Songs database to parent waiata + version sub-items.

The command is deliberately idempotent. Run without --apply to inspect the plan,
then with --apply to update the live Notion schema and records.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DATA_SOURCE_ID = "298090a1-a19f-8012-91ca-000bb1fe288c"
DATABASE_ID = "298090a1-a19f-807d-b3e3-d3d963b56021"
GROUP_DATA_SOURCE_ID = "41c090a1-a19f-8014-b71c-000b2a73c8cb"
GROUP_DATABASE_ID = "41c090a1-a19f-8042-814a-f42c5bfa75f1"
LEGACY_O_WAIROA_GROUP_ID = "298090a1-a19f-80b6-a6f1-f4255046b0d5"
NOTION_VERSION = "2026-03-11"
GROUP_TAGS = {"waiata wednesday rōpū", "cockle bay school kapa haka rōpū"}


def notion_request(
    path: str,
    token: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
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


def query_rows(data_source_id: str, token: str) -> list[dict[str, Any]]:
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


def property_value(properties: dict[str, Any], name: str) -> Any:
    value = properties.get(name, {})
    kind = value.get("type")
    raw = value.get(kind) if kind else None
    if kind in {"title", "rich_text"}:
        return "".join(item.get("plain_text", "") for item in raw or [])
    if kind in {"checkbox", "number", "url"}:
        return raw
    if kind in {"select", "status"}:
        return raw.get("name", "") if raw else ""
    if kind == "multi_select":
        return [item.get("name", "") for item in raw or []]
    if kind == "relation":
        return [item.get("id") for item in raw or []]
    return ""


def normalise_title(value: str) -> str:
    folded = unicodedata.normalize("NFKD", value.casefold())
    return re.sub(r"[^a-z0-9]+", "", "".join(char for char in folded if not unicodedata.combining(char)))


def validate_migration_state(rows: list[dict[str, Any]]) -> None:
    typed = 0
    untyped = 0
    for row in rows:
        props = row.get("properties", {})
        if not property_value(props, "Name"):
            continue
        if property_value(props, "Record Type"):
            typed += 1
        else:
            untyped += 1
    if typed and untyped:
        raise RuntimeError(
            "migration appears partially applied; restore/reconcile from the backup before retrying"
        )


def clean_tags(tags: list[str]) -> list[str]:
    return [tag for tag in tags if tag.casefold() not in GROUP_TAGS and tag != "ppt-import"]


def preferred_row(rows: list[dict[str, Any]]) -> dict[str, Any]:
    public = [row for row in rows if property_value(row["properties"], "Public") is True]
    candidates = public or rows
    return min(
        candidates,
        key=lambda row: (
            property_value(row["properties"], "Display Order")
            if property_value(row["properties"], "Display Order") is not None
            else 9999,
            row["id"],
        ),
    )


def version_details(
    row: dict[str, Any], group_ids: dict[str, str]
) -> tuple[str, str, list[str], str]:
    props = row["properties"]
    tags = [str(tag) for tag in property_value(props, "Tags") or []]
    folded_tags = {tag.casefold() for tag in tags}
    legacy_groups = set(property_value(props, "Group") or [])
    order = property_value(props, "Display Order")
    if "waiata wednesday rōpū" in folded_tags or LEGACY_O_WAIROA_GROUP_ID in legacy_groups:
        return "Ō Wairoa version", "o-wairoa", [group_ids["o-wairoa"]], "Ready"
    if "cockle bay school kapa haka rōpū" in folded_tags:
        return (
            "Cockle Bay School version — group to confirm",
            "cockle-bay-school",
            [group_ids["cockle-bay-unconfirmed"]],
            "Needs group review",
        )
    if "ppt-import" in tags:
        suffix = str(order) if order is not None else row["id"][:8]
        return (
            f"Imported PowerPoint version {suffix}",
            f"powerpoint-{suffix}",
            [],
            "Needs content review",
        )
    if property_value(props, "Public") is True:
        return "Current website version", "current", [], "Ready"
    suffix = str(order) if order is not None else row["id"][:8]
    return f"Imported version {suffix}", f"imported-{suffix}", [], "Needs content review"


def build_migration_plan(
    rows: list[dict[str, Any]], group_ids: dict[str, str]
) -> dict[str, list[dict[str, Any]]]:
    families: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in rows:
        props = row.get("properties", {})
        if property_value(props, "Record Type"):
            continue
        name = str(property_value(props, "Name") or "").strip()
        if name:
            families[normalise_title(name)].append(row)

    parents: list[dict[str, Any]] = []
    versions: list[dict[str, Any]] = []
    for family_key, family_rows in sorted(families.items()):
        preferred = preferred_row(family_rows)
        preferred_props = preferred["properties"]
        title = str(property_value(preferred_props, "Name"))
        slug = str(property_value(preferred_props, "Website Slug") or family_key)
        public = any(property_value(row["properties"], "Public") is True for row in family_rows)
        featured = any(property_value(row["properties"], "Featured") is True for row in family_rows)
        tags: list[str] = []
        for row in family_rows:
            for tag in clean_tags([str(value) for value in property_value(row["properties"], "Tags") or []]):
                if tag not in tags:
                    tags.append(tag)
        parent = {
            "family_key": family_key,
            "title": title,
            "slug": slug,
            "public": public,
            "featured": featured,
            "order": property_value(preferred_props, "Display Order"),
            "category": property_value(preferred_props, "Category"),
            "artist": property_value(preferred_props, "Artist"),
            "tags": tags,
            "preferred_version_id": preferred["id"],
        }
        parents.append(parent)
        used_slugs: set[str] = set()
        for row in sorted(
            family_rows,
            key=lambda item: (
                property_value(item["properties"], "Display Order")
                if property_value(item["properties"], "Display Order") is not None
                else 9999,
                item["id"],
            ),
        ):
            version_name, version_slug, related_groups, review_status = version_details(row, group_ids)
            base_slug = version_slug
            counter = 2
            while version_slug in used_slugs:
                version_slug = f"{base_slug}-{counter}"
                counter += 1
            used_slugs.add(version_slug)
            versions.append(
                {
                    "page_id": row["id"],
                    "family_key": family_key,
                    "version_name": version_name,
                    "version_slug": version_slug,
                    "group_ids": related_groups,
                    "review_status": review_status,
                    "default": row["id"] == preferred["id"],
                    "clean_tags": clean_tags(
                        [str(value) for value in property_value(row["properties"], "Tags") or []]
                    ),
                }
            )
    return {"parents": parents, "versions": versions}


def title_property(value: str) -> dict[str, Any]:
    return {"title": [{"type": "text", "text": {"content": value}}]}


def text_property(value: str) -> dict[str, Any]:
    return {"rich_text": [{"type": "text", "text": {"content": value}}] if value else []}


def select_property(value: str) -> dict[str, Any]:
    return {"select": {"name": value}}


def multi_select_property(values: list[str]) -> dict[str, Any]:
    return {"multi_select": [{"name": value} for value in values]}


def relation_property(ids: list[str]) -> dict[str, Any]:
    return {"relation": [{"id": value} for value in ids]}


def ensure_schema(token: str) -> None:
    waiata_schema = notion_request(f"data_sources/{DATA_SOURCE_ID}", token)
    waiata_properties = waiata_schema.get("properties", {})
    additions: dict[str, Any] = {}
    if "Record Type" not in waiata_properties:
        additions["Record Type"] = {
            "select": {
                "options": [
                    {"name": "Waiata", "color": "blue"},
                    {"name": "Version", "color": "green"},
                ]
            }
        }
    if "Parent Waiata" not in waiata_properties:
        additions["Parent Waiata"] = {
            "relation": {
                "data_source_id": DATA_SOURCE_ID,
                "dual_property": {"synced_property_name": "Versions"},
            }
        }
    if "Version Name" not in waiata_properties:
        additions["Version Name"] = {"rich_text": {}}
    if "Version Slug" not in waiata_properties:
        additions["Version Slug"] = {"rich_text": {}}
    if "Default Version" not in waiata_properties:
        additions["Default Version"] = {"checkbox": {}}
    if "Review Status" not in waiata_properties:
        additions["Review Status"] = {
            "select": {
                "options": [
                    {"name": "Ready", "color": "green"},
                    {"name": "Needs group review", "color": "yellow"},
                    {"name": "Needs content review", "color": "orange"},
                ]
            }
        }
    if "Groups" not in waiata_properties:
        additions["Groups"] = {
            "relation": {
                "data_source_id": GROUP_DATA_SOURCE_ID,
                "dual_property": {"synced_property_name": "Waiata Versions"},
            }
        }
    if additions:
        notion_request(f"data_sources/{DATA_SOURCE_ID}", token, "PATCH", {"properties": additions})
        time.sleep(0.4)

    group_schema = notion_request(f"data_sources/{GROUP_DATA_SOURCE_ID}", token)
    group_properties = group_schema.get("properties", {})
    group_additions: dict[str, Any] = {}
    for name, definition in {
        "Website Slug": {"rich_text": {}},
        "Description": {"rich_text": {}},
        "Public": {"checkbox": {}},
        "Display Order": {"number": {"format": "number"}},
        "Image URL": {"url": {}},
    }.items():
        if name not in group_properties:
            group_additions[name] = definition
    if group_additions:
        notion_request(
            f"data_sources/{GROUP_DATA_SOURCE_ID}", token, "PATCH", {"properties": group_additions}
        )
        time.sleep(0.4)
    notion_request(
        f"databases/{GROUP_DATABASE_ID}",
        token,
        "PATCH",
        {"title": [{"type": "text", "text": {"content": "Waiata Groups"}}]},
    )


def ensure_groups(token: str) -> dict[str, str]:
    desired = [
        {
            "key": "o-wairoa",
            "name": "Ō Wairoa Marae Waiata Wednesday",
            "slug": "o-wairoa-waiata-wednesday",
            "description": "The Waiata Wednesday rōpū connected with Ō Wairoa Marae.",
            "public": True,
            "order": 10,
        },
        {
            "key": "cockle-bay-junior",
            "name": "Cockle Bay Junior Kapa Haka",
            "slug": "cockle-bay-junior-kapa-haka",
            "description": "Cockle Bay School junior kapa haka group.",
            "public": True,
            "order": 20,
        },
        {
            "key": "cockle-bay-senior",
            "name": "Cockle Bay Senior Kapa Haka",
            "slug": "cockle-bay-senior-kapa-haka",
            "description": "Cockle Bay School senior kapa haka group.",
            "public": True,
            "order": 30,
        },
        {
            "key": "cockle-bay-unconfirmed",
            "name": "Cockle Bay School Kapa Haka — group to confirm",
            "slug": "cockle-bay-school-group-to-confirm",
            "description": "Imported records used a general Cockle Bay group label and still need to be assigned to Junior or Senior.",
            "public": False,
            "order": 90,
        },
    ]
    rows = query_rows(GROUP_DATA_SOURCE_ID, token)
    by_name = {str(property_value(row["properties"], "Name")): row for row in rows}
    ids: dict[str, str] = {}
    for group in desired:
        row = by_name.get(group["name"])
        properties = {
            "Name": title_property(group["name"]),
            "Website Slug": text_property(group["slug"]),
            "Description": text_property(group["description"]),
            "Public": {"checkbox": group["public"]},
            "Display Order": {"number": group["order"]},
        }
        if row:
            notion_request(f"pages/{row['id']}", token, "PATCH", {"properties": properties})
            ids[group["key"]] = row["id"]
        else:
            created = notion_request(
                "pages",
                token,
                "POST",
                {
                    "parent": {"type": "data_source_id", "data_source_id": GROUP_DATA_SOURCE_ID},
                    "properties": properties,
                },
            )
            ids[group["key"]] = created["id"]
        time.sleep(0.35)
    return ids


def parent_properties(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "Name": title_property(item["title"]),
        "Record Type": select_property("Waiata"),
        "Website Slug": text_property(item["slug"]),
        "Website Path": text_property(f"{item['slug']}.md"),
        "Public": {"checkbox": item["public"]},
        "Featured": {"checkbox": item["featured"]},
        "Display Order": {"number": item["order"]},
        "Category": select_property(str(item["category"] or "")) if item["category"] else {"select": None},
        "Artist": text_property(str(item["artist"] or "")),
        "Tags": multi_select_property(item["tags"]),
        "Content Status": select_property("Published" if item["public"] else "Draft"),
    }


def apply_migration(token: str, plan: dict[str, list[dict[str, Any]]]) -> dict[str, str]:
    existing_rows = query_rows(DATA_SOURCE_ID, token)
    existing_parents = {
        normalise_title(str(property_value(row["properties"], "Name"))): row
        for row in existing_rows
        if property_value(row["properties"], "Record Type") == "Waiata"
    }
    parent_ids: dict[str, str] = {}
    for parent in plan["parents"]:
        existing = existing_parents.get(parent["family_key"])
        if existing:
            notion_request(
                f"pages/{existing['id']}", token, "PATCH", {"properties": parent_properties(parent)}
            )
            parent_ids[parent["family_key"]] = existing["id"]
        else:
            created = notion_request(
                "pages",
                token,
                "POST",
                {
                    "parent": {"type": "data_source_id", "data_source_id": DATA_SOURCE_ID},
                    "properties": parent_properties(parent),
                },
            )
            parent_ids[parent["family_key"]] = created["id"]
        time.sleep(0.35)

    for version in plan["versions"]:
        properties = {
            "Name": title_property(version["version_name"]),
            "Record Type": select_property("Version"),
            "Parent Waiata": relation_property([parent_ids[version["family_key"]]]),
            "Version Name": text_property(version["version_name"]),
            "Version Slug": text_property(version["version_slug"]),
            "Default Version": {"checkbox": version["default"]},
            "Groups": relation_property(version["group_ids"]),
            "Review Status": select_property(version["review_status"]),
            "Tags": multi_select_property(version["clean_tags"]),
        }
        notion_request(f"pages/{version['page_id']}", token, "PATCH", {"properties": properties})
        time.sleep(0.35)
    return parent_ids


def verify_migration(token: str, expected_parent_count: int | None = None) -> dict[str, Any]:
    rows = query_rows(DATA_SOURCE_ID, token)
    parents = [row for row in rows if property_value(row["properties"], "Record Type") == "Waiata"]
    versions = [row for row in rows if property_value(row["properties"], "Record Type") == "Version"]
    named_untyped = [
        row
        for row in rows
        if property_value(row["properties"], "Name")
        and not property_value(row["properties"], "Record Type")
    ]
    orphan_versions = [
        row for row in versions if len(property_value(row["properties"], "Parent Waiata") or []) != 1
    ]
    parents_by_id = {row["id"]: row for row in parents}
    defaults_by_parent: dict[str, int] = defaultdict(int)
    public_versions_by_parent: dict[str, int] = defaultdict(int)
    for version in versions:
        parent_ids = property_value(version["properties"], "Parent Waiata") or []
        if not parent_ids:
            continue
        parent_id = parent_ids[0]
        if property_value(version["properties"], "Public") is True:
            public_versions_by_parent[parent_id] += 1
            if property_value(version["properties"], "Default Version") is True:
                defaults_by_parent[parent_id] += 1
    invalid_defaults = [
        parent_id
        for parent_id, count in public_versions_by_parent.items()
        if count > 0 and defaults_by_parent[parent_id] != 1
    ]
    result = {
        "parents": len(parents),
        "versions": len(versions),
        "named_untyped": len(named_untyped),
        "orphan_versions": len(orphan_versions),
        "invalid_public_defaults": len(invalid_defaults),
        "public_parents": sum(
            1 for row in parents if property_value(row["properties"], "Public") is True
        ),
        "public_versions": sum(
            1 for row in versions if property_value(row["properties"], "Public") is True
        ),
        "parent_ids_valid": all(parent_id in parents_by_id for parent_id in public_versions_by_parent),
    }
    if expected_parent_count is not None and len(parents) != expected_parent_count:
        raise RuntimeError(f"expected {expected_parent_count} parents, found {len(parents)}")
    if (
        result["named_untyped"]
        or result["orphan_versions"]
        or result["invalid_public_defaults"]
        or not result["parent_ids_valid"]
    ):
        raise RuntimeError(f"migration verification failed: {json.dumps(result)}")
    return result


def write_private_json(path: Path, payload: dict[str, Any]) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, indent=2)


def backup_live_data(token: str, backup_dir: Path) -> Path:
    backup_dir.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    path = backup_dir / f"notion-waiata-before-subitems-{timestamp}.json"
    payload = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "waiata_schema": notion_request(f"data_sources/{DATA_SOURCE_ID}", token),
        "waiata_rows": query_rows(DATA_SOURCE_ID, token),
        "group_schema": notion_request(f"data_sources/{GROUP_DATA_SOURCE_ID}", token),
        "group_rows": query_rows(GROUP_DATA_SOURCE_ID, token),
    }
    write_private_json(path, payload)
    return path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument(
        "--backup-dir",
        type=Path,
        default=Path(os.environ.get("BH_AGENT_WORKSPACE", Path.home() / ".hermes" / "cache" / "scratch")),
    )
    args = parser.parse_args()
    token = os.environ.get("NOTION_API_KEY") or os.environ.get("NOTION_API_TOKEN")
    if not token:
        raise SystemExit("NOTION_API_KEY or NOTION_API_TOKEN is required")

    if args.apply:
        backup = backup_live_data(token, args.backup_dir)
        print(f"backup={backup}")
        ensure_schema(token)
        group_ids = ensure_groups(token)
    else:
        group_rows = query_rows(GROUP_DATA_SOURCE_ID, token)
        by_name = {str(property_value(row["properties"], "Name")): row["id"] for row in group_rows}
        group_ids = {
            "o-wairoa": by_name.get("Ō Wairoa Marae Waiata Wednesday", "GROUP_O_WAIROA"),
            "cockle-bay-unconfirmed": by_name.get(
                "Cockle Bay School Kapa Haka — group to confirm", "GROUP_COCKLE_UNCONFIRMED"
            ),
        }

    rows = query_rows(DATA_SOURCE_ID, token)
    validate_migration_state(rows)
    plan = build_migration_plan(rows, group_ids)
    print(json.dumps({"parents": len(plan["parents"]), "versions": len(plan["versions"])}, indent=2))
    if not args.apply:
        for parent in plan["parents"]:
            count = sum(1 for version in plan["versions"] if version["family_key"] == parent["family_key"])
            print(f"{parent['title']}: {count} version(s)")
        return 0

    if plan["parents"]:
        apply_migration(token, plan)
    result = verify_migration(token)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except urllib.error.HTTPError as error:
        print(error.read().decode("utf-8", "replace"))
        raise
