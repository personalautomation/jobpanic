import { expect, it } from 'vitest';
import { bodyOf, cleanUrl } from './form-traffic.ts';

it('keeps of a query only the values that are words: an operation, never a token', () => {
  expect(cleanUrl('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiSubmitSingleApplicationFormAction&token=a1b2c3#x'))
    .toBe('https://jobs.ashbyhq.com/api/non-user-graphql?op=ApiSubmitSingleApplicationFormAction&token=…');
  expect(cleanUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe('https://boards.greenhouse.io/acme/jobs/123');
  expect(cleanUrl('not a url')).toBe('');
});

it('reads of a body its size, field names, file names and operations, never a value', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  const multipart = '--b\r\nContent-Disposition: form-data; name="resume"; filename="CV Ilia.pdf"\r\n\r\n%PDF SECRET\r\n--b--';
  expect(bodyOf({ raw: [{ bytes: bytes(multipart) }, { file: 'C:\\Users\\x\\Letter.docx' }] })).toEqual({
    size: multipart.length, files: ['Letter.docx', 'CV Ilia.pdf'],
  });
  expect(bodyOf({ raw: [{ bytes: bytes('{"operationName":"ApiSubmitApplication","variables":{"salary":"SECRET"}}') }] }))
    .toMatchObject({ operations: ['ApiSubmitApplication'] });
  expect(bodyOf({ formData: { email: ['SECRET'], resume: ['cv.pdf'] } })).toEqual({ size: 0, keys: ['email', 'resume'] });
  expect(JSON.stringify(bodyOf({ formData: { email: ['SECRET'] } }))).not.toContain('SECRET');
  expect(bodyOf(undefined)).toBeUndefined();
});
