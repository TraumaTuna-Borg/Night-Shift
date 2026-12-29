import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';

const root = resolve(import.meta.dirname, '..');
if (!existsSync(resolve(root, 'client/dist')) && process.env.npm_lifecycle_event === 'start') console.warn('The interface is not built yet. Run "npm run build" first.');
const port = Number(process.env.PORT ?? 3000);
const { http, close } = createApp(process.env.DATABASE_FILE ?? resolve(root, 'data/rooms.db'), resolve(root, 'client/dist'));
http.listen(port, () => console.log(`Night Shift is running at http://localhost:${port}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void close().then(() => process.exit(0)));
