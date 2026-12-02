#!/usr/bin/env python3
"""Create a draft Klaviyo flow that emails moemoeā answers to the submitter and BCCs the marae inbox."""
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
REVISION = os.environ.get("KLAVIYO_REVISION", "2026-10-15")
FLOW_NAME = os.environ.get("KLAVIYO_FLOW_NAME", "DRAFT - Moemoeā form response confirmation")
LIST_ID = os.environ.get("KLAVIYO_FORM_LIST_ID", "RPbsS6")
FROM_EMAIL = os.environ.get("KLAVIYO_FLOW_FROM_EMAIL", "info@owairoawhanau.co.nz")
FROM_LABEL = os.environ.get("KLAVIYO_FLOW_FROM_LABEL", "Ō Wairoa Whanau")
BCC_EMAIL = os.environ.get("KLAVIYO_FLOW_BCC_EMAIL", FROM_EMAIL)


def api_request(
    method: str,
    path: str,
    api_key: str,
    payload: dict[str, Any] | None = None,
    query: dict[str, str] | None = None,
) -> dict[str, Any]:
    url = API_BASE + path
    if query:
        url += "?" + urllib.parse.urlencode(query, doseq=True)
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Authorization": f"Klaviyo-API-Key {api_key}",
        "Accept": "application/vnd.api+json",
        "Revision": REVISION,
        "User-Agent": "OwairoaWhanauSite/moemoea-response-flow",
    }
    if data is not None:
        headers["Content-Type"] = "application/vnd.api+json"
    request = urllib.request.Request(url, data=data, method=method, headers=headers)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                body = response.read().decode("utf-8", "replace")
                return json.loads(body) if body.strip() else {}
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            if exc.code in {429, 500, 502, 503, 504} and attempt < 3:
                time.sleep(2**attempt)
                continue
            raise RuntimeError(f"Klaviyo {method} {url} failed {exc.code}: {body[:3000]}") from exc
    raise RuntimeError(f"Klaviyo {method} {url} failed after retries")


def key_candidates() -> list[tuple[str, str]]:
    return [
        (name, value)
        for name, value in [
            ("KLAVIYO_API_CREATE_KEY", os.environ.get("KLAVIYO_API_CREATE_KEY", "").strip()),
            ("KLAVIYO_API_KEY", os.environ.get("KLAVIYO_API_KEY", "").strip()),
        ]
        if value
    ]


def answer_row(label: str, property_name: str) -> str:
    return f"""
<tr><td style="padding:14px 0;border-top:1px solid #E7DFD2;">
<div style="font-size:14px;color:#85200E;font-weight:700;margin-bottom:5px;">{label}</div>
<div style="font-size:16px;line-height:1.5;white-space:pre-wrap;">{{{{ person.{property_name}|default:'Not provided' }}}}</div>
</td></tr>
""".strip()


def template_html() -> str:
    answers = "\n".join(
        [
            answer_row("Your connection to Ō Wairoa Marae", "moemoea_connection"),
            answer_row("What you remember or understand of Whaea Taini’s moemoeā", "moemoea_what_shared"),
            answer_row("What feels most important to carry forward", "moemoea_carry_forward"),
            answer_row("What the moemoeā could look like in practice", "moemoea_in_practice"),
            answer_row("How you would like to be involved", "moemoea_involvement"),
            answer_row("Permission to share in the wider whānau kōrero", "moemoea_share_permission"),
            answer_row("Anything else for the whānau", "moemoea_other"),
        ]
    )
    return f"""<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#FBFAF7;font-family:Arial,Helvetica,sans-serif;color:#090303;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:28px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:12px 20px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:24px 22px;font-size:16px;line-height:1.5;">
<h1 style="font-size:26px;margin:0 0 16px;text-align:center;">Ngā mihi for sharing your whakaaro</h1>
<p>Kia ora {{{{ person.first_name|default:'e hoa' }}}},</p>
<p>Thank you for sharing your whakaaro about the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae.</p>
<p>Below is a copy of the answers you included. A copy has also been sent to the Ō Wairoa Whānau inbox so it can be included in the whānau kōrero.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{answers}</table>
<p style="margin-top:24px;">If you need to add or correct anything, reply to this email.</p>
<p>Ngā mihi nui,<br>Ō Wairoa Whānau</p>
</td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:12px;">Ō Wairoa Whānau</td></tr>
<tr><td style="padding:12px 18px;text-align:center;font-size:12px;background:#FBFAF7;">
No longer want to receive these emails? <a href="{{% unsubscribe %}}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{{% manage_preferences %}}" style="color:#85200E;">Manage preferences</a><br>
{{{{ organization.name }}}}<br>{{{{ organization.full_address }}}}
</td></tr>
</table></td></tr></table>
</body></html>"""


def template_text() -> str:
    return """Kia ora {{ person.first_name|default:'e hoa' }},

Thank you for sharing your whakaaro about the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae.

Here is a copy of your answers:

Your connection to Ō Wairoa Marae:
{{ person.moemoea_connection|default:'Not provided' }}

What you remember or understand of Whaea Taini’s moemoeā:
{{ person.moemoea_what_shared|default:'Not provided' }}

What feels most important to carry forward:
{{ person.moemoea_carry_forward|default:'Not provided' }}

What the moemoeā could look like in practice:
{{ person.moemoea_in_practice|default:'Not provided' }}

How you would like to be involved:
{{ person.moemoea_involvement|default:'Not provided' }}

Permission to share in the wider whānau kōrero:
{{ person.moemoea_share_permission|default:'Not provided' }}

Anything else for the whānau:
{{ person.moemoea_other|default:'Not provided' }}

A copy has also been sent to the Ō Wairoa Whānau inbox. If you need to add or correct anything, reply to this email.

Ngā mihi nui,
Ō Wairoa Whānau

No longer want to receive these emails? {% unsubscribe %}
Manage preferences: {% manage_preferences %}
{{ organization.name }}
{{ organization.full_address }}
""".strip()


def existing_flow(api_key: str) -> dict[str, Any] | None:
    payload = api_request(
        "GET",
        "/api/flows",
        api_key,
        query={"filter": f'equals(name,"{FLOW_NAME}")', "fields[flow]": "name,status,trigger_type,updated"},
    )
    flows = payload.get("data", [])
    return flows[0] if flows else None


def create_template(api_key: str) -> str:
    payload = {
        "data": {
            "type": "template",
            "attributes": {
                "name": f"{FLOW_NAME} email",
                "editor_type": "CODE",
                "html": template_html(),
                "text": template_text(),
            },
        }
    }
    result = api_request("POST", "/api/templates", api_key, payload)
    template_id = (result.get("data") or {}).get("id")
    if not template_id:
        raise RuntimeError(f"Template creation returned no id: {result}")
    return template_id


def find_flow_templates(api_key: str) -> list[str]:
    payload = api_request(
        "GET",
        "/api/templates",
        api_key,
        query={"filter": f'equals(name,"{FLOW_NAME} email")', "fields[template]": "name,editor_type"},
    )
    return [item.get("id") for item in payload.get("data", []) if item.get("id")]


def delete_template(api_key: str, template_id: str) -> None:
    api_request("DELETE", f"/api/templates/{urllib.parse.quote(template_id)}", api_key)


def create_flow(api_key: str, template_id: str) -> dict[str, Any]:
    action_id = "moemoea_response_email"
    payload = {
        "data": {
            "type": "flow",
            "attributes": {
                "name": FLOW_NAME,
                "definition": {
                    "triggers": [{"type": "list", "id": LIST_ID}],
                    "profile_filter": None,
                    "actions": [
                        {
                            "id": action_id,
                            "type": "send-email",
                            "data": {
                                "message": {
                                    "from_email": FROM_EMAIL,
                                    "from_label": FROM_LABEL,
                                    "reply_to_email": FROM_EMAIL,
                                    "cc_email": None,
                                    "bcc_email": BCC_EMAIL,
                                    "subject_line": "A copy of your moemoeā whakaaro",
                                    "preview_text": "Ngā mihi — here is a copy of what you shared with Ō Wairoa Whānau.",
                                    "template_id": template_id,
                                    "smart_sending_enabled": False,
                                    "transactional": False,
                                    "add_tracking_params": False,
                                    "custom_tracking_params": None,
                                    "additional_filters": None,
                                    "name": "Moemoeā response copy",
                                },
                                "status": "draft",
                            },
                            "links": {"next": None},
                        }
                    ],
                    "entry_action_id": action_id,
                    "reentry_criteria": {"duration": 0, "unit": "alltime"},
                },
            },
        }
    }
    return api_request("POST", "/api/flows", api_key, payload)


def write_outputs(summary: dict[str, Any]) -> None:
    if output_path := os.environ.get("GITHUB_OUTPUT"):
        with Path(output_path).open("a", encoding="utf-8") as output:
            for key, value in summary.items():
                output.write(f"{key}={value or ''}\n")


def main() -> int:
    candidates = key_candidates()
    if not candidates:
        print("ERROR: KLAVIYO_API_CREATE_KEY/KLAVIYO_API_KEY is required", file=sys.stderr)
        return 2

    read_key = os.environ.get("KLAVIYO_API_KEY", "").strip()
    if read_key:
        try:
            existing = existing_flow(read_key)
        except RuntimeError:
            existing = None
        if existing:
            flow_id = existing.get("id")
            attrs = existing.get("attributes") or {}
            summary = {
                "flow_id": flow_id,
                "flow_name": attrs.get("name"),
                "status": attrs.get("status"),
                "template_id": "existing",
                "bcc_email": BCC_EMAIL,
                "api_key_used": "KLAVIYO_API_KEY",
            }
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            write_outputs(summary)
            return 0

    create_key = os.environ.get("KLAVIYO_API_CREATE_KEY", "").strip()
    if read_key and create_key:
        for orphan_template_id in find_flow_templates(read_key):
            delete_template(create_key, orphan_template_id)
            print(f"Removed unused draft template: {orphan_template_id}")

    failures: list[str] = []
    for key_name, api_key in candidates:
        template_id = ""
        try:
            template_id = create_template(api_key)
            flow = create_flow(api_key, template_id).get("data", {})
            flow_id = flow.get("id")
            if not flow_id:
                raise RuntimeError(f"Flow creation returned no id: {flow}")

            verification_key = read_key or api_key
            verified = api_request(
                "GET",
                f"/api/flows/{urllib.parse.quote(flow_id)}",
                verification_key,
                query={"additional-fields[flow]": "definition"},
            ).get("data", {})
            attrs = verified.get("attributes") or {}
            definition = attrs.get("definition") or {}
            actions = definition.get("actions") or []
            if str(attrs.get("status", "")).lower() != "draft":
                raise RuntimeError(f"Expected draft flow status, got {attrs.get('status')}")
            if not actions or (((actions[0].get("data") or {}).get("message") or {}).get("bcc_email") != BCC_EMAIL):
                raise RuntimeError("Flow verification did not find the expected BCC email action")

            summary = {
                "flow_id": flow_id,
                "flow_name": attrs.get("name") or FLOW_NAME,
                "status": attrs.get("status"),
                "template_id": template_id,
                "bcc_email": BCC_EMAIL,
                "api_key_used": key_name,
            }
            print(json.dumps(summary, ensure_ascii=False, indent=2))
            write_outputs(summary)
            return 0
        except RuntimeError as exc:
            if template_id:
                try:
                    delete_template(api_key, template_id)
                    print(f"Removed unused draft template after flow creation failed: {template_id}")
                except RuntimeError as cleanup_exc:
                    failures.append(f"{key_name} cleanup: {cleanup_exc}")
            failures.append(f"{key_name}: {exc}")

    raise RuntimeError("Could not create the Klaviyo flow. " + " | ".join(failures))


if __name__ == "__main__":
    raise SystemExit(main())
