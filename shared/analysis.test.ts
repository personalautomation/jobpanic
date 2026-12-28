import { describe, expect, it } from 'vitest';
import {
  failedFilters,
  answersFromList,
  farLowPay,
  type AnalysisResult,
  type Answer,
  article, cleanLookingFor,
  missingKeywords,
  pickTemplate,
  postProcess,
  renderLine,
  renderReport,
  visibleQuestions,
  justificationPoints,
  opensByDefault,
  answerOf,
  lineMark,
} from './analysis.ts';
import { setLang } from './i18n.ts';

const yes = (j = 'обоснование', quotes: string[] = []): Answer => ({ answer: 'yes', confidence: 90, justification: j, quotes });
const no = (j = 'обоснование', quotes: string[] = []): Answer => ({ answer: 'no', confidence: 80, justification: j, quotes });

function sample(over: Partial<AnalysisResult['answers']> = {}): AnalysisResult {
  return {
    vacancy: { title: 'Senior PM', company: 'Acme', location: 'Remote EU' },
    answers: { q1: yes(), q2: yes(), q3: yes(), q4: yes('про AI', ['GenAI platform']), q5: no(), q6: no(), q7_crypto: no(), q7_banking: no(), q8: yes(), q9: no('нет флагов'), q10: no(), ...over },
    keywords: ['Jira', 'Agile'],
    looking_for: 'The company is looking for a Senior PM with Jira and Agile.',
  };
}

describe('renderLine', () => {
  it('filters show justification only on no', () => {
    expect(renderLine('q1', yes('x'))).toBe('1. IT ли вакансия (IT или операционная, связанная с IT, включая обучение AI)? **Да** — 90%');
    expect(renderLine('q2', no('офис в Берлине', ['on-site Berlin']))).toBe(
      '2. Можно ли работать удалённо из Португалии, очно из Лиссабона или Remote global? **Нет** — 80%: офис в Берлине «on-site Berlin»',
    );
  });
  it('strengths show justification and quotes only on yes', () => {
    expect(renderLine('q4', yes('про AI', ['GenAI']))).toBe('5. Вакансия с акцентом на AI? **Да** — 90%: про AI «GenAI»');
    expect(renderLine('q5', no('нет'))).toBe('6. Вакансия с акцентом на datawarehouse/BI? **Нет** — 80%');
  });
  it('bolds only the answer word', () => {
    const line = renderLine('q4', yes('про AI'));
    expect(line.match(/\*\*/g)).toHaveLength(2);
  });
});

describe('cleanLookingFor', () => {
  it('"a" or "an" by the sound of the next word', () => {
    const p = 'The company is looking for ';
    for (const [from, to] of [['a AI Lead', 'an AI Lead'], ['a an Engineering Manager', 'an Engineering Manager'], ['a IT Manager', 'an IT Manager'], ['a PM', 'a PM'], ['an Senior PM', 'a Senior PM']])
      expect(cleanLookingFor(p + from)).toBe(p + to);
    for (const w of ['SAP', 'SQL', 'HR', 'MLOps', 'iGaming', 'Outsource', 'E-commerce', 'EU', 'R&D', 'S/4HANA']) expect([w, article(w)]).toEqual([w, 'an']);
    for (const w of ['SaaS', 'UX', 'SAFe', 'RAG', 'European', 'Unity', 'CTO', 'RELEASE', 'BI', 'U.S.', 'Ukrainian', 'SALES', 'LATAM']) expect([w, article(w)]).toEqual([w, 'a']);
  });
  it('removes dashes, quotes, brackets, markdown and links', () => {
    const out = cleanLookingFor('The company is looking for a **PM** — with "Jira" (Cloud) see https://x.io and it’s fine');
    expect(out).toBe("The company is looking for a PM, with Jira Cloud see and it’s fine");
    expect(out).not.toMatch(/[—–"()*]/);
  });
});

describe('cleanLookingFor keeps keywords', () => {
  it('keeps C#, F# and snake_case, drops markdown', () => {
    const out = cleanLookingFor('## The company is looking for a **dev** with C#, F# and snake_case skills, _really_.');
    expect(out).toBe('The company is looking for a dev with C#, F# and snake_case skills, really.');
    expect(cleanLookingFor('The company is looking for a lead to manage teams -> delivery => quality with >5 years.')).toBe('The company is looking for a lead to manage teams delivery quality with >5 years.');
    expect(cleanLookingFor('> The company is looking for a PM.')).toBe('The company is looking for a PM.');
  });
});

describe('q9/q10 points keep leading numbers', () => {
  it('strips list markers only', () => {
    expect(justificationPoints('q9', yes('100% office in Berlin\n2. five years German\n- remote no'))).toEqual(['100% office in Berlin', 'five years German', 'remote no']);
    expect(justificationPoints('q9', yes('-remote not allowed\n1.Relocation required\n2.5 years in Germany'))).toEqual(['remote not allowed', 'Relocation required', '2.5 years in Germany']);
    expect(justificationPoints('q9', yes('-20% below market\n*Hybrid* only'))).toEqual(['-20% below market', '*Hybrid* only']);
    expect(justificationPoints('q9', yes('•5 years in Germany'))).toEqual(['5 years in Germany']);
  });
});

describe('missingKeywords', () => {
  it('is case-insensitive', () => {
    expect(missingKeywords('uses JIRA daily', ['jira', 'SAFe'])).toEqual(['SAFe']);
  });
});

describe('q8, q9, q10', () => {
  it('q8 shows PM or Dir instead of Да/Нет', () => {
    expect(renderLine('q8', yes('нет подчинённых PM'))).toBe('10. PM or Dir? **PM** — 90%: нет подчинённых PM');
    expect(renderLine('q8', no())).toBe('10. PM or Dir? **Dir** — 80%');
    expect(renderLine('q3', no('немецкий'), 'нужен PT')).toBe('3. Обходится ли вакансия без обязательных языков, кроме английского, русского и португальского? **Нет** — 80% (нужен PT): немецкий');
  });
  it('q9 shows only when a filter failed, q10 only when special and mine', () => {
    expect(visibleQuestions(sample())).not.toContain('q9');
    expect(visibleQuestions(sample({ q2: no() }))).toContain('q9');
    expect(visibleQuestions(sample())).not.toContain('q10');
    expect(visibleQuestions(sample({ q10: yes('CTMS') }))).toContain('q10');
    expect(visibleQuestions(sample({ q10: yes('CTMS'), q1: no() }))).not.toContain('q10');
  });
  it('q9 and q10 are at most 5 bullet points', () => {
    const a = yes('- один «a»\n- два\n• три\n4. четыре\n- пять\n- шесть');
    expect(justificationPoints('q10', a)).toEqual(['один «a»', 'два', 'три', 'четыре', 'пять']);
    expect(renderLine('q10', yes('- CTMS «CTMS»\n- GxP'))).toBe('12. Уникальное: почему это моё — 90%: CTMS «CTMS»; GxP');
    expect(opensByDefault('q10', yes())).toBe(true);
    expect(opensByDefault('q4', yes())).toBe(false);
    expect(opensByDefault('q5', { ...yes(), confidence: 50 })).toBe(false);
    expect(opensByDefault('q2', { ...yes(), confidence: 50 })).toBe(true);
    expect(opensByDefault('q2', no())).toBe(true);
    expect(opensByDefault('qs', no())).toBe(true);
    expect(opensByDefault('q1', no())).toBe(false);
    expect(opensByDefault('q3', yes())).toBe(false);
  });
  it('q9 and q10 have no answer word and always a justification', () => {
    expect(renderLine('q9', yes('немецкий обязателен', ['German C1']))).toBe('11. Красные флаги или почему это не моё — 90%: немецкий обязателен; «German C1»');
  });
});

describe('template and report', () => {
  it('picks template from q1 and q8', () => {
    expect(pickTemplate(sample())).toBe('standard');
    expect(pickTemplate(sample({ q8: no() }))).toBe('pmo');
    expect(pickTemplate(sample({ q1: no() }))).toBe('not_mine');
  });
  it('warns about missing keywords and wrong prefix', () => {
    const p = postProcess({ ...sample(), looking_for: 'They want a PM.' });
    expect(p.warnings.join(' ')).toContain('Jira');
    expect(p.warnings.join(' ')).toContain('не начинается');
  });
  it('report flags a vacancy that is not mine', () => {
    expect(renderReport(postProcess(sample({ q1: no() })))).toMatch(/^ВАКАНСИЯ СОВСЕМ НЕ МОЯ/);
  });
  it('report in English when the interface language is English', () => {
    setLang('en');
    try {
      const report = renderReport(postProcess(sample({ q2: no('офис в Берлине') })));
      expect(report).toMatch(/^Failed filters: 2/);
      expect(report).toContain('2. Can it be done remotely from Portugal, on site in Lisbon, or remote global? **No** — 80%');
      expect(report).toContain('5. Is the job focused on AI? **Yes** — 90%: про AI “GenAI platform”');
      expect(report).not.toMatch(/\*\*(Да|Нет)\*\*|Не пройдены/);
    } finally {
      setLang('ru');
    }
  });
});

describe('answersFromList', () => {
  const a = (id: string, answer: 'yes' | 'no', confidence = 80) => ({ id, answer, confidence, justification: id, quotes: [id] });
  const ids = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q8', 'q9', 'q10'];
  const list = (crypto: 'yes' | 'no', banking: 'yes' | 'no', extra: object[] = []) =>
    ({ answers: [...ids.map((id) => a(id, 'yes')), a('q7_crypto', crypto, 60), a('q7_banking', banking, 90), ...extra] }) as any;
  it('keeps the first of a repeated answer, with a warning', () => {
    const { result, warnings } = answersFromList(list('no', 'no', [a('q4', 'no')]));
    expect(result.answers.q4.answer).toBe('yes');
    expect(warnings).toEqual(['Модель ответила на вопрос q4 дважды, взят первый ответ.']);
  });
  it('a missing question is an error, not a guessed "no"', () => {
    expect(() => answersFromList({ answers: list('no', 'no').answers.slice(1) } as any)).toThrow(/q1/);
  });
  it('q3_pt (working Portuguese) is optional, hidden among the answers, and shows q9 without failing a filter', () => {
    const old = answersFromList(list('no', 'no')).result;
    expect(old.answers.q3_pt).toBeUndefined();
    const pt = answersFromList(list('no', 'no', [a('q3_pt', 'yes', 90)])).result;
    expect(pt.answers.q3_pt?.answer).toBe('yes');
    expect(visibleQuestions(pt)).not.toContain('q3_pt');
    expect(lineMark(pt, 'q3')).toBe('нужен PT');
    expect(failedFilters(pt)).toEqual([]);
    expect(visibleQuestions(pt)).toContain('q9');
    expect(visibleQuestions(old)).not.toContain('q9');
  });
  it('qs (pay) is line 4 only when the pay is stated; below the minimum it shows q9 without failing a filter', () => {
    const none = answersFromList(list('no', 'no', [a('qs_stated', 'no'), a('qs', 'no', 0)])).result;
    expect('qs' in none.answers).toBe(false);
    expect(visibleQuestions(none)).not.toContain('qs');
    const low = answersFromList(list('no', 'no', [a('qs_stated', 'yes'), a('qs', 'no', 85)])).result;
    expect(low.answers.qs?.answer).toBe('no');
    expect(failedFilters(low)).toEqual([]);
    expect(visibleQuestions(low)).toEqual(expect.arrayContaining(['qs', 'q9']));
    expect(renderLine('qs', low.answers.qs!)).toBe('4. Указанная зарплата не ниже моего минимума? **Нет** — 85%: qs «qs»');
    expect(answersFromList(list('no', 'no')).result.answers.qs).toBeUndefined(); // older answers have neither
    expect(farLowPay(low, 'qs')).toBe(false);
    expect(farLowPay(answersFromList(list('no', 'no', [a('qs_stated', 'yes'), a('qs', 'no', 85), a('qs_far', 'yes')])).result, 'qs')).toBe(true);
    expect('qs_stated' in low.answers).toBe(false);
    expect('qs_far' in none.answers).toBe(false);
    // A placeholder first, the real answer after it: the real one is kept.
    const twice = answersFromList(list('no', 'no', [a('qs_stated', 'yes'), a('qs', 'no', 85), { ...a('qs_far', 'no', 0), justification: '' }, a('qs_far', 'yes')]));
    expect(farLowPay(twice.result, 'qs')).toBe(true);
    expect(twice.warnings).toEqual([]);
  });
  it('drops the cap 25 that no far low pay, failed filter or blocker explains', () => {
    const base = answersFromList(list('no', 'yes', [a('qs_stated', 'yes'), a('qs', 'yes'), a('qs_far', 'no')])).result;
    const of = (calculation: string[], over: Partial<AnalysisResult> = {}, value = 25) => postProcess({ ...sample(), ...base, looking_for: 'The company is looking for a PM.', score: { value, points: [], calculation }, ...over }).result.score!;
    const w9r = ['Старт 70: PM', '+10: AI', '−10: Scrum', '= 70', 'cap 25: совпадение с AI', '= 25'];
    expect(of(w9r)).toMatchObject({ value: 70, calculation: w9r.slice(0, 4) });
    for (const word of ['cap', 'limit', 'ограничение', 'потолок', 'кап', 'Предел'])
      expect(of(['Старт 50: IT', '−5: офис', `${word} 25: Jira`, '= 25'])).toMatchObject({ value: 45, calculation: ['Старт 50: IT', '−5: офис', '= 45'] });
    // Founded, or not understood: as the model said.
    expect(of(w9r, { score: { value: 25, points: [{ text: 'SAP', tone: 'blocker' }], calculation: w9r } }).value).toBe(25);
    expect(of(w9r, { answers: { ...base.answers, q2: no() } }).value).toBe(25);
    expect(of(w9r, { answers: { ...base.answers, qs: no(), qs_far: yes() } }).value).toBe(25);
    expect(of(['Старт 50: IT', 'офис далеко', 'cap 25: Jira', '= 25']).value).toBe(25);
    expect(of(['Старт 70: PM', 'cap 40: SAP', '= 40'], {}, 40).value).toBe(40);
  });
  it('caps the score of a failed filter that the model left higher', () => {
    const of = (value: number, over: Record<string, Answer>) => {
      const s = sample();
      return postProcess({ ...s, answers: { ...s.answers, ...over }, score: { value, points: [], calculation: ['Старт 60: PM', `= ${value}`] } }).result.score!;
    };
    const sure = { ...no(), confidence: 92 };
    expect(of(60, { q2: sure })).toMatchObject({ value: 15, calculation: ['Старт 60: PM', '= 60', 'потолок 15: уверенное «Нет» в «Remote из PT / Лиссабон»', '= 15'] });
    expect(of(60, { q2: { ...no(), confidence: 60 } }).value).toBe(30);
    expect(of(60, { q1: sure, q3: sure })).toMatchObject({ value: 30, calculation: ['Старт 60: PM', '= 60', 'потолок 30: «Нет» в «IT-вакансия», «Только EN/RU/PT обязательны»', '= 30'] });
    expect(of(12, { q2: sure })).toMatchObject({ value: 12, calculation: ['Старт 60: PM', '= 12'] });
    expect(of(60, { q2: yes() }).value).toBe(60);
  });
  it('crypto and banking are two lines (8 and 9); an older session shows its two parts as them', () => {
    const r = answersFromList(list('yes', 'no')).result;
    expect(visibleQuestions(r)).toEqual(expect.arrayContaining(['q7_crypto', 'q7_banking']));
    expect(renderLine('q7_crypto', r.answers.q7_crypto!)).toBe('8. Компания/проект из области крипто? **Да** — 60%: q7_crypto «q7_crypto»');
    const { q7_crypto: _c, q7_banking: _b, ...before } = sample().answers;
    const older: AnalysisResult = { ...sample(), answers: { ...before, q7: yes('Крипто: да') }, q7parts: { crypto: yes('крипто'), banking: no('банк') } };
    expect(visibleQuestions(older)).not.toContain('q7');
    expect(answerOf(older, 'q7_crypto')?.justification).toBe('крипто');
    expect(renderReport(postProcess(older))).toContain('9. Компания/проект из области банкинга/финтеха? **Нет** — 80%');
  });
});
