import { useEffect, useRef, useState } from 'react';
import type { Ack } from '../../shared/types.ts';

type Saved = Promise<Ack> | void;

/**
 * Holds what is being typed until blur, then saves it. Only real typing is saved,
 * so resting the cursor in a field never undoes someone else's change. If a save
 * fails, the text stays, is marked, and is retried on the next blur.
 */
function useDraft(value: string, commit: (draft: string) => Saved) {
  const [draft, setDraft] = useState(value);
  const [failed, setFailed] = useState(false);
  const dirty = useRef(false);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
    if (!dirty.current) setDraft(value);
  }, [value]);

  const onBlur = async () => {
    if (!dirty.current) return;
    dirty.current = false;
    setFailed(false);
    const ack = await commit(draft);
    if (dirty.current || !ack) return;
    if (!ack.ok) { dirty.current = true; setFailed(true); return; }
    // The server may have adjusted the value. Show what it kept.
    setTimeout(() => { if (!dirty.current) setDraft(latest.current); }, 50);
  };
  const onChange = (e: { target: { value: string } }) => { dirty.current = true; setDraft(e.target.value); };
  return { draft, setDraft, props: { value: draft, onChange, onBlur, 'aria-invalid': failed || undefined, title: failed ? 'Not saved' : undefined } };
}

const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };

export function TextField({ label, value, onSave, multiline, hideLabel, max = 80 }: {
  label: string; value: string; onSave: (v: string) => Saved; multiline?: boolean; hideLabel?: boolean; max?: number;
}) {
  const { props } = useDraft(value, (d) => (d === value ? undefined : onSave(d)));
  const all = { ...props, maxLength: max, 'aria-label': hideLabel ? label : undefined, placeholder: hideLabel ? label : undefined };
  const input = multiline ? <textarea rows={5} {...all} /> : <input {...all} onKeyDown={blurOnEnter} />;
  return hideLabel ? input : <label>{label}{input}</label>;
}

export function NumField({ label, value, onSave, hideLabel, min = 0, max = 999 }: {
  label: string; value: number; onSave: (v: number) => Saved; hideLabel?: boolean; min?: number; max?: number;
}) {
  const { props, setDraft } = useDraft(String(value), (d) => {
    const n = d.trim() === '' ? NaN : Number(d);
    const next = Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : value;
    setDraft(String(next));
    return next === value ? undefined : onSave(next);
  });
  const input = (
    <input {...props} className="num" type="text" inputMode={min < 0 ? 'text' : 'numeric'} aria-label={hideLabel ? label : undefined}
      onFocus={(e) => e.target.select()} onKeyDown={blurOnEnter} />
  );
  return hideLabel ? input : <label>{label}{input}</label>;
}
