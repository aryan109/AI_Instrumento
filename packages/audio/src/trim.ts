/**
 * Piano samples are MP3s; decoding leaves 8–13 ms of near-silence (encoder padding) before the
 * hammer strike in every sample. That delayed every note: the exported video's sound ran ~20 ms
 * behind the picture, and live presses sounded that much later. We trim it once, after loading,
 * keeping a 0.5 ms pre-roll so the start never clicks.
 */

/** samples of leading near-silence: before the first sample above `ratio` of the peak, minus `preRoll` */
export function leadingSilence(channels: Float32Array[], sampleRate: number, ratio = 0.005, preRollSec = 0.0005): number {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (peak === 0) return 0;
  const thr = peak * ratio;
  let first = Infinity;
  for (const ch of channels) {
    for (let i = 0; i < ch.length && i < first; i++) {
      if (Math.abs(ch[i]) >= thr) {
        first = i;
        break;
      }
    }
  }
  if (!Number.isFinite(first)) return 0;
  return Math.max(0, first - Math.round(preRollSec * sampleRate));
}
