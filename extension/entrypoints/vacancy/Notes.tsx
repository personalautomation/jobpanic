import { useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import type { Note } from '../../../shared/notes.ts';
import { fmtDate } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { textLinks } from '../../lib/text-links.ts';

/** Saves the note; an empty text deletes it. */
export type SaveNote = (note: Pick<Note, 'id' | 'text'>) => Promise<void>;

function Editor({ id, text, save, onClose }: { id: string; text: string; save: SaveNote; onClose?: () => void }) {
  const [value, setValue] = useState(text);
  const { busy, error, run } = useAction();
  const submit = () =>
    run('note not saved', async () => {
      if (!value.trim()) return;
      await save({ id, text: value.trim() });
      onClose?.();
    });
  return (
    <form className="note-form" onSubmit={(e) => (e.preventDefault(), void submit())}>
      <textarea
        rows={Math.min(12, Math.max(2, value.split('\n').length))}
        value={value}
        autoFocus={!!text}
        maxLength={20_000}
        aria-label={tr('Заметка', 'Note')}
        placeholder={tr('Заметка: договорённости, зарплата, кто рекрутер, что спросить…', 'A note: what was agreed, the salary, the recruiter, what to ask…')}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && (e.preventDefault(), void submit())}
      />
      {(value.trim() || text) && (
        <div className="row">
          <button className="primary" disabled={busy || !value.trim()} title="Ctrl+Enter">{tr('Сохранить', 'Save')}</button>
          {onClose && text && <button type="button" disabled={busy} onClick={onClose}>{tr('Отмена', 'Cancel')}</button>}
          {busy && <span className="spinner-inline" role="status" />}
          {error && <span className="error-text small">{error}</span>}
        </div>
      )}
    </form>
  );
}

/** An empty one again after each note. Its id is kept until the note is saved: sent again, it is saved once. */
export function NewNote({ save }: { save: SaveNote }) {
  const [id, setId] = useState(() => crypto.randomUUID() as string);
  return <Editor key={id} id={id} text="" save={save} onClose={() => setId(crypto.randomUUID())} />;
}

/** Without `save` (the companion is off) it can only be read. */
export function SavedNote({ note, save }: { note: Note; save?: SaveNote }) {
  const [mode, setMode] = useState<'read' | 'edit' | 'delete'>('read');
  const { busy, error, run } = useAction();
  return (
    <>
      <div>
        <b>📝 {tr('заметка', 'note')}</b>
        {note.changedAt && <span className="muted small"> · {tr('изменена', 'changed')} {fmtDate(note.changedAt, 'numeric')}</span>}
      </div>
      {mode === 'edit' && save ? (
        <Editor id={note.id} text={note.text} save={save} onClose={() => setMode('read')} />
      ) : (
        <div className="note-text">
          {textLinks(note.text, (path) => `${browser.runtime.getURL('/')}${path.slice(1)}`).map((p, i) => (p.href ? <a key={i} href={p.href} target="_blank" rel="noreferrer">{p.text}</a> : p.text))}
        </div>
      )}
      {save && mode !== 'edit' && (
        <div className="row small">
          {mode === 'read' ? (
            <>
              <button className="linklike" onClick={() => setMode('edit')}>{tr('Изменить', 'Edit')}</button>
              <button className="linklike" onClick={() => setMode('delete')}>{tr('Удалить', 'Delete')}</button>
            </>
          ) : (
            <>
              {tr('Удалить заметку?', 'Delete the note?')}
              <button className="linklike" disabled={busy} onClick={() => run('note not deleted', () => save({ id: note.id, text: '' }))}>{tr('Да, удалить', 'Yes, delete')}</button>
              <button className="linklike" disabled={busy} onClick={() => setMode('read')}>{tr('Нет', 'No')}</button>
            </>
          )}
          {busy && <span className="spinner-inline" role="status" />}
          {error && <span className="error-text">{error}</span>}
        </div>
      )}
    </>
  );
}
