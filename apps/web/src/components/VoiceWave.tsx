import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from '../shared/use-reduced-motion';
import { drawWave, type WaveMode } from './draw-wave';

interface VoiceWaveProps {
  mode: WaveMode;
  /** The real loudness now, 0 to 1. Asked for each picture, so React stays out of it. */
  level: () => number;
  /** Its size. It fills this place, and never draws outside it. */
  className?: string;
}

/**
 * A small wave that follows a voice. It knows nothing about microphones, so any voice can
 * move it. People who want less movement get a simple bar.
 */
export function VoiceWave({ mode, level, className = '' }: VoiceWaveProps) {
  const isStill = useReducedMotion();
  const percent = usePercent(mode === 'speaking', level);
  return (
    <span
      {...(mode === 'speaking'
        ? {
            ...{ role: 'meter', 'aria-label': 'Sound level' },
            ...{ 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': percent },
          }
        : { 'aria-hidden': true })}
      className={`pointer-events-none flex items-center ${className}`}
    >
      {isStill ? (
        <span className="h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-white/12">
          <span
            className="block h-full bg-electric transition-[width] duration-150"
            style={{ width: `${percent}%` }}
          />
        </span>
      ) : (
        <Canvas mode={mode} level={level} />
      )}
    </span>
  );
}

/** For the bar and for screen readers, a few times a second is enough. */
function usePercent(isSpeaking: boolean, level: () => number) {
  const [percent, setPercent] = useState(0);
  useEffect(() => {
    if (!isSpeaking) return;
    const timer = setInterval(() => setPercent(Math.round(level() * 100)), 150);
    return () => clearInterval(timer);
  }, [isSpeaking, level]);
  return percent;
}

function Canvas(props: { mode: WaveMode; level: () => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(
    () =>
      drawWave(ref.current!, () => {
        const { mode, level } = latest.current;
        return { mode, level: level() };
      }),
    [],
  );
  return <canvas ref={ref} data-testid="voice-wave" className="size-full" />;
}
