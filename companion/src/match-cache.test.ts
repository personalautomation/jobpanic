import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Application, findApplication, importApplications, listApplications, setVacancyText, writeApplication } from './applications.ts';
import { findMatches, findSession } from './vacancy-match.ts';
import { forgetSession, setSessionDoc } from './session-docs.ts';
import { putText } from './test-texts.ts';

const words = (p: string) => Array.from({ length: 80 }, (_, i) => `${p}${i}`).join(' ');
const A = words('alpha');
const B = words('beta');
const md = (text: string) => `# PM\n\n## Описание\n\n${text}\n`;

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-match-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('findMatches over saved sessions', () => {
  const save = (id: string, text: string, status = 'ok') => {
    const dir = path.join(root, id);
    fs.mkdirSync(dir);
    setSessionDoc(dir, 'meta.json', { url: `https://acme.com/${id}`, createdAt: id, status });
    putText(dir, md(text));
  };
  const ids = (text: string, exclude?: string) => findMatches(root, { url: '', description: text }, exclude).map((m) => m.sessionId);

  it('sees sessions added and deleted after the first search', () => {
    save('1', A);
    expect(ids(A)).toEqual(['1']);
    save('2', A);
    save('3', B);
    save('4', A, 'error');
    expect(ids(A)).toEqual(['2', '1']);
    expect(ids(A, '2')).toEqual(['1']);
    forgetSession(path.join(root, '1')); // a removal
    expect(ids(A)).toEqual(['2']);
  });
});

describe('an id that is not found', () => {
  const save = (id: string, clientId?: string) => {
    fs.mkdirSync(path.join(root, id));
    setSessionDoc(path.join(root, id), 'meta.json', { url: '', createdAt: id, status: 'error', clientId });
  };

  it('is a deleted one: a session is its row in the database, by its own id or the clientId', () => {
    save('S1', 'client-1');
    save('S2', 'client-2');
    fs.mkdirSync(path.join(root, 'half-written')); // a folder without its row: not saved to the end
    expect(findSession(root, 'client-1')).toBe(path.join(root, 'S1'));
    expect(findSession(root, 'S2')).toBe(path.join(root, 'S2'));
    expect(findSession(root, 'deleted')).toBeNull();
    expect(findSession(root, 'half-written')).toBeNull();
    expect(findSession(root, '..')).toBeNull();
  });

  it('reads in the application found at the start (made before the database, a folder moved back), leaves a broken one', () => {
    save('sessions');
    fs.writeFileSync(path.join(root, 'desktop.ini'), '');
    for (const name of ['Acme (PM)', 'Beta (PM)']) fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, 'Acme (PM)', 'application.json'), '{"sessionIds": [');
    fs.writeFileSync(path.join(root, 'Beta (PM)', 'application.json'), '{"sessionIds": ["S1"]}');
    importApplications(root);
    expect(listApplications(root)).toEqual([{ folder: path.join(root, 'Beta (PM)'), app: { sessionIds: ['S1'], urls: [] } }]);
    expect(fs.existsSync(path.join(root, 'Beta (PM)', 'application.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'Acme (PM)', 'application.json'))).toBe(true);
    importApplications(path.join(root, 'gone')); // no root: nothing
  });
});

describe('findApplication over vacancy folders', () => {
  const app: Application = {
    createdAt: 'c', company: 'Acme', title: 'PM', position: 'PM', urls: [], sessionIds: ['s1'], cvFile: '', cvSessionId: 's1', status: 'prepared',
  };
  const find = (text: string) => findApplication(root, { sessionIds: [], url: '', description: text });

  it('sees a new status, and a new text once the copy is rebuilt', () => {
    const folder = path.join(root, 'Acme (PM)');
    fs.mkdirSync(folder);
    writeApplication(folder, app);
    expect(find(A)).toBeNull(); // no text yet
    setVacancyText(folder, md(A));
    expect(find(A)?.app.status).toBe('prepared');
    writeApplication(folder, { ...app, status: 'applied' });
    expect(find(A)?.app.status).toBe('applied');
    setVacancyText(folder, md(B));
    expect(find(A)).toBeNull();
    expect(find(B)?.folder).toBe(folder);
  });
});
