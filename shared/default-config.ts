// The configuration in effect before configurations existed (2026-12-11): the questions of the one candidate JobPanic was
// built for. It is the example for a new user and the start of the companion's first config\jobpanic.json (docs/config.md),
// with the profile and the fit rules taken from rules/profile(.local).md and rules/fit(.local).md. Generated once from the
// rules of that day; edit it as code.
import type { UserConfig } from './config.ts';

export const DEFAULT_CONFIG: UserConfig = {
  "version": 1,
  "changedAt": "1970-01-01T00:00:00.000Z",
  "profile": "",
  "fit": "",
  "timezone": "Europe/Lisbon",
  "gmailLabel": "B Work",
  "filters": [
    {
      "id": "q1",
      "short": {
        "ru": "IT-вакансия?",
        "en": "IT job?"
      },
      "question": {
        "ru": "IT ли вакансия (IT или операционная, связанная с IT, включая обучение AI)?",
        "en": "Is it an IT job (IT, or operations tied to IT, including AI training)?"
      },
      "rule": "Is the role IT, or operational and tied to IT, including AI training? Use the fit rules.",
      "notMine": true,
      "fails": true,
      "disputes": [
        {
          "ru": "Это IT-роль: зря отсеяна",
          "en": "It is an IT role: wrongly rejected"
        },
        {
          "ru": "Это не IT-роль: зря пропущена",
          "en": "It is not an IT role: wrongly passed"
        },
        {
          "ru": "Этот признак не говорит, IT ли роль",
          "en": "This sign says nothing about IT"
        }
      ]
    },
    {
      "id": "q2",
      "short": {
        "ru": "Remote из PT / Лиссабон?",
        "en": "Remote from PT / Lisbon?"
      },
      "question": {
        "ru": "Можно ли работать удалённо из Португалии, очно из Лиссабона или Remote global?",
        "en": "Can it be done remotely from Portugal, on site in Lisbon, or remote global?"
      },
      "rule": "Can the candidate work remotely from Portugal, or on site in Lisbon, or is it remote global?\n  Be optimistic: if the vacancy does not forbid it, the answer is yes. Answer no only when the text\n  clearly requires on site or hybrid work outside Lisbon, or remote only from countries or regions\n  that exclude Portugal (for example US only, UK right to work only, specific non-Portugal country).\n  Remote EU or EMEA includes Portugal. A remote work place named by one country or a list of countries\n  (\"Remote (Poland)\", \"Remote - Germany\", \"Location: Remote, Spain\", \"Remote in Poland or Romania\") means\n  remote from there only: the answer is no unless Portugal is among them, or the place is the EU, Europe,\n  EMEA, Global, Worldwide or Anywhere (but a city with \"Remote (anywhere)\" or \"Remote (any location)\" is that city's country, below). \"Remote\" with no place is yes. A location of a city and \"Remote (any\n  location)\" or \"Remote (anywhere)\" (\"Dallas, TX - Remote (any location)\") means anywhere in that city's country:\n  no unless it is Portugal, when the text opens the role to no wider area. Confidence: remote limited to another\n  EU or EEA country (\"Romania, remote\", \"Remote (Poland)\") is no at about 60% (such employers often take another EU\n  country too); a country outside the EU (US, UK, Canada, India…), or on site or hybrid elsewhere, is a confident no (90 or more). A country written only as the\n  company's or the agency's address (its legal entity, a registration number) is not the work place. When\n  the text also opens the role to a wider area that includes Portugal (\"anywhere in the EU\", \"EMEA\"), the\n  wider area wins over the countries named in the location line. Time zones are working hours, not a place: \"Remote (EST/PST/CT)\",\n  \"US hours\" or \"overlap with CET\" alone never make the answer no (from Lisbon EST is 14:00 to 22:00);\n  only a stated country, residence or work authorization does. Mention such hours in q9.\n  An exception to the countries above: when the text says the role is fully remote and on a contractor basis (B2B, independent\n  contractors, own legal entity), a country or a city that stands only in the location fields (\"Location: Remote, Poland\", \"Location:\n  Remote job. Other locations: Tbilisi, Georgia\") is no limit: such employers hire contractors from anywhere, so the answer is yes at\n  about 70%, and the justification says which place the fields name. Still no when the text itself limits where the contractor lives or\n  is registered (\"resident in Greece\", \"search geography: Moldova, Romania\", \"Remote Poland only\"), or when the country is the US, the UK\n  or Canada and the text opens the role to no wider area.\n  A US employment type required for the role (\"W2 only\", \"must work on W2\", \"no C2C\") means US work authorization:\n  the answer is no at about 80% (stated outright, \"US citizens or green card holders only\", it is a confident no, 90 or more).\n  W2 written only next to the pay, as the basis of the rate (\"Rate: $45 to $55/hr W2\", \"the pay range reflects a W2\n  hourly rate; other employment options may be available\"), is no requirement and decides nothing here.",
      "fails": true,
      "orange": {
        "ru": "Локация не подходит по тексту, но, может, стоит подать всё равно",
        "en": "The location does not fit by the text, but it may be worth applying anyway"
      },
      "disputes": [
        {
          "ru": "Модель не права: высок риск, что из Лиссабона можно",
          "en": "The model is wrong: quite likely it can be done from Lisbon"
        },
        {
          "ru": "Модель не права: из Португалии / Лиссабона нельзя",
          "en": "The model is wrong: not possible from Portugal / Lisbon"
        },
        {
          "ru": "Эта фраза о локации ничего не решает",
          "en": "This phrase about the location decides nothing"
        }
      ]
    },
    {
      "id": "q3",
      "short": {
        "ru": "Только EN/RU/PT обязательны?",
        "en": "Only EN/RU/PT required?"
      },
      "question": {
        "ru": "Обходится ли вакансия без обязательных языков, кроме английского, русского и португальского?",
        "en": "Does it need no mandatory languages besides English, Russian and Portuguese?"
      },
      "rule": "Can the job be done without mandatory languages other than English, Russian and Portuguese?\n  Answer no only if another language (German, French, Spanish, Dutch, Polish and so on) is clearly\n  required: \"required\", \"must have\", \"fluent X is mandatory\", \"you speak X\" in the requirements, or a\n  role that only works in X. A language that is desirable is not required: \"a plus\", \"nice to have\",\n  \"preferred\", \"an advantage\", \"ideally\", \"bonus\", or listed among the preferred qualifications, makes\n  the answer yes. When it is unclear whether the language is required or desirable, answer yes and say so.\n  Portuguese never makes the answer no (the user applies to Lisbon roles that require it): it is asked in q3_pt.",
      "fails": true,
      "warning": {
        "id": "q3_pt",
        "mark": {
          "ru": "нужен PT",
          "en": "PT required"
        },
        "rule": "Is working Portuguese required (stated as required or must have, not only a plus)? Same reading of\n  required and desirable as in q3. Quote the requirement."
      },
      "disputes": [
        {
          "ru": "Язык желателен, а не обязателен",
          "en": "The language is desirable, not required"
        },
        {
          "ru": "Язык обязателен: модель пропустила",
          "en": "The language is required: the model missed it"
        },
        {
          "ru": "Это не о языке работы",
          "en": "This is not about the working language"
        }
      ]
    },
    {
      "id": "qs",
      "short": {
        "ru": "Зарплата ≥ минимума?",
        "en": "Pay ≥ my minimum?"
      },
      "question": {
        "ru": "Указанная зарплата не ниже моего минимума?",
        "en": "Does the stated pay reach my minimum?"
      },
      "rule": "Does the stated pay reach the candidate's minimum pay (the profile)? Be optimistic: with a range, answer yes when\n  its top reaches the minimum (40000 to 60000 EUR against 50000 is yes). Convert to a year (12 monthly salaries; a\n  daily rate times 220 working days; an hourly rate times 1760 hours) and to EUR at an approximate rate; take gross pay\n  when it is not said. The minimum never includes VAT: a contractor's or B2B rate \"net\", \"+ VAT\" or \"VAT invoice\"\n  means without VAT, and is compared as it is, never raised as if it were pay after income tax (60 to 100 PLN an hour\n  net on B2B is at most about 41000 EUR a year: no against 50000). qs is about the amount only: where the job may be done, the employment type (W2, B2B, contract) and other\n  conditions never make it no (they belong to q2 and q9); when the amount (the top of a range) reaches the minimum the answer is yes, whatever else the justification says. In the justification give the stated pay and what it is in EUR a year. When qs_stated is no,\n  answer no with confidence 0 and an empty justification: it is not shown.",
      "pay": true,
      "orange": {
        "ru": "Зарплата ниже минимума, но о деньгах можно договориться",
        "en": "The pay is below the minimum, but it may be negotiable"
      },
      "disputes": [
        {
          "ru": "Зарплата прочитана неверно (валюта, период, ставка)",
          "en": "The pay is read wrong (currency, period, rate)"
        },
        {
          "ru": "Зарплата не указана: модель её додумала",
          "en": "No pay is stated: the model made it up"
        },
        {
          "ru": "Дотягивает до минимума",
          "en": "It reaches the minimum"
        }
      ]
    }
  ],
  "strengths": [
    {
      "id": "q4",
      "short": {
        "ru": "Акцент на AI?",
        "en": "AI focus?"
      },
      "question": {
        "ru": "Вакансия с акцентом на AI?",
        "en": "Is the job focused on AI?"
      },
      "rule": "AI: AI products, ML, LLM, GenAI, agentic AI, AI transformation or adoption, and also using\n  AI tools in delivery (AI-assisted engineering tools, Copilot, Claude Code, AI automation of\n  planning, reporting or workflows).",
      "disputes": [
        {
          "ru": "AI не в фокусе: упомянут вскользь",
          "en": "AI is not the focus: only mentioned"
        },
        {
          "ru": "AI в фокусе: модель недооценила",
          "en": "AI is the focus: the model underrated it"
        },
        {
          "ru": "Этот признак не про AI",
          "en": "This sign is not about AI"
        }
      ]
    },
    {
      "id": "q5",
      "short": {
        "ru": "Акцент на DWH/BI?",
        "en": "DWH/BI focus?"
      },
      "question": {
        "ru": "Вакансия с акцентом на datawarehouse/BI?",
        "en": "Is the job focused on data warehouse/BI?"
      },
      "rule": "Data warehouse or BI: DWH, ETL or ELT, data platforms, data migration and reconciliation,\n  BI, analytics, dashboards, data-driven reporting.",
      "disputes": [
        {
          "ru": "DWH/BI не в фокусе: упомянуты вскользь",
          "en": "DWH/BI is not the focus: only mentioned"
        },
        {
          "ru": "DWH/BI в фокусе: модель недооценила",
          "en": "DWH/BI is the focus: the model underrated it"
        },
        {
          "ru": "Этот признак не про DWH/BI",
          "en": "This sign is not about DWH/BI"
        }
      ]
    },
    {
      "id": "q6",
      "short": {
        "ru": "Фарма/Healthcare?",
        "en": "Pharma/healthcare?"
      },
      "question": {
        "ru": "Компания/проект из области фармы/Healthcare?",
        "en": "Is the company/project in pharma/healthcare?"
      },
      "rule": "Is the company or project in pharma or healthcare (life sciences, clinical, medtech, health)?",
      "disputes": [
        {
          "ru": "Компания не из фармы/healthcare",
          "en": "The company is not in pharma/healthcare"
        },
        {
          "ru": "Компания из фармы/healthcare: модель пропустила",
          "en": "The company is in pharma/healthcare: the model missed it"
        },
        {
          "ru": "Этот признак не про отрасль",
          "en": "This sign is not about the industry"
        }
      ]
    },
    {
      "id": "q7_crypto",
      "short": {
        "ru": "Крипто?",
        "en": "Crypto?"
      },
      "question": {
        "ru": "Компания/проект из области крипто?",
        "en": "Is the company/project in crypto?"
      },
      "rule": "Is the company or project in crypto (blockchain, DeFi, Web3, digital assets, tokenization of\n  assets, a crypto exchange)?",
      "disputes": [
        {
          "ru": "Компания не из крипто",
          "en": "The company is not in crypto"
        },
        {
          "ru": "Компания из крипто: модель пропустила",
          "en": "The company is in crypto: the model missed it"
        },
        {
          "ru": "Этот признак не про отрасль",
          "en": "This sign is not about the industry"
        }
      ]
    },
    {
      "id": "q7_banking",
      "short": {
        "ru": "Банкинг/финтех?",
        "en": "Banking/fintech?"
      },
      "question": {
        "ru": "Компания/проект из области банкинга/финтеха?",
        "en": "Is the company/project in banking/fintech?"
      },
      "rule": "Is the company or project in banking (banks, fintech such as payments, lending, neobanks,\n  trading, insurance)? Answer q7_crypto and q7_banking independently: a crypto bank is yes to both.",
      "disputes": [
        {
          "ru": "Компания не из банкинга/финтеха",
          "en": "The company is not in banking/fintech"
        },
        {
          "ru": "Компания из банкинга/финтеха: модель пропустила",
          "en": "The company is in banking/fintech: the model missed it"
        },
        {
          "ru": "Этот признак не про отрасль",
          "en": "This sign is not about the industry"
        }
      ]
    }
  ],
  "templates": [
    {
      "id": "standard",
      "label": "PM",
      "folder": "PM"
    },
    {
      "id": "pmo",
      "label": "Dir",
      "folder": "Director"
    }
  ],
  "templateQuestion": {
    "id": "q8",
    "short": {
      "ru": "PM or Dir?",
      "en": "PM or Dir?"
    },
    "question": {
      "ru": "PM or Dir?",
      "en": "PM or Dir?"
    },
    "rule": "Does the standard project or program manager resume fit (yes), or is the Director resume needed (no)?\n  Answer no for a role that manages people or an area, of any of these three kinds:\n  - PMO: project managers report to this role, or it mentors or coaches them; or the title is a role over\n    project managers: Head of PMO, PMO Director, PMO Lead or Manager, PM Team Lead, Head of Delivery,\n    Delivery Director, Portfolio manager.\n  - Engineering leadership: the role leads engineers or engineering leads as their manager (Engineering\n    Manager, Head or Director of Engineering, VP of Engineering, CTO, Director of AI Engineering), even\n    without project managers reporting to it.\n  - Director and C-level leadership: CEO, COO, CTO, CIO, CDO, Chief of anything, VP, and a Head or Director\n    of a function or area (engineering, product, platform, operations, business operations, data and AI,\n    transformation, professional services, delivery) accountable for the area's direction, team and outcomes.\n  Answer yes (standard resume) for a role that runs its own projects or programs without managing people\n  managers, even inside a PMO and even when it also improves processes, standards, tooling or reporting:\n  senior, technical or IT project manager, program manager, delivery manager, Scrum Master, AI program or\n  transformation manager, consultant. Joining a PMO, standardizing practices across teams or influencing\n  without authority is not managing. A hands-on Tech Lead or Staff Engineer without people management is\n  yes, and so is a Head or Director title that is in fact an individual contributor role (advisory,\n  consulting or pre-sales with nobody reporting to it)."
  },
  "redFlags": {
    "id": "q9",
    "short": {
      "ru": "Красные флаги",
      "en": "Red flags"
    },
    "question": {
      "ru": "Красные флаги или почему это не моё",
      "en": "Red flags, or why it is not mine"
    },
    "rule": "Red flags, or why this role is not mine. answer yes if there is anything that makes the role a\n  poor fit or risky: a failed filter (not IT, location, mandatory language), working Portuguese\n  required (q3_pt yes: always a red flag, the profile's Portuguese is not enough for work), the stated pay below\n  the minimum (qs no while qs_stated is yes), seniority far below or\n  far above the candidate, a domain or stack that has nothing in common with the profile, pure\n  people-management outside tech, commission-only pay, unrealistic scope, vague or suspicious ad.\n  answer no if there are no red flags.",
    "disputes": [
      {
        "ru": "Это не красный флаг",
        "en": "This is no red flag"
      },
      {
        "ru": "Флаг серьёзнее, чем сказано",
        "en": "The flag is more serious than said"
      },
      {
        "ru": "Флаг пропущен (в комментарии)",
        "en": "A flag is missing (in the comment)"
      }
    ]
  },
  "uniqueFit": {
    "id": "q10",
    "short": {
      "ru": "Почему это моё",
      "en": "Why it is mine"
    },
    "question": {
      "ru": "Уникальное: почему это моё",
      "en": "Unique: why it is mine"
    },
    "rule": "Something unique that makes this role especially mine, beyond what q4 to q6, q7_crypto and q7_banking already cover\n  (AI, DWH or BI, pharma or healthcare, crypto or banking). Examples: clinical trials or CTMS, GxP or\n  21 CFR Part 11, building or leading a PMO from scratch, SDLC tool customization (Jira, Spira,\n  MS Project, Smartsheet plugins), KPI and reporting automation, Claude Code or agentic AI delivery,\n  pre-sales with C-level, SAS, iGaming. answer yes only when there is a real, specific match of this\n  kind. Otherwise answer no.\n  Never repeat what other answers already cover: location and work format (q2), languages (q3),\n  anything about AI, DWH or BI, pharma or healthcare, crypto or banking (q4 to q6, q7_crypto, q7_banking), PM or Director resume (q8).\n  Consistency check before answering: if a point you want to put in q10 belongs to the topic of\n  q4, q5, q6, q7_crypto or q7_banking, that question must be yes with this point as its evidence, and the point is left\n  out of q10. If nothing is left for q10, answer q10 no.\n  Generic overlaps (reporting, stakeholder management, Agile) are not unique either.",
    "disputes": [
      {
        "ru": "Не уникально: уже есть в сильных сторонах",
        "en": "Not unique: already among the strengths"
      },
      {
        "ru": "Это не про меня",
        "en": "This is not about me"
      },
      {
        "ru": "Сильнее, чем сказано",
        "en": "Stronger than said"
      }
    ]
  },
  "score": "- value, 0 to 100: how well this vacancy fits the candidate as a whole, judged against the candidate's resumes\n  (<candidate_resumes>; without them, the profile): the role and its level, the domain, the duties and the stack\n  the resumes show, and the filters above. 80 to 100: the resumes could have been written for it; 60 to 79: a good\n  fit with gaps; 40 to 59: a stretch; 20 to 39: little in common; 0 to 19: not the candidate's field at all.\n- A failed filter (q1, q2 or q3 no) keeps the value at 30 or below. When you are at least 90% sure the candidate can work neither\n  remotely from Portugal nor on site in Lisbon (q2 no with confidence 90 or more), lower it much further, to 15 or\n  below. Working Portuguese required, or the stated pay below the minimum, lowers it by about 15.\n- A temporary, fixed-term or contract engagement (B2B, contractor, freelance, a set number of months), a sales part\n  of the role (pre-sales, quota, business development, selling to clients), frequent travel, and a role closer to\n  customer success (client onboarding, retention) neither lower nor raise the value, even pre-sales that\n  q10 names: judge the rest as if they were not there. A role that is itself a pre-sales or consulting role of the fit\n  rules is judged as any other role; a role that is itself customer success in an IT company is judged as the\n  delivery or account delivery role of its level that is closest to it (the user's decision, 2026-12-10). The pay still counts as above (qs).\n- A narrow specialization named in the job title that the resumes do not show lowers the value strongly, to 40 or\n  below even when the rest fits: Cybersecurity, Information Security, SAP, Salesforce, Oracle, Workday, Network,\n  Telecom, Hardware, Embedded, Manufacturing, Construction, Clinical Operations without software, Marketing,\n  Creative or Design agency, Game art and the like. The same specialization asked for only in the requirements\n  lowers it less (by about 10 to 20). A specialization the resumes do show (healthcare software, banking, crypto,\n  DWH or BI, AI) raises it, and so does every strength (q4 to q6, q7_crypto, q7_banking yes): each adds to the value.\n- The value is not shown in the report.\n- points: 2 to 5 points, what raised the value and what lowered it, each one short sentence in the output language,\n  the worst first, and each with its tone for the candidate: blocker (rules the vacancy out by itself: q1 or q3\n  no, q2 no with confidence 90 or more, a specialization the resumes do not show in the title), bad (lowers it much: q2 no below 90, Portuguese required, pay far\n  below the minimum), minus (lowers it a little: a gap, a desirable skill missing), neutral (a fact that moves\n  nothing: a temporary or contract engagement, a sales part of the role, frequent travel, a customer success\n  leaning), plus (raises it a little: a fitting duty or stack), good (raises it much: the role and level the\n  resumes show, a strength q4 to q7 yes).\n- calculation: how the value was reached, in the output language, one step a line: first the starting value for the role\n  and its level against the resumes (by the bands above), then each change with its sign and size and the reason in a\n  few words (\"+8: AI in the title, the resumes show it\"; \"−5: East Coast hours\"), a cap when a filter or a narrow\n  specialization applies (\"cap 30: not remote from Portugal\"), and last the total, equal to value (\"= 78\"). Every point\n  that is not neutral is one of these steps or the start; a neutral point is no step.\n- In points and calculation name a question by its subject, never by its id (q2, q4): the user sees other numbers."
};
