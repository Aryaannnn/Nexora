/* global AudioWorkletProcessor, registerProcessor */

/**
 * Runs in the browser's sound thread and hands the sound over in pieces. The browser
 * gives very small ones, so it collects some first.
 */
class Recorder extends AudioWorkletProcessor {
  piece = new Float32Array(2048);
  filled = 0;

  process([input]) {
    const samples = input[0];
    if (!samples) return true; // The microphone is not ready yet.
    if (this.filled + samples.length > this.piece.length) {
      this.port.postMessage(this.piece.slice(0, this.filled));
      this.filled = 0;
    }
    this.piece.set(samples, this.filled);
    this.filled += samples.length;
    return true;
  }
}

registerProcessor('recorder', Recorder);
