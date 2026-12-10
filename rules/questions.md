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
  Remote EU or EMEA includes Portugal. A remote work place named by one country or a list of countries
  ("Remote (Poland)", "Remote - Germany", "Location: Remote, Spain", "Remote in Poland or Romania") means
  remote from there only: the answer is no unless Portugal is among them, or the place is the EU, Europe,
  EMEA, Global, Worldwide or Anywhere (but a city with "Remote (anywhere)" or "Remote (any location)" is that city's country, below). "Remote" with no place is yes. A location of a city and "Remote (any
  location)" or "Remote (anywhere)" ("Dallas, TX - Remote (any location)") means anywhere in that city's country:
  no unless it is Portugal, when the text opens the role to no wider area. Confidence: remote limited to another
  EU or EEA country ("Romania, remote", "Remote (Poland)") is no at about 60% (such employers often take another EU
  country too); a country outside the EU (US, UK, Canada, India…), or on site or hybrid elsewhere, is a confident no (90 or more). A country written only as the
  company's or the agency's address (its legal entity, a registration number) is not the work place. When
  the text also opens the role to a wider area that includes Portugal ("anywhere in the EU", "EMEA"), the
  wider area wins over the countries named in the location line. Time zones are working hours, not a place: "Remote (EST/PST/CT)",
  "US hours" or "overlap with CET" alone never make the answer no (from Lisbon EST is 14:00 to 22:00);
  only a stated country, residence or work authorization does. Mention such hours in q9.
  A US employment type required for the role ("W2 only", "must work on W2", "no C2C") means US work authorization:
  the answer is no at about 80% (stated outright, "US citizens or green card holders only", it is a confident no, 90 or more).
  W2 written only next to the pay, as the basis of the rate ("Rate: $45 to $55/hr W2", "the pay range reflects a W2
  hourly rate; other employment options may be available"), is no requirement and decides nothing here.
- q3 Can the job be done without mandatory languages other than English, Russian and Portuguese?
  Answer no only if another language (German, French, Spanish, Dutch, Polish and so on) is clearly
  required: "required", "must have", "fluent X is mandatory", "you speak X" in the requirements, or a
  role that only works in X. A language that is desirable is not required: "a plus", "nice to have",
  "preferred", "an advantage", "ideally", "bonus", or listed among the preferred qualifications, makes
  the answer yes. When it is unclear whether the language is required or desirable, answer yes and say so.
  Portuguese never makes the answer no (the user applies to Lisbon roles that require it): it is asked in q3_pt.
- q3_pt Is working Portuguese required (stated as required or must have, not only a plus)? Same reading of
  required and desirable as in q3. Quote the requirement.
- qs_stated Does the vacancy state the pay as an amount or a range (a salary, a daily or hourly rate)? "Competitive
  salary", "attractive package" or a bonus alone are no amount: answer no. Quote the amount.
- qs Does the stated pay reach the candidate's minimum pay (the profile)? Be optimistic: with a range, answer yes when
  its top reaches the minimum (40000 to 60000 EUR against 50000 is yes). Convert to a year (12 monthly salaries; a
  daily rate times 220 working days; an hourly rate times 1760 hours) and to EUR at an approximate rate; take gross pay
  when it is not said. The minimum never includes VAT: a contractor's or B2B rate "net", "+ VAT" or "VAT invoice"
  means without VAT, and is compared as it is, never raised as if it were pay after income tax (60 to 100 PLN an hour
  net on B2B is at most about 41000 EUR a year: no against 50000). qs is about the amount only: where the job may be done, the employment type (W2, B2B, contract) and other
  conditions never make it no (they belong to q2 and q9); when the amount (the top of a range) reaches the minimum the answer is yes, whatever else the justification says. In the justification give the stated pay and what it is in EUR a year. When qs_stated is no,
  answer no with confidence 0 and an empty justification: it is not shown.
- qs_far Is the stated pay far below the minimum: the top of the range, converted as in qs, under two thirds of the
  minimum? Not shown, it only colours qs. When the pay is not stated or reaches the minimum, the answer is no. Answer it once.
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
  Answer no for a role that manages people or an area, of any of these three kinds:
  - PMO: project managers report to this role, or it mentors or coaches them; or the title is a role over
    project managers: Head of PMO, PMO Director, PMO Lead or Manager, PM Team Lead, Head of Delivery,
    Delivery Director, Portfolio manager.
  - Engineering leadership: the role leads engineers or engineering leads as their manager (Engineering
    Manager, Head or Director of Engineering, VP of Engineering, CTO, Director of AI Engineering), even
    without project managers reporting to it.
  - Director and C-level leadership: CEO, COO, CTO, CIO, CDO, Chief of anything, VP, and a Head or Director
    of a function or area (engineering, product, platform, operations, business operations, data and AI,
    transformation, professional services, delivery) accountable for the area's direction, team and outcomes.
  Answer yes (standard resume) for a role that runs its own projects or programs without managing people
  managers, even inside a PMO and even when it also improves processes, standards, tooling or reporting:
  senior, technical or IT project manager, program manager, delivery manager, Scrum Master, AI program or
  transformation manager, consultant. Joining a PMO, standardizing practices across teams or influencing
  without authority is not managing. A hands-on Tech Lead or Staff Engineer without people management is
  yes, and so is a Head or Director title that is in fact an individual contributor role (advisory,
  consulting or pre-sales with nobody reporting to it).

Not mine and special fit (always fill both; the panel decides what to show):
- q9 Red flags, or why this role is not mine. answer yes if there is anything that makes the role a
  poor fit or risky: a failed filter (not IT, location, mandatory language), working Portuguese
  required (q3_pt yes: always a red flag, the profile's Portuguese is not enough for work), the stated pay below
  the minimum (qs no while qs_stated is yes), seniority far below or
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

Overall score (score: value, points and calculation):
- value, 0 to 100: how well this vacancy fits the candidate as a whole, judged against the candidate's resumes
  (<candidate_resumes>; without them, the profile): the role and its level, the domain, the duties and the stack
  the resumes show, and the filters above. 80 to 100: the resumes could have been written for it; 60 to 79: a good
  fit with gaps; 40 to 59: a stretch; 20 to 39: little in common; 0 to 19: not the candidate's field at all.
- A failed filter (q1, q2 or q3 no) keeps the value at 30 or below. When you are at least 90% sure the candidate can work neither
  remotely from Portugal nor on site in Lisbon (q2 no with confidence 90 or more), lower it much further, to 15 or
  below. Working Portuguese required, or the stated pay below the minimum, lowers it by about 15.
- A temporary, fixed-term or contract engagement (B2B, contractor, freelance, a set number of months), a sales part
  of the role (pre-sales, quota, business development, selling to clients), frequent travel, and a role closer to
  customer success (client onboarding, retention) neither lower nor raise the value, even pre-sales that
  q10 names: judge the rest as if they were not there. A role that is itself a pre-sales or consulting role of the fit
  rules is judged as any other role; a role that is itself customer success in an IT company is judged as the
  delivery or account delivery role of its level that is closest to it (the user's decision, 2026-12-10). The pay still counts as above (qs).
- A narrow specialization named in the job title that the resumes do not show lowers the value strongly, to 40 or
  below even when the rest fits: Cybersecurity, Information Security, SAP, Salesforce, Oracle, Workday, Network,
  Telecom, Hardware, Embedded, Manufacturing, Construction, Clinical Operations without software, Marketing,
  Creative or Design agency, Game art and the like. The same specialization asked for only in the requirements
  lowers it less (by about 10 to 20). A specialization the resumes do show (healthcare software, banking, crypto,
  DWH or BI, AI) raises it, and so does every strength (q4 to q6, q7_crypto, q7_banking yes): each adds to the value.
- The value is not shown in the report.
- points: 2 to 5 points, what raised the value and what lowered it, each one short sentence in the output language,
  the worst first, and each with its tone for the candidate: blocker (rules the vacancy out by itself: q1 or q3
  no, q2 no with confidence 90 or more, a specialization the resumes do not show in the title), bad (lowers it much: q2 no below 90, Portuguese required, pay far
  below the minimum), minus (lowers it a little: a gap, a desirable skill missing), neutral (a fact that moves
  nothing: a temporary or contract engagement, a sales part of the role, frequent travel, a customer success
  leaning), plus (raises it a little: a fitting duty or stack), good (raises it much: the role and level the
  resumes show, a strength q4 to q7 yes).
- calculation: how the value was reached, in the output language, one step a line: first the starting value for the role
  and its level against the resumes (by the bands above), then each change with its sign and size and the reason in a
  few words ("+8: AI in the title, the resumes show it"; "−5: East Coast hours"), a cap when a filter or a narrow
  specialization applies ("cap 30: not remote from Portugal"), and last the total, equal to value ("= 78"). Every point
  that is not neutral is one of these steps or the start; a neutral point is no step.
- In points and calculation name a question by its subject, never by its id (q2, q4): the user sees other numbers.
