# JobPanic privacy policy

*JobPanic — less effort, less panic.*

**JobPanic collects nothing.** It has no analytics, no telemetry, no accounts and no servers of its own.
Its author never receives your data.

## Where your data is kept

On your own computer only:

- in the browser (the extension's storage and IndexedDB): settings, keys, copies of analyses, waiting marks;
- in your folder (by default `Downloads\JobPanic`), written by the local companion on `127.0.0.1`: analyses,
  vacancy folders, resumes, the problem log, the log of times (`logs\perf.jsonl`: how long each step took, to find what is
  slow; names of steps and sites only, never a vacancy or a letter). Both logs stay there, nobody is sent them;
- in WSL, a copy of the extension's settings the companion needs for the work it does by itself (preparing the Hirify
  queue ahead): the analysis's settings, your Claude API key and your Hirify key (`~/.config/jobpanic/settings.json`),
  readable only by your user;
- in WSL, when you sign in to Telegram: the session (`~/.local/share/jobpanic/tdlib`) and your app's api_id and api_hash
  (`~/.config/jobpanic/telegram.json`), readable only by your user. Never in the browser;
- in WSL, when you connect Gmail with an API key: your Google client's id and secret, the access Google gave it and the mailbox's
  address (`~/.config/jobpanic/gmail.json`), readable only by your user. Never in the browser; "Disconnect" revokes and deletes the access;
- in WSL, the companion's database (`~/.local/state/jobpanic/jobpanic.db`): each vacancy's application (its links,
  analyses, status, notes) and text, the text of each analysed vacancy, the vacancies you removed (kept, hidden), the letters linked to vacancies or kept to be linked (their texts too), the recorded
  application forms (their pages' markup as files in the folder, `forms\`), the state of the letters' check and the journal of changes
  (🔍 Audit), your marks of vacancies without a folder, the Hirify queue's state, each analysis's state (its details, the original posting found, what Hirify revealed) and the template a resume copy was made from; and a copy of it in your Windows Documents folder
  (`Documents\JobPanic\jobpanic.db`; when OneDrive backs Documents up, it is in your OneDrive too).

- when you put the applications folder into your own OneDrive (optional, for editing the resume in Word on your phone):
  OneDrive syncs it to your Microsoft account, as it does any folder of yours. JobPanic sends nothing there itself; it
  only reads, on this computer, where your OneDrive folder is, to give Word the file's address;
- in WSL, only while you move the extension to another folder: everything it keeps in the browser, your keys among them
  (`~/.config/jobpanic/browser-backup.json`, readable only by your user), deleted when the moved extension has taken it;
- on your phone, only when you use JobPanic there (docs/mobile.md): the app's browser storage (IndexedDB), the same
  copies as the extension's, your settings and keys among them (taken from the companion on this computer).

You can delete any of it at any time: remove the extension, the folder, `~/.local/state/jobpanic`, `~/.cache/jobpanic` and `Documents\JobPanic`.

## What leaves your computer

To services you set up yourself:

- **Claude (Anthropic):** the text of the vacancy you analyse, your profile and rules (the prompt), chat questions,
  and, when you check letters, their senders, subjects and texts (and the words of a letter search you type), and the subjects and
  beginnings of the earlier letters with an address your application may go to, and the
  messages of Hirify's bot in Telegram that name no vacancy (its news of your applications, such as a refusal), and
  the messages written to you in the Telegram chats linked to your vacancies (to see a refusal or an invitation). It goes
  with your own API key or your own Claude subscription, under Anthropic's terms.
- **Hirify**, only when you enter its key: the vacancy's address, when you ask to open its original, and the vacancies
  of the Hirify queue (the unread messages of its bot), whose texts the companion reads ahead to analyse them before you
  open the queue; and, when you check your mail, the list of applications you sent through Hirify (which vacancy and its
  stage, to mark your vacancies and to know Hirify's letters); and, when you press "Send the application" for a vacancy
  that Hirify takes on its own platform, that application with the cover letter you read and edited and the Hirify profile you picked (it is written to the
  journal, 🔍 Audit); the list of your profiles there is read when you press "Apply on Hirify". The key goes only to Hirify and to your own companion on
  this computer. The Telegram contacts Hirify gives for a vacancy are kept with its analysis on your computer.
- **Gmail**, only when you ask for it (✉, or the extension's icon or ↻ on a Gmail page), and, once a resume is accepted, a search
  of your earlier letters with the e-mail address the vacancy gives, to show them before you send: through your own Claude's
  Gmail connector (with the subscription), or directly through Google's Gmail API with your own Google login (with an API key: the
  companion asks Google itself, access `gmail.modify`; it also reads your name and signature there for the letters it writes). JobPanic sends a letter only on your click: the application (your resume attached, the text shown
  to you first) as a draft for you to send, or sent at once with "Send". Every change made in your mailbox (a label, a
  move to the trash, a draft, a letter sent) is written to a local journal you can read (🔍 Audit).
- **Telegram**, only when you sign in to it in the settings: directly, with Telegram's own library (TDLib), as your own
  account. JobPanic sends only one kind of message: the application, your resume with a short caption, to a Telegram
  contact the vacancy names or you linked to it, when you press "Send in Telegram". It cannot edit or delete messages,
  mark them as read (except in the chat of Hirify's bot: a vacancy of the Hirify queue you went through is marked read
  there) or join chats. Every sending and "read" mark, and every failed attempt, is written to the same journal (🔍 Audit).
  To link a chat to a vacancy it lists your newest chats, and a vacancy's page reads the latest messages of the chats
  and contacts linked to it, the panel, once the resume is ready to send, those with the people it offers to send it to,
  and the Hirify queue reads the unread messages of Hirify's bot; they are shown on your computer and sent nowhere, except what the mail check reads as letters (to Claude, above): the bot's messages that name
  no vacancy, and the messages written to you in the chats linked to your vacancies.

- **Tailscale**, only when you open JobPanic on your phone (docs/mobile.md): the phone reaches the companion on this
  computer through your own Tailscale network (`tailscale serve`), encrypted end to end between your devices, never
  open to the internet; the companion answers only your own Tailscale login. Tailscale's coordination server sees which
  of your devices connect, not what they send. The pages a vacancy's link leads to, the Hirify API and the job lists are
  then fetched by the companion on this computer for the phone, as the extension fetches them.

By itself, nothing to set up:

- **LinkedIn**, only while the panel is open on its job search: the public page of each vacancy listed is read, without your
  login, to analyse it ahead (its text goes to Claude as any vacancy you analyse). When LinkedIn refuses those and you press
  "Open the vacancies in tabs", they are opened one by one in background tabs with your login, as if you had opened them.
  The newest 200 of these pages, and of the job search itself as you see it, are kept on your computer (`~/.cache/jobpanic/linkedin`), to correct the reading when LinkedIn changes them.

On by default, to find a vacancy's original posting (the setting "Look for the original posting" turns it off):

- **Job sites and applicant tracking systems** (Greenhouse, Lever, Ashby, Workday and others): their public job lists
  are asked for by the company's name (Workday also gets the job title), as any visitor would.
- **Candidate pages** (the vacancy's "apply" link, pages from those job lists or from Claude's web search) are opened in
  background tabs and their text is read to compare it with the vacancy, as if you had opened them.

For a vacancy whose analysis scores above 50, or one you are applying to (not on LinkedIn), its application form is prepared ahead:

- **Hirify**, with its key: the vacancy is revealed (one of the day's reveals) to know where to apply; the reveal is
  kept on your computer.
- **The employer's page** is opened in a background tab, as if you had opened it; its form's questions and
  the text of its page and of those that lead to it are read (its "Apply" button may be pressed to get to the form). Nothing is typed into it and nothing is sent there.
  When you are applying ("Apply", opening the resume, "Accept all changes"), the form is prepared whatever the score; "Apply" on the
  vacancy's page does it in the tab it opens. ✍ in the panel reads the form on the tab you are on and presses nothing there. Whenever a cover letter is put into a form, the button beside its
  file field that lets it be typed ("Enter manually") may be pressed.
- **Claude** gets the form's questions and that text (to answer in the page's language) with your "Answers for application forms", your profile and resumes and the
  vacancy, and, for more fields of the same form (✍), its own earlier answers there, and answers them. The answers are kept in the browser on your computer and in the companion's database
  (for the phone, which shows them to copy), and put into the form only when you open it with the panel; the form is
  never sent by JobPanic.

For a vacancy with a resume made from it and a score (yours, else the model's) of 70 or more, or whose form requires one, or when you press "Write a cover letter", a cover letter is written:

- **Claude** gets your profile, your resumes and the vacancy. The letter is kept as a text file in the vacancy's folder and put into the form open with the
  panel: as text, or as a file after you have seen it and pressed "Attach".

## Permissions

- *Read pages* (`<all_urls>`, `activeTab`, `scripting`, `tabs`, `webNavigation`): the vacancy is read from the tab where
  you click the icon; candidate pages as said above (Hirify's links too, when you click "Open the original" or, in the Hirify window, "Contacts"; a LinkedIn short link, lnkd.in, that Hirify gives is asked
  where it leads, without your LinkedIn cookies).
  Application forms are recorded only in the tab of an open panel. Passwords, bank cards, hidden fields and anything
  in Gmail are never recorded.
- *Observe requests* (`webRequest`): in the tab of an open panel, the requests from 5 seconds before to 30 seconds after
  a press of a form's button are saved with the form, on your computer (address without query values but an operation's name, method, status, size,
  names of form fields and files; never values or answers), to learn later how each site sends an application. Nothing is changed or blocked.
- *Side panel, storage, unlimited storage*: to show the analysis and keep its copy in your browser.
- *Alarms*: every 10 minutes the background looks for new analyses whose form is to be prepared (above), and for a newer build of itself in the folder on your computer.

The phone's own app (optional, `android/`, docs/android.md), installed by you from your companion:
- *Accessibility* (a service you turn on yourself in the phone's settings): it shows ✍ over Chrome; only when you tap it
  does it read the page in front and fill in the form there with the answers prepared on your computer. A long press
  sends what the page shows (its texts, the values in its fields among them) to the companion on your computer, kept
  in its temp folder to improve the filling. Of other apps it sees only which one is in front (to show ✍ over Chrome
  alone), never their content; it sends nothing anywhere else and never sends a form.
- *Network*: only to your companion, through your Tailscale network; whether a VPN is on, to say that Tailscale is off.

## Contact

Questions: open an issue in the project's GitHub repository.
