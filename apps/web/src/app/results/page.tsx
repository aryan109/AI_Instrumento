import type { Metadata } from 'next';
import Results from '@/components/learn/Results';

export const metadata: Metadata = {
  title: 'KeySutra Results',
  description: 'Attempts, timing, mastery per section and the recommended next step.',
};

export default function ResultsPage() {
  return <Results />;
}
