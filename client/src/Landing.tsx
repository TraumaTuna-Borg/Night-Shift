import { useState, type FormEvent } from 'react';
import { api, saveToken } from './session.ts';

export function Landing() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const r = await api<{ code: string; token: string }>('/api/rooms', { name: f.get('name'), roomName: f.get('roomName') });
      saveToken(r.code, r.token);
      location.assign(`/r/${r.code}`);
    } catch (err) { setError((err as Error).message); setBusy(false); }
  };
  const join = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get('code')).replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code) location.assign(`/r/${code}`);
  };

  return (
    <main className="landing">
      <h1>Night Shift</h1>
      <p className="lede">A shared table for use with Cyberpunk RED: character sheets, dice and initiative, live for the whole crew.</p>
      <div className="landing-forms">
        <form className="panel stack" onSubmit={create}>
          <h2>Run a game</h2>
          <label>Campaign name<input name="roomName" required maxLength={60} /></label>
          <label>Your name<input name="name" required maxLength={40} autoComplete="nickname" /></label>
          <button className="primary" disabled={busy}>Create room</button>
          {error && <p className="error" role="alert">{error}</p>}
        </form>
        <form className="panel stack" onSubmit={join}>
          <h2>Join a game</h2>
          <label>Room code<input name="code" required maxLength={12} autoCapitalize="characters" autoComplete="off" spellCheck={false} /></label>
          <button>Go to room</button>
        </form>
      </div>
    </main>
  );
}
