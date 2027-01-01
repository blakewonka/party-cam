import type { PartyInfo } from '../shared/party.ts';

declare const __STANDALONE__: boolean | undefined;
/** True in the version without a server: no parties, nobody to share with. */
export const standalone = typeof __STANDALONE__ !== 'undefined' && __STANDALONE__;

/** Stands in for a party there. Nothing is ever asked or sent about it. */
export const nobody: PartyInfo = { code: '', name: 'Party Cam', date: '', welcome: '', state: 'open', allowVideo: true, first: false };
