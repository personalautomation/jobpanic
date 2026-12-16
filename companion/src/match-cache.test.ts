import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Application, findApplication, resyncApplications, scanApplications, writeApplication } from './applications.ts';
import { findMatches, findSession, scanSessions } from './vacancy-match.ts';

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
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ url: `https://acme.com/${id}`, createdAt: id, status }));
    fs.writeFileSync(path.join(dir, 'vacancy.md'), md(text));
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
    fs.rmSync(path.join(root, '1'), { recursive: true });
    expect(ids(A)).toEqual(['2']);
  });

  it('retries a session that could not be read', () => {
    fs.mkdirSync(path.join(root, '1'));
    expect(ids(A)).toEqual([]);
    fs.rmdirSync(path.join(root, '1'));
    save('1', A);
    expect(ids(A)).toEqual(['1']);
  });
});

describe('an id that is not found', () => {
  const save = (id: string, clientId?: string) => {
    fs.mkdirSync(path.join(root, id));
    fs.writeFileSync(path.join(root, id, 'meta.json'), JSON.stringify({ url: '', createdAt: id, status: 'error', clientId }));
  };

  it('was deleted only when every session could be read', () => {
    save('S1', 'client-1');
    save('S2', 'client-2');
    fs.mkdirSync(path.join(root, 'half-written'));
    fs.writeFileSync(path.join(root, 'desktop.ini'), '');
    const read = fs.readFileSync;
    const broken = vi.spyOn(fs, 'readFileSync').mockImplementation(((f: string, ...a: any[]) => {
      if (path.basename(path.dirname(f)) === 'S2') throw Object.assign(new Error('EIO'), { code: 'EIO' });
      return (read as any)(f, ...a);
    }) as any);
    expect(scanSessions(root)).toMatchObject({ saved: [{ id: 'S1' }], unreadable: ['S2'] });
    expect(findSession(root, 'client-1')).toBe(path.join(root, 'S1'));
    expect(findSession(root, 'S2')).toBe(path.join(root, 'S2'));
    expect(() => findSession(root, 'client-2')).toThrow('S2');
    expect(() => findSession(root, 'deleted')).toThrow('S2');
    broken.mockRestore();
    expect(findSession(root, 'client-2')).toBe(path.join(root, 'S2'));
    expect(findSession(root, 'deleted')).toBeNull();
    expect(findSession(root, 'half-written')).toBeNull();
    expect(findSession(root, '..')).toBeNull();
  });

  it('may be in a broken application.json, or in a missing root; one written by hand is seen once read again (the start)', async () => {
    save('sessions');
    fs.writeFileSync(path.join(root, 'desktop.ini'), '');
    for (const name of ['Acme (PM)', 'Beta (PM)']) fs.mkdirSync(path.join(root, name));
    expect(scanApplications(root)).toEqual({ apps: [], unreadable: [] });
    fs.writeFileSync(path.join(root, 'Acme (PM)', 'application.json'), '{"sessionIds": [');
    fs.writeFileSync(path.join(root, 'Beta (PM)', 'application.json'), '{"sessionIds": ["S1"]}');
    expect(scanApplications(root).apps).toEqual([]); // the index: no file there when last read
    await resyncApplications(root);
    expect(scanApplications(root)).toEqual({ apps: [{ folder: path.join(root, 'Beta (PM)'), app: { sessionIds: ['S1'] } }], unreadable: ['Acme (PM)'] });
    const gone = path.join(root, 'gone');
    expect(scanApplications(gone)).toEqual({ apps: [], unreadable: [gone] });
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
    expect(find(A)).toBeNull(); // no vacancy.md yet
    fs.writeFileSync(path.join(folder, 'vacancy.md'), md(A));
    expect(find(A)?.app.status).toBe('prepared');
    writeApplication(folder, { ...app, status: 'applied' });
    expect(find(A)?.app.status).toBe('applied');
    fs.writeFileSync(path.join(folder, 'vacancy.md'), md(B));
    writeApplication(folder, { ...app, cvSessionId: 's2' });
    expect(find(A)).toBeNull();
    expect(find(B)?.folder).toBe(folder);
  });
});
