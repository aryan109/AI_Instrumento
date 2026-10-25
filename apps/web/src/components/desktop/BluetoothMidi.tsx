'use client';

import { useEffect, useState } from 'react';
import { appOs, openBluetoothMidi, pairedBluetoothDevices } from './bridge';

/**
 * Android app: connect a Bluetooth LE MIDI keyboard, guitar or drum kit. Pair it first in the
 * phone's Bluetooth settings; Android only offers it as a MIDI input once the app opens it, which
 * this does. (iOS and computers list paired Bluetooth MIDI devices by themselves.)
 */
export default function BluetoothMidi() {
  const [android, setAndroid] = useState(false);
  const [devices, setDevices] = useState<{ name: string; address: string }[] | null>(null);
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    void appOs().then((os) => setAndroid(os === 'android'));
  }, []);
  if (!android) return null;
  const list = async () => {
    setState(null);
    try {
      setDevices(await pairedBluetoothDevices());
    } catch (e) {
      setState(String((e as Error).message ?? e));
    }
  };
  const connect = async (d: { name: string; address: string }) => {
    setState(`Connecting to ${d.name}…`);
    try {
      await openBluetoothMidi(d.address);
      setState(`${d.name} is connected: play a note.`);
    } catch (e) {
      setState(`${d.name}: ${String((e as Error).message ?? e)} (is it a MIDI device, switched on and near?)`);
    }
  };
  return (
    <div className="row" data-testid="bluetooth-midi">
      <button className="ghost" onClick={() => void list()}>
        Bluetooth MIDI devices
      </button>{' '}
      {devices && !devices.length && <span className="hint">Nothing paired: pair the keyboard in the phone&apos;s Bluetooth settings first.</span>}
      {devices?.map((d) => (
        <button key={d.address} className="ghost" onClick={() => void connect(d)}>
          {d.name}
        </button>
      ))}{' '}
      {state && <span role="status">{state}</span>}
    </div>
  );
}
