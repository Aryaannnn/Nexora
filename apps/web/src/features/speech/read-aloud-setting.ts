import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * Whether new answers are read aloud without a click. Saved in this browser only, so a
 * phone can stay quiet while the computer speaks.
 */
export const useReadAloud = create<{ isOn: boolean; setIsOn: (isOn: boolean) => void }>()(
  persist((set) => ({ isOn: false, setIsOn: (isOn) => set({ isOn }) }), {
    name: 'nexora-read-aloud',
    // Anyone can edit localStorage, so only a real "yes" counts.
    merge: (saved, current) => ({
      ...current,
      isOn: (saved as { isOn?: unknown } | undefined)?.isOn === true,
    }),
  }),
);
