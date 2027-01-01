import { useEffect, useRef, type ReactNode } from 'react';

/** A dialog in the middle of the page. Rendered only while open. */
export function Modal({ title, onClose, children }: { title: string; onClose?: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current!.showModal(); }, []);
  return (
    <dialog ref={dialog} aria-labelledby="modal-title" onCancel={(e) => { e.preventDefault(); onClose?.(); }}
      className="m-auto w-[min(100vw-32px,460px)] max-h-[calc(100dvh-32px)] overflow-y-auto rounded-3xl bg-surface-elevated border border-default text-default p-5 backdrop:bg-black/60">
      <h2 id="modal-title" className="heading-md mb-4 break-words">{title}</h2>
      {children}
    </dialog>
  );
}
