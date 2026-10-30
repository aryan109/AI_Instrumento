/**
 * The hub's access code: asked once per device, so only people you give it to can use the hub.
 * It is made the first time and kept in hub/access.json; `--code` sets a new one.
 */
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// no 0/O, 1/I/L: easy to read out and type on a phone
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function makeCode() {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** the code to use: `given` (saved for next time), else the saved one, else a new one */
export function accessCode(hubDir, given) {
  const file = path.join(hubDir, 'access.json');
  if (given) {
    if (given.replace(/[\s-]/g, '').length < 6) throw new Error('--code must have at least 6 letters or digits');
    writeFileSync(file, JSON.stringify({ code: given }, null, 1) + '\n');
    return given;
  }
  if (existsSync(file)) {
    try {
      const { code } = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof code === 'string' && code) return code;
    } catch {}
  }
  const code = makeCode();
  writeFileSync(file, JSON.stringify({ code }, null, 1) + '\n');
  return code;
}
