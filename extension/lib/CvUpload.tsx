// The phone (docs/mobile.md): the resume's copy, edited in Word on the phone, goes back to the vacancy's folder on the
// laptop; the one it replaces moves to old\, and "Accept all changes" is needed again (it makes the PDF).
import { useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { type Application, uploadCv } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function CvUpload({ id, onDone }: { id: string; onDone: (a: Application) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const send = async (file: File | undefined) => {
    if (!file) return;
    setMsg('…');
    try {
      const r = await uploadCv(await loadSettings(), id, await base64(file));
      setMsg(tr('✓ на ноутбуке; нажмите «Принять все правки»', '✓ on the laptop; press “Accept all changes”'));
      onDone(r.application);
    } catch (e) {
      void logProblem('resume not uploaded', e, { sessionId: id });
      setMsg(messageOf(e));
    } finally {
      if (input.current) input.current.value = '';
    }
  };
  return (
    <>
      <a
        href="#"
        title={tr('Отправить на ноутбук копию, исправленную в Word на телефоне (прежняя уйдёт в old\\)', 'Send the copy edited in Word on the phone to the laptop (the one before goes to old\\)')}
        onClick={(e) => (e.preventDefault(), e.stopPropagation(), input.current?.click())}
      >
        ⬆ {tr('Загрузить исправленный', 'Upload the edited one')}
      </a>
      <input ref={input} type="file" hidden accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => void send(e.target.files?.[0])} />
      {msg && <span className="muted small"> {msg}</span>}
    </>
  );
}
