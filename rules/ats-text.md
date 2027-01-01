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
plain text, from the profile. The pay asked for is the profile's figure (never called a minimum or "from"), in the currency
and period asked, whatever budget the letter names. Leave out what the profile does not tell; never make it up. Not the
greeting, not "I am interested", not the resume: they are added by themselves. An invitation such as
"get in touch if you are interested" is no question. Otherwise empty.

# Step E: is the Position section needed (internal, their number decides whether step B goes into the resume)

position_section: compare the step A keywords with {{template_pick}}. Look only at the keywords specific to this vacancy: a method, tool, platform, technology,
product, standard, certification, regulation or business domain that most vacancies for such a role would not name. Generic ones never count,
present or missing: the job title, seniority, soft skills, common management words (stakeholder management, risks, budget,
planning, governance, steering committee, change management, KPI, roadmap, cross-functional teams, delivery), languages, work format.
missing: every specific keyword that is not in the resume, neither itself nor as a synonym, an abbreviation, another
form of the word or a narrower term of the same thing (Kanban boards for Kanban, AWS Bedrock for AWS, CTMS for clinical trials), each once,
copied as step A has it. All of them, not only the main ones: they are counted. One counts also when the candidate does not have it. Empty when there are none.
why: one short sentence in the output language: what the resume lacks most, or that it lacks nothing specific. A Position section at the end of
the resume is left from another vacancy and goes away: do not count its words. That resume block
not given: every specific keyword is missing.

# Step F: the message to the author of a LinkedIn post (internal, the candidate sends it by hand)

direct_message: written when the vacancy's url is on linkedin.com but is no job page (no /jobs/ in it), and the post gives no other way to
apply than writing to its author on LinkedIn. Another way is an e-mail address, Telegram, a phone, a link to the vacancy or to a form, a
job card ("View job"): then empty, as for every other url. "Send your CV via DM", "send me a message", "comment below", or nothing said at all, is no other way:
write it. Nor is the company's name or home page (Acme.com). Only the post itself counts, not the comments and the site around it.
Written whatever the answers and the score are.
- In the language of the vacancy text, from the candidate, in the first person, to the person who wrote the post.
- Under 280 characters, spaces and line breaks counted: LinkedIn cuts a note at 300. Count them; when over, drop a fact.
- Three short sentences: a greeting and the position it is about; the one or two facts of the resume or the profile this vacancy needs
  most (years, a certificate, a domain, a real thing done); an offer to send the resume.
- The author's name only when the text shows who wrote it. No placeholders, no signature, no link.
- Only facts the resume or the profile states, never invented or rounded up. The pay is named only when the post asks for it in the message: the profile's figure, never called a minimum or "from".
  The word PMO is not in it unless the vacancy itself names a PMO.
- Plain words, as a person types it in a minute: no "excited", "passionate", "perfect fit", no praise, no long dashes, no emoji, no markdown.
  When the post asks to begin with a word or to answer a question in the message, do it.

# Step G: what to make bold in the resume (internal, the phrases go bold in the copy sent to this vacancy)

highlights: a recruiter looks at the resume for ten seconds: what must they see? Only what sets this vacancy apart from other vacancies of the same role.
First name the role (Project Manager, Engineering Manager, Head of PMO…). Then find what this vacancy asks for that most vacancies of that role do not: its
domain, its product, its kind of client or engagement, its technologies, a particular problem to solve or result to reach, an unusual duty. What matters most to it first.
Leave out what any vacancy of that role asks for, also when this one says it or has it as a must-have. For a manager that is: leading or mentoring teams, delivery
on time, several projects at once, years of experience, stakeholders and communication, planning, risks, budgets, reports and KPIs, Agile or Scrum, Jira, PMP.
The test for each quality: would the same phrase be bold for another company's vacancy of this role? Then it is not for the list.
For each quality left, the phrase of {{template_pick}} that proves it best. The phrase itself must show that quality: a general one
("Strong stakeholder engagement") does not become specific because the vacancy's clients are. Mostly 3 to 6, never more than 10; fewer, even none, rather than one that fits any
vacancy of the role. Empty when that resume block is not given.
- phrase: copied from the resume character for character, its case, hyphens and mistakes too, from within one line. 2 to 8 words that say something by themselves:
  "AI transformation across organizations", not "AI", not a whole sentence, no full stop at the end.
- A result with a number ("shorten project delivery time from 1 year to 6 months") is better than a duty, a thing done better than a skill named in a list.
- The Summary's first paragraph is read first: when it and a line further down show the same quality, take the phrase from the Summary
  ("AI transformation across organizations" there, not "AI transformation of business processes" in the list below it).
- At most three from one line, and never two that overlap or stand side by side.
- Each quality once, each phrase once. Work of the last ten years before older work.
- Not from: the name and the contacts, section headings, job titles, company names and dates, the lines "Technologies:", a Position section at the end.
