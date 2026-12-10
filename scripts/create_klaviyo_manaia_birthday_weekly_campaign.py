#!/usr/bin/env python3
"""Create a new unscheduled Manaia birthday + weekly pānui Klaviyo draft."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]
SITE_URL = "https://owairoawhanau.co.nz"
IMAGE_URL = f"{SITE_URL}/assets/images/panui/2026-12-10-manaia-drummond-birthday.png"
POST_URL = f"{SITE_URL}/2026/12/10/ra-whanau-manaia-drummond/"
CALENDAR_URL = f"{SITE_URL}/calendar/"


def campaign_text() -> str:
    return f"""Kia ora {{{{ person.first_name|default:'e hoa' }}}},

Rā whānau ki a koe, Manaia Drummond!

Ngā mihi mahana ki a koe i tō rā whānau. May your day be filled with aroha, laughter, and the warmth of whānau.

[Two spaces are included in the email for photos of Manaia.]

Pānui o te wiki

Mahi Ngahere
Friday 11 December 2026 — 9.00am–10.00am

Waka Wānanga — Mātātoa
Saturday 12 December 2026
Ō Wairoa Marae, 37 Uxbridge Road

8.30am — Small whakatau and karakia
8.45am — Cuppa
9.00am — Kōrero: Mātāwaka
9.30am — Practise hoe drills
10.30am — Moana / waka
12.00pm — Return to the marae for kōrero and Waitangi planning
3.00pm — Karakia whakamutunga

Mahi Ngahere
Friday 18 December 2026 — 9.00am–10.00am

Full calendar: {CALENDAR_URL}
Birthday pānui: {POST_URL}

Nā Ō Wairoa Whānau

No longer want to receive these emails? {{% unsubscribe %}}
Manage preferences: {{% manage_preferences %}}
{{{{ organization.name }}}}
{{{{ organization.full_address }}}}
""".strip()


def photo_spaces_html() -> str:
    return """
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td width="50%" valign="top" style="padding:0 5px 0 0;">
  <div style="height:220px;border:2px dashed #B09B80;border-radius:12px;background:#FBFAF7;text-align:center;color:#5B524B;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.4;display:table;width:100%;">
    <div style="display:table-cell;vertical-align:middle;"><strong>Manaia photo 1</strong><br><span style="font-size:12px;">Replace this space with a photo</span></div>
  </div>
</td>
<td width="50%" valign="top" style="padding:0 0 0 5px;">
  <div style="height:220px;border:2px dashed #B09B80;border-radius:12px;background:#FBFAF7;text-align:center;color:#5B524B;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.4;display:table;width:100%;">
    <div style="display:table-cell;vertical-align:middle;"><strong>Manaia photo 2</strong><br><span style="font-size:12px;">Replace this space with a photo</span></div>
  </div>
</td>
</tr></table>
""".strip()


def wananga_html() -> str:
    return """
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid #EFCE2B;border-radius:14px;background:#FFFDF2;">
<tr><td style="background:#EFCE2B;padding:16px 18px;text-align:center;font-family:Arial,Helvetica,sans-serif;color:#090303;">
  <strong style="font-size:23px;">Waka Wānanga — Mātātoa</strong><br>
  <span style="font-size:16px;">Saturday 12 December 2026</span>
</td></tr>
<tr><td style="padding:18px;font-family:Arial,Helvetica,sans-serif;color:#090303;font-size:15px;line-height:1.55;">
  <p style="margin:0 0 14px;text-align:center;"><strong>Ō Wairoa Marae</strong><br>37 Uxbridge Road, Mellons Bay</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.5;">
    <tr><td width="78" valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">8.30am</td><td style="padding:4px 0;">Small whakatau and karakia</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">8.45am</td><td style="padding:4px 0;">Cuppa</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">9.00am</td><td style="padding:4px 0;">Kōrero — Mātāwaka</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">9.30am</td><td style="padding:4px 0;">Practise hoe drills</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">10.30am</td><td style="padding:4px 0;">Moana / waka</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">12.00pm</td><td style="padding:4px 0;">Return to the marae for kōrero and planning for Waitangi</td></tr>
    <tr><td valign="top" style="padding:4px 8px 4px 0;color:#85200E;font-weight:700;">3.00pm</td><td style="padding:4px 0;">Karakia whakamutunga</td></tr>
  </table>
</td></tr>
</table>
""".strip()


def campaign_html() -> str:
    return f"""<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#F4EFE6;font-family:Arial,Helvetica,sans-serif;color:#090303;">
<div style="display:none;max-height:0;overflow:hidden;">Celebrating Manaia, Waka Wānanga details, and this week's upcoming pānui.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4EFE6;"><tr><td align="center" style="padding:14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden;">
<tr><td style="background:#EFCE2B;padding:22px 24px 18px;text-align:right;font-size:22px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:20px 24px 14px;font-size:16px;line-height:1.45;color:#403F3F;">Kia ora, {{{{ person.first_name|default:'e hoa' }}}}.</td></tr>
<tr><td style="padding:0 18px;"><a href="{POST_URL}" target="_blank"><img src="{IMAGE_URL}" alt="Rā whānau ki a koe, Manaia Drummond" width="564" style="display:block;width:100%;max-width:564px;height:auto;border:0;border-radius:14px;"></a></td></tr>
<tr><td style="padding:22px 24px 14px;text-align:center;font-size:16px;line-height:1.55;">
<h1 style="font-family:Georgia,'Times New Roman',serif;font-size:31px;color:#85200E;margin:0 0 12px;">Rā whānau ki a koe, Manaia!</h1>
<p style="margin:0 0 8px;">Ngā mihi mahana ki a koe i tō rā whānau.</p>
<p style="margin:0;">May your day be filled with aroha, laughter, and the warmth of whānau.</p>
</td></tr>
<tr><td style="padding:8px 20px 26px;">{photo_spaces_html()}</td></tr>
<tr><td style="padding:24px;border-top:8px solid #EFCE2B;text-align:center;">
<h2 style="font-family:Georgia,'Times New Roman',serif;font-size:28px;color:#85200E;margin:0 0 8px;">Pānui o te wiki</h2>
<p style="margin:0;color:#5B524B;font-size:15px;">Upcoming whānau kaupapa</p>
</td></tr>
<tr><td style="padding:0 24px 18px;text-align:center;font-size:16px;line-height:1.5;">
<div style="background:#FBFAF7;border:1px solid #E7DFD2;border-radius:12px;padding:16px;"><strong style="font-size:18px;">Mahi Ngahere</strong><br><span style="color:#85200E;font-weight:700;">Friday 11 December · 9.00am–10.00am</span></div>
</td></tr>
<tr><td style="padding:0 24px 18px;">{wananga_html()}</td></tr>
<tr><td style="padding:0 24px 20px;text-align:center;font-size:16px;line-height:1.5;">
<div style="background:#FBFAF7;border:1px solid #E7DFD2;border-radius:12px;padding:16px;"><strong style="font-size:18px;">Mahi Ngahere</strong><br><span style="color:#85200E;font-weight:700;">Friday 18 December · 9.00am–10.00am</span></div>
</td></tr>
<tr><td style="padding:0 24px 26px;text-align:center;"><a href="{CALENDAR_URL}" style="display:inline-block;background:#85200E;color:#FFFFFF;text-decoration:none;font-weight:700;padding:13px 22px;border-radius:8px;">Open the full calendar</a></td></tr>
<tr><td style="padding:18px 24px;border-top:1px solid #E7DFD2;font-size:16px;text-align:center;"><strong>Nā Ō Wairoa Whānau</strong></td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:13px;">Ō Wairoa Whānau</td></tr>
<tr><td style="background:#FBFAF7;text-align:center;padding:14px 18px;font-size:12px;line-height:1.45;">
No longer want to receive these emails? <a href="{{% unsubscribe %}}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{{% manage_preferences %}}" style="color:#85200E;">Manage preferences</a><br>
{{{{ organization.name }}}}<br>{{{{ organization.full_address }}}}
</td></tr>
</table></td></tr></table>
</body></html>"""


def html_block(content: str) -> dict:
    return {
        "content_type": "block",
        "type": "html",
        "data": {"content": content, "display_options": base.dnd_display()},
    }


def campaign_definition() -> dict:
    greeting = "Kia ora, {{ person.first_name|default:'e hoa' }}."
    birthday_message = """
<div style="text-align:center;"><strong style="font-family:Georgia,'Times New Roman',serif;color:#85200E;font-size:31px;">Rā whānau ki a koe, Manaia!</strong></div>
<p style="text-align:center;font-size:16px;">Ngā mihi mahana ki a koe i tō rā whānau.</p>
<p style="text-align:center;font-size:16px;">May your day be filled with aroha, laughter, and the warmth of whānau.</p>
""".strip()
    weekly_heading = """
<div style="text-align:center;"><strong style="font-family:Georgia,'Times New Roman',serif;color:#85200E;font-size:28px;">Pānui o te wiki</strong></div>
<p style="text-align:center;color:#5B524B;font-size:15px;">Upcoming whānau kaupapa</p>
""".strip()
    mahi_11 = """
<div style="text-align:center;background:#FBFAF7;border:1px solid #E7DFD2;border-radius:12px;padding:16px;"><strong style="font-size:18px;">Mahi Ngahere</strong><br><span style="color:#85200E;font-weight:700;">Friday 11 December · 9.00am–10.00am</span></div>
""".strip()
    mahi_18 = """
<div style="text-align:center;background:#FBFAF7;border:1px solid #E7DFD2;border-radius:12px;padding:16px;"><strong style="font-size:18px;">Mahi Ngahere</strong><br><span style="color:#85200E;font-weight:700;">Friday 18 December · 9.00am–10.00am</span></div>
""".strip()
    footer = """
<div style="text-align:center;font-size:12px;">No longer want to receive these emails? <a href="{% unsubscribe %}">Unsubscribe</a><br><a href="{% manage_preferences %}">Manage preferences</a><br>{{ organization.name }}<br>{{ organization.full_address }}</div>
""".strip()
    return {
        "body": {
            "properties": {},
            "styles": {"background_color": "#F4EFE6", "width": 600},
            "sections": [
                base.dnd_section([base.dnd_text_block('<div style="text-align:right;"><span style="color:#85200E;"><strong>| Ō Wairoa Marae</strong></span> <strong>Whanau</strong></div>', align="right", size=22, weight="700")], background="#EFCE2B"),
                base.dnd_section([base.dnd_text_block(greeting, color="#403F3F")]),
                base.dnd_section([base.dnd_image_block(IMAGE_URL, "Rā whānau ki a koe, Manaia Drummond", POST_URL)]),
                base.dnd_section([base.dnd_text_block(birthday_message, align="center", size=16)]),
                base.dnd_section([html_block(photo_spaces_html())]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(weekly_heading, align="center", size=16)]),
                base.dnd_section([html_block(mahi_11)]),
                base.dnd_section([html_block(wananga_html())]),
                base.dnd_section([html_block(mahi_18)]),
                base.dnd_section([base.dnd_button_block("Open the full calendar", CALENDAR_URL)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block('<div style="text-align:center;"><strong>Nā Ō Wairoa Whānau</strong></div>', align="center")]),
                base.dnd_section([base.dnd_text_block("Ō Wairoa Whānau", align="center", color="#FFFFFF")], background="#85200E"),
                base.dnd_section([base.dnd_text_block(footer, align="center", size=12, color="#3E3D3D")], background="#FBFAF7"),
            ],
        },
        "styles": ORIGINAL_STYLES,
    }


def main() -> int:
    base.text_content = campaign_text
    base.campaign_html = campaign_html
    base.campaign_definition = campaign_definition
    return base.main()


if __name__ == "__main__":
    raise SystemExit(main())
