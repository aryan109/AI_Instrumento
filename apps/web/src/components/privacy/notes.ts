/** rights and privacy wording shared by the pages that need it (X7) */
export const IMPORT_RIGHTS_NOTE = 'Import only music you have the right to use. Files stay on this device unless you turn sync on.';
export const EXPORT_RIGHTS_NOTE = 'Publishing a video of a song may need permission from the song’s rights holders (composition and arrangement), even if the MIDI file was free to download.';

/** what stays where — the data inventory (X7) */
export const INVENTORY: { what: string; where: string }[] = [
  { what: 'Practice results (every attempt), positions, Learn settings', where: 'this device; also the sync server, only if you turn sync on' },
  { what: 'Your lessons, section edits, drop markers, lyrics, analysis corrections', where: 'this device; also the sync server, only if you turn sync on (conflicting edits are never overwritten)' },
  { what: 'Imported MIDI files', where: 'this device; also the sync server, only if you turn sync on' },
  { what: 'Usage events for Insights', where: 'this device (can be turned off and deleted); synced only if sync is on' },
  { what: 'Recordings (audio / video)', where: 'this device only' },
  { what: 'Rendered videos', where: 'this device only (the exporter runs on this computer)' },
  { what: 'Analytics, advertising or tracking', where: 'none' },
];
