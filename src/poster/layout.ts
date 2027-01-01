// Where everything on a poster goes, in millimetres. No DOM, so it can be tested directly.
import type { PartyInfo } from '../shared/party.ts';
import { PAGES, type CodeItem, type Font, type Poster, type PosterItem, type TextItem } from '../shared/poster.ts';

/** Width of a text in em. */
export type Measure = (text: string, font: Font, bold: boolean) => number;
/** What the design is filled in with. */
export interface Content { party: PartyInfo; date: string; address: string; link: string }

export interface Box { x: number; y: number; w: number; h: number }
export interface TextLayout { size: number; lines: string[]; lineHeight: number; tracking: number }
export type Placed = { item: PosterItem; box: Box; text?: TextLayout };

export function pageOf({ page, landscape }: Pick<Poster, 'page' | 'landscape'>) {
  const { width: a, height: b } = PAGES[page];
  const [width, height] = landscape ? [b, a] : [a, b];
  return { width, height, unit: Math.min(width, height * 0.7) / 100 };
}

export const fillIn = (text: string, { party, date, address }: Content) =>
  text.replaceAll(/\{(name|date|code|address)\}/g, (_, key: string) => ({ name: party.name, date, code: party.code, address })[key]!).trim();

/** Large bold text looks better a little tighter. In em. */
export const trackingOf = ({ font, bold, size }: Pick<TextItem, 'font' | 'bold' | 'size'>) => (bold && size >= 6 && (font === 'system' || font === 'montserrat') ? -0.025 : 0);

const CHARS = (text: string) => [...text].length;

/** A text with a line limit takes at most this much height, as a part of its size, so what's below stays free. */
const FIT_HEIGHT = 1.5;

export function layoutText(item: TextItem, text: string, unit: number, measure: Measure): TextLayout {
  const tracking = trackingOf(item), limit = item.w * unit, lineHeight = item.size >= 6 ? 1.06 : 1.35;
  const width = (part: string) => measure(part, item.font, item.bold) + CHARS(part) * tracking;
  const wrap = (size: number, within = limit) => text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const longer = line ? `${line} ${word}` : word;
      if (line && width(longer) * size > within) { lines.push(line); line = word; } else line = longer;
    }
    return [...lines, line];
  });
  const full = item.size * unit, longest = Math.max(...text.split(/\s+/).map(width));
  let size = Math.min(full, limit / longest), lines = wrap(size);
  while (item.lines && size > unit && (lines.length > item.lines || (lines.length > 1 && lines.length * size * lineHeight > FIT_HEIGHT * full))) { size *= 0.97; lines = wrap(size); }
  // Lines of about the same length look better than one with a single word left over.
  for (let within = limit * 0.96; lines.length > 1 && within >= longest * size; within -= limit * 0.04) {
    const tighter = wrap(size, within);
    if (tighter.length > lines.length) break;
    lines = tighter;
  }
  return { size, lines, tracking, lineHeight };
}

export const TILE = { w: 1.43, h: 1.71, gap: 0.21 };
export const CODE_TRACKING = 0.16;
const codeWidth = ({ style, font }: CodeItem, code: string, measure: Measure) => (style === 'tiles' ? CHARS(code) * (TILE.w + TILE.gap) - TILE.gap : measure(code, font, true) + (CHARS(code) - 1) * CODE_TRACKING);

/** A frame adds this much on each side of the QR code, as a part of its width. */
export const FRAME = 0.0625;

/** Everything in drawing order. Texts that are empty, like a missing date, are left out. */
export function layoutPoster(poster: Poster, content: Content, measure: Measure): Placed[] {
  const { width, height, unit } = pageOf(poster);
  return poster.items.flatMap((item): Placed[] => {
    const place = (w: number, h: number) => ({ x: item.x / 100 * width - w / 2, y: item.y / 100 * height - h / 2, w, h });
    switch (item.kind) {
      case 'text': {
        const filled = fillIn(item.text, content);
        if (!filled) return [];
        const text = layoutText(item, filled, unit, measure);
        return [{ item, text, box: place(item.w * unit, text.lines.length * text.size * text.lineHeight) }];
      }
      case 'code': return [{ item, box: place(codeWidth(item, content.party.code, measure) * item.size * unit, (item.style === 'tiles' ? TILE.h : 1.2) * item.size * unit) }];
      case 'qr': { const w = item.w * unit * (item.frame === 'none' ? 1 : 1 + 2 * FRAME); return [{ item, box: place(w, w) }]; }
      case 'image': return [{ item, box: place(item.w * unit, item.w * unit * item.ratio) }];
      case 'shape': return [{ item, box: place(item.w * unit, item.h * unit) }];
    }
  });
}
