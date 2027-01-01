import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE_OUT = 'cubic-bezier(.23, 1, .32, 1)';

const Leaving = createContext(false);
/** True while a Presence keeps this on the page only to let it leave. */
export const useLeaving = () => useContext(Leaving);

/** Keeps its child a moment after it was taken away, so it can animate out. */
export function Presence({ children, ms = 180 }: { children: ReactNode; ms?: number }) {
  const last = useRef<ReactNode>(null), [, redraw] = useState(0), here = !!children;
  // Coming back while the old one is still leaving starts a new one, not the old one's state.
  const opening = useRef({ here: false, count: 0 });
  if (here !== opening.current.here) opening.current = { here, count: opening.current.count + Number(here) };
  if (here) last.current = children;
  useEffect(() => {
    if (here || !last.current) return;
    const timer = setTimeout(() => { last.current = null; redraw((n) => n + 1); }, ms);
    return () => clearTimeout(timer);
  }, [here, ms]);
  return <Leaving value={!here}><Fragment key={opening.current.count}>{last.current}</Fragment></Leaving>;
}

/**
 * For a list whose children have a `data-id`: what's added later fades in, and the others glide
 * to their new places instead of jumping. What was there from the start just appears.
 */
export function useListMotion(list: RefObject<HTMLElement | null>, items: readonly unknown[]) {
  const before = useRef<{ width: number; places: Map<string, [number, number]> } | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => list.current?.setAttribute('data-live', '')));
    return () => cancelAnimationFrame(frame);
  }, [list]);
  useLayoutEffect(() => {
    const { current: element } = list;
    if (!element) return;
    const children = [...element.children] as HTMLElement[], old = before.current;
    const places = new Map(children.map((child) => [child.dataset.id!, [child.offsetLeft, child.offsetTop] as [number, number]]));
    before.current = { width: element.clientWidth, places };
    // After a resize everything moved for another reason; and very long lists aren't worth the work.
    if (!old || old.width !== element.clientWidth || children.length > 300 || calm()) return;
    const moves = children.flatMap((child) => {
      const from = old.places.get(child.dataset.id!), to = places.get(child.dataset.id!)!;
      if (!from || (from[0] === to[0] && from[1] === to[1])) return [];
      const now = new DOMMatrix(getComputedStyle(child).transform); // may still be gliding
      return [{ child, x: from[0] - to[0] + now.e, y: from[1] - to[1] + now.f }];
    });
    for (const { child, x, y } of moves) child.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 280, easing: EASE_OUT });
  }, [list, items]);
}

/** A change that's only noticeable if it's pointed out, like a number going up. */
export function Ticker({ value }: { value: string | number }) {
  const first = useRef(value);
  return <span key={value} className={value === first.current ? undefined : 'tick'}>{value}</span>;
}

const onScreen = (element: Element | null | undefined): element is HTMLElement => {
  const box = element?.getBoundingClientRect();
  return !!box && box.width > 0 && box.bottom > 0 && box.top < innerHeight;
};
/**
 * Makes `update` while one picture grows or shrinks into another. Without both, or for people who
 * prefer less motion, the two states only fade into each other; older browsers just switch.
 */
export function morph(from: () => Element | null | undefined, to: () => Element | null | undefined, update: () => void) {
  if (!document.startViewTransition || document.hidden) { update(); return; }
  const found = calm() ? null : from(), start = onScreen(found) ? found : null;
  if (start) start.style.viewTransitionName = 'photo';
  let end: HTMLElement | undefined;
  const transition = document.startViewTransition(async () => {
    flushSync(update);
    if (!start) return;
    start.style.viewTransitionName = '';
    const target = to();
    if (!onScreen(target)) return;
    end = target;
    end.style.viewTransitionName = 'photo';
    // Long enough for a photo that's already on the phone; never a wait anyone would notice.
    if (target instanceof HTMLImageElement) await Promise.race([target.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 120))]);
  });
  const done = () => { if (end) end.style.viewTransitionName = ''; };
  transition.ready.catch(() => {});
  transition.finished.then(done, done);
}

/** "No", without words. */
export function shake(element: HTMLElement | null) {
  if (!element || calm()) return;
  element.animate([0, -6, 5, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 320, easing: 'ease-out' });
}
