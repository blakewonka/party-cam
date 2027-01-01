import { MAX_NAME_LENGTH } from '../shared/media.ts';

/** Who is taking photos here. Exists once they've been told the host sees them. */
export interface Guest { name: string; key: string }
const STORAGE = 'party-cam-guest';

let guest: Guest | null = read();
function read(): Guest | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE)!);
    return /^[0-9a-f]{64}$/.test(saved.key) ? { name: String(saved.name), key: saved.key } : null;
  } catch { return null; }
}
const hex = (bytes: number) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');

export const newId = () => hex(16);
export const getGuest = () => guest;

/** The key proves later that a photo is theirs to delete. */
export function agree(name: string) {
  guest = { name: name.trim().slice(0, MAX_NAME_LENGTH), key: guest?.key ?? hex(32) };
  try { localStorage.setItem(STORAGE, JSON.stringify(guest)); } catch { /* private mode: asked again next time */ }
}
