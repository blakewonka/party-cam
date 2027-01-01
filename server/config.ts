import { resolve } from 'node:path';

/** Settings from the environment. */
export const readConfig = () => ({
  dataDir: resolve(process.env.DATA_DIR || 'data'),
  maxStorageBytes: (Number(process.env.MAX_STORAGE_GB) || 20) * 1e9,
  trustProxy: process.env.TRUST_PROXY === '1',
});
