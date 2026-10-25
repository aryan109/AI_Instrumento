import type { Metadata } from 'next';
import Insights from '@/components/metrics/Insights';

export const metadata: Metadata = {
  title: 'KeySutra Insights',
  description: 'Your own practice and export numbers, computed on this device.',
};

export default function Page() {
  return <Insights />;
}
