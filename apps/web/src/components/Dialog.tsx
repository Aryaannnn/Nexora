import { X } from 'lucide-react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './controls';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A window above the page, open for as long as it is rendered. The browser's own
 * <dialog> keeps the keyboard focus inside and gives it back afterwards.
 */
export function Dialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  // A layout effect ends before React removes the dialog. Closing it later would not
  // give the focus back.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault(); // Escape. React removes the dialog, not the browser.
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose(); // The dark area around it.
      }}
      className="fixed inset-0 m-0 flex size-full max-h-none max-w-none items-end justify-center bg-[rgb(2_4_10/0.66)] text-ink backdrop:bg-transparent sm:items-center sm:p-6"
    >
      <div className="glass-float flex max-h-[88dvh] w-full max-w-md animate-rise flex-col rounded-t-3xl sm:rounded-3xl">
        <header className="flex items-center justify-between gap-3 py-4 pr-3.5 pl-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="overflow-y-auto px-6 pb-6">{children}</div>
      </div>
    </dialog>
  );
}
