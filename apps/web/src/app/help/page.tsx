import type { Metadata, Viewport } from 'next';
import HelpPage from '@/components/help/HelpPage';

export const metadata: Metadata = {
  title: 'KeySutra Help',
  description: 'How to watch, loop, slow down and practise a song, show finger numbers and letters, and see your progress.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function Help() {
  return <HelpPage />;
}
