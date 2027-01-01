import { Button } from '@openai/apps-sdk-ui/components/Button';
import { createState } from './state.ts';

interface Message { text: string; action?: { label: string; run: () => void } }
const message = createState<Message | null>(null);
let timer: ReturnType<typeof setTimeout>;

/** Short message; with an action it stays until the action is used or replaced. */
export function toast(text: string, action?: Message['action']) {
  clearTimeout(timer);
  message.set({ text, action });
  if (!action) timer = setTimeout(() => message.set(null), 4000);
}

export function Toaster() {
  const current = message.use();
  return (
    <div role="status" className="fixed z-20 left-1/2 -translate-x-1/2 w-max max-w-[calc(100vw-32px)]" style={{ top: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}>
      {current && (
        <div className="flex items-center gap-3 rounded-3xl bg-surface-elevated border border-default text-default text-sm shadow-lg px-4 py-3">
          <span>{current.text}</span>
          {current.action && <Button color="primary" size="sm" onClick={() => { message.set(null); current.action!.run(); }}>{current.action.label}</Button>}
        </div>
      )}
    </div>
  );
}
