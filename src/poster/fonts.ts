import { useEffect, useState } from 'react';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/700.css';
import '@fontsource/oswald/400.css';
import '@fontsource/oswald/700.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/comfortaa/400.css';
import '@fontsource/comfortaa/700.css';
import '@fontsource/caveat/400.css';
import '@fontsource/caveat/700.css';
import '@fontsource/lobster/400.css';
import { FONTS, type Font, type Poster } from '../shared/poster.ts';
import type { Measure } from './layout.ts';

export const weightOf = (font: Font, bold: boolean) => (bold ? FONTS[font].weights.at(-1)! : FONTS[font].weights[0]);

let context: CanvasRenderingContext2D | null = null;
const widths = new Map<string, number>();
/** Width of a text in em. */
export const measure: Measure = (text, font, bold) => {
  const style = `${weightOf(font, bold)} 100px ${FONTS[font].family}`, key = `${style}|${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    context ??= document.createElement('canvas').getContext('2d')!;
    context.font = style;
    widths.set(key, width = context.measureText(text).width / 100);
  }
  return width;
};

/** Loads what the design needs; the component draws again once it's there. */
export function useFonts(poster: Poster, text: string) {
  const fonts = [...new Set(poster.items.flatMap((item) => (item.kind === 'text' ? [`${weightOf(item.font, item.bold)} 20px ${FONTS[item.font].family}`] : item.kind === 'code' ? [`${weightOf(item.font, true)} 20px ${FONTS[item.font].family}`] : [])))].sort();
  const key = fonts.join('|');
  const [ready, setReady] = useState('');
  useEffect(() => {
    let current = true;
    Promise.all(fonts.map((font) => document.fonts.load(font, text))).catch(() => {}).then(() => {
      if (!current) return;
      widths.clear(); // measured with a stand-in so far
      setReady(`${key}|${text}`);
    });
    return () => { current = false; };
  }, [key, text]);
  return ready === `${key}|${text}`;
}
