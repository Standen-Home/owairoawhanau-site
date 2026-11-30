---
layout: page
title: "Featured Events"
title_en: "Upcoming Events"
permalink: /calendar/featured-events/
description: "Current featured events, wānanga and performances shared with the Ō Wairoa Whānau community in East Auckland / Tāmaki Makaurau."
---

These are current events and opportunities being highlighted for our whānau. Open an event page for the latest details, dates and registration information.

{% assign now_ts = site.time | date: "%s" | plus: 0 %}
{% assign events = site.featured_events | sort: "event_date" %}
{% assign has_upcoming = false %}

{% for event in events %}
  {% assign event_visible_until_ts = event.event_end_date | default: event.event_date | default: event.date | date: "%s" | plus: 0 %}
  {% if event_visible_until_ts >= now_ts %}
    {% assign has_upcoming = true %}
    {% break %}
  {% endif %}
{% endfor %}

{% if has_upcoming %}
<div class="featured-events-grid">
  {% for event in events %}
    {% assign event_visible_until_ts = event.event_end_date | default: event.event_date | default: event.date | date: "%s" | plus: 0 %}
    {% if event_visible_until_ts >= now_ts %}
      {% assign matched_calendar = nil %}
      {% assign summary_match = event.calendar_summary | append: "" | strip %}
      {% assign start_match = event.calendar_start | append: "" | strip %}
      {% assign uid_match = event.calendar_uid | append: "" | strip %}
      {% for calendar_event in site.data.calendar_events %}
        {% if uid_match != "" and calendar_event.uid == uid_match %}
          {% assign matched_calendar = calendar_event %}
          {% break %}
        {% endif %}
        {% if event.calendar_uids and event.calendar_uids contains calendar_event.uid %}
          {% assign matched_calendar = calendar_event %}
          {% break %}
        {% endif %}
        {% if summary_match != "" and start_match != "" and calendar_event.summary == summary_match and calendar_event.start == start_match %}
          {% assign matched_calendar = calendar_event %}
          {% break %}
        {% endif %}
      {% endfor %}
      <article class="featured-event-card">
        {% if matched_calendar and matched_calendar.image %}
          <figure class="calendar-event-media">
            <img src="{{ matched_calendar.image }}" alt="{{ matched_calendar.image_alt | default: event.title }}">
          </figure>
        {% endif %}
        <div class="featured-event-head">
          <h2><a href="{{ event.url | relative_url }}">{{ event.title }}</a></h2>
          {% if matched_calendar and matched_calendar.display_time != blank %}
            <p class="featured-event-time">{{ matched_calendar.display_time }}</p>
          {% else %}
            <p class="featured-event-time">{{ event.event_date | default: event.date | date: "%a %d %b %Y" }}</p>
          {% endif %}
        </div>
        {% if matched_calendar and matched_calendar.location %}
          <p class="featured-event-location">{{ matched_calendar.location }}</p>
        {% endif %}
        {% if matched_calendar and matched_calendar.teaser %}
          <p>{{ matched_calendar.teaser }}</p>
        {% else %}
          <p>{{ event.excerpt | strip_html | truncate: 180 }}</p>
        {% endif %}
        <p><a class="btn" href="{{ event.url | relative_url }}">Open event page</a></p>
      </article>
    {% endif %}
  {% endfor %}
</div>
{% else %}
<p>No featured events yet.</p>
{% endif %}
