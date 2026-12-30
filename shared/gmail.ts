/** The user's own access to Gmail (docs/mail.md, "Gmail with an API key"), as the settings show it; the keys stay with the companion. */
export interface GmailStatus {
  /** `no-setup`: no Google client yet; `signed-out`: one is kept, no access given; `ready`: `email` is the mailbox. */
  state: 'no-setup' | 'signed-out' | 'ready';
  email?: string;
}
