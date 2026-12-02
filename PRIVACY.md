# JobPanic privacy policy

*JobPanic — less effort, less panic.*

**JobPanic collects nothing.** It has no analytics, no telemetry, no accounts and no servers of its own.
Its author never receives your data.

## Where your data is kept

On your own computer only:

- in the browser (the extension's storage and IndexedDB): settings, keys, copies of analyses, waiting marks;
- in your folder (by default `Downloads\JobPanic`), written by the local companion on `127.0.0.1`: analyses,
  vacancy folders, resumes, saved letters, recorded application forms, the problem log.

You can delete any of it at any time: remove the extension and the folder.

## What leaves your computer, and only to services you set up yourself

- **Claude (Anthropic):** the text of the vacancy you analyse, your profile and rules (the prompt), chat
  questions, and, when you check letters, the subjects and texts of those letters. It goes with your own API key or
  your own Claude subscription, under Anthropic's terms.
- **Job sites and applicant tracking systems** (Greenhouse, Lever, Ashby, Workday and others): when the original
  posting is searched for, their public job lists are asked for by the company's name, as any visitor would.
- **Hirify**, only when you enter its key: the vacancy's address, when you ask to open its original. The key is never
  sent anywhere else.
- **Gmail**, only when you ask for it (✉, or the extension's icon or ↻ on a Gmail page): through your own Claude's Gmail connector. Every change made in your
  mailbox (a label, a move to the trash) is written to a local journal you can read (🔍 Mail audit).

## Permissions

- *Read pages* (`<all_urls>`, `activeTab`, `scripting`, `tabs`, `webNavigation`): the vacancy is read from the tab where
  you click the icon. To find its original posting, candidate pages (from company job boards or the web search) are opened
  in background tabs and their text is read to compare it with the vacancy; turn this off in the settings (original
  posting search). Application forms are recorded only in the tab of an open panel. Passwords,
  bank cards, hidden fields and anything in Gmail are never recorded.
- *Side panel, storage, unlimited storage*: to show the analysis and keep its copy in your browser.

## Contact

Questions: open an issue in the project's GitHub repository.
