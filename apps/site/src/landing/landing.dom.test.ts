import { fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

it('plays the voice only after a click, and stops it with a second one', async () => {
  document.body.innerHTML =
    '<div><button id="hello" hidden><span>Hear it</span></button><audio controls></audio></div>';
  const sound = document.querySelector('audio')!;
  let isPaused = true;
  vi.spyOn(sound, 'paused', 'get').mockImplementation(() => isPaused);
  const turn = (to: boolean) => {
    isPaused = to;
    fireEvent(sound, new Event(to ? 'pause' : 'play'));
  };
  const play = vi.spyOn(sound, 'play').mockImplementation(async () => turn(false));
  vi.spyOn(sound, 'pause').mockImplementation(() => turn(true));

  await import('./landing');
  const button = document.querySelector('button')!;
  expect(button.hidden).toBe(false);
  expect(sound.controls).toBe(false);
  expect(play).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(button.textContent).toBe('Stop');
  fireEvent.click(button);
  expect(button.textContent).toBe('Hear it');
  expect(play).toHaveBeenCalledOnce();
});
