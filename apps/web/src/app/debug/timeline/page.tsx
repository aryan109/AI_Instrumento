import type { Metadata } from 'next';
import TimelineInspector from '@/components/debug/TimelineInspector';

export const metadata: Metadata = {
  title: 'KeySutra Timeline Inspector',
  description: 'Piano roll, bar/beat grid, tempo lane, sections and note table for a song.',
};

export default function TimelineInspectorPage() {
  return <TimelineInspector />;
}
