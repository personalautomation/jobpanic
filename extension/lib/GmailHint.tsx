import { needsGmail } from '../../shared/gmail.ts';
import { tr } from '../../shared/i18n.ts';
import { ON_PHONE } from './platform.ts';

/** An error of the mail as it is; when it says that Gmail is not connected (the provider `api`), with the button that leads to connecting it. */
export function MailError({ text }: { text: string }) {
  return (
    <>
      {text}
      {needsGmail(text) && !ON_PHONE && (
        <>
          {' '}
          <button type="button" onClick={() => void browser.tabs.create({ url: `${browser.runtime.getURL('/options.html')}#access` })}>✉ {tr('Подключить Gmail', 'Connect Gmail')}</button>
        </>
      )}
    </>
  );
}
