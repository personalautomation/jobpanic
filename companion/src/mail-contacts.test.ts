import { expect, it } from 'vitest';
import { keepEmails } from './mail-contacts.ts';

it('takes away only the addresses the taken letters had and no other letter has', () => {
  const list = [
    { address: 'anna@acme.com', source: 'letter' as const }, // the taken thread's sender, in no other letter
    { address: 'hr@acme.com', source: 'letter' as const }, // brought by a letter whose text is not kept: the taken ones lack it
    { address: 'bob@acme.com', source: 'letter' as const }, // in the taken one and in another
    { address: 'jobs@acme.com', source: 'vacancy' as const }, // the vacancy's own
  ];
  const kept = keepEmails(list, 'From: anna@acme.com\nCc: bob@acme.com\njobs@acme.com', 'From: bob@acme.com');
  expect(kept.map((e) => e.address)).toEqual(['hr@acme.com', 'bob@acme.com', 'jobs@acme.com']);
});
