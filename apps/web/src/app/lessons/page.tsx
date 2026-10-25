import type { Metadata } from 'next';
import LessonEditor from '@/components/lessons/LessonEditor';

export const metadata: Metadata = {
  title: 'KeySutra Lessons',
  description: 'Build a lesson for a student: steps, instructions, mastery rules. Share it as a file.',
};

export default function LessonsPage() {
  return <LessonEditor />;
}
