import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { readConfig } from './config.ts';

const root = resolve(import.meta.dirname, '..');
const staticDir = resolve(root, 'client/dist');
const { port, databaseFile, trustProxy, storageProblem, mapLimitMb } = readConfig(process.env, root);

if (!existsSync(staticDir) && process.env.npm_lifecycle_event === 'start') console.warn('The interface is not built yet. Run "npm run build" first.');
if (storageProblem) console.warn(storageProblem);

const { http, close } = createApp(databaseFile, { staticDir, trustProxy, storageProblem, mapLimitMb });
http.listen(port, () => console.log(`Night Shift is running at http://localhost:${port}, saving to ${databaseFile}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void close().then(() => process.exit(0)));
