// What the pages and the server agree on about parties.

export const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // none that look alike
export const CODE_PATTERN = /^[a-hjkmnp-z2-9]{8}$/;
export const MAX_PARTY_NAME = 60;
export const MAX_WELCOME = 300;
export const MIN_PARTY_BYTES = 100e6;
/** How long after the end photos that were taken in time can still arrive. */
export const GRACE_MS = 24 * 3600e3;

/** `status` is what the organizer chose; `state` also counts the end time. */
export type PartyState = 'upcoming' | 'open' | 'closed';

/** All a guest's phone gets to know. */
export interface PartyInfo {
  code: string; name: string; date: string; welcome: string; state: PartyState; allowVideo: boolean;
  /** The one photos belonged to before there were several. */
  first: boolean;
}

export interface PartySettings {
  name: string;
  /** YYYY-MM-DD, or empty. */
  date: string;
  welcome: string; allowVideo: boolean; maxBytes: number;
  /** Closes by itself then, unless null. */
  endsAt: number | null;
}

export interface PartyOverview extends PartyInfo, PartySettings {
  createdAt: number; closedAt: number | null;
  photos: number; videos: number; guests: number; bytes: number;
  /** When something last arrived. */
  lastAt: number | null;
}

export type EventKind = 'created' | 'opened' | 'closed' | 'edited' | 'password' | 'deleted';
export type Activity = { at: number; code: string; party: string } & (
  | { kind: 'shared'; guest: string; photos: number; videos: number }
  | { kind: EventKind }
);

export interface Overview {
  parties: PartyOverview[]; activity: Activity[];
  usedBytes: number; maxBytes: number; freeBytes: number;
}
