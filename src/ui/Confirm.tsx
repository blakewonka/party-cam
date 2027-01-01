import { useEffect, useRef } from 'react';
import { Button } from '@openai/apps-sdk-ui/components/Button';
import { createState } from './state.ts';

interface Question { title: string; text: string; resolve: (yes: boolean) => void }
const question = createState<Question | null>(null);

/** Asks before deleting. Resolves true only if the person pressed Delete. */
export const confirmDelete = (title: string, text: string) => new Promise<boolean>((resolve) => question.set({ title, text, resolve }));

export function ConfirmDialog() {
  const current = question.use();
  const dialog = useRef<HTMLDialogElement>(null), last = useRef(current);
  if (current) last.current = current; // still readable while it closes
  useEffect(() => { if (current && !dialog.current!.open) dialog.current!.showModal(); }, [current]);
  const answer = (yes: boolean) => { current?.resolve(yes); question.set(null); dialog.current!.close(); };
  return (
    <dialog ref={dialog} aria-labelledby="confirm-title" aria-describedby="confirm-text" onCancel={(e) => { e.preventDefault(); answer(false); }}
      className="modal m-auto w-[min(100vw-40px,360px)] rounded-3xl bg-surface-elevated border border-default text-default p-5 backdrop:bg-black/60">
      <h2 id="confirm-title" className="heading-sm">{last.current?.title}</h2>
      <p id="confirm-text" className="text-sm text-secondary mt-2 mb-5 text-pretty">{last.current?.text}</p>
      <div className="grid grid-cols-2 gap-3">
        <Button color="secondary" variant="soft" size="2xl" block autoFocus onClick={() => answer(false)}>Cancel</Button>
        <Button color="danger" size="2xl" block onClick={() => answer(true)}>Delete</Button>
      </div>
    </dialog>
  );
}
