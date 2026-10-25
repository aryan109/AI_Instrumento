import type { Metadata } from 'next';
import PrivacyPage from '@/components/privacy/PrivacyPage';

export const metadata: Metadata = {
  title: 'KeySutra Privacy, rights & help',
  description: 'What stays on your device, music rights, licences, feedback, and deleting your data.',
};

export default function Page() {
  return <PrivacyPage />;
}
