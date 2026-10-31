'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { isLightDevice } from './device';

const DISMISSED = 'keysutra.lightHint';

/** on such devices, point to Play: the same songs as finished videos made by the hub */
export default function LightDeviceHint() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(DISMISSED)) return;
    } catch {}
    setShow(isLightDevice(navigator as Navigator & { deviceMemory?: number }, window.innerWidth));
  }, []);
  if (!show) return null;
  return (
    <div className="welcome" data-testid="light-device-hint">
      <strong>On this device, try Play.</strong> It plays every song as a finished video made by the hub computer, with sections,
      slow-down and practice, so nothing heavy runs here.{' '}
      <span className="welcome-actions">
        <Link href="/play" className="primary">
          Open Play
        </Link>
        <button
          className="ghost"
          onClick={() => {
            setShow(false);
            try {
              localStorage.setItem(DISMISSED, '1');
            } catch {}
          }}
        >
          Not now
        </button>
      </span>
    </div>
  );
}
