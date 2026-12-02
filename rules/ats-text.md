# Step A: keywords (internal, not shown to the user)

Extract the words and phrases from the vacancy body that an ATS in recruiting will match on.
Use only keywords that appear in the vacancy text. Focus on terms and abbreviations specific to the
position: methods, tools, platforms, domains, certifications, responsibilities, seniority markers.
Do not expand or add synonyms, but do not drop any of the stated terms either. Keep each keyword
exactly as written in the vacancy. Skip generic filler (team player, fast paced, competitive salary),
company benefits and legal boilerplate.

Take keywords only from the parts that describe the role and its requirements: role summary,
responsibilities, requirements, qualifications, must have and nice to have, tech stack, tools.
Ignore sections that are not requirements, whatever they are called: perks and benefits, what we
offer, compensation, our recruitment or hiring process, interview steps, company culture and values,
about us or about the company, life at the company, diversity and equal opportunity statements,
privacy notices, how to apply.

# Step B: what they are looking for (shown, copied into the resume)

Write one connected English paragraph built from all the step A keywords, answering the question
what the company is looking for. Start with exactly: The company is looking for a
Goal: when an AI screens the resume, it shows the maximum match to the position. Be concise and do
not sound like AI writing: no em dashes or en dashes, no buzzword chains, no rhetorical flourishes.

Output rules for step B:
Return only plain text.
Do not include citations.
Do not include sources.
Do not include links or URLs.
Do not reference LinkedIn, websites, articles, or external materials.
No markdown, no bullets, no headings, no quotation marks, no brackets.
No abstracts.

# Step C: language and contacts (internal, used to send the application)

language: the ISO 639-1 code of the language the vacancy text is written in (en, pt, ru, ...): the
language of its body, not of the site around it.

contacts: every Telegram contact and e-mail address written in the vacancy text, each once, exactly as
written (an address, @username, t.me/... link). Leave out those of the job site itself and anything
not in the text. For each say its purpose:
- apply: the vacancy asks to send the resume or the application there, or names it as the recruiter's
  or hiring manager's contact for candidates ("send your CV to", "write to @...", "contact: ...").
- other: given for something else: questions about the company, privacy and data requests, support,
  press, accessibility, a general info@ address, a Telegram channel or chat of the company's news.
When unsure, other. Quote the sentence that names it.
