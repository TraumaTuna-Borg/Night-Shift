import { join, resolve } from 'node:path';

export interface Config { port: number; databaseFile: string; trustProxy: boolean; storageProblem: string | null; mapLimitMb: number }

/** Works out settings from the environment. Railway sets the RAILWAY_ variables itself. */
export function readConfig(env: Record<string, string | undefined>, root: string): Config {
  const onRailway = !!env.RAILWAY_ENVIRONMENT_ID;
  const volume = env.RAILWAY_VOLUME_MOUNT_PATH;
  return {
    port: Number(env.PORT || 3000),
    databaseFile: env.DATABASE_FILE || (volume ? join(volume, 'rooms.db') : resolve(root, 'data/rooms.db')),
    mapLimitMb: Number(env.MAP_LIMIT_MB) || 300,
    trustProxy: onRailway || !!env.TRUST_PROXY,
    // Without a volume, Railway wipes files on every deploy, and campaigns with them.
    storageProblem: onRailway && !volume && !env.DATABASE_FILE
      ? "Storage isn't set up yet, so campaigns would be lost. Attach a volume to this service in Railway, deploy, then try again."
      : null,
  };
}
