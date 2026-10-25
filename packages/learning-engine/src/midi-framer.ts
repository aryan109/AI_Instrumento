/**
 * Split a MIDI 1.0 byte stream into complete messages (Android's and iOS's native MIDI deliver
 * bytes as they arrive: several messages at once, running status, real-time bytes anywhere, a
 * message split over two packets). One framer per input. SysEx is skipped.
 */
export class MidiFramer {
  private status = 0;
  private data: number[] = [];
  private sysex = false;

  constructor(private readonly emit: (message: number[]) => void) {}

  private static dataBytes(s: number): number {
    switch (s & 0xf0) {
      case 0xc0:
      case 0xd0:
        return 1;
      case 0x80:
      case 0x90:
      case 0xa0:
      case 0xb0:
      case 0xe0:
        return 2;
    }
    if (s === 0xf1 || s === 0xf3) return 1;
    if (s === 0xf2) return 2;
    return 0;
  }

  feed(bytes: ArrayLike<number>) {
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i] & 0xff;
      if (b >= 0xf8) {
        this.emit([b]); // real-time: its own message, running status untouched
        continue;
      }
      if (b === 0xf0) {
        this.sysex = true;
        continue;
      }
      if (b === 0xf7) {
        this.sysex = false;
        continue;
      }
      if (this.sysex) continue;
      if (b & 0x80) {
        this.status = b;
        this.data = [];
        if (MidiFramer.dataBytes(b) === 0) {
          this.emit([b]);
          this.status = 0;
        }
        continue;
      }
      if (!this.status) continue; // data with no status: dropped
      this.data.push(b);
      const need = MidiFramer.dataBytes(this.status);
      if (this.data.length === need) {
        this.emit([this.status, ...this.data]);
        this.data = [];
        if (this.status >= 0xf0) this.status = 0; // system common messages do not run
      }
    }
  }
}
