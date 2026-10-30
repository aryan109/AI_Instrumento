import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
// @ts-expect-error plain ESM script without types
import { accessCode, makeCode } from '../scripts/hub/access.mjs';
// @ts-expect-error plain ESM script without types
import { addressesFor, encodeAnswer, parseQuery, reachableAddresses } from '../scripts/hub/mdns.mjs';
import { accessToken, isOpenPath, normalizeCode, safeNext, sameString } from '../apps/web/src/access';

describe('hub access code', () => {
  let dir: string | null = null;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it('is made once, kept, and replaced by --code', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'hub-'));
    const first = accessCode(dir);
    expect(first).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect(accessCode(dir)).toBe(first);
    expect(accessCode(dir, 'piano-1234')).toBe('piano-1234');
    expect(accessCode(dir)).toBe('piano-1234');
    expect(() => accessCode(dir, '12-3')).toThrow();
    expect(new Set(Array.from({ length: 50 }, makeCode)).size).toBe(50);
  });

  it('typed codes match without case, spaces or dashes; the cookie never holds the code', async () => {
    expect(normalizeCode(' abcd efgh ')).toBe(normalizeCode('ABCD-EFGH'));
    const t = await accessToken('ABCD-EFGH');
    expect(t).toBe(await accessToken('abcdefgh'));
    expect(t).not.toBe(await accessToken('ABCD-EFGJ'));
    expect(t).not.toContain('ABCD');
    expect(sameString(t, t)).toBe(true);
    expect(sameString(t, t.slice(1))).toBe(false);
  });

  it('only the unlock page stays open, and it only sends you back to this site', () => {
    expect(isOpenPath('/unlock')).toBe(true);
    expect(isOpenPath('/_next/static/x.js')).toBe(true);
    expect(isOpenPath('/play')).toBe(false);
    expect(isOpenPath('/api/hub/songs')).toBe(false);
    expect(safeNext('/play?song=1')).toBe('/play?song=1');
    expect(safeNext('//evil.example')).toBe('/play');
    expect(safeNext('https://evil.example')).toBe('/play');
    expect(safeNext(null)).toBe('/play');
  });
});

describe('hub name on the network (mDNS)', () => {
  const nets = {
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.50.110', netmask: '255.255.255.0', internal: false }],
    Tailscale: [{ family: 'IPv4', address: '100.86.129.91', netmask: '255.255.255.255', internal: false }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.22.208.1', netmask: '255.255.240.0', internal: false }],
    Ethernet: [
      { family: 'IPv4', address: '10.0.0.5', netmask: '255.255.255.0', internal: false },
      { family: 'IPv4', address: '169.254.3.4', netmask: '255.255.0.0', internal: false },
    ],
    Other: [{ family: 'IPv4', address: '100.100.1.1', netmask: '255.255.0.0', internal: false }],
  };

  it('gives out only addresses a phone on the network can reach, the one on its own network first', () => {
    const list = reachableAddresses(nets);
    expect(list.map((a: { address: string }) => a.address)).toEqual(['192.168.50.110', '10.0.0.5']);
    expect(addressesFor('192.168.50.23', list)).toEqual(['192.168.50.110']);
    expect(addressesFor('10.0.0.9', list)).toEqual(['10.0.0.5']);
    expect(addressesFor('172.16.0.2', list)).toEqual(['192.168.50.110', '10.0.0.5']);
  });

  it('reads questions and writes answers in the DNS wire format', () => {
    const q = Buffer.concat([Buffer.from([0, 7, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 8]), Buffer.from('KeySutra'), Buffer.from([5]), Buffer.from('local'), Buffer.from([0, 0, 1, 0x80, 1])]);
    expect(parseQuery(q)).toEqual([{ name: 'keysutra.local', type: 1, unicast: true }]);
    const a = encodeAnswer('keysutra.local', ['192.168.50.110']);
    expect(parseQuery(a)).toBeNull(); // a response, not a question
    expect(a.readUInt16BE(6)).toBe(1);
    expect([...a.subarray(a.length - 4)]).toEqual([192, 168, 50, 110]);
    const legacy = encodeAnswer('keysutra.local', ['192.168.50.110'], { id: 7, legacy: true });
    expect(legacy.readUInt16BE(0)).toBe(7);
    expect(legacy.readUInt16BE(4)).toBe(1);
  });
});
