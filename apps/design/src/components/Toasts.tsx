import { AnimatePresence, motion } from 'motion/react';
import { closeToast, useApp } from '../data/store';

export function Toasts() {
  const toasts = useApp((state) => state.toasts);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 bottom-22 z-60 flex flex-col items-center gap-2 md:bottom-7"
    >
      <AnimatePresence>
        {toasts.map(({ id, text, undo }) => (
          <motion.div
            key={id}
            layout
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96 }}
            className="glass-float pointer-events-auto flex min-h-12 items-center gap-4 rounded-2xl px-5"
          >
            {text}
            {undo && (
              <button
                type="button"
                className="min-h-10 font-semibold text-cyan"
                onClick={() => {
                  undo();
                  closeToast(id);
                }}
              >
                Undo
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
