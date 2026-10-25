import type { Metadata } from 'next';
import SyncPage from '@/components/sync/SyncPage';

export const metadata: Metadata = {
  title: 'KeySutra Sync & privacy',
  description: 'Optional sync between your devices, and what stays on this device.',
};

export default function Page() {
  return <SyncPage />;
}
