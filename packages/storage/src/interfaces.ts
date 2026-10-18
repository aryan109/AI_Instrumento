import type {
  CanonicalTimeline,
  MasteryState,
  PracticeAttempt,
  SourceMedia,
} from '@keysutra/timeline-schema';

export interface ProjectRepo {
  saveTimeline(timeline: CanonicalTimeline): Promise<void>;
  getTimeline(projectId: string): Promise<CanonicalTimeline | null>;
  listProjects(): Promise<CanonicalTimeline[]>;
  deleteProject(projectId: string): Promise<void>;
}

export interface SourceRepo {
  saveSource(source: SourceMedia, data: Uint8Array): Promise<void>;
  getSource(sourceId: string): Promise<{ meta: SourceMedia; data: Uint8Array } | null>;
  hasSourceHash(sha256: string): Promise<boolean>;
}

export interface ProgressRepo {
  saveAttempt(attempt: PracticeAttempt): Promise<void>;
  getAttempts(projectId: string, segmentIndex?: number): Promise<PracticeAttempt[]>;
  saveMasteryState(projectId: string, state: MasteryState): Promise<void>;
  getMasteryState(projectId: string, segmentIndex: number): Promise<MasteryState | null>;
  listMasteryStates(projectId: string): Promise<MasteryState[]>;
}
