import { createHash, randomInt } from 'node:crypto';
import { CODE_LETTERS } from '../src/shared/party.ts';

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const newCode = () => Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
