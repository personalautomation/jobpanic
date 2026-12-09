import { expect, it } from 'vitest';
import { plain } from '../../shared/hirify.ts';
import { textOfPage } from './hirify-vacancy.ts';

it('reads a page without a DOM: its <main> by blocks, scripts and styles out, the title from <h1>', () => {
  const html = '<html><head><style>.a{}</style></head><body><nav>Menu</nav><main><h1>Senior <b>PM</b></h1><script>var x=1</script><p>Lead &amp; deliver.</p><ul><li>Jira</li><li>Scrum</li></ul><div>Эта вакансия в архиве</div></main></body></html>';
  const { title, text } = textOfPage(html);
  expect(title).toBe('Senior PM');
  expect(text).not.toMatch(/Menu|var x|\.a\{/);
  expect(text).toMatch(/Lead & deliver\./);
  expect(text).toMatch(/Jira\nScrum|Jira[\s\S]*Scrum/);
  expect(text).toMatch(/Эта вакансия в архиве/);
});

it('plain keeps the lines of a text of the API', () => {
  expect(plain('<p>R&amp;D &gt; 3 years!</p><ul><li>Jira</li></ul>')).toBe('R&D > 3 years!\n\n- Jira');
});
