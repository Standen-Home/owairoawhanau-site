#!/usr/bin/env python3
"""Create an unscheduled Klaviyo pānui about Whaea Taini and upcoming dates."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import create_klaviyo_draft_panui_campaign as base

ORIGINAL_STYLES = base.campaign_definition()["styles"]


def panui_text() -> str:
    return """Kia ora {{ person.first_name|default:'e hoa' }},

He maimai aroha mō Whaea Taini Drummond

It is with great sadness that we acknowledge the sudden passing of our beloved Whaea Taini Drummond (née Tuaupiki) on Tuesday 24 November 2026.

Whaea Taini was a much-loved mother, nana, whaea, mentor, kaiako and friend, and a pillar of the Howick community. Her passing leaves an immense hole in the hearts of her whānau and all those whose lives she touched.

Whānau of the marae gathered at Ō Wairoa Marae on Thursday to help farewell Whaea Taini and support the Drummond whānau before she travelled home to Kahotea Marae. We sincerely apologise that a pānui was not sent from here ahead of Thursday's farewell. We hope that everyone who wished to attend had seen or received the details through whānau and community channels.

Rā nehu — Saturday 28 November
Kahotea Marae, 50 Kahotea Road, Ōtorohanga
10.00am — Pōwhiri
11.00am — Service

All are welcome to farewell Whaea Taini. We send our deepest aroha to her children, mokopuna, wider whānau and community.

Upcoming whānau dates

Monday 30 November
The Cockle Bay School Whānau Hui has unfortunately been cancelled following multiple bereavements within the school community this week. Our aroha is with the school and all affected whānau.

Instead, we would like to see whether whānau are interested in gathering for waiata that evening, and to kōrero about Alan's retirement event on Wednesday. More details will follow once interest is confirmed.

Wednesday 9 December
Whānau of the Marae and Waiata Wednesday Christmas Party. Please save the date; further details will follow.

Kia tau te rangimārie ki runga i te whānau pani.

No longer want to receive these emails? {% unsubscribe %}
Manage preferences: {% manage_preferences %}
{{ organization.name }}
{{ organization.full_address }}
""".strip()


def panui_html() -> str:
    return """<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#FBFAF7;font-family:Arial,Helvetica,sans-serif;color:#090303;">
<div style="display:none;max-height:0;overflow:hidden;">He maimai aroha mō Whaea Taini, rā nehu details, and upcoming whānau dates.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBFAF7;"><tr><td align="center" style="padding:10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;">
<tr><td style="background:#EFCE2B;padding:32px 20px 8px;">&nbsp;</td></tr>
<tr><td style="text-align:right;font-size:24px;padding:9px 18px;"><strong style="color:#85200E;">| Ō Wairoa Marae</strong> <strong>Whanau</strong></td></tr>
<tr><td style="padding:18px;font-size:16px;line-height:1.4;">Kia ora, {{ person.first_name|default:'e hoa' }}.</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h1 style="font-size:28px;margin:0 0 12px;">He maimai aroha mō Whaea Taini</h1>
<p style="font-size:18px;color:#85200E;"><strong>Whaea Taini Drummond (née Tuaupiki)</strong><br>24 November 2026</p>
<p style="font-size:16px;line-height:1.45;">It is with great sadness that we acknowledge the sudden passing of our beloved Whaea Taini.</p>
<p style="font-size:16px;line-height:1.45;">Whaea Taini was a much-loved mother, nana, whaea, mentor, kaiako and friend, and a pillar of the Howick community. Her passing leaves an immense hole in the hearts of her whānau and all those whose lives she touched.</p>
<p style="font-size:16px;line-height:1.45;">Whānau of the marae gathered at Ō Wairoa Marae on Thursday to help farewell Whaea Taini and support the Drummond whānau before she travelled home to Kahotea Marae.</p>
<p style="font-size:16px;line-height:1.45;"><strong>We sincerely apologise that a pānui was not sent from here ahead of Thursday's farewell.</strong> We hope that everyone who wished to attend had seen or received the details through whānau and community channels.</p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 18px;">Rā nehu</h2>
<p style="font-size:18px;"><strong><u>Saturday | 28 November 2026</u></strong></p>
<p style="font-size:18px;"><strong>Kahotea Marae</strong><br>50 Kahotea Road, Ōtorohanga</p>
<p style="font-size:18px;"><strong>10.00am — Pōwhiri<br>11.00am — Service</strong></p>
<p style="font-size:16px;line-height:1.45;">All are welcome to farewell Whaea Taini. We send our deepest aroha to her children, mokopuna, wider whānau and community.</p>
</td></tr>
<tr><td style="padding:18px;text-align:center;border-top:1px solid #CCCCCC;">
<h2 style="font-size:24px;color:#85200E;margin:0 0 22px;">Upcoming whānau dates</h2>
<p style="font-size:18px;"><strong><u>Monday | 30 November 2026</u></strong></p>
<p style="font-size:18px;"><strong>Cockle Bay School Whānau Hui — cancelled</strong></p>
<p style="font-size:16px;line-height:1.45;">The hui has unfortunately been cancelled following multiple bereavements within the school community this week. Our aroha is with the school and all affected whānau.</p>
<p style="font-size:16px;line-height:1.45;">Instead, we would like to see whether whānau are interested in gathering for waiata that evening, and to kōrero about Alan's retirement event on Wednesday. More details will follow once interest is confirmed.</p>
<p style="font-size:18px;margin-top:26px;"><strong><u>Wednesday | 9 December 2026</u></strong></p>
<p style="font-size:18px;"><strong>Whānau of the Marae &amp; Waiata Wednesday Christmas Party</strong></p>
<p style="font-size:16px;line-height:1.45;">Please save the date; further details will follow.</p>
</td></tr>
<tr><td style="padding:18px;border-top:1px solid #CCCCCC;font-size:16px;line-height:1.4;text-align:center;">Kia tau te rangimārie ki runga i te whānau pani.</td></tr>
<tr><td style="background:#85200E;color:#FFFFFF;text-align:center;padding:12px;">Ō Wairoa Whānau</td></tr>
<tr><td style="background:#FBFAF7;text-align:center;padding:12px 18px;font-size:12px;">
No longer want to receive these emails? <a href="{% unsubscribe %}" style="color:#85200E;">Unsubscribe</a><br>
<a href="{% manage_preferences %}" style="color:#85200E;">Manage preferences</a><br>
{{ organization.name }}<br>{{ organization.full_address }}
</td></tr>
</table></td></tr></table>
</body></html>"""


def panui_definition() -> dict:
    remembrance = """
<div style="text-align:center;"><strong style="font-size:28px;">He maimai aroha mō Whaea Taini</strong></div>
<p style="text-align:center;color:#85200E;font-size:18px;"><strong>Whaea Taini Drummond (née Tuaupiki)</strong><br>24 November 2026</p>
<p style="text-align:center;font-size:16px;">It is with great sadness that we acknowledge the sudden passing of our beloved Whaea Taini.</p>
<p style="text-align:center;font-size:16px;">Whaea Taini was a much-loved mother, nana, whaea, mentor, kaiako and friend, and a pillar of the Howick community. Her passing leaves an immense hole in the hearts of her whānau and all those whose lives she touched.</p>
<p style="text-align:center;font-size:16px;">Whānau of the marae gathered at Ō Wairoa Marae on Thursday to help farewell Whaea Taini and support the Drummond whānau before she travelled home to Kahotea Marae.</p>
<p style="text-align:center;font-size:16px;"><strong>We sincerely apologise that a pānui was not sent from here ahead of Thursday's farewell.</strong> We hope that everyone who wished to attend had seen or received the details through whānau and community channels.</p>
""".strip()
    nehu = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Rā nehu</strong></div>
<p style="text-align:center;font-size:18px;"><strong><u>Saturday | 28 November 2026</u></strong></p>
<p style="text-align:center;font-size:18px;"><strong>Kahotea Marae</strong><br>50 Kahotea Road, Ōtorohanga</p>
<p style="text-align:center;font-size:18px;"><strong>10.00am — Pōwhiri<br>11.00am — Service</strong></p>
<p style="text-align:center;font-size:16px;">All are welcome to farewell Whaea Taini. We send our deepest aroha to her children, mokopuna, wider whānau and community.</p>
""".strip()
    upcoming = """
<div style="text-align:center;"><strong style="color:#85200E;font-size:24px;">Upcoming whānau dates</strong></div>
<p style="text-align:center;font-size:18px;"><br><strong><u>Monday | 30 November 2026</u></strong><br><strong>Cockle Bay School Whānau Hui — cancelled</strong></p>
<p style="text-align:center;font-size:16px;">The hui has unfortunately been cancelled following multiple bereavements within the school community this week. Our aroha is with the school and all affected whānau.</p>
<p style="text-align:center;font-size:16px;">Instead, we would like to see whether whānau are interested in gathering for waiata that evening, and to kōrero about Alan's retirement event on Wednesday. More details will follow once interest is confirmed.</p>
<p style="text-align:center;font-size:18px;"><br><strong><u>Wednesday | 9 December 2026</u></strong><br><strong>Whānau of the Marae &amp; Waiata Wednesday Christmas Party</strong></p>
<p style="text-align:center;font-size:16px;">Please save the date; further details will follow.</p>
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
                base.dnd_section([base.dnd_text_block("Kia ora, {{ person.first_name|default:'e hoa' }}.", color="#403F3F")]),
                base.dnd_section([base.dnd_rule_block()]),
                base.dnd_section([base.dnd_text_block(remembrance, align="center", size=16)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(nehu, align="center", size=18)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block(upcoming, align="center", size=18)]),
                base.dnd_section([base.dnd_rule_block(), base.dnd_text_block("Kia tau te rangimārie ki runga i te whānau pani.", align="center", color="#3E3D3D")]),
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
