#!/usr/bin/env python3
"""Create an unscheduled Klaviyo pānui for early December 2026 events."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]
WHATSAPP_URL = "https://chat.whatsapp.com/GRCkEmBMagWH5h41NutNlb?s=cl&p=a&mlu=4&ilr=4"


def panui_text() -> str:
    return f"""Kia ora {{{{ person.first_name|default:'e hoa' }}}},

Here is the pānui o te wiki with upcoming whānau events and wānanga.

Moemoeā Wānanga
Friday 4 December 2026 — 4.00pm
Bring a plate.
A time for the whānau of the marae to wānanga regarding the kaupapa of Whaea Taini and how her legacy will be carried forward.

Upcoming events

Ō Wairoa Marae Karakia
Tuesday 1 December 2026 — 4.00pm
To be confirmed after midday.

Alan MacIntyre Retirement — waiata preparation
Tuesday 1 December 2026 — 6.00pm
Ō Wairoa Marae
Waiata Group to meet to confirm the waiata tautoko and have a half-hour practice.

Alan MacIntyre Retirement
Wednesday 2 December 2026 — 4.00pm
The Howick Club
Meet at 3.45pm at The Howick Club.
Karanga for the koha (blanket gift).
Waiata to be confirmed on Tuesday.

Ō Wairoa Primary School
Wednesday 9 December 2026 — 6.30am–7.45am
Arrival details shared: be at the school gate at 6.00am; meet at 6.15am.
Karanga in reply and karanga for the koha.
John to mihi.
Waiata: Mā Wai Rā / Te Tuhi.

Christmas Party
Wednesday 9 December 2026 — 5.30pm
Bring a plate, a guitar if you have one, and your singing voices!
Trees to decorate, crafts and aroha.
Post in the WhatsApp chat what you will make and bring:
{WHATSAPP_URL}

Waka Wānanga
Saturday 12 December 2026

Dates to be confirmed for 2026
Council administration visits to the marae.
Kaikaranga needed.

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
<div style="display:none;max-height:0;overflow:hidden;">Moemoeā Wānanga, upcoming whānau events, waiata support and the Christmas Party.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:32px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:9px 18px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:18px;font-size:16px;line-height:1.4;">Kia ora, {{{{ person.first_name|default:'e hoa' }}}}.<br><br>Here is the pānui o te wiki with upcoming whānau events and wānanga.</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h1 style="font-size:28px;margin:0 0 18px;">Panui o te wiki!</h1>
<h2 style="font-size:24px;color:#85200E;margin:0 0 12px;">Moemoeā Wānanga</h2>
<p style="font-size:18px;"><strong><u>Friday | 4 December 2026</u></strong><br><strong>4.00pm</strong></p>
<p style="font-size:16px;line-height:1.45;"><strong>Bring a plate.</strong><br>A time for the whānau of the marae to wānanga regarding the kaupapa of Whaea Taini and how her legacy will be carried forward.</p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 20px;">Upcoming events</h2>
<p style="font-size:18px;"><strong><u>Tuesday | 1 December 2026</u></strong><br><strong>Ō Wairoa Marae Karakia — 4.00pm</strong><br><span style="font-size:16px;">To be confirmed after midday.</span></p>
<p style="font-size:18px;margin-top:24px;"><strong>Alan MacIntyre Retirement — waiata preparation</strong><br><strong>6.00pm | Ō Wairoa Marae</strong><br><span style="font-size:16px;">Waiata Group to meet to confirm the waiata tautoko and have a half-hour practice.</span></p>
<p style="font-size:18px;margin-top:28px;"><strong><u>Wednesday | 2 December 2026</u></strong><br><strong>Alan MacIntyre Retirement — 4.00pm</strong><br>The Howick Club</p>
<p style="font-size:16px;line-height:1.45;">Meet at 3.45pm at The Howick Club.<br>Karanga for the koha (blanket gift).<br>Waiata to be confirmed on Tuesday.</p>
<p style="font-size:18px;margin-top:28px;"><strong><u>Wednesday | 9 December 2026</u></strong><br><strong>Ō Wairoa Primary School — 6.30am–7.45am</strong></p>
<p style="font-size:16px;line-height:1.45;">Arrival details shared: be at the school gate at 6.00am; meet at 6.15am.<br>Karanga in reply and karanga for the koha.<br>John to mihi.<br>Waiata: Mā Wai Rā / Te Tuhi.</p>
<p style="font-size:18px;margin-top:28px;"><strong>Christmas Party — 5.30pm</strong></p>
<p style="font-size:16px;line-height:1.45;">Bring a plate, a guitar if you have one, and your singing voices!<br>Trees to decorate, crafts and aroha.<br>Post in the WhatsApp chat what you will make and bring.</p>
<p><a href="{WHATSAPP_URL}" style="color:#85200E;font-weight:700;">Open the Christmas Party WhatsApp chat</a></p>
<p style="font-size:18px;margin-top:28px;"><strong><u>Saturday | 12 December 2026</u></strong><br><strong>Waka Wānanga</strong></p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 16px;">Dates to be confirmed for 2026</h2>
<p style="font-size:16px;line-height:1.45;">Council administration visits to the marae.<br><strong>Kaikaranga needed.</strong></p>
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
    intro = "Kia ora, {{ person.first_name|default:'e hoa' }}.<br><br>Here is the pānui o te wiki with upcoming whānau events and wānanga."
    moemoea = """
<div style="text-align:center;"><strong style="font-size:28px;">Panui o te wiki!</strong></div>
<div style="text-align:center;"><br><strong style="color:#85200E;font-size:24px;">Moemoeā Wānanga</strong></div>
<p style="text-align:center;font-size:18px;"><strong><u>Friday | 4 December 2026</u></strong><br><strong>4.00pm</strong></p>
<p style="text-align:center;font-size:16px;"><strong>Bring a plate.</strong><br>A time for the whānau of the marae to wānanga regarding the kaupapa of Whaea Taini and how her legacy will be carried forward.</p>
""".strip()
    upcoming = f"""
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Upcoming events</strong></div>
<p style="text-align:center;font-size:18px;"><br><strong><u>Tuesday | 1 December 2026</u></strong><br><strong>Ō Wairoa Marae Karakia — 4.00pm</strong><br><span style="font-size:16px;">To be confirmed after midday.</span></p>
<p style="text-align:center;font-size:18px;"><strong>Alan MacIntyre Retirement — waiata preparation</strong><br><strong>6.00pm | Ō Wairoa Marae</strong><br><span style="font-size:16px;">Waiata Group to meet to confirm the waiata tautoko and have a half-hour practice.</span></p>
<p style="text-align:center;font-size:18px;"><br><strong><u>Wednesday | 2 December 2026</u></strong><br><strong>Alan MacIntyre Retirement — 4.00pm</strong><br>The Howick Club</p>
<p style="text-align:center;font-size:16px;">Meet at 3.45pm at The Howick Club.<br>Karanga for the koha (blanket gift).<br>Waiata to be confirmed on Tuesday.</p>
<p style="text-align:center;font-size:18px;"><br><strong><u>Wednesday | 9 December 2026</u></strong><br><strong>Ō Wairoa Primary School — 6.30am–7.45am</strong></p>
<p style="text-align:center;font-size:16px;">Arrival details shared: be at the school gate at 6.00am; meet at 6.15am.<br>Karanga in reply and karanga for the koha.<br>John to mihi.<br>Waiata: Mā Wai Rā / Te Tuhi.</p>
<p style="text-align:center;font-size:18px;"><strong>Christmas Party — 5.30pm</strong></p>
<p style="text-align:center;font-size:16px;">Bring a plate, a guitar if you have one, and your singing voices!<br>Trees to decorate, crafts and aroha.<br>Post in the WhatsApp chat what you will make and bring.<br><br><a href="{WHATSAPP_URL}">Open the Christmas Party WhatsApp chat</a></p>
<p style="text-align:center;font-size:18px;"><br><strong><u>Saturday | 12 December 2026</u></strong><br><strong>Waka Wānanga</strong></p>
""".strip()
    tbc = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Dates to be confirmed for 2026</strong></div>
<p style="text-align:center;font-size:16px;">Council administration visits to the marae.<br><strong>Kaikaranga needed.</strong></p>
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
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(upcoming, align="center", size=18)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(tbc, align="center", size=16)]),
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
