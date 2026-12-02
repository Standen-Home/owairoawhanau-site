#!/usr/bin/env python3
"""Inspect safe Klaviyo details needed for a form-response flow."""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

API_BASE = "https://a.klaviyo.com"
REVISION = os.environ.get("KLAVIYO_REVISION", "2026-10-15")
CAMPAIGN_ID = os.environ.get("KLAVIYO_CAMPAIGN_ID", "01M8NRSDDACG2EQJ2449NHRESD")


def api_get(path: str, api_key: str, query: dict[str, str] | None = None) -> dict[str, Any]:
    url = API_BASE + path
    if query:
        url += "?" + urllib.parse.urlencode(query, doseq=True)
    request = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Klaviyo-API-Key {api_key}",
            "Accept": "application/vnd.api+json",
            "Revision": REVISION,
            "User-Agent": "OwairoaWhanauSite/flow-prereq-inspector",
        },
    )
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            if exc.code in {429, 500, 502, 503, 504} and attempt < 3:
                time.sleep(2**attempt)
                continue
            raise RuntimeError(f"GET {url} failed {exc.code}: {body[:2000]}") from exc
    raise RuntimeError(f"GET {url} failed after retries")


def candidates() -> list[tuple[str, str]]:
    return [
        (name, value)
        for name, value in [
            ("KLAVIYO_API_CREATE_KEY", os.environ.get("KLAVIYO_API_CREATE_KEY", "").strip()),
            ("KLAVIYO_API_KEY", os.environ.get("KLAVIYO_API_KEY", "").strip()),
        ]
        if value
    ]


def main() -> int:
    failures: list[str] = []
    for key_name, api_key in candidates():
        try:
            metrics_payload = api_get(
                "/api/metrics",
                api_key,
                {"fields[metric]": "name,created,updated,integration"},
            )
            form_metrics = []
            for item in metrics_payload.get("data", []):
                attrs = item.get("attributes") or {}
                name = str(attrs.get("name") or "")
                if "form" in name.lower():
                    metric_id = item.get("id")
                    metric_detail = api_get(
                        f"/api/metrics/{urllib.parse.quote(metric_id)}",
                        api_key,
                        {"include": "integration", "fields[integration]": "name,category"},
                    )
                    integrations = [
                        {
                            "id": included.get("id"),
                            "name": (included.get("attributes") or {}).get("name"),
                            "category": (included.get("attributes") or {}).get("category"),
                        }
                        for included in metric_detail.get("included", [])
                        if included.get("type") == "integration"
                    ]
                    form_metrics.append({"id": metric_id, "name": name, "integrations": integrations})

            messages = api_get(
                f"/api/campaigns/{urllib.parse.quote(CAMPAIGN_ID)}/campaign-messages",
                api_key,
                {"fields[campaign-message]": "id,definition"},
            ).get("data", [])
            content = (((messages[0].get("attributes") or {}).get("definition") or {}).get("content") or {}) if messages else {}

            flows_payload = api_get(
                "/api/flows",
                api_key,
                {"fields[flow]": "name,status,trigger_type,updated", "sort": "-updated", "page[size]": "20"},
            )
            flows = [
                {
                    "id": item.get("id"),
                    "name": (item.get("attributes") or {}).get("name"),
                    "status": (item.get("attributes") or {}).get("status"),
                    "trigger_type": (item.get("attributes") or {}).get("trigger_type"),
                }
                for item in flows_payload.get("data", [])
            ]
            flow_definitions = {}
            for flow_id in ("WDYNJb", "XbqR3b"):
                detail = api_get(
                    f"/api/flows/{flow_id}",
                    api_key,
                    {"additional-fields[flow]": "definition"},
                ).get("data", {})
                flow_definitions[flow_id] = detail.get("attributes") or {}

            print(
                json.dumps(
                    {
                        "api_key_used": key_name,
                        "campaign_sender": {
                            "from_email": content.get("from_email"),
                            "from_label": content.get("from_label"),
                            "reply_to_email": content.get("reply_to_email"),
                        },
                        "form_metrics": form_metrics,
                        "recent_flows": flows,
                        "flow_definitions": flow_definitions,
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 0
        except RuntimeError as exc:
            failures.append(f"{key_name}: {exc}")
    raise RuntimeError("Could not inspect Klaviyo flow prerequisites. " + " | ".join(failures))


if __name__ == "__main__":
    raise SystemExit(main())
