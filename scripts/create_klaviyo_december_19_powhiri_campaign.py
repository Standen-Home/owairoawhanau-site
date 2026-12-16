#!/usr/bin/env python3
"""Create an unscheduled Klaviyo pānui for the 19 December pōwhiri."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]
VOLUNTEER_URL = f"{base.SITE_URL}/volunteer/"
CALENDAR_URL = f"{base.SITE_URL}/calendar/"


def panui_text() -> str:
    return f"""Kia ora {{{{ person.first_name|default:'e hoa' }}}},

We have two pōwhiri at Ō Wairoa Marae on Saturday 19 December 2026.

10.30am — Centre of Conscious Awareness
Pōwhiri for leader Srinivas Arka and his rōpū. They will then wānanga in Te Whare Ora for the day.

11.30am — Pasifika Eastern Association
Pōwhiri for the Pasifika Eastern Association. They will then have their Christmas break-up in the tari below the whare.

Volunteer with the waiata website or pānui
We’re looking for volunteers to help add or check waiata and supporting information on the website, or to help gather, check, proofread and format our pānui newsletters.

You do not need to be an expert or commit to a set schedule. One small task, an occasional check or a short project can all be useful.

Tell us how you might like to help:
{VOLUNTEER_URL}

View the website calendar:
{CALENDAR_URL}

As always — we look forward to seeing you soon.
Kia pai te rā! ☀️

No longer want to receive these emails? {{% unsubscribe %}}
Manage preferences: {{% manage_preferences %}}
{{{{ organization.name }}}}
{{{{ organization.full_address }}}}
""".strip()


def panui_html() -> str:
    return f"""<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#FBFAF7;font-family:Arial,Helvetica,sans-serif;color:#090303;">
<div style="display:none;max-height:0;overflow:hidden;">Two pōwhiri this Saturday, followed by wānanga and a Christmas break-up, plus a call for volunteers.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:32px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:9px 18px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:18px;font-size:16px;line-height:1.4;">Kia ora, {{{{ person.first_name|default:'e hoa' }}}}.<br><br>We have two pōwhiri at Ō Wairoa Marae this Saturday.</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h1 style="font-size:28px;margin:0 0 18px;">Panui o te wiki!</h1>
<h2 style="font-size:24px;color:#85200E;margin:0 0 12px;">Two pōwhiri this Saturday</h2>
<p style="font-size:18px;"><strong><u>Saturday | 19 December 2026</u></strong></p>
<p style="font-size:18px;line-height:1.45;"><strong>10.30am — Centre of Conscious Awareness</strong><br><span style="font-size:16px;">Pōwhiri for leader Srinivas Arka and his rōpū. They will then wānanga in Te Whare Ora for the day.</span></p>
<p style="font-size:18px;line-height:1.45;margin-top:24px;"><strong>11.30am — Pasifika Eastern Association</strong><br><span style="font-size:16px;">Pōwhiri for the Pasifika Eastern Association. They will then have their Christmas break-up in the tari below the whare.</span></p>
<p><a href="{CALENDAR_URL}" style="color:#85200E;font-weight:700;">Open the website calendar</a></p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 16px;">Could you help with our website or pānui?</h2>
<p style="font-size:16px;line-height:1.5;">We’re looking for volunteers to help add or check waiata and supporting information on the website, or to help gather, check, proofread and format our pānui newsletters.</p>
<p style="font-size:16px;line-height:1.5;">You do not need to be an expert or commit to a set schedule. One small task, an occasional check or a short project can all be useful.</p>
<p><a href="{VOLUNTEER_URL}" style="display:inline-block;background:#85200E;color:#FFFFFF;text-decoration:none;padding:12px 18px;border-radius:4px;font-weight:700;">Tell us how you’d like to help</a></p>
</td></tr>
<tr><td style="padding:18px;border-top:1px solid #CCCCCC;font-size:16px;line-height:1.4;text-align:center;">As always — we look forward to seeing you soon.<br><br>Kia pai te rā! ☀️</td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:12px;">Ō Wairoa Whānau</td></tr>
<tr><td style="background:#FBFAF7;text-align:center;padding:12px 18px;font-size:12px;">
No longer want to receive these emails? <a href="{{% unsubscribe %}}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{{% manage_preferences %}}" style="color:#85200E;">Manage preferences</a><br>
{{{{ organization.name }}}}<br>{{{{ organization.full_address }}}}
</td></tr>
</table></td></tr></table>
</body></html>"""


def panui_definition() -> dict:
    intro = "Kia ora, {{ person.first_name|default:'e hoa' }}.<br><br>We have two pōwhiri at Ō Wairoa Marae this Saturday."
    powhiri = f"""
<div style="text-align:center;"><strong style="font-size:28px;">Panui o te wiki!</strong></div>
<div style="text-align:center;"><br><strong style="color:#85200E;font-size:24px;">Two pōwhiri this Saturday</strong></div>
<p style="text-align:center;font-size:18px;"><strong><u>Saturday | 19 December 2026</u></strong></p>
<p style="text-align:center;font-size:18px;"><strong>10.30am — Centre of Conscious Awareness</strong><br><span style="font-size:16px;">Pōwhiri for leader Srinivas Arka and his rōpū. They will then wānanga in Te Whare Ora for the day.</span></p>
<p style="text-align:center;font-size:18px;"><br><strong>11.30am — Pasifika Eastern Association</strong><br><span style="font-size:16px;">Pōwhiri for the Pasifika Eastern Association. They will then have their Christmas break-up in the tari below the whare.</span></p>
""".strip()
    volunteer = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Could you help with our website or pānui?</strong></div>
<p style="text-align:center;font-size:16px;">We’re looking for volunteers to help add or check waiata and supporting information on the website, or to help gather, check, proofread and format our pānui newsletters.</p>
<p style="text-align:center;font-size:16px;">You do not need to be an expert or commit to a set schedule. One small task, an occasional check or a short project can all be useful.</p>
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
                base.dnd_section([base.dnd_text_block(intro, color="#403F3F")]),
                base.dnd_section([base.dnd_rule_block()]),
                base.dnd_section([base.dnd_text_block(powhiri, align="center", size=18), base.dnd_button_block("Open the website calendar", CALENDAR_URL)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(volunteer, align="center", size=16), base.dnd_button_block("Tell us how you’d like to help", VOLUNTEER_URL)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block("As always — we look forward to seeing you soon.<br><br>Kia pai te rā! ☀️", align="center", color="#3E3D3D")]),
                base.dnd_section([base.dnd_text_block("Ō Wairoa Whānau", align="center", color="#FFFFFF")], background="#85200E"),
                base.dnd_section([base.dnd_text_block(footer, align="center", size=12, color="#3E3D3D")], background="#FBFAF7"),
            ],
        },
        "styles": ORIGINAL_STYLES,
    }


def main() -> int:
    base.text_content = panui_text
    base.campaign_html = panui_html
    base.campaign_definition = panui_definition
    return base.main()


if __name__ == "__main__":
    raise SystemExit(main())
