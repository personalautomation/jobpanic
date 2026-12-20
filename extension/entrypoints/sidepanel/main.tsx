import { mount } from '../../lib/mount.tsx';
import { logProblem } from '../../lib/problems.ts';
import { messageOf } from '../../../shared/problems.ts';
import { openFillTab } from '../../lib/source.ts';
import App from './App.tsx';

// Opened by the companion for the phone (docs/mobile.md «💻 Заполнить на компьютере»): the form's tab first, then this
// page becomes its panel. Its form was prepared already: the phone offers this only for one.
const fill = new URLSearchParams(location.search);
const [url, id, page] = ['fill', 'id', 'page'].map((k) => fill.get(k));
if (url && id && page) {
  void openFillTab(url, id, page).catch((e) => {
    document.body.textContent = messageOf(e);
    void logProblem('form not opened for the phone', e, { sessionId: id });
  });
} else mount(<App />, false);
