import { useEffect, useState } from 'react';

/** True as long as `isOn`, and `ms` longer, so that something can fade away softly. */
export function useLinger(isOn: boolean, ms: number): boolean {
  const [isThere, setIsThere] = useState(isOn);
  if (isOn && !isThere) setIsThere(true);
  useEffect(() => {
    if (isOn) return;
    const timer = setTimeout(() => setIsThere(false), ms);
    return () => clearTimeout(timer);
  }, [isOn, ms]);
  return isOn || isThere;
}
