import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './controls';

interface DialogProps {
  title: string;
  isOpen: boolean;
  onClose: () => void;
  children: ReactNode;
}

/**
 * A window above the page. The browser's own <dialog> keeps the keyboard focus inside,
 * closes on Escape and gives the focus back afterwards.
 */
export function Dialog(props: DialogProps) {
  return createPortal(
    <AnimatePresence>{props.isOpen && <OpenDialog {...props} />}</AnimatePresence>,
    document.body,
  );
}

function OpenDialog({ title, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    return () => dialog?.close?.();
  }, []);

  return (
    <motion.dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault(); // Let the closing animation finish first.
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose(); // The dark area around it.
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 m-0 flex size-full max-h-none max-w-none items-end justify-center bg-[rgb(2_4_10/0.66)] text-ink backdrop:bg-transparent sm:items-center sm:p-6"
    >
      <motion.div
        initial={{ y: 28, scale: 0.98 }}
        animate={{ y: 0, scale: 1 }}
        exit={{ y: 18, scale: 0.98 }}
        className="glass-float flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl sm:rounded-3xl"
      >
        <header className="flex items-center justify-between py-4 pr-3.5 pl-6">
          <h2 className="text-lg font-semibold">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className="overflow-y-auto px-6 pb-6">{children}</div>
      </motion.div>
    </motion.dialog>
  );
}
