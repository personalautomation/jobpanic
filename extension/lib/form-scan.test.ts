import { expect, it } from 'vitest';
import { HONEYPOT, REQUIRED, saysTrap } from './form-scan.ts';

it('knows a honeypot by its name', () => {
  for (const x of ['honeypot', 'my_honey_field', 'contact_me_by_fax_only', 'hp_7f2b', '_wpcf7_ak_hp_textarea', 'your-name-hp', 'contact_hp', 'hp-email', 'bot-field', 'leave_blank', 'b_1a2b3c4d5e6f_77', 'no_spam']) expect(HONEYPOT.test(x), x).toBe(true);
  for (const x of ['phone', 'php_years', 'contact_by_fax', 'first_name', 'website', 'botany', 'job_application[answers][0]']) expect(HONEYPOT.test(x), x).toBe(false);
});

it('knows a honeypot by what it says, not a real field that may be left empty', () => {
  // The first ones as the sites of the user's forms have them (Workday, BambooHR, Jotform, unimatch.ai, exalto-consulting.com).
  for (const x of ["Enter website. This input is for robots only, do not enter if you're human.", 'Please leave this field blank', 'Should be Empty:', 'This field is for validation purposes and should be left unchanged.', 'Leave empty', 'Leave this field blank', "Don't fill this field", 'If you are a human, ignore this field', 'Оставьте это поле пустым', 'Deixe este campo vazio']) expect(saysTrap(x), x).toBe(true);
  for (const x of ['Salary (leave blank if negotiable)', 'Notice period', 'LinkedIn profile (if none, leave blank)', 'If not applicable, please leave blank', 'Leave blank to skip', 'Please do not leave this field blank', 'You cannot leave this field blank', 'Middle name (you may leave it blank)', 'Não deixe em branco', 'End date (leave blank to indicate your current job)', 'If you are a person with a disability, do you need an accommodation?', 'Re-enter your e-mail for validation purposes', 'Если нет, оставьте поле пустым', 'Se não tiver, deixe em branco', 'Human Resources: planned leave', 'Human Resources experience', 'How do you use AI tools in your work?', 'When can you leave your job?']) expect(saysTrap(x), x).toBe(false);
});

it('knows a required field by its question, and takes the mark off', () => {
  for (const x of ['Name *', '* Name', 'Name*', 'Name *:', 'Name (required)', 'Name (required field)', 'Name (obrigatória)', 'Name (mandatory)']) expect([REQUIRED.test(x), x.replace(REQUIRED, '')], x).toEqual([true, 'Name']);
  for (const x of ['* When can you start?', '* Field of study', '* If hired, when can you start?']) expect(REQUIRED.test(x), x).toBe(true);
  for (const x of ['Name', 'Notice period required by your contract', 'Phone (optional)', 'Visa number (required if you need sponsorship)', '*If yes, please explain', '* Required fields', '* Se sim, indique qual', '* If you answered yes, explain', '* Fields in bold must be completed', '* Fields marked with a star are required by law', 'Rate 1* to 5* hotels you know']) expect(REQUIRED.test(x), x).toBe(false);
});
