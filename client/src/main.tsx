import { createRoot } from 'react-dom/client';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import './style.css';
import { DISCLAIMER } from '../../shared/data.ts';
import { Landing } from './Landing.tsx';
import { saveToken } from './session.ts';
import { RoomPage } from './Room.tsx';

const code = location.pathname.match(/^\/r\/([A-Za-z0-9]+)\/?$/)?.[1].toUpperCase();
const key = new URLSearchParams(location.hash.slice(1)).get('key');
if (code && key) {
  // A personal link signs this browser in. Drop the key from the address bar.
  saveToken(code, key);
  history.replaceState(null, '', `/r/${code}`);
}

createRoot(document.getElementById('root')!).render(
  <>
    {code ? <RoomPage code={code} /> : <Landing />}
    <footer className="legal">{DISCLAIMER}</footer>
  </>,
);
