/**
 * Part roles and the Main Piano Lead for the canonical (v2) timeline. Uses the same musical scorer
 * as the Python analyzer and the on-device lesson builder (`analyseParts` in performance-timeline.ts):
 * tracks sharing a name and program are one part, scored on skyline, monophony, register, density
 * and a name/program prior. Replaces the earlier keyword-only classifier (KI-004).
 */
import type { Part } from '@keysutra/timeline-schema';
import { smfToSeconds, type ParsedSmf } from './smf-parser';
import { analyseParts } from './performance-timeline';

export function classifyTracks(smf: ParsedSmf): Part[] {
  return analyseParts(smfToSeconds(smf)).map((p) => ({
    id: p.key,
    name: p.name,
    role: p.role,
    trackIds: p.trackIds,
    noteCount: p.notes.length,
    score: p.score,
    confidence: p.confidence,
    included: true,
  }));
}
