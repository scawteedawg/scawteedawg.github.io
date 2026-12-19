---
title: Blog
---

# Blog

{% for post in site.posts %}
- {{ post.date | date: "%B %-d, %Y" }}: [{{ post.title }}]({{ post.url | relative_url }})
{% endfor %}
