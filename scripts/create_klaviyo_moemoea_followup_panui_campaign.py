#!/usr/bin/env python3
"""Create an unscheduled Klaviyo pānui for the moemoeā kōrero and Christmas Party change."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]
FORM_URL = "https://owairoawhanau.co.nz/moemoea-korero/"
WHATSAPP_URL = "https://chat.whatsapp.com/GRCkEmBMagWH5h41NutNlb?s=cl&p=a&mlu=4&ilr=4"


def panui_text() -> str:
    return f"""Kia ora {{{{ person.first_name|default:'e hoa' }}}},

Moemoeā Whānau Discussion — tomorrow
Friday 4 December 2026 — 4.00pm
Ō Wairoa Marae
Please bring a plate to share.

Whānau are invited to wānanga about the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae — what is important to carry forward and what the next steps could be.

If you cannot attend, please share your whakaaro through the form so your voice can still be included:
{FORM_URL}

Christmas Party — date changed
Tuesday 8 December 2026 — 5.00pm
This replaces the previously advised date of Wednesday 9 December.

Bring a plate, a guitar if you have one, and your singing voices. There will be trees to decorate, crafts and aroha.

Please post in the WhatsApp chat what you will make and bring:
{WHATSAPP_URL}

We look forward to gathering with you.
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
<div style="display:none;max-height:0;overflow:hidden;">Tomorrow’s moemoeā whānau discussion, a whakaaro form, and the new Christmas Party date.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:32px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:9px 18px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:18px;font-size:16px;line-height:1.45;">Kia ora, {{{{ person.first_name|default:'e hoa' }}}}.</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h1 style="font-size:28px;margin:0 0 14px;">Moemoeā Whānau Discussion</h1>
<p style="font-size:20px;color:#85200E;"><strong>Tomorrow — Friday 4 December 2026<br>4.00pm | Ō Wairoa Marae</strong></p>
<p style="font-size:17px;"><strong>Please bring a plate to share.</strong></p>
<p style="font-size:16px;line-height:1.5;">Whānau are invited to wānanga about the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae — what is important to carry forward and what the next steps could be.</p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 12px;">Can’t attend tomorrow?</h2>
<p style="font-size:16px;line-height:1.5;">Please share your whakaaro through the form so your voice can still be included in the whānau kōrero.</p>
<p><a href="{FORM_URL}" style="display:inline-block;background:#85200E;color:#FFFFFF;text-decoration:none;font-weight:700;padding:14px 22px;border-radius:8px;">Share your whakaaro</a></p>
<p style="font-size:13px;"><a href="{FORM_URL}" style="color:#85200E;">{FORM_URL}</a></p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 12px;">Christmas Party — date changed</h2>
<p style="font-size:20px;"><strong>Tuesday 8 December 2026<br>5.00pm</strong></p>
<p style="font-size:16px;line-height:1.5;"><strong>This replaces the previously advised date of Wednesday 9 December.</strong></p>
<p style="font-size:16px;line-height:1.5;">Bring a plate, a guitar if you have one, and your singing voices.<br>Trees to decorate, crafts and aroha.</p>
<p><a href="{WHATSAPP_URL}" style="color:#85200E;font-weight:700;">Tell us in the WhatsApp chat what you will make and bring</a></p>
</td></tr>
<tr><td style="padding:18px;border-top:1px solid #CCCCCC;font-size:16px;line-height:1.45;text-align:center;">We look forward to gathering with you.<br><br>Kia pai te rā! ☀️</td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:12px;">Ō Wairoa Whānau</td></tr>
<tr><td style="background:#FBFAF7;text-align:center;padding:12px 18px;font-size:12px;">
No longer want to receive these emails? <a href="{{% unsubscribe %}}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{{% manage_preferences %}}" style="color:#85200E;">Manage preferences</a><br>
{{{{ organization.name }}}}<br>{{{{ organization.full_address }}}}
</td></tr>
</table></td></tr></table>
</body></html>"""


def panui_definition() -> dict:
    intro = "Kia ora, {{ person.first_name|default:'e hoa' }}."
    moemoea = """
<div style="text-align:center;"><strong style="font-size:28px;">Moemoeā Whānau Discussion</strong></div>
<p style="text-align:center;color:#85200E;font-size:20px;"><strong>Tomorrow — Friday 4 December 2026<br>4.00pm | Ō Wairoa Marae</strong></p>
<p style="text-align:center;font-size:17px;"><strong>Please bring a plate to share.</strong></p>
<p style="text-align:center;font-size:16px;">Whānau are invited to wānanga about the moemoeā Whaea Taini showed and shared for Ō Wairoa Marae — what is important to carry forward and what the next steps could be.</p>
""".strip()
    form = f"""
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Can’t attend tomorrow?</strong></div>
<p style="text-align:center;font-size:16px;">Please share your whakaaro through the form so your voice can still be included in the whānau kōrero.</p>
""".strip()
    christmas = f"""
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Christmas Party — date changed</strong></div>
<p style="text-align:center;font-size:20px;"><strong>Tuesday 8 December 2026<br>5.00pm</strong></p>
<p style="text-align:center;font-size:16px;"><strong>This replaces the previously advised date of Wednesday 9 December.</strong></p>
<p style="text-align:center;font-size:16px;">Bring a plate, a guitar if you have one, and your singing voices.<br>Trees to decorate, crafts and aroha.<br><br><a href="{WHATSAPP_URL}">Tell us in the WhatsApp chat what you will make and bring</a></p>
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
                base.dnd_section([base.dnd_text_block(moemoea, align="center", size=16)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(form, align="center", size=16), base.dnd_button_block("Share your whakaaro", FORM_URL)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(christmas, align="center", size=16)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block("We look forward to gathering with you.<br><br>Kia pai te rā! ☀️", align="center", color="#3E3D3D")]),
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
