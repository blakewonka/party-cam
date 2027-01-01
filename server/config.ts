import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Settings from the environment. Without HOST_PASSWORD, one is made up once and kept in the data folder. */
export function readConfig() {
  const dataDir = resolve(process.env.DATA_DIR || 'data');
  let password = process.env.HOST_PASSWORD ?? '';
  if (!password) {
    const file = join(dataDir, 'host-password.txt');
    if (!existsSync(file)) {
      mkdirSync(dataDir, { recursive: true });
      const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
      const part = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('');
      writeFileSync(file, `${part()}-${part()}-${part()}\n`, { mode: 0o600 });
    }
    password = readFileSync(file, 'utf8').trim();
    console.log(`The host password is in ${file}`);
  }
  return { dataDir, password, maxStorageBytes: (Number(process.env.MAX_STORAGE_GB) || 20) * 1e9, trustProxy: process.env.TRUST_PROXY === '1' };
}
