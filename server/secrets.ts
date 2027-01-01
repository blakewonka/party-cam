import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { CODE_LETTERS } from '../src/shared/party.ts';

const derive = promisify(scrypt) as (password: string, salt: string, size: number) => Promise<Buffer>;
const letters = (count: number) => Array.from({ length: count }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const newToken = () => randomBytes(32).toString('hex');
export const newCode = () => letters(8);
export const newPassword = () => `${letters(4)}-${letters(4)}-${letters(4)}`;

/** Salted and slow to guess, so a stolen database doesn't give passwords away. */
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${(await derive(password, salt, 32)).toString('hex')}`;
}
export async function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(await derive(password, salt, 32), Buffer.from(hash, 'hex'));
}
