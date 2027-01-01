# Telegram (plan: `~/.claude/plans/jobpanic-telegram.md`; the user's decisions, 2026-12-02)
Only official code or our own: Telegram's TDLib, built from its sources at a pinned commit (`companion/tg-bridge/build.sh`,
into `~/.local/lib/jobpanic/`), and our `companion/tg-bridge/tg-bridge.c`: JSON lines in and out, and the allowlist of
TDLib requests (login, reading, `sendMessage` with `inputMessageDocument` only). Never a third-party Telegram library or
wrapper, never the Bot API: the recruiter must see the user, not a bot (no Premium either). Never `openChat`, and
`viewMessages` (a "read" mark) only in the chat of Hirify's bot, in one shape, checked by the bridge itself (the Hirify queue, docs/hirify.md). The companion (`companion/src/telegram.ts`, the only user of the bridge; it writes each
request as `{"@type", "@extra", ...}` in that order) starts it for a login or a job and closes it after 5 minutes idle.
The session (`~/.local/share/jobpanic/tdlib`) and api_id/api_hash (`~/.config/jobpanic/telegram.json`) never go to the browser.
Login in the settings (`lib/TelegramSettings.tsx`, `/telegram/status|login|logout`).
The one write (`companion/src/telegram-send.ts`, `/sessions/:id/telegram/send`): after "Принять все правки", "✈ Send in
Telegram" (`lib/TelegramSend.tsx`) sends ONE message, the resume file with the caption of `rules/telegram-message.json`
(by `vacancy.language`; `{position}` = the application's title (the user may have corrected it), else the analysis's, a link to the vacancy (`vacancyLink`, below), shown so in the panel too; "a" or "an" before it by its first word, `withArticle`, in the user's own template and the e-mail's too), to each ticked contact once
(`telegram.sent` in the application; one Telegram did not confirm is `unconfirmed`, not ticked by itself, sent again only on
the user's tick), from the user's account, never to a channel (refused by the companion too); one that went out marks the
application sent (as its button). Only private chats are ticked at first.
Under the caption the panel shows the correspondence there is already with the private contacts offered (the user's request, 2026-12-25;
`Correspondence` in `lib/TelegramSend.tsx`, `/sessions/:id/telegram/with`): the latest 40 messages of each chat, whatever vacancy they are about,
read once the contacts are known and again after a sending; reading only, nothing saved; a line says it is being read, then, without any correspondence, nothing.
A sending or a draft that failed after the user went on to another vacancy is told by a dialog (`tell`), and so is one that
reached only some of the contacts, or one of them unconfirmed (the Hirify window then goes on to the next vacancy by itself, and a tab
opened from it closes). So one goes at a time: while a message, a letter or a draft is on its way, the other's buttons are off (the user's decision, 2026-12-27).
Contacts come from the analysis (`contacts`, step C in `rules/ats-text.md`: `apply` or `other`) and count only when in the
vacancy's text, or are linked by hand on the vacancy's page (`telegram.contacts`); invite links are none.
Linked by themselves (the user's decision, 2026-12-02; `autoTelegram`): only a contact to apply to (`apply`) in the text of one of the
vacancy's analyses that is in the vacancy's text, and one Hirify gave (`hirify.json`); all others only by hand. They are offered for
sending and their messages shown like those linked by hand; one unlinked on the page is kept in `telegram.removed`, never linked or offered again. Every sending, done, failed or refused, is an audit line (channel telegram).
E-mail: next to it, "✉ Draft in Gmail" makes ONE Gmail DRAFT, and "📨 Send" (the user's decision, 2026-12-04: the text is shown, so the
user can judge it) sends that letter at once (`send_message`, `/sessions/:id/email/send`; audited as `send`, channel gmail; it marks the
application sent, as Telegram's does; an address gets it once, refused after; once a letter is sent, the panel offers no e-mail buttons, addresses, letter text or drafts, only the letter sent (its link when the connector gave one): the user's decision, 2026-12-17). Before either, and before Telegram's, once their checks passed, the resume open in Word is saved and closed (`saveAndClose`); when Word cannot save it, nothing is sent and the panel shows why.
With an API key no model makes these calls: `gmail-api.ts` builds the letter, signature and quote itself and reads the attached file from the same reference (docs/mail.md); what follows about the connector is the subscription's.
The draft (`companion/src/mail-draft.ts`, `/sessions/:id/email/draft`, connector tool `create_draft` alone in its run), to the ticked
addresses (the letter sent the same way, its tool `send_message`) of the analysis's `contacts` to apply to (`apply`; one for privacy requests, questions or press, or one the model was unsure about, is not offered: the user's decision, 2026-12-08, a recruiter it missed is written to from Gmail) that are written whole in the vacancy's text (also as "jobs (at) acme.com", `unmasked`), and those linked by hand (never one unlinked, `emailsRemoved`), all ticked at first: the resume
attached by a file reference (`sha256:<hash>:<path>`, filled in by Claude Code: its bytes never pass through the model; only a file in
claude -p's own folder is attached, so a copy goes there for the call), the
text of `rules/email-message.json` by `vacancy.language` (the title as in the caption; a letter offering the job is answered in its thread, `rules/email-reply.json`, see docs/hirify.md), the user's signature. The subject is the one the vacancy asks for (`contacts[].subject`, step C; the user's decision, 2026-12-22) when the addresses offered have one between them, not by the ticks, so that what the panel shows is what goes; else the template's; a reply to an offer keeps "Re: …". One draft is asked for, so
every `create_draft` call of the run is it (the user's decision: the model retypes the text): the one that made it is journaled with the
recipients it really used (to, cc, bcc), any other as unasked; when none made it, one whose answer never came (it may have gone) before a refused one. Listed as `emailDrafts` in the application
(a letter sent with `sent: true`); audited (channel gmail, action draft or send, done or failed or refused). A draft marks nothing: the
letter the user sends from it is found by the mail check.
The link in the caption and the letter (`vacancyLink`) is the vacancy's in the company's own system (its site or ATS, `onCompanySite`; the user's rule,
2026-12-26: always), whichever link is the main one; without one the panel warns above the buttons, says what goes instead (Hirify's, LinkedIn's; nothing for a letter offering the job, or for LinkedIn's feed or another list of it, `isNoPosting`)
and takes a link, kept among the vacancy's addresses (refused when another vacancy has it, but for the one sent before a new application: `addressElsewhere`). The link goes without what is the user's own
(`shareable`: the Google account, `utm_…`, all of LinkedIn's but the job); a draft keeps the link it was made with (`link`), and one with another is said.
Under the letter the panel shows the letters there are already with the vacancy's addresses, whatever vacancy they were about (the user's
request, 2026-12-26; `correspondence` in mail-draft.ts, `/sessions/:id/email/with`: a search only, nothing saved), and warns when the user has answered
this very letter offering the job: a recruiter sends the same one again and again. Gmail gives up to 5 letters a thread: when the offer's has more, the panel says that an answer may be missing. It does not hold up the sending.
Chats are linked by hand and their latest messages shown on the vacancy's page (docs/dashboard.md); the mail check reads the vacancies' chats for refusals and interviews (docs/mail.md). Next (the plan): saving them to the folder.
A LinkedIn post without any way to apply (no contact, no link to the vacancy or a form): its author is written to by hand, so the panel shows
«Сообщение автору поста» under the answers, with a copy button and its length (the user's request, 2026-12-29). The analysis writes it
(`direct_message`, step F in `rules/ats-text.md`), at no extra call and without the companion: in the post's language, under 280 characters,
for LinkedIn's 300 of the note in a request to connect (`DIRECT_MESSAGE_MAX`; a longer one is shown whole, its length in red). Not shown
when the role is not mine; an analysis made before has none until ↻. JobPanic sends nothing on LinkedIn.
