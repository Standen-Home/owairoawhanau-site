#!/usr/bin/env python3
"""Create and publish the Ō Wairoa website and pānui volunteer form."""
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
FORM_NAME = os.environ.get("KLAVIYO_FORM_NAME", "Ō Wairoa Website and Pānui Volunteer Interest")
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
        "User-Agent": "OwairoaWhanauSite/volunteer-form-creator",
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
    if kind == "phone_number":
        properties["property_name"] = "$phone_number"
        properties["sms_consent_type"] = ["phone_number_only"]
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
            "label": "I’d like to help",
            "additional_fields": [
                {"name": "Kaupapa", "value": FORM_NAME},
                {"name": "Website", "value": "https://owairoawhanau.co.nz/volunteer/"},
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
        "<h2>Help with our waiata website or pānui</h2>"
        "<p>We’re looking for a few volunteers who can help in small, flexible ways.</p>"
        "<p>You might help add or check waiata, kupu and supporting information on the website; "
        "or help gather, check, proofread and format our pānui newsletters.</p>"
        "<p>You do not need to be an expert or commit to a set schedule. Tell us what feels manageable for you.</p>"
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
                                    "name": "Volunteer interest",
                                    "columns": [
                                        {
                                            "rows": [
                                                row(html_block(intro)),
                                                row(field_block("text", "Your name", "$first_name", required=True, placeholder="Your name")),
                                                row(field_block("email", "Email", "$email", required=True, placeholder="you@example.com")),
                                                row(field_block("phone_number", "Phone (optional)", "$phone_number", placeholder="022 123 4567")),
                                                row(field_block("text", "What would you like to help with?", "volunteer_areas", required=True, placeholder="Waiata website, pānui newsletters, or both")),
                                                row(field_block("text", "What kinds of tasks would suit you?", "volunteer_tasks", placeholder="Checking kupu, adding information, proofreading, gathering events, formatting, or something else")),
                                                row(field_block("text", "Any relevant skills, knowledge or experience?", "volunteer_strengths", placeholder="Te reo Māori, waiata, research, writing, websites, Klaviyo, design — or simply a willingness to learn")),
                                                row(field_block("text", "What level of time or availability feels manageable?", "volunteer_availability", placeholder="Occasional checks, one small task a month, a short project, or another arrangement")),
                                                row(field_block("text", "Anything else you’d like us to know?", "volunteer_notes", placeholder="Questions, accessibility needs, or preferred way to be contacted")),
                                                row(html_block("<p><small>By submitting this form, you agree that Ō Wairoa Whānau may contact you about this volunteer kaupapa. This is an expression of interest, not a commitment.</small></p>")),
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
                                                row(html_block("<h2>Ngā mihi nui</h2><p>Thank you for offering to help. We’ll get in touch to kōrero about a small, manageable way you could tautoko.</p>")),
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


def form_is_live(form: dict[str, Any]) -> bool:
    attrs = form.get("attributes") or {}
    if str(attrs.get("status", "")).lower() == "live":
        return True
    versions = ((attrs.get("definition") or {}).get("versions") or [])
    return any(
        str(version.get("type", "")).lower() == "embed"
        and str(version.get("status", "")).lower() == "live"
        for version in versions
    )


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
                    detail = json.dumps(parsed, ensure_ascii=False) if parsed else body
                    raise RuntimeError(f"Form creation failed ({status}): {detail[:2000]}")
                form_id = parsed["data"]["id"]
                print(f"Created Klaviyo form: {form_id}")

            form = verify_form(form_id, api_key)
            if not form_is_live(form):
                publish_form(form_id, api_key)
                for _ in range(6):
                    time.sleep(2)
                    form = verify_form(form_id, api_key)
                    if form_is_live(form):
                        break

            if not form_is_live(form):
                attrs = form.get("attributes") or {}
                raise RuntimeError(f"Expected a live embed form after publish, got top-level status: {attrs.get('status')}")

            attrs = form.get("attributes") or {}
            summary = {
                "form_id": form_id,
                "form_name": attrs.get("name") or FORM_NAME,
                "status": attrs.get("status"),
                "live": "true",
                "api_key_used": key_name,
            }
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            write_outputs(summary)
            return 0
        except RuntimeError as exc:
            failures.append(f"{key_name}: {exc}")

    raise RuntimeError("Could not create and publish the Klaviyo volunteer form. " + " | ".join(failures))


if __name__ == "__main__":
    raise SystemExit(main())
