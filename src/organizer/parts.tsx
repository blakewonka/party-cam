// What the organizer's page, a party's page and the home screen have in common.
import { useRef } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Badge } from '@openai/apps-sdk-ui/components/Badge';
import { formatBytes } from '../shared/media.ts';
import type { Activity, Overview, PartyOverview, PartyState } from '../shared/party.ts';
import { Ticker, useListMotion } from '../ui/motion.tsx';

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "Just now", "5 min ago", or the time and date. */
export function ago(at: number) {
  const minutes = Math.floor((Date.now() - at) / 60e3);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const date = new Date(at), today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', ...(!today && { day: 'numeric', month: 'short' }) });
}

const STATES: Record<PartyState, { text: string; color: 'success' | 'info' | 'secondary' }> = {
  open: { text: 'Open', color: 'success' }, upcoming: { text: 'Not started', color: 'info' }, closed: { text: 'Closed', color: 'secondary' },
};
export const StateBadge = ({ state }: { state: PartyState }) => <Badge color={STATES[state].color} size="lg" pill><Ticker value={STATES[state].text} /></Badge>;

export const Offline = () => <Alert color="warning" variant="soft" title="Can’t reach the server" description="What you see may be out of date until the connection is back." />;

export function Warnings({ overview: { parties, usedBytes, maxBytes, freeBytes } }: { overview: Overview }) {
  const full = parties.filter((p) => p.state === 'open' && p.bytes > p.maxBytes * 0.9);
  const tight = usedBytes > maxBytes * 0.9 || freeBytes < 5e9;
  return (
    <>
      {tight && <Alert color="danger" variant="soft" title="Storage is almost full" description={`New photos will be refused soon. ${formatBytes(Math.max(0, Math.min(maxBytes - usedBytes, freeBytes)))} left for all parties together.`} />}
      {full.map((p) => <Alert key={p.code} color="warning" variant="soft" title={`${p.name} has almost used up its storage`} description={`${formatBytes(p.bytes)} of ${formatBytes(p.maxBytes)}. Edit the party to give it more.`} />)}
    </>
  );
}

export const Stats = ({ party }: { party: PartyOverview }) => (
  <dl className="grid grid-cols-4 gap-2">
    {([['Photos', party.photos.toLocaleString()], ['Videos', party.videos.toLocaleString()], ['Guests', party.guests.toLocaleString()], ['Storage', formatBytes(party.bytes)]] as const).map(([label, value]) => (
      <div key={label} className="flex flex-col-reverse min-w-0">
        <dt className="text-xs text-secondary">{label}</dt>
        <dd className="font-semibold tabular-nums whitespace-nowrap"><Ticker value={value} /></dd>
      </div>
    ))}
  </dl>
);

function describe(e: Activity) {
  switch (e.kind) {
    case 'shared': return `${e.guest || 'A guest'} shared ${[e.photos && count(e.photos, 'photo'), e.videos && count(e.videos, 'video')].filter(Boolean).join(' and ')}`;
    case 'created': return 'Party created';
    case 'opened': return 'Party opened';
    case 'closed': return 'Party closed';
    case 'edited': return 'Details changed';
    case 'deleted': return 'Party deleted';
  }
}

/** The same line keeps its key while its numbers grow, so only really new ones fade in. */
function withKeys(activity: Activity[]) {
  const seen = new Map<string, number>();
  return activity.map((e) => {
    const plain = e.kind === 'shared' ? `${e.code}-${e.guest}-${Math.floor(e.at / 600e3)}` : `${e.code}-${e.kind}-${e.at}`, count = (seen.get(plain) ?? 0) + 1;
    seen.set(plain, count);
    return { e, key: `${plain}-${count}` };
  });
}

export function ActivityList({ title, activity, withParty = false }: { title: string; activity: Activity[]; withParty?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  useListMotion(list, activity);
  return (
    <section aria-labelledby="activity-title" className="min-w-0">
      <h2 id="activity-title" className="heading-sm mb-2">{title}</h2>
      <ul id="activity" ref={list} className="relative">
        {withKeys(activity).map(({ e, key }) => (
          <li key={key} data-id={key} className="flex gap-3 justify-between py-2.5 border-b border-subtle text-sm">
            <span className="min-w-0 break-words"><Ticker value={describe(e)} />{withParty && <span className="block text-secondary">{e.party}</span>}</span>
            <time dateTime={new Date(e.at).toISOString()} className="text-secondary whitespace-nowrap">{ago(e.at)}</time>
          </li>
        ))}
      </ul>
    </section>
  );
}
