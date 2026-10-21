import { openLibraryStore, openResultsStore } from '@keysutra/storage';

/**
 * Everything this device knows about the learner's practice, as one JSON file (for the beginner
 * study, or to move progress by hand until sync exists). Original MIDI bytes are left out.
 */
export async function exportLearningData(songIds?: string[]): Promise<Blob> {
  const lib = openLibraryStore();
  const results = openResultsStore();
  const songs = await lib.listSongs();
  const positions = await lib.listPositions();
  const ids = songIds ?? [...new Set([...songs.map((s) => s.id), ...positions.map((p) => p.songId)])];
  const perSong = await Promise.all(
    ids.map(async (id) => ({
      songId: id,
      title: songs.find((s) => s.id === id)?.title ?? positions.find((p) => p.songId === id)?.songTitle ?? id,
      position: positions.find((p) => p.songId === id) ?? null,
      results: await results.list(id),
      events: await lib.listEvents(id),
    })),
  );
  const payload = { format: 'keysutra-learning-export', version: 1, exportedAt: new Date().toISOString(), userAgent: navigator.userAgent, songs: perSong };
  return new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
