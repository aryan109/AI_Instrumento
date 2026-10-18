/**
 * Smart Track Classification & Main Piano Lead Isolator (Pure TypeScript)
 * Analyzes track roles, instrument programs, melody pitch registers, and identifies the main piano lead.
 */

import type { Part } from '@keysutra/timeline-schema';
import type { RawTrack } from './smf-parser';

export function classifyTracks(tracks: RawTrack[]): Part[] {
  const parts: Part[] = [];

  for (const trk of tracks) {
    if (trk.notes.length === 0) continue;

    const name = trk.name.toLowerCase();
    const isDrum = trk.channels.has(9); // MIDI Channel 10 is index 9
    let role: Part['role'] = 'OTHER';
    let score = 0.5;

    if (isDrum || name.includes('drum') || name.includes('percussion')) {
      role = 'DRUMS';
      score = 0.1;
    } else if (name.includes('bass') || (trk.program !== null && trk.program >= 32 && trk.program <= 39)) {
      role = 'BASS';
      score = 0.2;
    } else if (name.includes('guitar') || (trk.program !== null && trk.program >= 24 && trk.program <= 31)) {
      role = 'GUITAR';
      score = 0.4;
    } else if (
      name.includes('piano') ||
      name.includes('lead') ||
      name.includes('melody') ||
      name.includes('vocal') ||
      name.includes('grand') ||
      (trk.program !== null && trk.program <= 7)
    ) {
      role = 'PIANO_LEAD';
      score = 0.9;
    } else {
      role = 'PIANO';
      score = 0.6;
    }

    // Melodic register bonus (C4 to C6 = 60 to 84)
    const pitches = trk.notes.map((n) => n.pitch);
    const avgPitch = pitches.reduce((a, b) => a + b, 0) / pitches.length;
    if (avgPitch >= 60 && avgPitch <= 84) {
      score += 0.1;
    }

    parts.push({
      id: `part-${trk.index}`,
      name: trk.name,
      role,
      trackIds: [trk.index],
      noteCount: trk.notes.length,
      score: Math.min(1.0, score),
      confidence: 0.85,
      included: true,
    });
  }

  // Ensure at least one part is designated as PIANO_LEAD
  const hasLead = parts.some((p) => p.role === 'PIANO_LEAD');
  if (!hasLead && parts.length > 0) {
    // Pick the track with highest pitch/notes
    const best = [...parts].sort((a, b) => b.score - a.score)[0];
    best.role = 'PIANO_LEAD';
  }

  return parts;
}
