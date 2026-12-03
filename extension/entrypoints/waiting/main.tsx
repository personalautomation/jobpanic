// The tab of a Hirify original while Hirify reveals it (`openOriginalTab`): a page of ours, not about:blank, so that a
// click on the icon here opens the panel instead of turning the tab into the dashboard.
import { tr } from '../../../shared/i18n.ts';
import { mount } from '../../lib/mount.tsx';

mount(
  <div className="muted" style={{ padding: 24 }}>
    <p>{tr('Вкладка для оригинала вакансии из Hirify: панель JobPanic справа раскрывает ссылку и переходит по ней; что нашлось, показано там.', 'The tab for the original of a Hirify vacancy: the JobPanic panel on the right reveals the link and follows it; what was found is shown there.')}</p>
    <p>{tr('Если панели нет, нажмите на иконку JobPanic.', 'If there is no panel, click the JobPanic icon.')}</p>
  </div>,
);
