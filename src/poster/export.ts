// Turns the poster on the page into pixels: for a download, and to check that its code scans.
import type { QrItem } from '../shared/poster.ts';
import type { Box } from './layout.ts';

const dataUrl = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  const blob = await res.blob();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

/** True if the text has letters from a @font-face's range, like "U+0-FF, U+131". */
function covers(range: string, text: string) {
  const parts = range.split(',').map((part) => part.trim().replace(/^U\+/i, '').split('-').map((hex) => parseInt(hex, 16)));
  return [...text].some((letter) => { const code = letter.codePointAt(0)!; return parts.some(([from, to = from]) => code >= from && code <= to); });
}

/** The fonts the picture uses, written into it: pictures can't reach the page's fonts. */
async function fontRules(svg: SVGSVGElement) {
  const texts = [...svg.querySelectorAll('text')], rules: string[] = [];
  for (const sheet of document.styleSheets) {
    let found: CSSRuleList;
    try { found = sheet.cssRules; } catch { continue; }
    for (const rule of found) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const value = (name: string) => rule.style.getPropertyValue(name);
      const family = value('font-family').replace(/["']/g, '');
      const used = texts.filter((t) => t.style.fontFamily.includes(family) && t.getAttribute('font-weight') === value('font-weight')).map((t) => t.textContent).join('');
      const url = /url\(["']?([^"')]+)["']?\)/.exec(value('src'))?.[1];
      if (!used || !url || !covers(value('unicode-range') || 'U+0-10FFFF', used)) continue;
      const source = url.startsWith('data:') ? url : await dataUrl(new URL(url, sheet.href ?? location.href).href);
      rules.push(`@font-face{font-family:"${family}";font-weight:${value('font-weight')};src:url(${source});unicode-range:${value('unicode-range') || 'U+0-10FFFF'}}`);
    }
  }
  return rules.join('');
}

async function draw(svg: SVGSVGElement, width: number, withFonts: boolean) {
  const copy = svg.cloneNode(true) as SVGSVGElement, { width: w, height: h } = svg.viewBox.baseVal, height = Math.round(width * h / w);
  copy.querySelectorAll('[data-overlay]').forEach((element) => element.remove());
  copy.removeAttribute('class');
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  await Promise.all([...copy.querySelectorAll('image')].map(async (image) => image.setAttribute('href', await dataUrl(image.getAttribute('href')!))));
  if (withFonts) copy.insertAdjacentHTML('afterbegin', `<style>${await fontRules(svg)}</style>`);
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await picture.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), context = canvas.getContext('2d', { willReadFrequently: !withFonts })!;
  if (withFonts) {
    // Browsers only load the fonts inside once it's drawn, and call it ready before that.
    context.drawImage(picture, 0, 0, width, height);
    await new Promise((resolve) => setTimeout(resolve, 500));
    context.clearRect(0, 0, width, height);
  }
  context.drawImage(picture, 0, 0, width, height);
  return { canvas, context };
}

/** Sharp enough to print: 300 dots per inch. */
export async function toPng(svg: SVGSVGElement) {
  const { canvas } = await draw(svg, Math.round(svg.viewBox.baseVal.width / 25.4 * 300), true);
  return new Promise<Blob>((resolve, reject) => { canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the picture')))); });
}

const luminance = (color: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(color.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Dark enough on a light enough card. Some phones don't read light codes on dark. */
export const hasContrast = ({ color, eyeColor, background }: Pick<QrItem, 'color' | 'eyeColor' | 'background'>) =>
  [color, eyeColor].every((dark) => (luminance(background) + 0.05) / (luminance(dark) + 0.05) >= 3.5);

/** Scans the code on the poster, as it would look from a little away. */
export async function scans(svg: SVGSVGElement, box: Box, link: string) {
  const { default: module } = await import('jsqr'), jsQR = (module as unknown as { default?: typeof module }).default ?? module;
  // A few sizes, like a phone coming closer: the reader can stumble over one that's fine in another.
  for (const size of [360, 280, 220]) {
    const scale = size / box.w, { context } = await draw(svg, Math.round(svg.viewBox.baseVal.width * scale), false);
    const { data, width, height } = context.getImageData(Math.max(0, Math.floor(box.x * scale)), Math.max(0, Math.floor(box.y * scale)), size, size);
    if (jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data === link) return true;
  }
  return false;
}
