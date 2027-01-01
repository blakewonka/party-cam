import { useSyncExternalStore } from 'react';

/** A value that lives outside React and that components can follow. */
export function createState<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  const get = () => value;
  return {
    get,
    set(next: T) { if (Object.is(next, value)) return; value = next; listeners.forEach((listener) => listener()); },
    use: () => useSyncExternalStore(subscribe, get),
  };
}
