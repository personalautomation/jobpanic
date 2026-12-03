// The tab of a Hirify original while Hirify reveals it (`openOriginalTab`): a page of ours, not about:blank, so that a
// click on the icon here opens the panel instead of turning the tab into the dashboard.
import { tr } from '../../../shared/i18n.ts';
import { mount } from '../../lib/mount.tsx';

mount(<p className="muted" style={{ padding: 24 }}>{tr('Открываю оригинал вакансии…', 'Opening the original posting…')}</p>);
