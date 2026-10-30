import type { Metadata, Viewport } from 'next';
import PlayApp from '@/components/play/PlayApp';

export const metadata: Metadata = {
  title: 'KeySutra Play',
  description: 'Songs rendered on the hub, played back on any phone or laptop: watch, loop, slow down and practise.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function PlayPage() {
  return <PlayApp />;
}
