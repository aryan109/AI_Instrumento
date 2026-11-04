import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import UnlockForm from './UnlockForm';
import Logo from '../../components/Logo';

export const metadata: Metadata = { title: 'KeySutra: access code', robots: { index: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function UnlockPage() {
  return (
    <main className="play unlock">
      <h1 className="brand-title">
        <Logo size={40} /> KeySutra
      </h1>
      <Suspense>
        <UnlockForm />
      </Suspense>
    </main>
  );
}
