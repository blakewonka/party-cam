import { useEffect, useRef, useState } from 'react';
import { Alert } from '@openai/apps-sdk-ui/components/Alert';
import { Button, ButtonLink } from '@openai/apps-sdk-ui/components/Button';
import { CheckCircle, ChevronLeft, DownloadSimple, Undo } from '@openai/apps-sdk-ui/components/Icon';
import type { PartyInfo } from '../../shared/party.ts';
import type { Poster } from '../../shared/poster.ts';
import { hasContrast, scans, toPng } from '../../poster/export.ts';
import { measure } from '../../poster/fonts.ts';
import { layoutPoster, pageOf, type Content } from '../../poster/layout.ts';
import { PrintedPoster } from '../../poster/Print.tsx';
import { defaultPoster } from '../../poster/templates.ts';
import { toast } from '../../ui/Toast.tsx';
import { loadPoster } from '../api.ts';
import { Canvas } from './Canvas.tsx';
import { contentFor, imageUrlFor, useEditor, type Saving } from './design.ts';
import { Panel } from './Panel.tsx';

interface Props { party: PartyInfo; others: PartyInfo[] }

export function PosterEditor({ party, others }: Props) {
  const [start, setStart] = useState<Poster | null>(null), [problem, setProblem] = useState<string | null>(null);
  const load = () => { setProblem(null); loadPoster(party.code).then((design) => setStart(design ?? defaultPoster(party)), (error: Error) => setProblem(error.message)); };
  useEffect(load, [party.code]);
  if (start) return <Editor party={party} others={others} start={start} />;
  return <main className="min-h-dvh grid place-content-center gap-4 p-5 text-center text-secondary" role="status">{problem ?? 'Loading…'}{problem && <Button color="secondary" variant="soft" size="xl" onClick={load}>Try again</Button>}</main>;
}

const SAVING: Record<Saving, string> = { saved: 'Saved', saving: 'Saving…', failed: 'Not saved yet. Trying again…' };

function Editor({ party, others, start }: Props & { start: Poster }) {
  const { poster, change, saving, undo, redo, canUndo, canRedo } = useEditor(party, start);
  const [selected, select] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const content = contentFor(party), imageUrl = imageUrlFor(party.code), page = pageOf(poster);
  const scan = useScan(svg, poster, content);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || (e.target as Element).matches('textarea, input:not([type=range], [type=color])')) return;
      e.preventDefault();
      if (e.shiftKey) redo(); else undo();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const save = async () => {
    setBusy(true);
    try {
      const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await toPng(svg.current!)), download: `party-cam-poster-${party.code}.png` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    } catch (error) { console.error(error); toast('The picture couldn’t be made. Try printing to PDF instead.'); }
    setBusy(false);
  };

  return (
    <div className="h-dvh flex flex-col">
      <header className="bg-surface border-b border-subtle px-4 py-3 flex flex-wrap items-center gap-2">
        <ButtonLink href={`#${party.code}`} color="secondary" variant="soft" size="xl" className="w-10 !px-0" aria-label="Back to the party"><ChevronLeft /></ButtonLink>
        <div className="flex-1 min-w-30">
          <h1 className="font-semibold truncate">Poster for {party.name}</h1>
          <p id="saving" role="status" className="text-xs text-secondary">{SAVING[saving]}</p>
        </div>
        <Button color="secondary" variant="soft" size="xl" uniform disabled={!canUndo} onClick={undo} aria-label="Undo"><Undo /></Button>
        <Button color="secondary" variant="soft" size="xl" uniform disabled={!canRedo} onClick={redo} aria-label="Redo"><Undo style={{ transform: 'scaleX(-1)' }} /></Button>
        <Button color="secondary" variant="soft" size="xl" loading={busy} onClick={save}><DownloadSimple />Image</Button>
        <Button color="primary" size="xl" onClick={() => print()}>Print</Button>
      </header>
      <div className="flex-1 min-h-0 flex flex-col md:flex-row">
        <main className="relative h-[44dvh] md:h-auto md:flex-1 min-w-0 bg-surface-tertiary p-4 md:p-8" onPointerDown={(e) => { if (e.target === e.currentTarget) select(null); }}>
          <div className="size-full grid place-items-center [container-type:size]">
            <div style={{ width: `min(100cqw, ${100 * page.width / page.height}cqh)`, aspectRatio: `${page.width} / ${page.height}` }}>
              <Canvas svgRef={svg} poster={poster} content={content} imageUrl={imageUrl} change={change} selected={selected} select={select} />
            </div>
          </div>
        </main>
        <aside aria-label="Poster settings" className="flex-1 md:flex-none md:w-85 min-h-0 overflow-y-auto bg-surface border-t md:border-t-0 md:border-l border-subtle p-5">
          <div id="scan" role="status" data-scan={scan} className="mb-5">
            {scan === 'good' && <p className="appear flex items-center gap-1.5 text-sm text-secondary"><CheckCircle width={18} height={18} className="text-success" />The QR code scans</p>}
            {scan === 'checking' && <p className="text-sm text-secondary">Checking the QR code…</p>}
            {scan === 'contrast' && <Alert className="appear" color="warning" variant="soft" title="Phones may not read this QR code" description="Make its dots and corners darker, or its card lighter." />}
            {scan === 'bad' && <Alert className="appear" color="danger" variant="soft" title="This QR code doesn’t scan" description="Move things away from it, or try simpler dots or a smaller logo." />}
          </div>
          <Panel party={party} others={others} poster={poster} content={content} imageUrl={imageUrl} change={change} selected={selected} select={select} />
        </aside>
      </div>
      <PrintedPoster poster={poster} content={content} imageUrl={imageUrl} />
    </div>
  );
}

/** Scans the poster shortly after every change. */
function useScan(svg: React.RefObject<SVGSVGElement | null>, poster: Poster, content: Content) {
  const [result, setResult] = useState<'checking' | 'good' | 'contrast' | 'bad'>('checking');
  const { link } = content;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const qr = layoutPoster(poster, content, measure).find(({ item }) => item.kind === 'qr')!;
      let next: typeof result = 'bad';
      try { if (await scans(svg.current!, qr.box, link)) next = qr.item.kind === 'qr' && hasContrast(qr.item) ? 'good' : 'contrast'; } catch (error) { console.error(error); }
      if (current) setResult(next);
    }, 350);
    return () => { current = false; clearTimeout(timer); };
  }, [poster, link]);
  return result;
}
