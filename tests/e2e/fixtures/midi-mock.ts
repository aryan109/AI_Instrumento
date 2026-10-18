/**
 * Web MIDI API Mock for Playwright end-to-end tests.
 * Injects a mock implementation of navigator.requestMIDIAccess with virtual MIDI inputs and outputs.
 */

export function getMidiMockScript(initialDevices: { id: string; name: string }[] = [{ id: 'mock-piano-1', name: 'Yamaha P-125 Mock' }]) {
  return `
    (() => {
      class MockMIDIInput extends EventTarget {
        constructor(id, name) {
          super();
          this.id = id;
          this.name = name;
          this.manufacturer = 'KeySutra TestLab';
          this.type = 'input';
          this.version = '1.0';
          this.state = 'connected';
          this.connection = 'open';
          this.onmidimessage = null;
        }
        dispatchMIDIMessage(data, timeStamp = performance.now()) {
          const event = new Event('midimessage');
          event.data = new Uint8Array(data);
          event.timeStamp = timeStamp;
          if (typeof this.onmidimessage === 'function') {
            this.onmidimessage(event);
          }
          this.dispatchEvent(event);
        }
      }

      class MockMIDIAccess extends EventTarget {
        constructor(devices) {
          super();
          this.inputs = new Map();
          this.outputs = new Map();
          this.onstatechange = null;
          devices.forEach(d => {
            const input = new MockMIDIInput(d.id, d.name);
            this.inputs.set(d.id, input);
          });
        }
      }

      const initialDevices = ${JSON.stringify(initialDevices)};
      const access = new MockMIDIAccess(initialDevices);
      window.__mockMIDIAccess = access;

      navigator.requestMIDIAccess = async () => access;
    })();
  `;
}
