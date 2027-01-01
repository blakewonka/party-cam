// A party's poster design: what the organizer edits, the server keeps and the printer gets.
//
// Positions are percentages of the page (of each side), so a design survives a change of paper.
// Sizes are in units: about a hundredth of the page's width, less on wide pages.

export const PAGES = {
  a4: { name: 'A4', width: 210, height: 297 }, letter: { name: 'US Letter', width: 215.9, height: 279.4 },
  a5: { name: 'A5', width: 148, height: 210 }, square: { name: 'Square', width: 210, height: 210 },
} as const;
export type PageSize = keyof typeof PAGES;

/** All of them have the letters of Azerbaijani, Turkish, Russian and western European languages. */
export const FONTS = {
  system: { name: 'Clean', family: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', weights: [400, 700] },
  montserrat: { name: 'Modern', family: '"Montserrat"', weights: [400, 700] },
  oswald: { name: 'Tall', family: '"Oswald"', weights: [400, 700] },
  playfair: { name: 'Elegant', family: '"Playfair Display"', weights: [400, 700] },
  comfortaa: { name: 'Round', family: '"Comfortaa"', weights: [400, 700] },
  caveat: { name: 'Handwritten', family: '"Caveat"', weights: [400, 700] },
  lobster: { name: 'Retro', family: '"Lobster"', weights: [400] },
} as const;
export type Font = keyof typeof FONTS;

interface Base { id: string; /** The middle, in % of the page. */ x: number; y: number }
export interface TextItem extends Base {
  kind: 'text';
  /** May contain {name}, {date}, {code} and {address}, which are filled in. */
  text: string; font: Font; bold: boolean; size: number; color: string; align: 'left' | 'center' | 'right';
  /** Width of the box; long words make the text smaller instead of sticking out. */
  w: number;
  /** Gets smaller to stay within this many lines, unless 0. */
  lines: number;
}
export interface CodeItem extends Base { kind: 'code'; style: 'tiles' | 'plain'; font: Font; size: number; color: string; background: string }
export interface QrItem extends Base {
  kind: 'qr'; w: number; dots: 'round' | 'square' | 'soft'; eyes: 'soft' | 'square' | 'circle';
  color: string; eyeColor: string; background: string; frame: 'finder' | 'line' | 'none'; frameColor: string;
  middle: 'camera' | 'image' | 'none'; accent: string; image: string | null;
}
export interface ImageItem extends Base { kind: 'image'; image: string; w: number; /** Height divided by width. */ ratio: number; radius: number }
export interface ShapeItem extends Base { kind: 'shape'; shape: 'box' | 'circle'; w: number; h: number; color: string; radius: number }
export type PosterItem = TextItem | CodeItem | QrItem | ImageItem | ShapeItem;

export interface Poster {
  version: 1; page: PageSize; landscape: boolean;
  background: { color: string; image: string | null; /** 0–90 % black over the image. */ dim: number };
  /** From back to front. Always exactly one QR code. */
  items: PosterItem[];
}

export const MIN_QR = 24; // units: 5 cm on A4
export const MAX_ITEMS = 40;
export const MAX_TEXT = 500;
export const MAX_IMAGE_BYTES = 10e6;
export const MAX_IMAGES = 50; // per party
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IMAGE_ID = /^[0-9a-f]{32}$/;

const COLOR = /^#[0-9a-f]{6}$/;
type Given = Record<string, unknown>;

/** The design with only what belongs in it, or null if something is wrong. */
export function checkPoster(given: unknown): Poster | null {
  const bad = Symbol('bad');
  const object = (v: unknown): Given => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad; return v as Given; };
  const number = (v: unknown, min: number, max: number) => { if (typeof v !== 'number' || !(v >= min && v <= max)) throw bad; return Math.round(v * 1000) / 1000; };
  const color = (v: unknown) => { if (typeof v !== 'string' || !COLOR.test(v)) throw bad; return v; };
  const flag = (v: unknown) => { if (typeof v !== 'boolean') throw bad; return v; };
  const one = <T extends string>(v: unknown, of: readonly T[]) => { if (!of.includes(v as T)) throw bad; return v as T; };
  const image = (v: unknown) => { if (typeof v !== 'string' || !IMAGE_ID.test(v)) throw bad; return v; };
  const fonts = Object.keys(FONTS) as Font[];

  const item = (v: unknown): PosterItem => {
    const g = object(v);
    if (typeof g.id !== 'string' || !/^[\w-]{1,40}$/.test(g.id)) throw bad;
    const base = { id: g.id, x: number(g.x, 0, 100), y: number(g.y, 0, 100) };
    switch (g.kind) {
      case 'text':
        if (typeof g.text !== 'string' || g.text.length > MAX_TEXT) throw bad;
        return { ...base, kind: 'text', text: g.text, font: one(g.font, fonts), bold: flag(g.bold), size: number(g.size, 1, 60), color: color(g.color), align: one(g.align, ['left', 'center', 'right']), w: number(g.w, 5, 200), lines: number(g.lines, 0, 10) };
      case 'code': return { ...base, kind: 'code', style: one(g.style, ['tiles', 'plain']), font: one(g.font, fonts), size: number(g.size, 1.5, 16), color: color(g.color), background: color(g.background) };
      case 'qr': {
        const middle = one(g.middle, ['camera', 'image', 'none']);
        return {
          ...base, kind: 'qr', w: number(g.w, MIN_QR, 200), dots: one(g.dots, ['round', 'square', 'soft']), eyes: one(g.eyes, ['soft', 'square', 'circle']), color: color(g.color), eyeColor: color(g.eyeColor),
          background: color(g.background), frame: one(g.frame, ['finder', 'line', 'none']), frameColor: color(g.frameColor), middle, accent: color(g.accent), image: middle === 'image' || g.image !== null ? image(g.image) : null,
        };
      }
      case 'image': return { ...base, kind: 'image', image: image(g.image), w: number(g.w, 2, 300), ratio: number(g.ratio, 0.05, 20), radius: number(g.radius, 0, 50) };
      case 'shape': return { ...base, kind: 'shape', shape: one(g.shape, ['box', 'circle']), w: number(g.w, 0.2, 300), h: number(g.h, 0.2, 300), color: color(g.color), radius: number(g.radius, 0, 50) };
      default: throw bad;
    }
  };

  try {
    const g = object(given), background = object(g.background);
    if (g.version !== 1 || !Array.isArray(g.items) || g.items.length > MAX_ITEMS) return null;
    const items = g.items.map(item);
    if (items.filter(({ kind }) => kind === 'qr').length !== 1 || new Set(items.map(({ id }) => id)).size !== items.length) return null;
    return {
      version: 1, page: one(g.page, Object.keys(PAGES) as PageSize[]), landscape: flag(g.landscape),
      background: { color: color(background.color), image: background.image === null ? null : image(background.image), dim: number(background.dim, 0, 90) }, items,
    };
  } catch (error) {
    if (error === bad) return null;
    throw error;
  }
}

/** Every uploaded image a design uses. */
export function imagesIn({ background, items }: Poster) {
  return new Set([background.image, ...items.map((item) => ('image' in item ? item.image : null))].filter((id): id is string => id !== null));
}
/** The same design with its images replaced, for a copy. */
export function withImages(poster: Poster, ids: ReadonlyMap<string, string>): Poster {
  const swap = (id: string) => ids.get(id) ?? id;
  return {
    ...poster, background: { ...poster.background, image: poster.background.image && swap(poster.background.image) },
    items: poster.items.map((item) => ('image' in item && item.image ? { ...item, image: swap(item.image) } : item)),
  };
}
