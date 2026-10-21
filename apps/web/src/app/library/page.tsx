import type { Metadata } from 'next';
import Library from '@/components/learn/Library';

export const metadata: Metadata = {
  title: 'KeySutra Library',
  description: 'Your songs, progress per song, and where you left off.',
};

export default function LibraryPage() {
  return <Library />;
}
