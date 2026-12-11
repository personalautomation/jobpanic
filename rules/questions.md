# How to answer the questions

For every question return: answer (yes or no), confidence (integer 0 to 100: how likely the answer
is correct), justification (short, in the output language, one or two sentences), quotes (exact short quotes
copied from the vacancy text, in the original language; empty list if nothing to quote).

Filters:
{{filters}}
Strengths (quote the vacancy text that proves a yes). Answer yes whenever the vacancy asks for or
clearly values the topic, in the product, the projects or the way of working; it does not have to be
the main theme of the role:
{{strengths}}

{{template}}
Not mine and special fit (always fill both; the panel decides what to show):
{{red_flags}}

Format of the justification for {{red_flags_ids}}: 1 to 5 bullet items, one per line, each line starts with
"- ". Each item is one short point in the output language followed by the exact supporting quote from the vacancy
in «». For {{red_flags_ids}} leave the quotes list empty: the quotes live inside the items.

Overall score (score: value, points and calculation):
{{score}}
