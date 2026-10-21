import type { Metadata } from 'next';
import Lab from '@/components/lab/Lab';

export const metadata: Metadata = {
  title: 'KeySutra Lab',
  description: 'Hardware test bench: MIDI monitor, latency flash, click generator.',
};

export default function LabPage() {
  return <Lab />;
}
