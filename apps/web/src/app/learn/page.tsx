import type { Metadata } from 'next';
import LearnApp from '@/components/learn/LearnApp';

export const metadata: Metadata = {
  title: 'KeySutra Learn',
  description: 'Learn a song section by section: watch, practise with guidance, then test yourself.',
};

export default function LearnPage() {
  return <LearnApp />;
}
