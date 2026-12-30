import { useEffect, useRef } from 'react';
import { useReducedMotion } from '../shared/use-reduced-motion';
import { drawOrb, lookOf, TONES, type MOODS } from './draw-orb';

interface OrbProps {
  /** "awake" while someone is writing. */
  mood?: keyof typeof MOODS;
  tone?: keyof typeof TONES;
  /** How loud a voice is, 0 to 1. The lines inside move a little with it. */
  voice?: () => number;
  className?: string;
}

/** The glowing ball. Screen readers skip it, so words next to it must say the same. */
export function Orb({ mood = 'idle', tone = 'blue', voice, className = '' }: OrbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const goal = useRef(lookOf(mood, tone));
  const isStill = useReducedMotion();

  // The drawing below reads this, so a new mood does not start it all over.
  useEffect(() => {
    goal.current = lookOf(mood, tone);
  }, [mood, tone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    return canvas ? drawOrb(canvas, () => goal.current, isStill, voice) : undefined;
  }, [isStill, voice]);

  return (
    <div className={`relative aspect-square ${className}`} aria-hidden="true">
      <div
        className="absolute inset-[21%] rounded-full opacity-40"
        style={{
          background: `radial-gradient(circle at 35% 30%,${TONES[tone].ball})`,
        }}
      />
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
    </div>
  );
}
