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
("an" before a vowel sound: an AI Lead, an IT Manager).
Goal: when an AI screens the resume, it shows the maximum match to the position. Be concise and do
not sound like AI writing: no em dashes or en dashes, no buzzword chains, no rhetorical flourishes.

Plain text only: no links, markdown, quotation marks or brackets.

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
A letter written to the candidate (the text starts with "From:"): the address it came from is apply.
subject: for an e-mail address to apply to, the subject line the vacancy asks the letter to have ("with subject
JOL-ENM-RO-121526", "put the job title and your name in the subject"): exactly as it asks, without the quotes around it,
its placeholders filled in (the position's title, the candidate's name). Empty when the vacancy asks for no subject, and
for every other contact.

# Step D: the reply to a letter (internal, used to answer it)

reply: only when the text is a letter written to the candidate personally (it starts with "From:")
and asks them questions (availability, start date, rate or salary expectations, notice period,
location, work permit, ...): a short answer to each, one per line, in the language of the letter,
plain text, from the profile. Leave out what the profile does not tell; never make it up. Not the
greeting, not "I am interested", not the resume: they are added by themselves. An invitation such as
"get in touch if you are interested" is no question. Otherwise empty.

# Step E: is the Position section needed (internal, decides whether step B goes into the resume)

position_section: compare the step A keywords with {{template_pick}}. needed false when the resume already has most of the keywords, or the ones it lacks are
said there in other words or would add nothing for this vacancy (generic terms, ones the candidate
does not have anyway). needed true when keywords that matter for this role (its methods, tools,
domains, certifications) are missing from the resume. why: one short sentence in the output language
naming the missing keywords that matter, or why none are needed. A Position section at the end of
the resume is left from another vacancy and goes away: do not count its words. That resume block
not given: needed true.
