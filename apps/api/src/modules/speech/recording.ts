import { AppError } from '../../shared/app-error.js';

const RATE = 16_000;
const HEADER = 44;
export const MAX_SECONDS = 60;
// The browser stops at 60 seconds, but not to the millisecond.
export const MAX_BYTES = HEADER + (MAX_SECONDS + 1) * RATE * 2;

export const tooLong = () =>
  new AppError(
    413,
    'RECORDING_TOO_LONG',
    `A recording can have at most ${MAX_SECONDS} seconds.`,
  );

export const notARecording = () =>
  new AppError(415, 'NOT_A_RECORDING', 'This is not a recording from Nexora.');

/**
 * Accepts only what our own page makes: WAV, 16 kHz, one channel, 16 bit, with nothing
 * added. The first bytes decide, not what the sender says about them.
 */
export function checkRecording(sound: Buffer): void {
  if (sound.length > MAX_BYTES) throw tooLong();
  const isOurs =
    sound.length >= HEADER &&
    sound.toString('latin1', 0, 4) === 'RIFF' &&
    sound.readUInt32LE(4) === sound.length - 8 &&
    sound.toString('latin1', 8, 16) === 'WAVEfmt ' &&
    sound.readUInt32LE(16) === 16 &&
    sound.readUInt16LE(20) === 1 && // Not compressed.
    sound.readUInt16LE(22) === 1 && // One channel.
    sound.readUInt32LE(24) === RATE &&
    sound.readUInt32LE(28) === RATE * 2 &&
    sound.readUInt16LE(32) === 2 &&
    sound.readUInt16LE(34) === 16 &&
    sound.toString('latin1', 36, 40) === 'data' &&
    sound.readUInt32LE(40) === sound.length - HEADER &&
    sound.length % 2 === 0;
  if (!isOurs) throw notARecording();
}
