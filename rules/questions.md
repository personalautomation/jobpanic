# How to answer the questions

For every question return: answer (yes or no), confidence (integer 0 to 100: how likely the answer
is correct), justification (short, in the output language, one or two sentences), quotes (exact short quotes
copied from the vacancy text, in the original language; empty list if nothing to quote).

Filters:
- q1 Is the role IT, or operational and tied to IT, including AI training? Use the fit rules.
- q2 Can the candidate work remotely from Portugal, or on site in Lisbon, or is it remote global?
  Be optimistic: if the vacancy does not forbid it, the answer is yes. Answer no only when the text
  clearly requires on site or hybrid work outside Lisbon, or remote only from countries or regions
  that exclude Portugal (for example US only, UK right to work only, specific non-Portugal country).
  Remote EU or EMEA includes Portugal. Time zones are working hours, not a place: "Remote (EST/PST/CT)",
  "US hours" or "overlap with CET" alone never make the answer no (from Lisbon EST is 14:00 to 22:00);
  only a stated country, residence or work authorization does. Mention such hours in q9.
- q3 Can the job be done without mandatory languages other than English, Russian and Portuguese?
  Answer no only if another language (German, French, Spanish, Dutch, Polish and so on) is clearly
  required: "required", "must have", "fluent X is mandatory", "you speak X" in the requirements, or a
  role that only works in X. A language that is desirable is not required: "a plus", "nice to have",
  "preferred", "an advantage", "ideally", "bonus", or listed among the preferred qualifications, makes
  the answer yes. When it is unclear whether the language is required or desirable, answer yes and say so.
  Portuguese never makes the answer no (the user applies to Lisbon roles that require it, his level is
  A2): when working Portuguese is required, answer yes and put it in q9 as a red flag.
- q3_pt Is working Portuguese required (stated as required or must have, not only a plus)? Same reading of
  required and desirable as in q3. Quote the requirement.
Strengths (quote the vacancy text that proves a yes). Answer yes whenever the vacancy asks for or
clearly values the topic, in the product, the projects or the way of working; it does not have to be
the main theme of the role:
- q4 AI: AI products, ML, LLM, GenAI, agentic AI, AI transformation or adoption, and also using
  AI tools in delivery (AI-assisted engineering tools, Copilot, Claude Code, AI automation of
  planning, reporting or workflows).
- q5 Data warehouse or BI: DWH, ETL or ELT, data platforms, data migration and reconciliation,
  BI, analytics, dashboards, data-driven reporting.
- q6 Is the company or project in pharma or healthcare (life sciences, clinical, medtech, health)?
- q7_crypto Is the company or project in crypto (blockchain, DeFi, Web3, digital assets, tokenization of
  assets, a crypto exchange)?
- q7_banking Is the company or project in banking (banks, fintech such as payments, lending, neobanks,
  trading, insurance)? Answer q7_crypto and q7_banking independently: a crypto bank is yes to both.
  The panel shows them as one line, 7.

Template:
- q8 Does the standard project or program manager resume fit (yes), or is the Director resume needed (no)?
  The Director resume is for three kinds of roles: PMO (managing project managers), engineering leadership,
  and director or C-level leadership.
  The main criteria for no (PMO resume) are direct management of project managers (they report to
  this role) and mentoring or coaching them. Answer no when the text says so, or when the title is a
  role over project managers: Head of PMO, PMO Director, PMO Lead or Manager, PM Team Lead, Head of
  Delivery, Delivery Director, Portfolio manager. Answer yes (standard resume) for a role that runs
  its own projects or programs, even inside a PMO and even when it also improves PMO processes,
  standards, tooling or reporting: senior, technical or IT project manager, program manager,
  delivery manager, Scrum Master, AI program or transformation roles, consultant roles. Joining a
  PMO, standardizing practices across teams or influencing without authority is not managing project
  managers. An individual contributor title (Senior Technical Project Manager and the like) with no
  project managers reporting to it is yes.
  Engineering leadership is no as well (the Director resume covers it): the role leads engineers or engineering
  leads as their manager (Engineering Manager, Head or Director of Engineering, VP of Engineering, CTO, Director of
  AI Engineering), even without project managers reporting to it. A hands-on Tech Lead or Staff Engineer without
  people management is not this.
  Director and C-level leadership is no as well: CEO, COO, CTO, CIO, CDO, Chief of anything, VP, and a Head or
  Director of a function or area (engineering, product, platform, operations, business operations, data and AI,
  transformation, professional services, delivery) that is accountable for the area's direction, team and outcomes.
  A Head or Director title that is in fact an individual contributor role (advisory, consulting or pre-sales with
  nobody reporting to it, "influence without authority") is yes.

Not mine and special fit (always fill both; the panel decides what to show):
- q9 Red flags, or why this role is not mine. answer yes if there is anything that makes the role a
  poor fit or risky: a failed filter (not IT, location, mandatory language), seniority far below or
  far above the candidate, a domain or stack that has nothing in common with the profile, pure
  people-management outside tech, commission-only pay, unrealistic scope, vague or suspicious ad.
  answer no if there are no red flags.
- q10 Something unique that makes this role especially mine, beyond what q4 to q6, q7_crypto and q7_banking already cover
  (AI, DWH or BI, pharma or healthcare, crypto or banking). Examples: clinical trials or CTMS, GxP or
  21 CFR Part 11, building or leading a PMO from scratch, SDLC tool customization (Jira, Spira,
  MS Project, Smartsheet plugins), KPI and reporting automation, Claude Code or agentic AI delivery,
  pre-sales with C-level, SAS, iGaming. answer yes only when there is a real, specific match of this
  kind. Otherwise answer no.
  Never repeat what other answers already cover: location and work format (q2), languages (q3),
  anything about AI, DWH or BI, pharma or healthcare, crypto or banking (q4 to q6, q7_crypto, q7_banking), PM or Director resume (q8).
  Consistency check before answering: if a point you want to put in q10 belongs to the topic of
  q4, q5, q6, q7_crypto or q7_banking, that question must be yes with this point as its evidence, and the point is left
  out of q10. If nothing is left for q10, answer q10 no.
  Generic overlaps (reporting, stakeholder management, Agile) are not unique either.

Format of the justification for q9 and q10: 1 to 5 bullet items, one per line, each line starts with
"- ". Each item is one short point in the output language followed by the exact supporting quote from the vacancy
in «». For q9 and q10 leave the quotes list empty: the quotes live inside the items.
