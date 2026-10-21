import type { Metadata } from 'next';
import Overlay from '@/components/overlay/Overlay';

export const metadata: Metadata = {
  title: 'KeySutra Overlay',
  description: 'Transparent stream overlay for OBS: a compact keyboard with light from the keys you play.',
};

export default function OverlayPage() {
  return <Overlay />;
}
