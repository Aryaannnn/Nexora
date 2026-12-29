import type { Receipt } from '@assistant/contracts';
import { ArrowUpRight, CircleQuestionMark, ShieldCheck } from 'lucide-react';

/** How each state looks. Never by colour alone: an icon and words say the same. */
export const STATES = {
  'nothing-left': {
    label: 'Nothing left your PC',
    icon: ShieldCheck,
    tone: 'blue',
    text: 'text-electric',
    ball: 'from-[#7fd8ff] to-[#2b5fe0]',
  },
  'something-left': {
    label: 'Something left your PC',
    icon: ArrowUpRight,
    tone: 'amber',
    text: 'text-warn',
    ball: 'from-[#ffe2a3] to-[#d07a12]',
  },
  'not-known': {
    label: 'Not known',
    icon: CircleQuestionMark,
    tone: 'grey',
    text: 'text-soft',
    ball: 'from-[#dfe4ee] to-[#69728a]',
  },
} as const satisfies Record<Receipt['state'], object>;
