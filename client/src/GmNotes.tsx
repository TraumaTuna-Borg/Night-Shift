import { useCallback, useEffect, useRef, useState } from 'react';
import type { Send } from './Room.tsx';

/** Saves a moment after typing stops, on blur, and when leaving the page. */
export function GmNotes({ text, send }: { text: string; send: Send }) {
  const [draft, setDraft] = useState(text);
  const [status, setStatus] = useState<'saved' | 'saving' | 'failed'>('saved');
  const latest = useRef(text);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    if (!dirty.current) return;
    dirty.current = false;
    const sent = latest.current;
    const ack = await send({ type: 'room.notes', text: sent });
    if (!ack.ok) dirty.current = true;
    if (latest.current === sent) setStatus(ack.ok ? 'saved' : 'failed');
  }, [send]);

  // Follow changes made on another device, unless there is unsaved typing here.
  useEffect(() => {
    if (!dirty.current) { latest.current = text; setDraft(text); }
  }, [text]);
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(flush, 800);
    return () => clearTimeout(t);
  }, [draft, flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) { void flush(); e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); void flush(); };
  }, [flush]);

  return (
    <div className="gm-notes">
      <div className="head">
        <h2>GM notes</h2>
        <span className={status === 'failed' ? 'error' : 'muted'} role="status">
          {status === 'saved' ? 'Saved' : status === 'saving' ? 'Saving…' : 'Not saved'}
        </span>
        {status === 'failed' && <button onClick={() => { setStatus('saving'); void flush(); }}>Try again</button>}
      </div>
      <textarea aria-label="GM notes" placeholder="Plot, secrets, prices. Players can't see this." maxLength={50000} value={draft} onBlur={flush}
        onChange={(e) => { latest.current = e.target.value; dirty.current = true; setStatus('saving'); setDraft(e.target.value); }} />
    </div>
  );
}
