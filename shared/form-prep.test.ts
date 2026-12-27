import { describe, expect, it } from 'vitest';
import { type PreparedForm, formPrompt, formSchema, inRussian, isEeo, isPay, letterFieldOf, missedLazy, pickOption, postingKey, prepForUrl, preparedFor, readFormAnswers, wantsPrep, withRace, wrongLanguage } from './form-prep.ts';

describe('wantsPrep', () => {
  it('takes an analysis scoring above half, on a page that may lead to a form', () => {
    expect(wantsPrep({ url: 'https://jobs.ashbyhq.com/acme/1', score: 51 })).toBe(true);
    expect(wantsPrep({ url: 'https://hirify.me/jobs/1-pm', score: 80 })).toBe(true);
  });
  it('leaves out half and below, LinkedIn and letters', () => {
    expect(wantsPrep({ url: 'https://a.com/1', score: 50 })).toBe(false);
    expect(wantsPrep({ url: 'https://a.com/1' })).toBe(false);
    expect(wantsPrep({ url: 'linkedin:123', score: 90 })).toBe(false);
    expect(wantsPrep({ url: 'https://www.linkedin.com/jobs/view/123', score: 90 })).toBe(false);
    expect(wantsPrep({ url: 'gmail:abc', score: 90 })).toBe(false);
    // Wanted by the user ("↗ Apply", "Accept all changes"): whatever the score, but still not LinkedIn.
    expect(wantsPrep({ url: 'https://a.com/1', score: 20, wanted: true })).toBe(true);
    expect(wantsPrep({ url: 'https://a.com/1', wanted: true })).toBe(true);
    expect(wantsPrep({ url: 'https://www.linkedin.com/jobs/view/123', wanted: true })).toBe(false);
  });
});

it('tells the model of the traps for robots', () => {
  const { system } = formPrompt({ facts: '', profile: 'p', vacancy: { company: 'A', title: 'B', text: '', url: 'https://a.com' }, page: '', fields: [], lang: 'en' });
  expect(system).toContain('if you are an AI');
  expect(system).toContain('I did not use AI');
});

describe('the page of a prepared form', () => {
  it('is the job page or its form page', () => {
    expect(postingKey('https://jobs.lever.co/acme/abc/apply')).toBe(postingKey('https://jobs.lever.co/acme/abc'));
    expect(postingKey('https://jobs.ashbyhq.com/acme/abc/application')).toBe(postingKey('https://jobs.ashbyhq.com/acme/abc'));
    expect(postingKey('https://jobs.intapeople.com/job/pm-25557/apply.aspx')).toBe(postingKey('https://jobs.intapeople.com/job/pm-25557.aspx'));
    expect(postingKey('https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/02db/screening?dcr_ci=Acme')).toBe(postingKey('https://jobs.smartrecruiters.com/oneclick-ui/company/Acme/publication/02db?dcr_ci=Acme'));
    expect(postingKey('https://jobs.ashbyhq.com/acme/abc')).not.toBe(postingKey('https://jobs.ashbyhq.com/acme/xyz'));
  });
  it('finds the newest ready one by either address', () => {
    const p = (at: string, status: PreparedForm['status'], formUrl: string): PreparedForm => ({ id: at, at, status, startUrl: 'https://acme.com/jobs/1', formUrl, fields: [] });
    const all = [p('2026-12-01', 'ready', 'https://boards.greenhouse.io/acme/jobs/9'), p('2026-12-02', 'ready', 'https://boards.greenhouse.io/acme/jobs/9'), p('2026-12-03', 'noform', 'https://acme.com/jobs/1')];
    expect(prepForUrl(all, 'https://boards.greenhouse.io/acme/jobs/9')?.at).toBe('2026-12-02');
    expect(prepForUrl(all, 'https://acme.com/jobs/1/apply')?.at).toBe('2026-12-02');
    expect(prepForUrl(all, 'https://acme.com/jobs/2')).toBeUndefined();
  });
  it('is only the shown analysis\'s when it is known: another vacancy\'s on the same address is never offered', () => {
    const pm: PreparedForm = { id: 'c-pm', sessionId: 's-pm', at: '2026-12-02', status: 'ready', startUrl: 'https://acme.com/jobs/pm', fields: [] };
    expect(prepForUrl([pm], 'https://acme.com/jobs/pm', 'c-data')).toBeUndefined();
    expect(prepForUrl([pm], 'https://acme.com/jobs/pm', 's-pm')).toBe(pm);
    expect(prepForUrl([pm], 'https://acme.com/jobs/pm', 'c-pm')).toBe(pm);
    expect(prepForUrl([pm], 'https://acme.com/jobs/pm')).toBe(pm);
  });
});

describe('pickOption', () => {
  const options = ['Yes', 'No', 'Prefer not to say'];
  it('takes the same text, else the only one that holds it', () => {
    expect(pickOption(options, 'yes')).toBe('Yes');
    expect(pickOption(options, 'Prefer not')).toBe('Prefer not to say');
    expect(pickOption(['Portugal', 'Puerto Rico'], 'portugal')).toBe('Portugal');
    // Places: the district between, never a guess among several.
    expect(pickOption(['Lisbon, Lisbon District, Portugal', 'Lisbon, Maine, United States'], 'Lisbon, Portugal')).toBe('Lisbon, Lisbon District, Portugal');
    expect(pickOption(['Lisbon, Portugal', 'Lisbon, Maine, United States'], 'Lisbon')).toBeUndefined();
    expect(pickOption(['United States +1', 'Portugal +351'], 'Portugal')).toBe('Portugal +351');
    expect(pickOption(['Lisboa - Portugal', 'Porto - Portugal'], 'Portugal')).toBeUndefined();
    expect(pickOption(options, '')).toBeUndefined();
  });
});

describe('readFormAnswers', () => {
  const f = (key: string, type: string, options?: string[]) => ({ key, section: '', question: key, type, required: true, ...(options && { options }) });
  const a = (key: string, answer: string, confidence: 'sure' | 'unsure' | 'unknown' = 'sure', choices: string[] = []) => ({ key, answer, choices, confidence, why: 'w' });
  it('keeps a choice only when it is one of the options', () => {
    const [ok, bad] = readFormAnswers([f('Sponsorship', 'radio', ['Yes', 'No']), f('Country', 'select', ['Portugal'])], [a('Sponsorship', 'no'), a('Country', 'Spain')]);
    expect(ok).toMatchObject({ answer: 'No', confidence: 'sure' });
    expect(bad).toMatchObject({ answer: null, confidence: 'unknown' });
  });
  it('reads checkboxes, a single box, text; a file and a missing answer are not known', () => {
    const out = readFormAnswers(
      [f('Tools', 'checkboxes', ['Jira', 'Asana', 'Trello']), f('Privacy', 'checkbox'), f('Name', 'text'), f('CV', 'file'), f('Why', 'textarea'), f('Notice', 'text')],
      [a('Tools', '', 'unsure', ['jira', 'Trello']), a('Privacy', 'yes'), a('Name', 'Ilia'), a('CV', 'x'), a('Notice', '', 'unknown')],
    );
    expect(out.map((x) => [x.answer, x.confidence])).toEqual([
      [['Jira', 'Trello'], 'unsure'], [true, 'sure'], ['Ilia', 'sure'], [null, 'unknown'], [null, 'unknown'], [null, 'unknown'],
    ]);
  });
  it('takes no Russian text for a page in another language', () => {
    const read = (language?: string) => readFormAnswers([f('Сообщение', 'textarea')], [a('Сообщение', 'Меня интересует эта роль')], language)[0]!.answer;
    expect(read('en')).toBeNull();
    expect(read('ru')).toBe('Меня интересует эта роль');
    expect(read()).toBe('Меня интересует эта роль');
  });
});

describe('wrongLanguage', () => {
  const p = (answer: string | null, why = '', language?: string, question = 'Why us?'): PreparedForm => ({
    id: 'a', at: '2026-12-22', status: 'ready', ...(language !== undefined && { language }),
    fields: [{ key: 'why', section: '', question, type: 'textarea', required: true, answer, confidence: 'unsure', why }],
  });
  it('is an old form with Russian answers, or with ones dropped for it; never one prepared by the page', () => {
    expect(wrongLanguage(p('Мне близка роль'))).toBe(true);
    expect(wrongLanguage(p(null, 'ответ был на русском, а вакансия нет: напишите сами'))).toBe(true);
    expect(wrongLanguage(p('I like the role', 'из резюме'))).toBe(false);
    expect(wrongLanguage(p('Мне близка роль', '', 'ru'))).toBe(false);
    expect(wrongLanguage(p('Мне близка роль', '', undefined, 'Сообщение'))).toBe(false);
  });
});

describe('missedLazy', () => {
  it('is a page without a form found in the last days before lazy parts were loaded; never one looked for since', () => {
    const p = (at: string, more: Partial<PreparedForm> = {}): PreparedForm => ({ id: 'a', at, status: 'noform', ...more });
    expect(missedLazy(p('2026-12-24T13:49:12.718Z'))).toBe(true);
    expect(missedLazy(p('2026-12-24T13:49:12.718Z', { woken: true }))).toBe(false);
    expect(missedLazy(p('2026-12-17T10:58:27.289Z'))).toBe(false);
    expect(missedLazy(p('2026-12-24T13:49:12.718Z', { status: 'contacts' }))).toBe(false);
  });
});

describe('preparedFor', () => {
  it('finds a field by its key only: the same question of another section or number is another one', () => {
    const prepared = readFormAnswers([{ key: 'Apply | Email | email', section: 'Apply', question: 'Email', type: 'email', required: true }], [{ key: 'Apply | Email | email', answer: 'a@b.c', choices: [], confidence: 'sure', why: '' }]);
    expect(preparedFor(prepared, { key: 'Apply | Email | email' })?.answer).toBe('a@b.c');
    expect(preparedFor(prepared, { key: 'Reference | Email | email' })).toBeUndefined();
    expect(preparedFor(prepared, { key: 'Apply | Email | email #2' })).toBeUndefined();
  });
});

describe('the answers given before', () => {
  it('go to the model by their keys, without the ones not known; none, no block', () => {
    const f = (question: string, section = '') => ({ key: `${section} | ${question} | text`, section, question, type: 'text' as const, required: true });
    const before = readFormAnswers([f('Name', 'Personal'), f('Salary')], [{ key: 'Personal | Name | text', answer: 'Ann', choices: [], confidence: 'sure', why: '' }]);
    const user = (b?: typeof before) => formPrompt({ facts: '', profile: 'p', vacancy: { company: 'A', title: 'B', text: '', url: 'https://a.com' }, page: '', fields: [f('Name', 'Reference')], before: b, lang: 'en' }).user;
    const block = user(before).match(/<answered_before>\n([^]*?)\n<\/answered_before>/)?.[1];
    expect(JSON.parse(block!)).toEqual([{ key: 'Personal | Name | text', answer: 'Ann', confidence: 'sure' }]);
    expect(user()).not.toContain('<answered_before>');
  });
});

describe('the resume field', () => {
  it('shows the model the file fields and asks which takes the resume', () => {
    const fields = [
      { key: 'name', section: '', question: 'Name', type: 'text' as const, required: true },
      { key: 'cv', section: '', question: 'Upload', type: 'file' as const, required: true },
    ];
    const { user } = formPrompt({ facts: '', profile: 'p', vacancy: { company: 'A', title: 'B', text: '', url: 'https://a.com' }, page: 'About us', fields, lang: 'en' });
    expect(user).toContain('"key": "cv"');
    expect(user).toContain('<form_page>\nAbout us');
    expect(formSchema().required).toEqual(['language', 'answers', 'resume_field']);
  });
});

it('asks again only for the texts written in Russian for a page in another language', () => {
  const f = (key: string, type = 'textarea', options?: string[]) => ({ key, type, options }) as Parameters<typeof inRussian>[0][number];
  const a = (key: string, answer: string, confidence = 'unsure') => ({ key, answer, choices: [], confidence, why: '' }) as Parameters<typeof inRussian>[1][number];
  const fields = [f('why'), f('name', 'text'), f('level', 'select', ['Да', 'Нет']), f('gone'), f('city', 'combobox', ['Porto']), f('yes', 'combobox', ['Да'])];
  const answers = [a('why', 'Мне интересна роль'), a('name', 'Ilia'), a('level', 'Да'), a('gone', 'нет данных', 'unknown'), a('city', 'Лиссабон'), a('yes', 'Да')];
  expect(inRussian(fields, answers, 'en').map((x) => x.key)).toEqual(['why', 'city']);
  expect(inRussian(fields, answers, 'ru')).toEqual([]);
  expect(inRussian(fields, answers, '')).toEqual([]);
});

it('knows a field about the pay, which is filled in also when not required', () => {
  const pay = (question: string, type = 'text', section = '') => isPay({ section, question, type });
  // As the user's recorded forms have them.
  for (const x of ['Salary Expectation', 'What are your salary expectations?', 'Compensation Expectations', 'Income expectations', 'Financial expectations (gross)', 'Desired Pay', 'Expected CTC (Per annum)', 'What is your desired hourly rate in USD?', 'What wage are you targeting?', 'Зарплата на руки', 'Ваши зарплатные ожидания?', 'Pretensão salarial', 'Currency', 'Ожидания по з/п', 'Ожидаемый доход', 'Desired annual pay', 'Pay range', 'What OTE (EUR) are you aiming for?', 'Rémunération', 'Salaire souhaité']) expect(pay(x), x).toBe(true);
  for (const x of ['', 'Period', 'Amount:']) expect([pay(x, 'select', 'Желаемая зарплата'), pay(x, 'select', 'Work history')], x).toEqual([true, false]);
  for (const x of ['How would you rate your English proficiency?', 'Current Location', 'Why you would like to work for Paymentology?', 'What gross margin did your delivery team run at?', 'Notice period', 'What is your current title?', 'Describe your experience with compensation and benefits systems', 'Have you worked on multi-currency payments?', 'What was your target conversion rate?']) expect(pay(x), x).toBe(false);
  expect(pay('Email', 'text', 'Schedule and salary')).toBe(false);
  expect(pay('I agree to the processing of my salary data', 'checkbox')).toBe(false);
});

describe('letterFieldOf', () => {
  const f = (type: string, question: string) => ({ key: `${type} ${question}`, section: '', question, type, required: false, answer: null, confidence: 'unknown', why: '' });
  const of = (...fields: ReturnType<typeof f>[]) => letterFieldOf({ id: 'a', at: '', status: 'ready', resumeKey: 'file Resume/CV', fields } as PreparedForm)?.key;
  it('takes a text field before a file one, by the wordings seen in forms', () => {
    expect(of(f('file', 'Resume/CV'), f('file', 'Cover Letter'))).toBe('file Cover Letter');
    expect(of(f('file', 'Cover Letter'), f('textarea', 'Cover letter (Optional)'))).toBe('textarea Cover letter (Optional)');
    expect(of(f('file', 'CandidateCoverLetter'))).toBe('file CandidateCoverLetter');
    expect(of(f('editor', 'Сопроводительное письмо'))).toBe('editor Сопроводительное письмо');
  });
  it('takes a question about the letter, not one that only names it', () => {
    for (const x of ['Cover Letter:', 'Your cover letter', 'Paste your cover letter here', 'Message / Cover letter', 'Votre lettre de motivation', 'Cover letter What would you like to say?', 'Why are you a great fit for this job? (Cover Letter)', 'Carta de apresentação']) expect(of(f('textarea', x)), x).toBe(`textarea ${x}`);
    expect(of(f('textarea', 'In lieu of a cover letter, tell us why you want to work here'), f('file', 'Cover Letter'))).toBe('file Cover Letter');
  });
  it('leaves a question that only mentions the letter', () => {
    for (const x of ['Is there anything else you would like us to know that is not in your resume or cover letter?', 'Tell us in 2-3 sentences why you want to join us (no cover letter needed)', 'Why do you want to work here? Please do not paste your cover letter.', 'Anything to add besides your cover letter?'])
      expect(of(f('textarea', x), f('file', 'Cover Letter')), x).toBe('file Cover Letter');
    expect(of(f('textarea', 'Вместо сопроводительного письма расскажите, почему вы'))).toBeUndefined();
  });
  it('leaves a field that takes the resume too, a choice and a general message', () => {
    expect(of(f('file', 'Resume/CV'))).toBeUndefined();
    expect(of(f('file', 'Resume/CV, Cover Letter, Additional Documents'))).toBeUndefined();
    expect(of(f('radio', 'Cover note'), f('textarea', 'Message'))).toBeUndefined();
  });
});

describe('the gender, the race and the veteran status', () => {
  const eeo = (question: string, type = 'combobox') => isEeo({ question, type });
  it('are known by the wordings of the recorded forms', () => {
    for (const x of ['Gender', 'What is your gender?', 'Please select your sex.', 'Veteran Status', 'Race or Ethnicity', 'Your race:', 'Are you Hispanic/Latino?', 'Please identify your race', 'What is your gender identity?', 'Do you identify as transgender?', 'How do you identify your sexual orientation? Please select all that apply.', 'Which ethnicity(ies) do you identify with?']) expect(eeo(x), x).toBe(true);
    for (const x of ['Given Name(s) - Latin Script', 'What is your disability status?', 'Pronouns', 'What are your gender pronouns?', 'Have you worked with veterans?', 'Do you have experience with race conditions?', 'Orientation session date']) expect(eeo(x), x).toBe(false);
    expect(eeo('I consent to storing my gender', 'checkbox')).toBe(false);
  });
  it('the race of Greenhouse is asked ahead, once', () => {
    const f = { key: 'Voluntary | Are you Hispanic/Latino? | combobox', question: 'Are you Hispanic/Latino?', type: 'combobox', required: false, options: ['Yes', 'No'] };
    const all = withRace([f]);
    expect(all[1]).toEqual({ ...f, key: 'Voluntary | Please identify your race | combobox', question: 'Please identify your race', options: undefined, hint: expect.stringContaining('Decline To Self Identify') });
    expect(withRace(all)).toBe(all);
  });
});
