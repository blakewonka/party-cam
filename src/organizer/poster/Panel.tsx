import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { ArrowDown, ArrowUp, ChevronLeft, Images, SquareImage, Text, Trash } from '@openai/apps-sdk-ui/components/Icon';
import { Textarea } from '@openai/apps-sdk-ui/components/Textarea';
import type { PartyInfo } from '../../shared/party.ts';
import { FONTS, IMAGE_TYPES, MAX_ITEMS, MAX_TEXT, MIN_QR, PAGES, type Font, type PageSize, type Poster, type PosterItem, type QrItem } from '../../shared/poster.ts';
import { PosterView, type ImageUrl } from '../../poster/PosterView.tsx';
import { TEMPLATES, whatFor } from '../../poster/templates.ts';
import type { Content } from '../../poster/layout.ts';
import { toast } from '../../ui/Toast.tsx';
import { copyPoster, uploadImage } from '../api.ts';
import type { Change } from './design.ts';
import { Choice, ColorField, Row, SelectField, SliderField } from './fields.tsx';
import { addItem, nameOf, newItemId, prepareImage, reorder, withItem, withoutItem } from './items.ts';

interface Props {
  party: PartyInfo; others: PartyInfo[]; poster: Poster; content: Content; imageUrl: ImageUrl; change: Change;
  selected: string | null; select: (id: string | null) => void;
}
const FONT_OPTIONS = (Object.keys(FONTS) as Font[]).map((font) => [font, FONTS[font].name] as const);

export function Panel(props: Props) {
  const item = props.poster.items.find(({ id }) => id === props.selected), view = item ? 'item' : 'poster';
  // Going into something and back out moves; from one thing straight to the next happens too often for that.
  const last = useRef({ view, enter: '' });
  if (view !== last.current.view) last.current = { view, enter: item ? 'enter-forward' : 'enter-back' };
  return <div key={view} className={last.current.enter}>{item ? <ItemSettings key={item.id} {...props} item={item} /> : <PosterSettings {...props} />}</div>;
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="grid grid-cols-1 gap-4 border-b border-subtle py-5 first:pt-0 last:border-0"><h2 className="heading-xs">{title}</h2>{children}</section>
);

/** A button that asks for an image, prepares and uploads it. */
function ImageButton({ code, onDone, children }: { code: string; onDone: (id: string, ratio: number) => void; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const { blob, ratio } = await prepareImage(file);
      onDone(await uploadImage(code, blob), ratio);
    } catch (error) { toast((error as Error).message); }
    setBusy(false);
  };
  return (
    <>
      <input ref={input} type="file" accept={IMAGE_TYPES.join()} hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ''; }} />
      <Button color="secondary" variant="soft" size="xl" block loading={busy} onClick={() => input.current!.click()}>{children}</Button>
    </>
  );
}

/* ---------- Nothing selected: the poster as a whole ---------- */

function PosterSettings({ party, others, poster, content, imageUrl, change, select }: Props) {
  const { background } = poster, full = poster.items.length >= MAX_ITEMS;
  const add = (item: PosterItem) => { change(addItem(poster, item)); select(item.id); };
  // The upload may take a while: change what's there then, not what was there before.
  const current = useRef(poster);
  current.current = poster;
  const setBackground = (to: Partial<Poster['background']>, key = '') => change({ ...current.current, background: { ...current.current.background, ...to } }, key);
  return (
    <>
      <Section title="Templates">
        <div className="grid grid-cols-3 gap-2.5">
          {TEMPLATES.map(({ id, name, make }) => (
            <button key={id} type="button" onClick={() => { const to = make(whatFor(party)); change({ ...to, page: poster.page, landscape: poster.landscape }); }} className="press grid gap-1 text-xs text-secondary rounded-md">
              <PosterView poster={make(whatFor(party))} content={content} imageUrl={imageUrl} className="w-full rounded-md border border-default pointer-events-none" />{name}
            </button>
          ))}
        </div>
        {others.length > 0 && (
          <SelectField label="Use the design of another party" value="" options={[['', 'Choose a party'], ...others.map(({ code, name }) => [code, name] as const)]}
            onChange={async (from) => {
              if (!from) return;
              try {
                const design = await copyPoster(party.code, from);
                change(design ?? TEMPLATES[0].make(whatFor(party)));
                toast('Design copied');
              } catch (error) { toast((error as Error).message); }
            }} />
        )}
      </Section>
      <Section title="Add">
        <div className="grid grid-cols-2 gap-2">
          <Button color="secondary" variant="soft" size="xl" block disabled={full} onClick={() => add({ id: newItemId(), kind: 'text', x: 50, y: 50, text: 'New text', font: 'system', bold: true, size: 5, color: '#000000', align: 'center', w: 60, lines: 0 })}><Text />Text</Button>
          <ImageButton code={party.code} onDone={(image, ratio) => { const item: PosterItem = { id: newItemId(), kind: 'image', x: 50, y: 50, image, w: ratio > 1 ? 40 / ratio : 40, ratio, radius: 0 }; change(addItem(current.current, item)); select(item.id); }}><SquareImage />Image</ImageButton>
          <Button color="secondary" variant="soft" size="xl" block disabled={full} onClick={() => add({ id: newItemId(), kind: 'shape', shape: 'box', x: 50, y: 50, w: 40, h: 20, color: '#ffffff', radius: 15 })}>Box</Button>
          <Button color="secondary" variant="soft" size="xl" block disabled={full} onClick={() => add({ id: newItemId(), kind: 'shape', shape: 'circle', x: 50, y: 50, w: 25, h: 25, color: '#ffffff', radius: 0 })}>Circle</Button>
          {!poster.items.some(({ kind }) => kind === 'code') && (
            <Button color="secondary" variant="soft" size="xl" block disabled={full} onClick={() => add({ id: newItemId(), kind: 'code', x: 50, y: 90, style: 'tiles', font: 'system', size: 4.2, color: '#ffffff', background: '#000000' })}>Party code</Button>
          )}
        </div>
      </Section>
      <Section title="Background">
        <ColorField label="Color" value={background.color} onChange={(color) => setBackground({ color }, 'background-color')} />
        <ImageButton code={party.code} onDone={(image) => setBackground({ image })}><Images />{background.image ? 'Change photo' : 'Use a photo'}</ImageButton>
        {background.image && <>
          <SliderField label="Darker photo" value={background.dim} min={0} max={90} unit=" %" onChange={(dim) => setBackground({ dim }, 'dim')} />
          <Button color="danger" variant="ghost" size="lg" onClick={() => setBackground({ image: null })}>Remove photo</Button>
        </>}
      </Section>
      <Section title="Page">
        <SelectField label="Size" value={poster.page} options={(Object.keys(PAGES) as PageSize[]).map((page) => [page, PAGES[page].name] as const)} onChange={(page) => change({ ...poster, page })} />
        {poster.page !== 'square' && <Choice label="Direction" value={poster.landscape ? 'landscape' : 'portrait'} options={[['portrait', 'Portrait'], ['landscape', 'Landscape']]} onChange={(to) => change({ ...poster, landscape: to === 'landscape' })} />}
      </Section>
      <Section title="Everything on the poster">
        <ul id="layers" className="grid grid-cols-1 gap-0.5 -mx-2">
          {[...poster.items].reverse().map((item) => (
            <li key={item.id}><button type="button" onClick={() => select(item.id)} className="w-full truncate rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-secondary">{nameOf(item, content)}</button></li>
          ))}
        </ul>
        <Button color="secondary" variant="soft" size="xl" block onClick={() => change(TEMPLATES[0].make(whatFor(party)))}>Start over</Button>
      </Section>
    </>
  );
}

/* ---------- One thing selected ---------- */

function ItemSettings({ party, poster, content, change, select, item }: Props & { item: PosterItem }) {
  const current = useRef(poster);
  current.current = poster;
  /** Changes to one setting in a row are one undo step. */
  const set = (to: object, key = Object.keys(to).join()) => change(withItem(current.current, { ...current.current.items.find(({ id }) => id === item.id) ?? item, ...to } as PosterItem), `${item.id}-${key}`);
  const index = poster.items.indexOf(item);
  return (
    <div className="grid grid-cols-1 gap-5">
      <div className="flex items-center gap-2">
        <Button color="secondary" variant="soft" size="xl" uniform onClick={() => select(null)} aria-label="Back to the whole poster"><ChevronLeft /></Button>
        <h2 className="heading-xs truncate">{item.kind === 'text' ? 'Text' : nameOf(item, content)}</h2>
      </div>
      {item.kind === 'text' && <TextSettings item={item} set={set} />}
      {item.kind === 'code' && <>
        <Choice label="Style" value={item.style} options={[['tiles', 'Tiles'], ['plain', 'Plain']]} onChange={(style) => set(item.color === (style === 'plain' ? '#ffffff' : '#000000') ? { style, color: style === 'plain' ? '#000000' : '#ffffff' } : { style })} />
        <SelectField label="Font" value={item.font} options={FONT_OPTIONS} onChange={(font) => set({ font })} />
        <SliderField label="Size" value={item.size} min={1.5} max={12} step={0.1} onChange={(size) => set({ size })} />
        <ColorField label="Letters" value={item.color} onChange={(color) => set({ color })} />
        {item.style === 'tiles' && <ColorField label="Tiles" value={item.background} onChange={(background) => set({ background })} />}
      </>}
      {item.kind === 'qr' && <QrSettings code={party.code} item={item} set={set} />}
      {item.kind === 'image' && <>
        <SliderField label="Size" value={item.w} min={2} max={150} onChange={(w) => set({ w })} />
        <SliderField label="Round corners" value={item.radius} min={0} max={50} unit=" %" onChange={(radius) => set({ radius })} />
        <ImageButton code={party.code} onDone={(image, ratio) => set({ image, ratio })}>Change image</ImageButton>
      </>}
      {item.kind === 'shape' && <>
        <ColorField label="Color" value={item.color} onChange={(color) => set({ color })} />
        <SliderField label="Width" value={item.w} min={0.2} max={150} step={0.1} onChange={(w) => set({ w })} />
        <SliderField label="Height" value={item.h} min={0.2} max={150} step={0.1} onChange={(h) => set({ h })} />
        {item.shape === 'box' && <SliderField label="Round corners" value={item.radius} min={0} max={50} unit=" %" onChange={(radius) => set({ radius })} />}
      </>}
      <div className="grid grid-cols-2 gap-2 border-t border-subtle pt-5">
        <Button color="secondary" variant="soft" size="xl" block disabled={index === poster.items.length - 1} onClick={() => change(reorder(poster, item.id, 1))}><ArrowUp />Forward</Button>
        <Button color="secondary" variant="soft" size="xl" block disabled={index === 0} onClick={() => change(reorder(poster, item.id, -1))}><ArrowDown />Backward</Button>
        <Button color="secondary" variant="soft" size="xl" block disabled={item.x === 50} onClick={() => set({ x: 50 })}>Center</Button>
        {item.kind !== 'qr' && <Button color="danger" variant="soft" size="xl" block onClick={() => { change(withoutItem(poster, item.id)); select(null); }}><Trash />Delete</Button>}
      </div>
    </div>
  );
}

type Set = (to: object, key?: string) => void;

function TextSettings({ item, set }: { item: Extract<PosterItem, { kind: 'text' }>; set: Set }) {
  const id = useId();
  return (
    <>
      <Row label="Text" htmlFor={id}>
        <Textarea id={id} size="xl" rows={3} maxLength={MAX_TEXT} value={item.text} onChange={(e) => set({ text: e.target.value })} />
        <p className="text-xs text-secondary mt-1.5">Filled in by itself: {'{name}'}, {'{date}'}, {'{code}'} and {'{address}'}.</p>
      </Row>
      <SelectField label="Font" value={item.font} options={FONT_OPTIONS} onChange={(font) => set({ font })} />
      {FONTS[item.font].weights.length > 1 && <Choice label="Weight" value={item.bold ? 'bold' : 'normal'} options={[['normal', 'Normal'], ['bold', 'Bold']]} onChange={(to) => set({ bold: to === 'bold' })} />}
      <SliderField label="Size" value={item.size} min={1} max={40} step={0.1} onChange={(size) => set({ size })} />
      <SliderField label="Width of the text box" value={item.w} min={5} max={100} onChange={(w) => set({ w })} />
      <ColorField label="Color" value={item.color} onChange={(color) => set({ color })} />
      <Choice label="Alignment" value={item.align} options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} onChange={(align) => set({ align })} />
    </>
  );
}

function QrSettings({ code, item, set }: { code: string; item: QrItem; set: Set }) {
  return (
    <>
      <SliderField label="Size" value={item.w} min={MIN_QR} max={95} onChange={(w) => set({ w })} />
      <Choice label="Dots" value={item.dots} options={[['round', 'Round'], ['soft', 'Soft'], ['square', 'Square']]} onChange={(dots) => set({ dots })} />
      <Choice label="Corners" value={item.eyes} options={[['soft', 'Soft'], ['circle', 'Round'], ['square', 'Square']]} onChange={(eyes) => set({ eyes })} />
      <ColorField label="Dots color" value={item.color} onChange={(color) => set({ color })} />
      <ColorField label="Corners color" value={item.eyeColor} onChange={(eyeColor) => set({ eyeColor })} />
      <ColorField label="Card color" value={item.background} onChange={(background) => set({ background })} />
      <Choice label="Frame" value={item.frame} options={[['finder', 'Camera'], ['line', 'Line'], ['none', 'None']]} onChange={(frame) => set({ frame })} />
      {item.frame !== 'none' && <ColorField label="Frame color" value={item.frameColor} onChange={(frameColor) => set({ frameColor })} />}
      <Choice label="In the middle" value={item.middle} options={item.image ? [['camera', 'Camera'], ['image', 'Logo'], ['none', 'Nothing']] : [['camera', 'Camera'], ['none', 'Nothing']]} onChange={(middle) => set({ middle })} />
      {item.middle === 'camera' && <ColorField label="Lens color" value={item.accent} onChange={(accent) => set({ accent })} />}
      <ImageButton code={code} onDone={(image) => set({ middle: 'image', image })}>{item.middle === 'image' ? 'Change logo' : 'Put your logo in the middle'}</ImageButton>
    </>
  );
}
