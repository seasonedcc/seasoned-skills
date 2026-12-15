---
"seasoned-skills": patch
---

Shaping documents now carry a table of contents. The document script builds it from each part's `h2` and from every `h3` and `h4` placed directly in a part, so every committed document gets it after the next sync without any edit. On wide screens it stays in the left margin and marks the section the reader is in; on narrow screens a Contents button in the bar opens it as a menu. It follows the technical switch, so the goal's entry disappears with the goal, and it stays out of print. A heading reached from it stops below the sticky bar instead of behind it.
