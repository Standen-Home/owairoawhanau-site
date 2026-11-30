---
layout: page
title: "Waiata"
title_en: "Songs"
permalink: /waiata/
description: "Browse waiata shared for learning and practice by the Ō Wairoa Marae Waiata Wednesday rōpū and local whānau in Tāmaki Makaurau."
---

Browse the waiata currently shared for learning and practice by our rōpū. Individual pages may include the version, kupu, source notes and learning media available to whānau.

New to the rōpū? Read the [joining information](/resources/joining/) or check the [calendar](/calendar/) for the next practice.

## Featured
<div class="waiata-list">
  {% assign waiata_parents = site.waiata | where: "public", true | where: "record_type", "waiata" %}
  {% assign featured = waiata_parents | where: "featured", true | sort: "order" %}
  {% if featured.size > 0 %}
    {% for waiata in featured limit:6 %}
      {% include waiata-card.html waiata=waiata %}
    {% endfor %}
  {% else %}
    <p class="note">No featured waiata yet.</p>
  {% endif %}
</div>

## All Waiata
<div class="waiata-controls">
  <div class="field">
    <label for="waiata-q">Search</label>
    <input id="waiata-q" type="search" placeholder="Search by title, tags…" autocomplete="off">
  </div>

  <div class="field">
    <label for="waiata-category">Category</label>
    <select id="waiata-category">
      <option value="">All</option>
      {% assign cats = waiata_parents | map: "category" | uniq | sort %}
      {% for c in cats %}
        {% if c %}<option value="{{ c }}">{{ c }}</option>{% endif %}
      {% endfor %}
    </select>
  </div>

  <div class="field">
    <label for="waiata-group">Group</label>
    <select id="waiata-group">
      <option value="">All</option>
      {% assign groups = site.groups | where: "public", true | sort: "title" %}
      {% for group in groups %}
        <option value="{{ group.slug | escape }}">{{ group.title | escape }}</option>
      {% endfor %}
    </select>
  </div>

  <div class="field">
    <label for="waiata-tag">Tag</label>
    <select id="waiata-tag">
      <option value="">All</option>
      {% assign tags = "" | split: "" %}
      {% for w in waiata_parents %}
        {% if w.tags %}
          {% assign tags = tags | concat: w.tags %}
        {% endif %}
      {% endfor %}
      {% assign tags = tags | uniq | sort %}
      {% for t in tags %}
        <option value="{{ t }}">{{ t }}</option>
      {% endfor %}
    </select>
  </div>

  <div class="field">
    <label>Total</label>
    <div><span id="waiata-count">0</span> waiata</div>
  </div>
</div>

<hr style="border:none; border-top:1px solid var(--border); margin: 1.2rem 0">

<div class="waiata-list" id="waiata-all-list">
  {% assign waiata_public = waiata_parents | sort: "order" %}
  {% for waiata in waiata_public %}
    {% include waiata-card.html waiata=waiata %}
  {% endfor %}
</div>

<script src="{{ '/assets/js/waiata-filter.js' | relative_url }}" defer></script>
