# Quick start · Быстрый старт

[English](#english) · [Русский](#русский)

## English

JobPanic analyses a job vacancy against your profile, picks and tailors your resume, and tracks the application and its
letters. It is a Chrome extension; a small local program, the companion, adds Word, Gmail, Telegram and the application
folders. Nothing is collected: your data stays on your computer (see [PRIVACY.md](https://github.com/personalautomation/jobpanic/blob/main/PRIVACY.md)).

### 1. Install
- **Extension only** (the analysis, the chat, the history): download `jobpanic-extension-<version>.zip` from the
  [releases](https://github.com/personalautomation/jobpanic/releases) and unzip it (or build it: `cd extension && npm install
  && npm run build`, the folder is `extension/.output/chrome-mv3`). Open `chrome://extensions`, turn on the developer
  mode, "Load unpacked", pick that folder. You need an Anthropic API key
  ([console.anthropic.com](https://console.anthropic.com)).
- **With the companion** (resumes in Word, Gmail, Telegram, the Claude subscription instead of a key): today it runs in
  WSL on Windows; see [Install](https://github.com/personalautomation/jobpanic/wiki/Install) for the steps.

### 2. The setup wizard
It opens by itself after the install (later: settings → Start → "Setup wizard"):
1. **Language** of the interface and of the model's justifications.
2. **Access**: the API key or the subscription; the companion's address and its check.
3. **About you**: your profile (experience, strengths, city, languages, the minimum pay), which roles are yours, and
   your answers for application forms (name, contacts, the right to work, pay, notice…: forms of vacancies scoring above 50, and of those you apply to, are prepared from them; the required fields, the pay, the address, the start date, the phone with its country code, education, gender, orientation, race and veteran status are filled in, the others get a button “✍ Insert”).
4. **Questions to a vacancy**: filters ("fits or not") and strengths ("what makes it a strong fit"). The built-in ones are
   the author's: adapt them, add yours, remove the rest. Each question is a line in the panel.
5. **Resumes**: one template per master resume (a folder with one `.docx` in the master resume folder).

Everything is kept in `<applications root>\config\jobpanic.json` and in the browser; export it on the Start tab.

### 3. Every day
1. Open a vacancy's page and click the JobPanic icon: the side panel shows the analysis.
2. Red line: a filter failed. Orange: strict answer, but you may apply anyway. The ring by the title: the overall score.
3. Click the resume's line: a copy of the master resume for this vacancy opens in Word with tracked changes.
4. Mark "Application sent": the vacancy goes to the dashboard (the JobPanic icon on an empty tab; ☰ in the panel is the
   history of analyses), and the mail check finds its letters.
5. Disagree with the model? Select the text and right-click: the disputes are collected to improve the rules.
   Click the rim around the ring to give your own score, in steps of 10; the ring itself opens the breakdown.

## Русский

JobPanic сравнивает вакансию с вашим профилем, выбирает и подгоняет резюме и следит за откликом и письмами о нём. Это
расширение Chrome; небольшая локальная программа, companion, добавляет Word, Gmail, Telegram и папки подач. Ничего не
собирается: данные остаются на вашем компьютере (см. [PRIVACY.md](https://github.com/personalautomation/jobpanic/blob/main/PRIVACY.md)).

### 1. Установка
- **Только расширение** (анализ, чат, история): скачайте `jobpanic-extension-<версия>.zip` в
  [релизах](https://github.com/personalautomation/jobpanic/releases) и распакуйте (или соберите: `cd extension && npm
  install && npm run build`, папка — `extension/.output/chrome-mv3`). Откройте `chrome://extensions`, включите режим
  разработчика, «Загрузить распакованное», выберите эту папку. Нужен ключ Anthropic API
  ([console.anthropic.com](https://console.anthropic.com)).
- **С companion** (резюме в Word, Gmail, Telegram, подписка Claude вместо ключа): пока работает в WSL на Windows; шаги в
  [Установке](https://github.com/personalautomation/jobpanic/wiki/Установка).

### 2. Мастер настройки
Открывается сам после установки (потом: настройки → «Начало» → «Мастер настройки»):
1. **Язык** интерфейса и обоснований модели.
2. **Доступ**: ключ API или подписка; адрес companion и его проверка.
3. **О себе**: профиль (опыт, сильные стороны, город, языки, минимальная зарплата), какие роли ваши, и
   ответы для форм заявок (имя, контакты, право на работу, зарплата, срок выхода…: по ним заранее готовятся формы вакансий с баллом выше 50 и тех, на которые вы откликаетесь; обязательные поля, зарплата, адрес, дата начала работы, телефон с кодом страны, образование, пол, ориентация, раса и статус ветерана заполняются сами, у остальных кнопка «✍ Вставить»).
4. **Вопросы к вакансии**: фильтры («подходит или нет») и сильные стороны («чем особенно подходит»). Встроенные — вопросы
   автора: поправьте под себя, добавьте свои, лишние удалите. Каждый вопрос — строка в панели.
5. **Резюме**: шаблон на каждое мастер-резюме (папка с одним `.docx` в папке мастер-резюме).

Всё хранится в `<корневая папка подач>\config\jobpanic.json` и в браузере; выгрузить можно на вкладке «Начало».

### 3. Каждый день
1. Откройте страницу вакансии и нажмите значок JobPanic: справа откроется панель с анализом.
2. Красная строка — фильтр не пройден. Оранжевая — ответ строгий, но подаваться можно. Кольцо у названия — общая оценка.
3. Нажмите на строку резюме: копия мастер-резюме под вакансию откроется в Word с правками в режиме рецензирования.
4. Отметьте «Отклик отправлен»: вакансия попадёт на дашборд (значок JobPanic на пустой вкладке; ☰ в панели — история
   анализов), проверка почты найдёт письма о ней.
5. Не согласны с моделью? Выделите текст и нажмите правую кнопку: несогласия копятся для улучшения правил.
   Нажмите на деление ободка вокруг кольца, чтобы поставить свою оценку с шагом 10; само кольцо открывает расшифровку.
