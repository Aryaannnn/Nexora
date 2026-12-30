export const RATE = 16_000; // What the speech model expects.

/** Makes a WAV file with one channel and 16 bit, in memory. */
export function toWav(samples: Float32Array): ArrayBuffer {
  const size = samples.length * 2;
  const file = new ArrayBuffer(44 + size);
  const view = new DataView(file);
  const write = (at: number, letters: string) =>
    [...letters].forEach((letter, index) =>
      view.setUint8(at + index, letter.charCodeAt(0)),
    );
  write(0, 'RIFF');
  view.setUint32(4, 36 + size, true);
  write(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // Not compressed.
  view.setUint16(22, 1, true); // One channel.
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, 'data');
  view.setUint32(40, size, true);
  samples.forEach((sample, index) => {
    const whole = Math.round(Math.max(-1, Math.min(1, sample)) * 32767);
    view.setInt16(44 + index * 2, whole, true);
  });
  return file;
}
