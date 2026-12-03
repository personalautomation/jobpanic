// The tab of a Hirify original while Hirify reveals it (`openOriginalTab`): a page of ours, not about:blank, so that a
// click on the icon here opens the panel instead of turning the tab into the dashboard. When Hirify gave no link the
// tab stays here: then it shows what the reveal gave, as the panel does.
import { useEffect, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { RevealedInfo } from '../../lib/HirifyOriginal.tsx';
import { mount } from '../../lib/mount.tsx';
import { type OriginalOutcome, outcomeKey } from '../../lib/original-job.ts';

const job = new URLSearchParams(location.search).get('job');

function Waiting() {
  const [outcome, setOutcome] = useState<OriginalOutcome | null>(null);
  useEffect(() => {
    if (!job) return;
    const key = outcomeKey(job);
    void browser.storage.session.get(key).then((v) => v[key] && setOutcome(v[key] as OriginalOutcome));
    const changed = (c: Record<string, { newValue?: unknown }>) => c[key]?.newValue && setOutcome(c[key].newValue as OriginalOutcome);
    browser.storage.session.onChanged.addListener(changed);
    return () => browser.storage.session.onChanged.removeListener(changed);
  }, []);
  if (outcome) return <div style={{ padding: 24, maxWidth: 640 }}><RevealedInfo o={outcome} /></div>;
  return (
    <div className="muted" style={{ padding: 24 }}>
      <p>{tr('Вкладка для оригинала вакансии из Hirify: панель JobPanic справа раскрывает ссылку и переходит по ней; что нашлось, показано там.', 'The tab for the original of a Hirify vacancy: the JobPanic panel on the right reveals the link and follows it; what was found is shown there.')}</p>
      <p>{tr('Если панели нет, нажмите на иконку JobPanic.', 'If there is no panel, click the JobPanic icon.')}</p>
    </div>
  );
}

mount(<Waiting />);
