#!/usr/bin/env python3
"""Create an unscheduled Klaviyo birthday pānui draft for Manaia Drummond."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]
IMAGE_URL = "https://owairoawhanau.co.nz/assets/images/panui/2026-12-10-manaia-drummond-birthday.png"
POST_URL = "https://owairoawhanau.co.nz/2026/12/10/ra-whanau-manaia-drummond/"


def birthday_text() -> str:
    return f"""Kia ora {{{{ person.first_name|default:'e hoa' }}}},

Rā whānau ki a koe, Manaia Drummond!

Ngā mihi mahana ki a koe i tō rā whānau. May your day be filled with aroha, laughter, and the warmth of whānau.

Upcoming pānui

Mahi Ngahere
Friday 11 December 2026 — 9.00am–10.00am

Waka Wānanga
Saturday 12 December 2026

Mahi Ngahere
Friday 18 December 2026 — 9.00am–10.00am

View the birthday pānui and full calendar:
{POST_URL}
https://owairoawhanau.co.nz/calendar/

Nā Ō Wairoa Whānau

No longer want to receive these emails? {{% unsubscribe %}}
Manage preferences: {{% manage_preferences %}}
{{{{ organization.name }}}}
{{{{ organization.full_address }}}}
""".strip()


def birthday_html() -> str:
    return f"""<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#FBFAF7;font-family:Arial,Helvetica,sans-serif;color:#090303;">
<div style="display:none;max-height:0;overflow:hidden;">Birthday wishes for Manaia Drummond from Ō Wairoa Whānau.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:32px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:9px 18px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:18px;font-size:16px;line-height:1.45;">Kia ora, {{{{ person.first_name|default:'e hoa' }}}}.</td></tr>
<tr><td style="padding:0;"><a href="{POST_URL}" target="_blank"><img src="{IMAGE_URL}" alt="Rā whānau ki a koe, Manaia Drummond" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></a></td></tr>
<tr><td style="padding:22px 18px;text-align:center;font-size:16px;line-height:1.5;">
<h1 style="font-size:28px;color:#85200E;margin:0 0 14px;">Rā whānau ki a koe, Manaia!</h1>
<p style="margin:0 0 14px;">Ngā mihi mahana ki a koe i tō rā whānau.</p>
<p style="margin:0;">May your day be filled with aroha, laughter, and the warmth of whānau.</p>
</td></tr>
<tr><td style="padding:8px 12px 22px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>
<td width="50%" valign="middle" style="height:210px;border:2px dashed #B09B80;background:#FBFAF7;text-align:center;color:#5B524B;font-size:15px;"><strong>Manaia photo 1</strong><br><span style="font-size:12px;">Add photo here</span></td>
<td width="50%" valign="middle" style="height:210px;border:2px dashed #B09B80;background:#FBFAF7;text-align:center;color:#5B524B;font-size:15px;"><strong>Manaia photo 2</strong><br><span style="font-size:12px;">Add photo here</span></td>
</tr></table>
</td></tr>
<tr><td style="padding:22px 18px;text-align:center;border-top:1px solid #CCCCCC;font-size:16px;line-height:1.5;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 18px;">Upcoming pānui</h2>
<p style="margin:0 0 18px;"><strong><u>Friday | 11 December 2026</u></strong><br><strong>Mahi Ngahere — 9.00am–10.00am</strong></p>
<p style="margin:0 0 18px;"><strong><u>Saturday | 12 December 2026</u></strong><br><strong>Waka Wānanga</strong></p>
<p style="margin:0 0 18px;"><strong><u>Friday | 18 December 2026</u></strong><br><strong>Mahi Ngahere — 9.00am–10.00am</strong></p>
<p style="margin:0;"><a href="https://owairoawhanau.co.nz/calendar/" style="color:#85200E;font-weight:700;">Open the full calendar</a></p>
</td></tr>
<tr><td style="padding:18px;border-top:1px solid #CCCCCC;font-size:16px;text-align:center;"><strong>Nā Ō Wairoa Whānau</strong></td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:12px;">Ō Wairoa Whānau</td></tr>
<tr><td style="background:#FBFAF7;text-align:center;padding:12px 18px;font-size:12px;">
No longer want to receive these emails? <a href="{{% unsubscribe %}}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{{% manage_preferences %}}" style="color:#85200E;">Manage preferences</a><br>
{{{{ organization.name }}}}<br>{{{{ organization.full_address }}}}
</td></tr>
</table></td></tr></table>
</body></html>"""


def photo_placeholder_block() -> dict:
    content = """
<table role="presentation" width="100%" cellpadding="0" cellspacing="6"><tr>
<td width="50%" valign="middle" style="height:210px;border:2px dashed #B09B80;background:#FBFAF7;text-align:center;color:#5B524B;font-family:Arial,Helvetica,sans-serif;font-size:15px;"><strong>Manaia photo 1</strong><br><span style="font-size:12px;">Add photo here</span></td>
<td width="50%" valign="middle" style="height:210px;border:2px dashed #B09B80;background:#FBFAF7;text-align:center;color:#5B524B;font-family:Arial,Helvetica,sans-serif;font-size:15px;"><strong>Manaia photo 2</strong><br><span style="font-size:12px;">Add photo here</span></td>
</tr></table>
""".strip()
    return {
        "content_type": "block",
        "type": "html",
        "data": {
            "content": content,
            "display_options": base.dnd_display(),
        },
    }


def birthday_definition() -> dict:
    greeting = "Kia ora, {{ person.first_name|default:'e hoa' }}."
    message = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:28px;">Rā whānau ki a koe, Manaia!</strong></div>
<p style="text-align:center;font-size:16px;">Ngā mihi mahana ki a koe i tō rā whānau.</p>
<p style="text-align:center;font-size:16px;">May your day be filled with aroha, laughter, and the warmth of whānau.</p>
""".strip()
    events = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Upcoming pānui</strong></div>
<p style="text-align:center;font-size:16px;"><br><strong><u>Friday | 11 December 2026</u></strong><br><strong>Mahi Ngahere — 9.00am–10.00am</strong></p>
<p style="text-align:center;font-size:16px;"><strong><u>Saturday | 12 December 2026</u></strong><br><strong>Waka Wānanga</strong></p>
<p style="text-align:center;font-size:16px;"><strong><u>Friday | 18 December 2026</u></strong><br><strong>Mahi Ngahere — 9.00am–10.00am</strong></p>
<p style="text-align:center;font-size:16px;"><a href="https://owairoawhanau.co.nz/calendar/">Open the full calendar</a></p>
""".strip()
    footer = """
<div style="text-align:center;font-size:12px;">No longer want to receive these emails? <a href="{% unsubscribe %}">Unsubscribe</a><br><a href="{% manage_preferences %}">Manage preferences</a><br>{{ organization.name }}<br>{{ organization.full_address }}</div>
""".strip()
    return {
        "body": {
            "properties": {},
            "styles": {"background_color": "#FBFAF7", "width": 600},
            "sections": [
                base.dnd_section([base.dnd_text_block("&nbsp;", align="center", color="#EFCE2B")], background="#EFCE2B"),
                base.dnd_section([base.dnd_text_block('<div style="text-align:right;"><span style="color:#85200E;"><strong>| Ō Wairoa Marae</strong></span> <strong>Whanau</strong></div>', align="right", size=24, weight="700")]),
                base.dnd_section([base.dnd_text_block(greeting, color="#403F3F")]),
                base.dnd_section([base.dnd_image_block(IMAGE_URL, "Rā whānau ki a koe, Manaia Drummond", POST_URL)]),
                base.dnd_section([base.dnd_text_block(message, align="center", size=16)]),
                base.dnd_section([photo_placeholder_block()]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(events, align="center", size=16)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block("<div style=\"text-align:center;\"><strong>Nā Ō Wairoa Whānau</strong></div>", align="center")]),
                base.dnd_section([base.dnd_text_block("Ō Wairoa Whānau", align="center", color="#FFFFFF")], background="#85200E"),
                base.dnd_section([base.dnd_text_block(footer, align="center", size=12, color="#3E3D3D")], background="#FBFAF7"),
            ],
        },
        "styles": ORIGINAL_STYLES,
    }


def main() -> int:
    base.text_content = birthday_text
    base.campaign_html = birthday_html
    base.campaign_definition = birthday_definition
    return base.main()


if __name__ == "__main__":
    raise SystemExit(main())
