import type { Metadata } from 'next';
import Perform from '@/components/perform/Perform';

export const metadata: Metadata = {
  title: 'KeySutra Perform',
  description: 'Live Performance mode: the light comes from what you play. Record a take and export it as a video.',
};

export default function PerformPage() {
  return <Perform />;
}
