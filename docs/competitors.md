# Похожие открытые проекты

Обзор, чтобы не искать повторно. Проверено 24.11.2026: репозитории открыты и прочитаны (`gh api`,
исходники ключевых модулей), их код не запускался. Звёзды и активность на эту дату.

Лицензии: код можно брать из MIT/Apache/BSD с указанием источника. AGPL и Commons Clause: только идеи.

## Главное

| Проект | Лицензия | Что полезно нам |
|---|---|---|
| [kalil0321/ats-scrapers](https://github.com/kalil0321/ats-scrapers) (214★, Python, активный) | MIT | **Уже используем:** таблицы `ats-companies/*.csv` (компания → доска) для 9 ATS в `extension/public/ats-scrapers`. Ещё: `src/ats_scrapers/resolve.py` — регулярки «URL → вендор + слаг» для 118 систем; `scrapers/*.py` — публичные API (см. ниже); `docs/DISCOVERY_RULES.md` — как проверять найденную доску. |
| [career-ops-hq/career-ops](https://github.com/career-ops-hq/career-ops) (84.5k★, Node ESM) | MIT | `confirm-at-employer.mjs` — тот же «поиск первоисточника», что у нас (ссылка с агрегатора → доски по слагу → сравнение названий, Dice ≥ 0.8). `ats-vendor.mjs` — таблица хостов вендоров. ~170 модулей провайдеров в `providers/`. Для дедупликации: `url-key.mjs`, `dedup-tracker.mjs`, `detect-reposts.mjs`, `jd-similarity.mjs`. Для ATS-ключевых слов: `keyword-match.mjs`. Для Gmail: `reply-matcher.mjs`, `reply-watch.mjs`, `plugins/gmail`. Большой проект: брать отдельные модули. |
| [averatec0773/offeros](https://github.com/averatec0773/offeros) (46★, TS, 275+ коммитов) | Apache-2.0 | Тот же стек (WXT 0.20 + React 19, боковая панель). **Автозаполнение форм** Greenhouse, Lever, Ashby, iCIMS, Workday: `apps/extension/src/lib/autofill/*` (драйверы react-select и списков Workday), `entrypoints/ats-driver.content.ts`, `packages/autofill/src/*` (классификация полей). `src/lib/ats-hosts.ts` — шаблоны хостов ATS. Извлечение вакансий: `apps/web/src/server/extract/*` (встроенные доски Greenhouse по `gh_jid`, JSON-LD JobPosting). |
| [vesaias/JobNavigator](https://github.com/vesaias/JobNavigator) (197★, Python + MV3 JS) | MIT | Как достать **внешнюю ссылку Apply на LinkedIn**: обычная страница её больше не отдаёт, только внутренний API `voyager/api/jobs/jobPostings/{id}` (`applyMethod.*.companyApplyUrl`, `OffsiteApply`/`OnsiteApply`). Это против правил LinkedIn, мы не используем. Полезно: сбор ID вакансий из списка LinkedIn (`data-occludable-job-id`), нормализация URL от трекинговых параметров (`_shared/dedup.py`), правило «та же роль, перевыложена» (`_shared/same_role.py`). |
| [AhmadHassan-BTed/FormFilla](https://github.com/AhmadHassan-BTed/FormFilla) (4.6k★, TS MV3, молодой) | MIT | Детерминированное автозаполнение без LLM: адаптеры `src/content/adapters/{greenhouse,lever,workday}.ts`, `fill/native-setter.ts` (ввод значений, который видит React), `matching/assignment.ts`, `dom/repeated-block.ts` (повторяющиеся блоки опыта и образования). |

## Публичные API досок вакансий (из ats-scrapers)

- Greenhouse: `boards-api.greenhouse.io/v1/boards/{slug}/jobs?content=true`
- Lever: `api.lever.co/v0/postings/{slug}?mode=json` (ЕС: `jobs.eu.lever.co`)
- Ashby: `api.ashbyhq.com/posting-api/job-board/{slug}?includeCompensation=true`
- Workday: `POST {co}.{wdN}.myworkdayjobs.com/wday/cxs/{co}/{site}/jobs` с `{"searchText": ...}`.
  Node fetch получает 429, curl проходит. У нас запрос идёт из браузера (в обычном Chrome ответили 5 досок из 5, в
  headless Chromium одна), а если доска отказала, через curl в companion.
- SmartRecruiters: `api.smartrecruiters.com/v1/companies/{slug}/postings[/{id}]`
- Workable: `apply.workable.com/api/v1/widget/accounts/{slug}`, `/api/v2/accounts/{slug}/jobs/{shortcode}`
- Recruitee: `{slug}.recruitee.com/api/offers`
- Teamtailor: `{slug}.teamtailor.com/jobs.rss`
- Personio: `{slug}.jobs.personio.com/search.json`

Списки шаблонов URL систем подбора: `ats-scrapers/src/ats_scrapers/resolve.py` (самый полный),
`career-ops/ats-vendor.mjs` (компактная таблица хостов), `offeros/.../ats-hosts.ts` (для манифеста MV3).
Набор данных: Hugging Face `latmay/ats-career-page-urls` (CC BY 4.0).

## По темам

**Извлечение вакансий.** [speedyapply/JobSpy](https://github.com/speedyapply/JobSpy) (4.8k★, MIT, Python):
гостевые эндпоинты LinkedIn (`/jobs-guest/jobs/api/seeMoreJobPostings/search`, `/jobs/view/{id}`),
Indeed. Запасной вариант на стороне сервера; внешнюю ссылку Apply не отдаёт; против правил LinkedIn.

**Автозаполнение форм.** Кроме offeros и FormFilla: berellevy/job_app_filler (Workday, BSD-3, заброшен
с 02.2025), Br1an67/OpenJobAutofill (MIT, последний коммит 05.2026). feder-cr/Jobs_Applier_AI_Agent
(AIHawk, MIT, 32.6k★) сам отправляет отклики через Firefox и продвигает платный ключ: брать нечего,
и это самый рискованный подход по правилам площадок. Pickle-Pixel/ApplyPilot: AGPL, неактивен.

**Резюме и docx.**
- [dealfluence/adeu](https://github.com/dealfluence/adeu) (MIT, есть Node): .docx → Markdown для модели и
  обратно правки как исправления Word (`w:ins`/`w:del`). Кандидат для следующего шага: переписывание
  формулировок опыта по ключевым словам.
- kklimuk/docx-cli (`bun-docx`, MIT): замена фраз с записью исправлений, принять/отклонить (нужен Bun).
- JSv4/Python-Redlines (MIT): исправления через сравнение двух документов.
- dolanmiu/docx (MIT): только генерация, без исправлений.
- srbhr/Resume-Matcher (29k★, Apache-2.0): идеи промптов. sunnypatell/ats-screener (MIT): как 6 ATS
  разбирают и оценивают резюме.
- xitanggg/open-resume: AGPL, заброшен.

**Gmail и трекинг (для следующей версии).**
- DaKheera47/job-ops (4.2k★, **Commons Clause**: только идеи): хороший поисковый запрос Gmail
  (ключевые слова темы + адреса отправителей ATS) и маршрутизация письма к отклику через LLM со схемой
  `{job, confidence, stage: interview/offer/rejection}` — лучший образец для нашей связки писем с вакансиями.
- [brockamer/findajob](https://github.com/brockamer/findajob) (MIT): отпечатки отправителей ATS
  (`us.greenhouse-mail.io`, `hire.lever.co`, `myworkday.com`, `ashbyhq.com`…) и около 14 фраз отказа
  (`rejection_detector/patterns.py`), `gmail_imap.py`.
- Gsync/jobsync (MIT, TS): модель данных трекера.

**Не брать код:** AGPL (open-resume, ApplyPilot, AienTech/dossier, olyaiy/resume-lm), Commons Clause
(job-ops, rishilahoti/ashby-job-scraper). Скилл docx от Anthropic лицензирован только для сервисов Anthropic.
