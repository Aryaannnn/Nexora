import { useLayoutEffect, useRef } from 'react';

const NEAR_BOTTOM_PX = 40;

/**
 * Keeps the end of a scrolling box in view while `content` grows, but only if the
 * person is already there. Someone who scrolled up to read is left alone. A new `jump`
 * value goes to the bottom in any case, for example after sending a message.
 */
export function useStickToBottom(content: unknown, jump: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const isAtBottom = useRef(true);

  useLayoutEffect(() => {
    isAtBottom.current = true;
  }, [jump]);

  // Before the browser paints, so the text does not visibly hop.
  useLayoutEffect(() => {
    if (box.current && isAtBottom.current)
      box.current.scrollTop = box.current.scrollHeight;
  }, [content, jump]);

  function onScroll() {
    if (!box.current) return;
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    isAtBottom.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
  }

  return { box, onScroll };
}
