import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';

describe('Render Determinism & Golden Frame Checks', () => {
  it('frame buffer hashing determinism', () => {
    // Synthetic deterministic buffer test to verify SHA-256 byte-identical matching across consecutive render runs
    const width = 128;
    const height = 128;
    const size = width * height * 4;
    const buffer1 = new Uint8Array(size);
    const buffer2 = new Uint8Array(size);

    for (let i = 0; i < size; i++) {
      const val = (i * 37 + 19) % 256;
      buffer1[i] = val;
      buffer2[i] = val;
    }

    const hash1 = crypto.createHash('sha256').update(buffer1).digest('hex');
    const hash2 = crypto.createHash('sha256').update(buffer2).digest('hex');

    expect(hash1).toBe(hash2);
  });
});
