import { useRef, useState, type PointerEvent, type Ref } from 'react';
import type { Poster, PosterItem } from '../../shared/poster.ts';
import { pageOf, type Box, type Content, type Placed } from '../../poster/layout.ts';
import { PosterView, type ImageUrl } from '../../poster/PosterView.tsx';
import type { Change } from './design.ts';
import { moveTo, nameOf, scaled, withItem, withoutItem } from './items.ts';

interface Props {
  poster: Poster; content: Content; imageUrl: ImageUrl; change: Change; svgRef: Ref<SVGSVGElement>;
  selected: string | null; select: (id: string | null) => void;
}
interface Drag { pointer: number; what: 'move' | 'resize'; item: PosterItem; box: Box; x: number; y: number; moved: boolean; key: string }

const SNAP = 1.2; // units
const SAFE = 6; // mm most home printers can't print

/** The poster with handles: drag to move, pull the corner to resize, or use the keyboard. */
export function Canvas({ poster, content, imageUrl, change, svgRef, selected, select }: Props) {
  const drag = useRef<Drag | null>(null), count = useRef(0);
  const [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null);
  const page = pageOf(poster), thin = page.width / 300;

  const pointAt = (e: PointerEvent<SVGElement>) => {
    const svg = e.currentTarget.ownerSVGElement ?? e.currentTarget as SVGSVGElement, point = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: point.x, y: point.y };
  };
  const begin = (e: PointerEvent<SVGElement>, what: Drag['what'], { item, box }: Placed) => {
    if (e.button !== 0 || drag.current) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    select(item.id);
    drag.current = { pointer: e.pointerId, what, item, box, ...pointAt(e), moved: false, key: `drag-${++count.current}` };
  };
  const move = (e: PointerEvent<SVGElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    const at = pointAt(e);
    if (!d.moved && Math.hypot(at.x - d.x, at.y - d.y) < page.unit * 0.8) return; // a tap only selects
    d.moved = true;
    const middle = { x: d.box.x + d.box.w / 2, y: d.box.y + d.box.h / 2 };
    if (d.what === 'resize') {
      const by = Math.hypot(at.x - middle.x, at.y - middle.y) / Math.max(1, Math.hypot(d.x - middle.x, d.y - middle.y));
      change(withItem(poster, scaled(d.item, by)), d.key);
      return;
    }
    const near = (value: number, others: number[]) => others.find((other) => Math.abs(other - value) < SNAP * page.unit);
    const rest = poster.items.filter((item) => item.id !== d.item.id);
    const x = middle.x + at.x - d.x, y = middle.y + at.y - d.y;
    const snapX = near(x, [page.width / 2, ...rest.map((item) => item.x / 100 * page.width)]), snapY = near(y, [page.height / 2, ...rest.map((item) => item.y / 100 * page.height)]);
    setGuides({ x: snapX, y: snapY });
    change(withItem(poster, moveTo(d.item, (snapX ?? x) / page.width * 100, (snapY ?? y) / page.height * 100)), d.key);
  };
  const end = (e: PointerEvent<SVGElement>) => { if (drag.current?.pointer === e.pointerId) { drag.current = null; setGuides(null); } };

  const press = (key: string, shift: boolean, item: PosterItem) => {
    const by = shift ? 5 : 0.5, [dx, dy] = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[key] ?? [0, 0];
    if (dx || dy) change(withItem(poster, moveTo(item, item.x + dx, item.y + dy)), `keys-${item.id}`);
    else if (key === '+' || key === '=') change(withItem(poster, scaled(item, 1.05)), `keys-${item.id}`);
    else if (key === '-') change(withItem(poster, scaled(item, 1 / 1.05)), `keys-${item.id}`);
    else if ((key === 'Delete' || key === 'Backspace') && item.kind !== 'qr') { change(withoutItem(poster, item.id)); select(null); }
    else if (key === 'Escape') select(null);
    else return false;
    return true;
  };

  return (
    <PosterView ref={svgRef} poster={poster} content={content} imageUrl={imageUrl} id="canvas" className="block max-w-full max-h-full shadow-lg select-none">
      {(placed) => (
        <g data-overlay>
          <rect width={page.width} height={page.height} fill="transparent" onPointerDown={() => select(null)} />
          {placed.map((p) => {
            const { item, box } = p, active = item.id === selected, grow = Math.max(0, 5 - Math.min(box.w, box.h)) / 2; // thin lines are hard to hit
            return (
              <g key={item.id} role="button" tabIndex={0} aria-label={`${nameOf(item, content)}. Arrow keys move it, plus and minus resize it.`} aria-pressed={active} className="outline-none cursor-move touch-none group"
                onPointerDown={(e) => begin(e, 'move', p)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
                onFocus={() => select(item.id)} onKeyDown={(e) => { if (!e.metaKey && !e.ctrlKey && press(e.key, e.shiftKey, item)) e.preventDefault(); }}>
                <rect x={box.x - grow} y={box.y - grow} width={box.w + 2 * grow} height={box.h + 2 * grow} fill="transparent"
                  stroke="#0a84ff" strokeWidth={thin * (active ? 2 : 1)} strokeOpacity={active ? 1 : 0} className="group-hover:[stroke-opacity:1]" />
              </g>
            );
          })}
          {selected && <rect x={SAFE} y={SAFE} width={page.width - 2 * SAFE} height={page.height - 2 * SAFE} fill="none" stroke="#0a84ff" strokeWidth={thin} strokeDasharray={`${thin * 4}`} opacity={0.5} pointerEvents="none" />}
          {guides?.x !== undefined && <path d={`M${guides.x} 0V${page.height}`} stroke="#ff2d92" strokeWidth={thin * 1.5} pointerEvents="none" />}
          {guides?.y !== undefined && <path d={`M0 ${guides.y}H${page.width}`} stroke="#ff2d92" strokeWidth={thin * 1.5} pointerEvents="none" />}
          {placed.filter(({ item }) => item.id === selected).map((p) => (
            <g key="handle" data-handle className="cursor-nwse-resize touch-none" onPointerDown={(e) => begin(e, 'resize', p)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
              <circle cx={p.box.x + p.box.w} cy={p.box.y + p.box.h} r={page.width / 20} fill="transparent" />
              <circle cx={p.box.x + p.box.w} cy={p.box.y + p.box.h} r={page.width / 60} fill="#fff" stroke="#0a84ff" strokeWidth={thin * 2} />
            </g>
          ))}
        </g>
      )}
    </PosterView>
  );
}
