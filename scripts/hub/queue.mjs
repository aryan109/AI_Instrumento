/**
 * The hub's render queue: every MIDI song in the watched folders gets a video, rendered once on this
 * computer and stored, so phones and laptops only play it back.
 *
 *   hub/renders/<id>/song.mid        the song (copied, so a render never changes under the player)
 *   hub/renders/<id>/timeline.json   the timeline the video was rendered from (sections, practice)
 *   hub/renders/<id>/video.mp4       the video (with piano audio)
 *   hub/renders/<id>/manifest.json   written last: the render is complete
 *   hub/index.json                   every song and its state, for the Play page
 *
 * A song's id is the hash of its bytes, so a changed file renders again and a renamed one does not.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** what the video looks like; a change renders every song again */
/** labels: what the falling notes show (finger numbers); framing: zoomed to the song's keys */
export const DEFAULT_PRESET = { res: '720p', fps: 30, aspect: '16:9', view: 'classic', theme: 'aurora', labels: 'finger', framing: 'song' };

export function songId(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, 16);
}

export function presetKey(preset) {
  // a change of labels or framing renders every song again (older keys had neither)
  const extra = [preset.labels, preset.framing].filter(Boolean).join('-');
  return `${preset.res}-${preset.fps}-${preset.aspect}-${preset.view}-${preset.theme}${extra ? `-${extra}` : ''}`;
}

/** MIDI files in the folders (missing folders are skipped); the first folder wins a name clash */
export function scanSongs(dirs) {
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      if (!/\.midi?$/i.test(name) || seen.has(name)) continue;
      const file = path.join(dir, name);
      if (!statSync(file).isFile()) continue;
      seen.add(name);
      out.push({ name, file, id: songId(readFileSync(file)), title: name.replace(/\.midi?$/i, '').replace(/_/g, ' ') });
    }
  }
  return out;
}

function writeJson(file, value) {
  const tmp = `${file}.tmp`;
  const text = JSON.stringify(value, null, 1) + '\n';
  writeFileSync(tmp, text);
  // Windows refuses the rename while the web server has the file open; retry, then write in place
  for (let i = 0; i < 5; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      if (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES') throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  writeFileSync(file, text);
  rmSync(tmp, { force: true });
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * `render(song, dir, onProgress)` makes timeline.json and video.mp4 in `dir` and resolves with
 * { duration } (video seconds), or throws. One song renders at a time.
 */
export class RenderQueue {
  constructor({ hubDir, songDirs, render, preset = DEFAULT_PRESET, log = () => {} }) {
    this.hubDir = hubDir;
    this.rendersDir = path.join(hubDir, 'renders');
    this.songDirs = songDirs;
    this.render = render;
    this.preset = preset;
    this.log = log;
    /** id -> { state: 'rendering', progress } or { state: 'failed', error } for the current run */
    this.live = new Map();
    mkdirSync(this.rendersDir, { recursive: true });
  }

  manifestOf(id) {
    const m = readJson(path.join(this.rendersDir, id, 'manifest.json'));
    return m && m.preset === presetKey(this.preset) ? m : null;
  }

  /** the songs and their state, written to hub/index.json */
  writeIndex(songs) {
    const rows = songs.map((s) => {
      const m = this.manifestOf(s.id);
      const live = this.live.get(s.id);
      const base = { id: s.id, name: s.name, title: s.title };
      if (m) return { ...base, state: 'ready', duration: m.duration, renderedAt: m.renderedAt };
      if (live) return { ...base, ...live };
      return { ...base, state: 'queued' };
    });
    writeJson(path.join(this.hubDir, 'index.json'), { preset: this.preset, songs: rows });
    return rows;
  }

  /** scan, then render the first song that has no video yet; resolves with its id, or null */
  async tick() {
    const songs = scanSongs(this.songDirs);
    this.writeIndex(songs);
    const next = songs.find((s) => !this.manifestOf(s.id) && this.live.get(s.id)?.state !== 'failed');
    if (!next) return null;
    const dir = path.join(this.rendersDir, next.id);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    copyFileSync(next.file, path.join(dir, 'song.mid'));
    this.live.set(next.id, { state: 'rendering', progress: 0, stage: 'start' });
    this.writeIndex(songs);
    this.log(`rendering ${next.name}`);
    let last = 0;
    const onProgress = (stage, fraction) => {
      this.live.set(next.id, { state: 'rendering', progress: Math.max(0, Math.min(1, fraction)), stage });
      if (Date.now() - last > 1000) {
        last = Date.now();
        this.writeIndex(songs);
      }
    };
    try {
      const { duration } = await this.render({ ...next, file: path.join(dir, 'song.mid') }, dir, onProgress);
      for (const f of ['timeline.json', 'video.mp4']) if (!existsSync(path.join(dir, f))) throw new Error(`render left no ${f}`);
      writeJson(path.join(dir, 'manifest.json'), {
        id: next.id,
        name: next.name,
        title: next.title,
        preset: presetKey(this.preset),
        duration,
        video: 'video.mp4',
        renderedAt: new Date().toISOString(),
      });
      this.live.delete(next.id);
      this.log(`ready ${next.name}`);
    } catch (e) {
      this.live.set(next.id, { state: 'failed', error: String(e?.message ?? e).slice(0, 500) });
      this.log(`failed ${next.name}: ${e?.message ?? e}`);
    }
    this.writeIndex(songs);
    return next.id;
  }
}
