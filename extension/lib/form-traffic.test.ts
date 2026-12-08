import { expect, it } from 'vitest';
import { bodyOf, cleanUrl } from './form-traffic.ts';

it('keeps of a query only the name of an operation: never an answer or a token', () => {
  expect(cleanUrl('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiSubmitSingleApplicationFormAction&token=a1b2c3#x'))
    .toBe('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiSubmitSingleApplicationFormAction&token=…');
  expect(cleanUrl('https://x.com/api/candidate?firstName=Ilia&city=Lisbon')).toBe('https://x.com/api/candidate?firstName=…&city=…');
  expect(cleanUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe('https://boards.greenhouse.io/acme/jobs/123');
  expect(cleanUrl('https://x.com/g?operation=3f2a9c1e-7b4d&op=application.submit')).toBe('https://x.com/g?operation=…&op=application.submit');
  expect(cleanUrl('not a url')).toBe('');
});

it('reads of a body its size, field names, file names and operations, never a value', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  const multipart = '--b\r\nContent-Disposition: form-data; name="resume"; filename="Резюме Илья.pdf"\r\n\r\n%PDF SECRET\r\n--b--';
  expect(bodyOf({ raw: [{ bytes: bytes(multipart) }, { file: 'C:\\Users\\x\\Letter.docx' }] })).toEqual({
    size: new TextEncoder().encode(multipart).length, files: ['Letter.docx', 'Резюме Илья.pdf'],
  });
  expect(bodyOf({ raw: [{ bytes: bytes('{"operationName":"ApiSubmitApplication","variables":{"salary":"SECRET"}}') }] }))
    .toMatchObject({ operations: ['ApiSubmitApplication'] });
  expect(bodyOf({ formData: { email: ['SECRET'], resume: ['cv.pdf'] } })).toEqual({ size: 0, keys: ['email', 'resume'] });
  expect(JSON.stringify(bodyOf({ formData: { email: ['SECRET'] } }))).not.toContain('SECRET');
  expect(bodyOf(undefined)).toBeUndefined();
});
