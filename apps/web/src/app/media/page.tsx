import type { Metadata } from 'next';
import MediaStudio from '@/components/media/MediaStudio';

export const metadata: Metadata = {
  title: 'KeySutra Recordings',
  description: 'Import audio or video of a song: waveform, sections, tap tempo, align it to a MIDI song.',
};

export default function MediaPage() {
  return <MediaStudio />;
}
