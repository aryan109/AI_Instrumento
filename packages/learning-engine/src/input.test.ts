import { describe, it, expect, afterEach } from 'vitest';
import { WebMidiAdapter, type InputEvent, type MidiDevice } from './input';

const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const setNavigator = (value: unknown) => Object.defineProperty(globalThis, 'navigator', { value, configurable: true, writable: true });

type Input = { id: string; name: string; state: 'connected' | 'disconnected'; onmidimessage: ((e: { data: number[]; timeStamp: number }) => void) | null };

function mockMidi() {
  const inputs = new Map<string, Input>();
  const access = { inputs, onstatechange: null as null | (() => void) };
  setNavigator({ requestMIDIAccess: async () => access });
  return {
    plug(id: string, name: string) {
      inputs.set(id, { id, name, state: 'connected', onmidimessage: null });
      access.onstatechange?.();
    },
    unplug(id: string) {
      inputs.get(id)!.state = 'disconnected';
      access.onstatechange?.();
    },
    send(id: string, data: number[], timeStamp: number) {
      inputs.get(id)!.onmidimessage?.({ data, timeStamp });
    },
  };
}

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'navigator', original);
  else delete (globalThis as any).navigator;
});

describe('Web MIDI adapter (L2.1 / L2.7)', () => {
  it('reports devices and hot-plug changes', async () => {
    const midi = mockMidi();
    midi.plug('k1', 'Reference Keyboard');
    const a = new WebMidiAdapter();
    const seen: MidiDevice[][] = [];
    a.onDevicesChanged((d) => seen.push(d));
    expect(await a.init()).toBe(true);
    expect(a.devices.map((d) => d.name)).toEqual(['Reference Keyboard']);
    midi.unplug('k1');
    expect(a.devices).toEqual([]);
    midi.plug('k1', 'Reference Keyboard');
    expect(seen.map((d) => d.length)).toEqual([0, 1, 0, 1]);
  });

  it('normalises note-on, velocity-0 note-on and note-off, keeping MIDI timestamps', async () => {
    const midi = mockMidi();
    midi.plug('k1', 'K');
    const a = new WebMidiAdapter();
    const events: InputEvent[] = [];
    a.addListener((e) => events.push(e));
    await a.init();
    midi.send('k1', [0x90, 60, 100], 10);
    midi.send('k1', [0x90, 60, 0], 20);
    midi.send('k1', [0x92, 64, 80], 30); // channel 3
    midi.send('k1', [0x82, 64, 0], 40);
    midi.send('k1', [0xb0, 64, 127], 50); // sustain CC is not a note
    expect(events.map((e) => [e.kind, e.pitch, e.hostTime])).toEqual([
      ['on', 60, 10],
      ['off', 60, 20],
      ['on', 64, 30],
      ['off', 64, 40],
    ]);
    expect(events.every((e) => e.source === 'midi' && e.deviceId === 'k1')).toBe(true);
  });

  it('a page without Web MIDI (plain http on a LAN device) falls back cleanly', async () => {
    setNavigator({});
    expect(await new WebMidiAdapter().init()).toBe(false);
  });
});
