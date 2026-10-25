'use client';

import { useState } from 'react';
import Link from 'next/link';
import { openLibraryStore, type SavedMedia } from '@keysutra/storage';
import { importMidi } from '../learn/songs';

/**
 * Draft notes from a recording (plan C6.5 baseline): the recording is decoded in the browser,
 * mixed to mono 16 kHz, sent to the analyzer on this computer, and the notes of its single melody
 * line come back as a draft MIDI song — clearly a draft, never used for scoring.
 */
export default function DraftNotes({ media }: { media: SavedMedia }) {
  const [mode, setMode] = useState<'melody' | 'piano'>('melody');
  const [state, setState] = useState<{ busy: boolean; notes?: number; error?: string; saved?: { id: string; title: string } }>({ busy: false });

  const run = async () => {
    setState({ busy: true });
    try {
      const bytes = await openLibraryStore().getMediaBytes(media.id);
      if (!bytes) throw new Error('The file of this recording is missing on this device.');
      const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(bytes.slice(0));
      // mono, 16 kHz: what the transcriber works at (and a small upload to localhost)
      const ctx = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.connect(ctx.destination);
      src.start();
      const { encodeWav } = await import('@keysutra/audio');
      const wav = encodeWav(await ctx.startRendering());
      const body = new FormData();
      body.append('file', new Blob([wav], { type: 'audio/wav' }), 'recording.wav');
      const r = await fetch(`/api/analyzer/transcribe?mode=${mode}`, { method: 'POST', body });
      if (!r.ok) throw new Error(r.status === 404 || r.status >= 500 ? 'The analyzer is not running (port 8000).' : (await r.json().catch(() => ({}))).detail ?? 'Could not transcribe this recording.');
      const out = (await r.json()) as { notes: unknown[]; midiBase64: string; engine?: string };
      if (!out.notes.length) throw new Error('No melody notes were found (is it a single melody line?).');
      const midi = Uint8Array.from(atob(out.midiBase64), (c) => c.charCodeAt(0));
      const name = `${media.name.replace(/\.[^.]+$/, '')}_draft_notes.mid`;
      const song = await importMidi(new File([midi], name, { type: 'audio/midi' }), openLibraryStore());
      setState({ busy: false, notes: out.notes.length, saved: { id: song.id, title: song.title } });
    } catch (e) {
      setState({ busy: false, error: (e as Error).message === 'Failed to fetch' ? 'The analyzer is not running (port 8000).' : (e as Error).message });
    }
  };

  return (
    <div className="an-row" data-testid="draft-notes">
      <select value={mode} onChange={(e) => setMode(e.target.value as 'melody' | 'piano')} aria-label="What the recording is" data-testid="draft-mode">
        <option value="melody">One melody line (voice, flute, one hand)</option>
        <option value="piano">Piano with chords</option>
      </select>
      <button className="ghost" disabled={state.busy} onClick={() => void run()}>
        {state.busy ? 'Listening for notes…' : 'Draft the notes'}
      </button>
      {state.saved && (
        <span role="status">
          {state.notes} notes, saved as <Link href={`/learn?song=${encodeURIComponent(state.saved.id)}`}>{state.saved.title}</Link> — a draft: check and edit it before you rely on it.
        </span>
      )}
      {state.error && <span className="hint">{state.error}</span>}
    </div>
  );
}
