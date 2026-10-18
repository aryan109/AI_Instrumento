import type {
  CanonicalTimeline,
  MasteryState,
  PracticeAttempt,
  SourceMedia,
} from '@keysutra/timeline-schema';
import type { ProgressRepo, ProjectRepo, SourceRepo } from './interfaces';

/**
 * Universal In-Memory Repository for Node, testing, and fallback.
 */
export class MemoryProjectRepo implements ProjectRepo {
  private projects = new Map<string, CanonicalTimeline>();

  async saveTimeline(timeline: CanonicalTimeline): Promise<void> {
    this.projects.set(timeline.id, JSON.parse(JSON.stringify(timeline)));
  }

  async getTimeline(projectId: string): Promise<CanonicalTimeline | null> {
    const p = this.projects.get(projectId);
    return p ? JSON.parse(JSON.stringify(p)) : null;
  }

  async listProjects(): Promise<CanonicalTimeline[]> {
    return Array.from(this.projects.values()).map((p) => JSON.parse(JSON.stringify(p)));
  }

  async deleteProject(projectId: string): Promise<void> {
    this.projects.delete(projectId);
  }
}

export class MemorySourceRepo implements SourceRepo {
  private sources = new Map<string, { meta: SourceMedia; data: Uint8Array }>();

  async saveSource(source: SourceMedia, data: Uint8Array): Promise<void> {
    this.sources.set(source.id, { meta: { ...source }, data: new Uint8Array(data) });
  }

  async getSource(sourceId: string): Promise<{ meta: SourceMedia; data: Uint8Array } | null> {
    const item = this.sources.get(sourceId);
    if (!item) return null;
    return { meta: { ...item.meta }, data: new Uint8Array(item.data) };
  }

  async hasSourceHash(sha256: string): Promise<boolean> {
    for (const item of this.sources.values()) {
      if (item.meta.sha256 === sha256) return true;
    }
    return false;
  }
}

export class MemoryProgressRepo implements ProgressRepo {
  private attempts = new Map<string, PracticeAttempt[]>(); // projectId -> attempts
  private mastery = new Map<string, Map<number, MasteryState>>(); // projectId -> (segmentIndex -> state)

  async saveAttempt(attempt: PracticeAttempt): Promise<void> {
    if (!this.attempts.has(attempt.projectId)) {
      this.attempts.set(attempt.projectId, []);
    }
    this.attempts.get(attempt.projectId)!.push({ ...attempt });
  }

  async getAttempts(projectId: string, segmentIndex?: number): Promise<PracticeAttempt[]> {
    const list = this.attempts.get(projectId) || [];
    if (segmentIndex !== undefined) {
      return list.filter((a) => a.segmentIndex === segmentIndex);
    }
    return [...list];
  }

  async saveMasteryState(projectId: string, state: MasteryState): Promise<void> {
    if (!this.mastery.has(projectId)) {
      this.mastery.set(projectId, new Map());
    }
    this.mastery.get(projectId)!.set(state.segmentIndex, { ...state });
  }

  async getMasteryState(projectId: string, segmentIndex: number): Promise<MasteryState | null> {
    const map = this.mastery.get(projectId);
    if (!map || !map.has(segmentIndex)) return null;
    return { ...map.get(segmentIndex)! };
  }

  async listMasteryStates(projectId: string): Promise<MasteryState[]> {
    const map = this.mastery.get(projectId);
    if (!map) return [];
    return Array.from(map.values()).map((s) => ({ ...s }));
  }
}
