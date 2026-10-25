import { Suspense } from 'react';
import type { Metadata } from 'next';
import Composer from '@/components/compose/Composer';

export const metadata: Metadata = {
  title: 'KeySutra Composer',
  description: 'From a played or imported MIDI: tempo, key and sections, then chords, guitar chords and tabs, bass and drum beats for each section.',
};

export default function ComposePage() {
  return (
    <Suspense>
      <Composer />
    </Suspense>
  );
}
