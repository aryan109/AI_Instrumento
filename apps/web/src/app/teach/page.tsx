import { Suspense } from 'react';
import type { Metadata } from 'next';
import TeachPage from '@/components/teach/TeachPage';

export const metadata: Metadata = {
  title: 'KeySutra Classes',
  description: 'Teachers share courses and see the progress their students choose to share; students join a class with a code.',
};

export default function Teach() {
  return (
    <Suspense>
      <TeachPage />
    </Suspense>
  );
}
