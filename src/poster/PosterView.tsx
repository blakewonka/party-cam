import { useMemo, type ReactNode, type Ref } from 'react';
import { FONTS, type CodeItem, type Poster, type QrItem, type TextItem } from '../shared/poster.ts';
import { measure, useFonts, weightOf } from './fonts.ts';
import { CODE_TRACKING, FRAME, TILE, fillIn, layoutPoster, pageOf, type Box, type Content, type Placed, type TextLayout } from './layout.ts';
import { qrShapes } from './qr.ts';

export type ImageUrl = (id: string) => string;

interface Props {
  poster: Poster; content: Content; imageUrl: ImageUrl; className?: string; id?: string; ref?: Ref<SVGSVGElement>;
  /** Drawn on top, knowing where everything is. */
  children?: (placed: Placed[]) => ReactNode;
}

/** The poster as one picture, the same on screen, on paper and in a downloaded file. */
export function PosterView({ poster, content, imageUrl, children, ...svg }: Props) {
  const { width, height } = pageOf(poster), { background } = poster;
  const text = poster.items.map((item) => (item.kind === 'text' ? fillIn(item.text, content) : '')).join(' ') + content.party.code;
  const ready = useFonts(poster, text);
  const placed = useMemo(() => layoutPoster(poster, content, measure), [poster, content, ready]);
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${width} ${height}`} data-ready={ready} {...svg}>
      <rect width={width} height={height} fill={background.color} />
      {background.image && <>
        <image href={imageUrl(background.image)} width={width} height={height} preserveAspectRatio="xMidYMid slice" />
        <rect width={width} height={height} fill="#000" opacity={background.dim / 100} />
      </>}
      {placed.map(({ item, box, text }) => {
        switch (item.kind) {
          case 'text': return <TextMarks key={item.id} item={item} box={box} text={text!} />;
          case 'code': return <CodeMarks key={item.id} item={item} box={box} code={content.party.code} />;
          case 'qr': return <QrMarks key={item.id} item={item} box={box} link={content.link} imageUrl={imageUrl} />;
          case 'image': return <Picture key={item.id} id={`clip-${item.id}`} href={imageUrl(item.image)} box={box} radius={item.radius / 100 * Math.min(box.w, box.h)} />;
          case 'shape': return item.shape === 'circle'
            ? <ellipse key={item.id} cx={box.x + box.w / 2} cy={box.y + box.h / 2} rx={box.w / 2} ry={box.h / 2} fill={item.color} />
            : <rect key={item.id} x={box.x} y={box.y} width={box.w} height={box.h} rx={item.radius / 100 * Math.min(box.w, box.h)} fill={item.color} />;
        }
      })}
      {children?.(placed)}
    </svg>
  );
}

const Picture = ({ id, href, box, radius }: { id: string; href: string; box: Box; radius: number }) => (
  <>
    <clipPath id={id}><rect x={box.x} y={box.y} width={box.w} height={box.h} rx={radius} /></clipPath>
    <image href={href} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${id})`} />
  </>
);

/** Text is drawn this much larger and scaled down: system fonts space their letters differently at tiny sizes. */
const K = 20;

function TextMarks({ item, box, text: { size, lines, lineHeight, tracking } }: { item: TextItem; box: Box; text: TextLayout }) {
  const [anchor, x] = item.align === 'left' ? ['start', box.x] : item.align === 'right' ? ['end', box.x + box.w] : ['middle', box.x + box.w / 2];
  return (
    <text transform={`scale(${1 / K})`} textAnchor={anchor as 'start'} fill={item.color} fontSize={size * K} fontWeight={weightOf(item.font, item.bold)} letterSpacing={tracking * size * K} style={{ fontFamily: FONTS[item.font].family }}>
      {lines.map((line, i) => <tspan key={i} x={x * K} y={(box.y + (i + 0.5) * lineHeight * size + 0.35 * size) * K}>{line}</tspan>)}
    </text>
  );
}

function CodeMarks({ item, box, code }: { item: CodeItem; box: Box; code: string }) {
  const tiles = item.style === 'tiles', size = box.h / (tiles ? TILE.h : 1.2);
  const text = { transform: `scale(${1 / K})`, fontSize: size * K, fontWeight: weightOf(item.font, true), fill: item.color, style: { fontFamily: FONTS[item.font].family } };
  if (!tiles) return <text {...text} x={box.x * K} y={(box.y + box.h / 2 + 0.35 * size) * K} letterSpacing={CODE_TRACKING * size * K}>{code}</text>;
  return [...code].map((letter, i) => {
    const x = box.x + i * (TILE.w + TILE.gap) * size;
    return (
      <g key={i}>
        <rect x={x} y={box.y} width={TILE.w * size} height={box.h} rx={0.33 * size} fill={item.background} />
        <text {...text} x={(x + TILE.w * size / 2) * K} y={(box.y + box.h / 2 + 0.33 * size) * K} textAnchor="middle" letterSpacing={0}>{letter}</text>
      </g>
    );
  });
}

export function QrMarks({ item, box, link, imageUrl }: { item: Omit<QrItem, 'id' | 'kind' | 'x' | 'y' | 'w'>; box: Box; link: string; imageUrl: ImageUrl }) {
  const { size, dots, eyes, middle } = useMemo(() => qrShapes(link, item.dots, item.middle !== 'none'), [link, item.dots, item.middle]);
  const framed = item.frame !== 'none', edge = framed ? box.w * FRAME / (1 + 2 * FRAME) : 0, w = box.w - 2 * edge;
  const line = box.w * 0.016, { x, y } = box, far = { x: x + box.w, y: y + box.w }, corner = box.w * 0.145, h = line / 2;
  const radius = item.dots === 'square' ? 0 : w * 0.07;
  return (
    <>
      {item.frame === 'line' && <rect x={x + h} y={y + h} width={box.w - line} height={box.w - line} rx={radius && radius + edge / 2} fill="none" stroke={item.frameColor} strokeWidth={line / 2} />}
      {item.frame === 'finder' && (
        <path fill="none" stroke={item.frameColor} strokeWidth={line} d={[[x + h, y + h, 1, 1], [far.x - h, y + h, -1, 1], [x + h, far.y - h, 1, -1], [far.x - h, far.y - h, -1, -1]]
          .map(([px, py, dx, dy]) => `M${px} ${py + dy * corner}V${py}H${px + dx * corner}`).join('')} />
      )}
      <rect x={x + edge} y={y + edge} width={w} height={w} rx={radius} fill={item.background} />
      <g transform={`translate(${x + edge} ${y + edge}) scale(${w / size})`}>
        <path d={dots} fill={item.color} />
        {eyes.map(([ex, ey]) => {
          const [outer, inner] = { soft: [1.9, 1], square: [0, 0], circle: [3, 1.5] }[item.eyes];
          return (
            <g key={`${ex} ${ey}`}>
              <rect x={ex + 0.5} y={ey + 0.5} width="6" height="6" rx={outer} fill="none" stroke={item.eyeColor} />
              <rect x={ex + 2} y={ey + 2} width="3" height="3" rx={inner} fill={item.eyeColor} />
            </g>
          );
        })}
        {item.middle === 'camera' && (
          <g transform={`translate(${middle - 3.5} ${middle - 3.5})`}>
            <path d="M2.300.900h2.400l.55.9H6a1 1 0 0 1 1 1v2.600a1 1 0 0 1-1 1H1a1 1 0 0 1-1-1V2.800a1 1 0 0 1 1-1h.75z" fill={item.eyeColor} />
            <circle cx="3.500" cy="4" r="1.350" fill={item.accent} />
          </g>
        )}
        {item.middle === 'image' && item.image && <image href={imageUrl(item.image)} x={middle - 4} y={middle - 4} width="8" height="8" preserveAspectRatio="xMidYMid meet" />}
      </g>
    </>
  );
}

/** Just the QR code, for the page. Always dark on white, so phones can read it in any theme. */
export const QrCode = ({ link, label = 'QR code for the camera', className }: { link: string; label?: string; className?: string }) => (
  <svg viewBox="0 0 100 100" className={className} role="img" aria-label={label}>
    <QrMarks link={link} box={{ x: 0, y: 0, w: 100, h: 100 }} imageUrl={() => ''}
      item={{ dots: 'round', eyes: 'soft', color: '#000000', eyeColor: '#000000', background: '#ffffff', frame: 'none', frameColor: '#000000', middle: 'camera', accent: '#ffd60a', image: null }} />
  </svg>
);
