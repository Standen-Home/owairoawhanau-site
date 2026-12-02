#!/usr/bin/env python3
"""Create and publish the Whaea Taini moemoeā kōrero form in Klaviyo."""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

API_BASE = "https://a.klaviyo.com"
FORM_REVISION = os.environ.get("KLAVIYO_REVISION", "2026-07-15")
PUBLISH_REVISION = os.environ.get("KLAVIYO_PUBLISH_REVISION", "2026-10-15")
FORM_NAME = os.environ.get("KLAVIYO_FORM_NAME", "Whaea Taini Moemoeā Whānau Kōrero")
DEFAULT_LIST_ID = "RPbsS6"


def api_request(
    method: str,
    path: str,
    api_key: str,
    payload: dict[str, Any] | None = None,
    *,
    revision: str = FORM_REVISION,
) -> tuple[int, dict[str, Any] | None, str]:
    data = None
    headers = {
        "Authorization": f"Klaviyo-API-Key {api_key}",
        "Accept": "application/vnd.api+json",
        "Revision": revision,
        "User-Agent": "OwairoaWhanauSite/moemoea-form-creator",
    }
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/vnd.api+json"

    request = urllib.request.Request(API_BASE + path, data=data, method=method, headers=headers)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                body = response.read().decode("utf-8", "replace")
                return response.status, json.loads(body) if body.strip() else None, body
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            if exc.code in {429, 500, 502, 503, 504} and attempt < 3:
                time.sleep(2**attempt)
                continue
            try:
                parsed = json.loads(body)
            except json.JSONDecodeError:
                parsed = None
            return exc.code, parsed, body
    raise RuntimeError(f"Klaviyo API request failed after retries: {method} {path}")


def key_candidates() -> list[tuple[str, str]]:
    return [
        (name, value)
        for name, value in [
            ("KLAVIYO_API_CREATE_KEY", os.environ.get("KLAVIYO_API_CREATE_KEY", "").strip()),
            ("KLAVIYO_API_KEY", os.environ.get("KLAVIYO_API_KEY", "").strip()),
        ]
        if value
    ]


def field_block(
    kind: str,
    label: str,
    property_name: str,
    *,
    required: bool = False,
    placeholder: str = "",
) -> dict[str, Any]:
    properties: dict[str, Any] = {
        "display_device": ["both"],
        "label": label,
        "show_label": True,
        "placeholder": placeholder or label,
        "required": required,
        "property_name": property_name,
        "error_messages": {
            "required": "Please complete this field",
            "invalid": "Please check this field",
        },
    }
    if kind == "email":
        properties["property_name"] = "$email"
    return {
        "type": kind,
        "properties": properties,
        "styles": {"padding": {"top": 7, "right": 0, "bottom": 7, "left": 0}},
    }


def html_block(content: str) -> dict[str, Any]:
    return {
        "type": "html_text",
        "properties": {"display_device": ["both"], "content": content},
        "styles": {"padding": {"top": 6, "right": 0, "bottom": 10, "left": 0}},
    }


def row(*blocks: dict[str, Any]) -> dict[str, Any]:
    return {"blocks": list(blocks)}


def build_payload(list_id: str) -> dict[str, Any]:
    submit_button = {
        "type": "button",
        "properties": {
            "display_device": ["both"],
            "label": "Send my whakaaro",
            "additional_fields": [
                {"name": "Kaupapa", "value": FORM_NAME},
                {"name": "Discussion date", "value": "Friday 4 December 2026"},
                {"name": "Marae", "value": "Ō Wairoa Marae"},
            ],
        },
        "styles": {
            "padding": {"top": 12, "right": 0, "bottom": 0, "left": 0},
            "width": "fill",
            "height": 50,
            "alignment": "center",
            "background_color": "#85200E",
            "hover_background_color": "#64180A",
            "color": "#FFFFFF",
            "border_styles": {"radius": 10, "color": "#85200E", "style": "solid", "thickness": 1},
            "text_styles": {"font_family": "Arial", "font_size": 16, "font_weight": 700},
        },
        "action": {
            "type": "next_step",
            "submit": True,
            "properties": {"list_id": list_id},
        },
    }

    close_button = {
        "type": "button",
        "properties": {"display_device": ["both"], "label": "Close"},
        "styles": {
            "padding": {"top": 10, "right": 0, "bottom": 0, "left": 0},
            "width": "fill",
            "height": 46,
            "alignment": "center",
            "background_color": "#EFCE2B",
            "color": "#090303",
            "border_styles": {"radius": 10, "color": "#EFCE2B", "style": "solid", "thickness": 1},
        },
        "action": {"type": "close", "submit": False, "properties": {}},
    }

    intro = (
        "<h2>Whaea Taini’s Moemoeā</h2>"
        "<p>We invite whānau to share their whakaaro on the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae.</p>"
        "<p>Your kōrero will help the whānau discussion about what is important to carry forward and what the next steps could be. "
        "If you cannot attend the hui, please use this form so your voice can still be included.</p>"
    )

    return {
        "data": {
            "type": "form",
            "attributes": {
                "name": FORM_NAME,
                "status": "draft",
                "ab_test": False,
                "definition": {
                    "versions": [
                        {
                            "name": "Main",
                            "type": "embed",
                            "status": "draft",
                            "ab_test": False,
                            "channel": "WEB",
                            "message_priority": 50,
                            "triggers": [{"type": "custom_javascript", "properties": {}}],
                            "teasers": [],
                            "styles": {
                                "width": "medium",
                                "minimum_height": 250,
                                "background_color": "#FFFFFF",
                                "overlay_color": "rgba(20,20,20,0.45)",
                                "padding": {"top": 24, "right": 24, "bottom": 24, "left": 24},
                                "margin": {"top": 0, "right": 0, "bottom": 0, "left": 0},
                                "input_styles": {
                                    "label_color": "#090303",
                                    "text_color": "#090303",
                                    "placeholder_color": "#5B524B",
                                    "background_color": "#FFFFFF",
                                    "border_color": "#E7DFD2",
                                    "border_focus_color": "#85200E",
                                    "focus_outline_color": "#85200E",
                                    "corner_radius": 10,
                                    "field_height": 48,
                                },
                            },
                            "properties": {
                                "show_close_button": True,
                                "click_outside_to_close": ["both"],
                                "record_utm_params_on_submit": True,
                                "accessible_name": FORM_NAME,
                            },
                            "steps": [
                                {
                                    "name": "Whānau whakaaro",
                                    "columns": [
                                        {
                                            "rows": [
                                                row(html_block(intro)),
                                                row(field_block("text", "Your name", "$first_name", required=True, placeholder="Your name")),
                                                row(field_block("email", "Email", "$email", required=True, placeholder="you@example.com")),
                                                row(field_block("text", "Your connection to Ō Wairoa Marae", "moemoea_connection", placeholder="Whānau, community, school, friend, or other connection")),
                                                row(field_block("text", "What do you remember or understand of the moemoeā Whaea Taini shared for Ō Wairoa Marae?", "moemoea_what_shared", required=True, placeholder="Share what Whaea Taini showed or spoke about")),
                                                row(field_block("text", "What parts feel most important for us to carry forward?", "moemoea_carry_forward", required=True, placeholder="What should remain at the heart of this kaupapa?")),
                                                row(field_block("text", "What could this moemoeā look like in practice?", "moemoea_in_practice", placeholder="Ideas, priorities, or practical next steps")),
                                                row(field_block("text", "How would you like to be involved?", "moemoea_involvement", placeholder="Ways you may be able to tautoko")),
                                                row(field_block("text", "May we share your comments in the wider whānau kōrero?", "moemoea_share_permission", required=True, placeholder="Yes / No / Please ask me first")),
                                                row(field_block("text", "Anything else you would like the whānau to hear?", "moemoea_other", placeholder="Any other whakaaro")),
                                                row(submit_button),
                                            ]
                                        }
                                    ],
                                },
                                {
                                    "name": "Thank you",
                                    "columns": [
                                        {
                                            "rows": [
                                                row(html_block("<h2>Ngā mihi nui</h2><p>Thank you for sharing your whakaaro. Your kōrero will be included in the whānau discussion about carrying Whaea Taini’s moemoeā forward.</p>")),
                                                row(close_button),
                                            ]
                                        }
                                    ],
                                },
                            ],
                        }
                    ]
                },
            },
        }
    }


def existing_form(api_key: str) -> dict[str, Any] | None:
    query = urllib.parse.urlencode(
        {
            "filter": f'equals(name,"{FORM_NAME}")',
            "fields[form]": "id,name,status,created_at,updated_at",
        }
    )
    status, parsed, body = api_request("GET", f"/api/forms?{query}", api_key)
    if status != 200:
        raise RuntimeError(f"Form lookup failed ({status}): {body[:1000]}")
    forms = (parsed or {}).get("data", [])
    return forms[0] if forms else None


def publish_form(form_id: str, api_key: str) -> None:
    payload = {
        "data": {
            "type": "form-publish-job",
            "relationships": {"form": {"data": {"type": "form", "id": form_id}}},
        }
    }
    status, parsed, body = api_request(
        "POST",
        "/api/form-publish-jobs",
        api_key,
        payload,
        revision=PUBLISH_REVISION,
    )
    if status != 202:
        detail = json.dumps(parsed, ensure_ascii=False) if parsed else body
        raise RuntimeError(f"Form publish failed ({status}): {detail[:2000]}")


def verify_form(form_id: str, api_key: str) -> dict[str, Any]:
    status, parsed, body = api_request("GET", f"/api/forms/{urllib.parse.quote(form_id)}", api_key)
    if status != 200 or not parsed:
        raise RuntimeError(f"Form verification failed ({status}): {body[:1000]}")
    return parsed["data"]


def write_outputs(summary: dict[str, Any]) -> None:
    output_path = os.environ.get("GITHUB_OUTPUT")
    if not output_path:
        return
    with Path(output_path).open("a", encoding="utf-8") as output:
        for key, value in summary.items():
            output.write(f"{key}={value or ''}\n")


def main() -> int:
    candidates = key_candidates()
    if not candidates:
        print("ERROR: KLAVIYO_API_CREATE_KEY/KLAVIYO_API_KEY is required", file=sys.stderr)
        return 2

    list_id = os.environ.get("KLAVIYO_FORM_LIST_ID", DEFAULT_LIST_ID).strip() or DEFAULT_LIST_ID
    failures: list[str] = []
    for key_name, api_key in candidates:
        try:
            existing = existing_form(api_key)
            if existing:
                form_id = existing["id"]
                print(f"Found existing Klaviyo form: {form_id}")
            else:
                status, parsed, body = api_request("POST", "/api/forms", api_key, build_payload(list_id))
                if status != 201 or not parsed:
                    raise RuntimeError(f"Form creation failed ({status}): {(json.dumps(parsed, ensure_ascii=False) if parsed else body)[:2000]}")
                form_id = parsed["data"]["id"]
                print(f"Created Klaviyo form: {form_id}")

            form = verify_form(form_id, api_key)
            if str((form.get("attributes") or {}).get("status", "")).lower() != "live":
                publish_form(form_id, api_key)
                form = verify_form(form_id, api_key)

            attrs = form.get("attributes") or {}
            if str(attrs.get("status", "")).lower() != "live":
                raise RuntimeError(f"Expected live form after publish, got: {attrs.get('status')}")

            summary = {
                "form_id": form_id,
                "form_name": attrs.get("name") or FORM_NAME,
                "status": attrs.get("status"),
                "api_key_used": key_name,
            }
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            write_outputs(summary)
            return 0
        except RuntimeError as exc:
            failures.append(f"{key_name}: {exc}")

    raise RuntimeError("Could not create and publish the Klaviyo form. " + " | ".join(failures))


if __name__ == "__main__":
    raise SystemExit(main())
