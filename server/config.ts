import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { newPassword } from './secrets.ts';

/** Settings from the environment. Without ORGANIZER_PASSWORD, one is made up once and kept in the data folder. */
export function readConfig() {
  const dataDir = resolve(process.env.DATA_DIR || 'data');
  let organizerPassword = process.env.ORGANIZER_PASSWORD ?? '';
  if (!organizerPassword) {
    const file = join(dataDir, 'organizer-password.txt');
    if (!existsSync(file)) {
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(file, `${newPassword()}\n`, { mode: 0o600 });
    }
    organizerPassword = readFileSync(file, 'utf8').trim();
    console.log(`The organizer password is in ${file}`);
  }
  // From before there were several parties: keeps working for the first one.
  const oldFile = join(dataDir, 'host-password.txt');
  const firstHostPassword = process.env.HOST_PASSWORD || (existsSync(oldFile) ? readFileSync(oldFile, 'utf8').trim() : undefined);
  return { dataDir, organizerPassword, firstHostPassword, maxStorageBytes: (Number(process.env.MAX_STORAGE_GB) || 20) * 1e9, trustProxy: process.env.TRUST_PROXY === '1' };
}
