/**
 * Normalized Input Events for Physical MIDI, On-screen Virtual Piano, and Computer Keys.
 * All events carry a monotonic host timestamp in the performance.now() domain.
 */

export interface InputEvent {
  source: 'midi' | 'virtual' | 'computerKeys';
  deviceId: string;
  pitch: number;
  velocity: number;
  kind: 'on' | 'off';
  hostTime: number; // in milliseconds (performance.now() domain)
}

export type InputEventListener = (event: InputEvent) => void;

interface MIDIMessageEventLike {
  data: Uint8Array | number[] | null;
  timeStamp?: number;
}

interface MIDIInputLike {
  id: string;
  onmidimessage: ((e: MIDIMessageEventLike) => void) | null;
}

interface MIDIAccessLike {
  inputs: Map<string, MIDIInputLike>;
  onstatechange: (() => void) | null;
}

export class WebMidiAdapter {
  private midiAccess: MIDIAccessLike | null = null;
  private listeners = new Set<InputEventListener>();

  async init(): Promise<boolean> {
    if (typeof navigator === 'undefined' || !(navigator as any).requestMIDIAccess) {
      return false;
    }
    try {
      this.midiAccess = await (navigator as any).requestMIDIAccess();
      this.attachInputs();
      if (this.midiAccess) {
        this.midiAccess.onstatechange = () => this.attachInputs();
      }
      return true;
    } catch {
      return false;
    }
  }

  addListener(listener: InputEventListener) {
    this.listeners.add(listener);
  }

  removeListener(listener: InputEventListener) {
    this.listeners.delete(listener);
  }

  private attachInputs() {
    if (!this.midiAccess) return;
    this.midiAccess.inputs.forEach((input: MIDIInputLike) => {
      input.onmidimessage = (e: MIDIMessageEventLike) => {
        if (!e.data || e.data.length < 2) return;
        const status = e.data[0];
        const type = status >> 4;
        const pitch = e.data[1];
        const velocity = e.data[2] || 0;
        const hostTime = e.timeStamp || performance.now();

        if (type === 0x9 && velocity > 0) {
          this.emit({
            source: 'midi',
            deviceId: input.id,
            pitch,
            velocity,
            kind: 'on',
            hostTime,
          });
        } else if (type === 0x8 || (type === 0x9 && velocity === 0)) {
          this.emit({
            source: 'midi',
            deviceId: input.id,
            pitch,
            velocity: 0,
            kind: 'off',
            hostTime,
          });
        }
      };
    });
  }

  private emit(event: InputEvent) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
