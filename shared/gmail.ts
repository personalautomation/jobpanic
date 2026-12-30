import { tr } from './i18n.ts';

/** The user's own access to Gmail (docs/mail.md, "Gmail with an API key"), as the settings show it; the keys stay with the companion. */
export interface GmailStatus {
  /** `no-setup`: no Google client yet; `signed-out`: one is kept, no access given; `ready`: `email` is the mailbox. */
  state: 'no-setup' | 'signed-out' | 'ready';
  email?: string;
}

/** Where Gmail is connected, as every "not connected" of the companion says it. */
export const gmailPlace = (): string => tr(PLACES[0], PLACES[1]);
const PLACES = ['Настройки → Доступ → Gmail', 'Settings → Access → Gmail'] as const;
/** The text says that Gmail is not connected (or its access is over), whatever is around it: the page then offers to connect it. */
export const needsGmail = (text: string): boolean => PLACES.some((p) => text.includes(p));
