'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { devLogin } from '@keysutra/sync';
import { isPassingTest } from '@keysutra/learning-engine';
import { openLibraryStore, openResultsStore, type LibraryStore } from '@keysutra/storage';
import type { Lesson } from '@keysutra/timeline-schema';
import { loadSyncConfig, saveSyncConfig, type SyncConfig } from '../sync/appSync';
import { lessonSong } from '../learn/songs';

interface LessonRef {
  id: string;
  title: string;
  difficulty?: string;
}
interface Course {
  id: string;
  title: string;
  description: string;
  published: boolean;
  shareToken?: string | null;
  lessons: LessonRef[];
  lessonPackages?: Lesson[];
  teacher?: string;
}
interface ClassRow {
  id: string;
  name: string;
  joinCode: string;
  students: number;
  courseIds: string[];
}
interface Dashboard {
  class: { id: string; name: string };
  lessons: (LessonRef & { courseId: string; course: string })[];
  students: { id: string; name: string; sharing: boolean; progress?: Record<string, { attempts: number; testsPassed: number; bestAccuracy: number | null; mastered: boolean; minutes: number }> }[];
}
interface MyClass {
  id: string;
  name: string;
  teacher: string;
  shareProgress: boolean;
  courses: Course[];
}

function useApi(cfg: SyncConfig | null) {
  return useCallback(
    async <T,>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> => {
      if (!cfg) throw new Error('not ready');
      const r = await fetch(`${cfg.base}${path}`, {
        ...init,
        headers: { ...(cfg.token ? { Authorization: `Bearer ${cfg.token}` } : {}), ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail ?? `${r.status}`);
      return r.json() as Promise<T>;
    },
    [cfg],
  );
}

/** a student's own summary for each lesson of a course, worked out from this device's results */
async function lessonProgress(course: Course, library: LibraryStore) {
  const results = openResultsStore();
  const items = [];
  for (const l of course.lessonPackages ?? []) {
    try {
      const song = await lessonSong(l.source, library);
      const rows = await results.list(song.id);
      const tests = rows.filter((r) => r.mode === 'test');
      const pos = await library.getPosition(song.id);
      items.push({
        courseId: course.id,
        lessonId: l.id,
        attempts: rows.length,
        testsPassed: tests.filter((r) => isPassingTest(r)).length,
        bestAccuracy: rows.reduce<number | null>((m, r) => (r.accuracy === undefined ? m : Math.max(m ?? 0, r.accuracy)), null),
        mastered: !!pos && pos.total > 0 && pos.mastered >= pos.total,
        minutes: Math.round((rows.reduce((a, r) => a + (r.durationSec ?? 0), 0) / 60) * 10) / 10,
      });
    } catch {
      // the lesson's song is not available on this device yet
    }
  }
  return items;
}

export default function TeachPage() {
  const params = useSearchParams();
  const sharedToken = params.get('shared');
  const [cfg, setCfg] = useState<SyncConfig | null>(null);
  const lib = useMemo<LibraryStore | null>(() => (typeof window === 'undefined' ? null : openLibraryStore()), []);
  const api = useApi(cfg);
  const [tab, setTab] = useState<'teach' | 'learn'>('learn');
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [age, setAge] = useState(false);

  // teacher
  const [profile, setProfile] = useState<{ displayName: string | null; bio: string }>({ displayName: null, bio: '' });
  const [nameDraft, setNameDraft] = useState('');
  const [courses, setCourses] = useState<Course[]>([]);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [localLessons, setLocalLessons] = useState<Lesson[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [courseTitle, setCourseTitle] = useState('');
  const [className, setClassName] = useState('');
  const [dash, setDash] = useState<Dashboard | null>(null);
  // student
  const [mine, setMine] = useState<MyClass[]>([]);
  const [code, setCode] = useState('');
  const [myName, setMyName] = useState('');
  const [share, setShare] = useState(false);
  // a shared course link
  const [shared, setShared] = useState<Course | null>(null);

  useEffect(() => setCfg(loadSyncConfig()), []);
  const signedIn = !!cfg?.token;
  const run = async (f: () => Promise<unknown>, done?: string) => {
    setError(null);
    setNote(null);
    try {
      await f();
      if (done) setNote(done);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const refresh = useCallback(async () => {
    if (!cfg?.token) return;
    try {
      const p = await api<{ displayName: string | null; bio: string }>('/teacher/profile');
      setProfile(p);
      setNameDraft(p.displayName ?? '');
      if (p.displayName) {
        setCourses((await api<{ courses: Course[] }>('/courses')).courses);
        setClasses((await api<{ classes: ClassRow[] }>('/classes')).classes);
      }
      setMine((await api<{ classes: MyClass[] }>('/me/classes')).classes);
    } catch (e) {
      setError((e as Error).message === 'Failed to fetch' ? 'The KeySutra API is not running (port 8100). Start it with python -m api.dev.' : (e as Error).message);
    }
  }, [api, cfg?.token]);
  useEffect(() => void refresh(), [refresh]);
  useEffect(() => {
    if (lib) void lib.listLessons<Lesson>().then(setLocalLessons);
  }, [lib]);
  useEffect(() => {
    if (!sharedToken || !cfg) return;
    void run(async () => setShared(await api<Course>(`/shared/${encodeURIComponent(sharedToken)}`)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedToken, cfg]);

  const signIn = () =>
    run(async () => {
      const base = cfg!.base.replace(/\/$/, '');
      const { token } = await devLogin(base, email.trim());
      const next = { ...cfg!, token, email: email.trim() };
      saveSyncConfig(next);
      setCfg(next);
    });

  const keepLessons = (c: Course) =>
    run(async () => {
      for (const l of c.lessonPackages ?? []) await lib!.saveLesson(l);
      setLocalLessons(await lib!.listLessons<Lesson>());
    }, `Saved ${c.lessonPackages?.length ?? 0} lessons to this device.`);

  const sendProgress = (c: MyClass) =>
    run(async () => {
      if (!c.shareProgress) throw new Error('Turn on “Share my progress” for this class first.');
      const items = (await Promise.all(c.courses.map((co) => lessonProgress(co, lib!)))).flat();
      const r = await api<{ kept: number }>('/me/progress', { method: 'POST', json: { items } });
      setNote(`Sent your progress on ${r.kept} lesson${r.kept === 1 ? '' : 's'}.`);
    });

  return (
    <div className="teach">
      <header className="learn-top">
        <nav className="learn-nav">
          <Link href="/library" className="ghost">
            ← Songs
          </Link>
          <Link href="/lessons" className="ghost">
            Lessons
          </Link>
          <Link href="/sync" className="ghost">
            Sync
          </Link>
        </nav>
        <div className="learn-title">
          <strong>Classes and courses</strong>
          <span>Teachers share courses and see the progress students choose to share</span>
        </div>
      </header>
      <main className="sync-main teach-main">
        {error && (
          <div className="toast error" role="alert">
            {error}
          </div>
        )}
        {note && (
          <p className="hint" role="status">
            {note}
          </p>
        )}

        {shared && (
          <section className="teach-card" data-testid="shared-course">
            <h2 className="page-title">{shared.title}</h2>
            <p className="hint">
              A course by {shared.teacher} · {shared.lessons.length} lessons
            </p>
            {shared.description && <p>{shared.description}</p>}
            <ol>
              {shared.lessons.map((l) => (
                <li key={l.id}>{l.title}</li>
              ))}
            </ol>
            <button className="primary" onClick={() => void keepLessons(shared)}>
              Add these lessons to this device
            </button>
          </section>
        )}

        {!signedIn ? (
          <section className="teach-card" aria-label="Sign in">
            <h2 className="page-title">Sign in to the KeySutra server</h2>
            <p className="hint">Classes need an account on the server ({cfg?.base}). Your songs and practice stay on this device; only what you choose to share is sent.</p>
            <label className="row">
              Email
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" data-testid="teach-email" />
            </label>
            <label className="check">
              <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} data-testid="teach-age" /> I am 16 or older, or a parent agreed
            </label>
            <button className="primary" disabled={!age || !/^[^@\s]+@[^@\s]+$/.test(email.trim())} onClick={() => void signIn()} data-testid="teach-signin">
              Sign in
            </button>
          </section>
        ) : (
          <>
            <div className="seg" role="tablist" aria-label="Role">
              <button role="tab" aria-selected={tab === 'learn'} className={tab === 'learn' ? 'on' : ''} onClick={() => setTab('learn')}>
                I learn in a class
              </button>
              <button role="tab" aria-selected={tab === 'teach'} className={tab === 'teach' ? 'on' : ''} onClick={() => setTab('teach')} data-testid="tab-teach">
                I teach
              </button>
            </div>

            {tab === 'learn' && (
              <>
                <section className="teach-card" aria-label="Join a class">
                  <h2 className="section-title">Join a class</h2>
                  <div className="teach-row">
                    <label className="row">
                      Class code
                      <input value={code} onChange={(e) => setCode(e.target.value)} data-testid="join-code" />
                    </label>
                    <label className="row">
                      Your name for the teacher
                      <input value={myName} onChange={(e) => setMyName(e.target.value)} data-testid="join-name" />
                    </label>
                  </div>
                  <label className="check">
                    <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} data-testid="join-share" /> Share my progress on this class&apos;s lessons with the teacher (attempts,
                    tests passed, best accuracy, minutes). You can stop any time.
                  </label>
                  <button
                    className="primary"
                    disabled={!code.trim() || !myName.trim()}
                    data-testid="join"
                    onClick={() => void run(async () => {
                      await api('/classes/join', { method: 'POST', json: { code: code.trim(), displayName: myName.trim(), shareProgress: share } });
                      setCode('');
                      await refresh();
                    }, 'You joined the class.')}
                  >
                    Join
                  </button>
                </section>
                <section aria-label="My classes">
                  {mine.map((c) => (
                    <article key={c.id} className="teach-card" data-testid="my-class">
                      <h2 className="section-title">
                        {c.name} <small className="hint">with {c.teacher}</small>
                      </h2>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={c.shareProgress}
                          data-testid="my-share"
                          onChange={(e) => {
                            const on = e.target.checked;
                            // show the choice at once; the server confirms (or the list is reloaded)
                            setMine((m) => m.map((x) => (x.id === c.id ? { ...x, shareProgress: on } : x)));
                            void run(async () => {
                              await api(`/me/classes/${c.id}/sharing`, { method: 'PUT', json: { shareProgress: on } });
                            }).then(() => refresh());
                          }}
                        />{' '}
                        Share my progress with {c.teacher}
                      </label>
                      {c.courses.map((co) => (
                        <div key={co.id} className="teach-course">
                          <strong>{co.title}</strong>
                          <ol>
                            {(co.lessonPackages ?? []).map((l) => (
                              <li key={l.id}>
                                {l.title}{' '}
                                {localLessons.some((x) => x.id === l.id) ? <Link href={`/learn?lesson=${encodeURIComponent(l.id)}`}>Practise</Link> : <span className="hint">(add to this device first)</span>}
                              </li>
                            ))}
                          </ol>
                          <button className="ghost" onClick={() => void keepLessons(co)} data-testid="keep-course">
                            Add the lessons to this device
                          </button>
                        </div>
                      ))}
                      <div className="teach-row">
                        <button className="primary" disabled={!c.shareProgress} onClick={() => void sendProgress(c)} data-testid="send-progress">
                          Send my progress
                        </button>
                        <button className="ghost" onClick={() => void run(async () => {
                          await api(`/me/classes/${c.id}`, { method: 'DELETE' });
                          await refresh();
                        })}>
                          Leave the class
                        </button>
                      </div>
                    </article>
                  ))}
                  {!mine.length && <p className="hint">You are not in a class yet. Ask your teacher for the class code.</p>}
                </section>
              </>
            )}

            {tab === 'teach' && (
              <>
                <section className="teach-card" aria-label="Teacher profile">
                  <h2 className="section-title">Your teacher profile</h2>
                  <label className="row">
                    Name students see
                    <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} data-testid="teacher-name" />
                  </label>
                  <button className="primary" disabled={!nameDraft.trim()} data-testid="save-profile" onClick={() => void run(async () => {
                    await api('/teacher/profile', { method: 'PUT', json: { displayName: nameDraft.trim(), bio: profile.bio } });
                    await refresh();
                  }, 'Saved.')}>
                    Save
                  </button>
                </section>
                {profile.displayName && (
                  <>
                    <section className="teach-card" aria-label="Courses">
                      <h2 className="section-title">Courses</h2>
                      <p className="hint">
                        A course is a set of your lessons (made on <Link href="/lessons">Lessons</Link>). Published courses can be opened by anyone with the link.
                      </p>
                      <div className="teach-row">
                        <label className="row">
                          New course title
                          <input value={courseTitle} onChange={(e) => setCourseTitle(e.target.value)} data-testid="course-title" />
                        </label>
                      </div>
                      <fieldset className="teach-pick">
                        <legend>Lessons on this device</legend>
                        {localLessons.map((l) => (
                          <label key={l.id} className="check">
                            <input type="checkbox" checked={picked.has(l.id)} onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })} /> {l.title}
                          </label>
                        ))}
                        {!localLessons.length && <p className="hint">No lessons yet — make one on Lessons first.</p>}
                      </fieldset>
                      <button className="primary" disabled={!courseTitle.trim() || !picked.size} data-testid="create-course" onClick={() => void run(async () => {
                        await api('/courses', { method: 'POST', json: { title: courseTitle.trim(), lessons: localLessons.filter((l) => picked.has(l.id)) } });
                        setCourseTitle('');
                        setPicked(new Set());
                        await refresh();
                      }, 'Course created.')}>
                        Create course
                      </button>
                      <ul className="teach-list">
                        {courses.map((c) => (
                          <li key={c.id} data-testid="course-row">
                            <strong>{c.title}</strong> <span className="hint">{c.lessons.length} lessons</span>
                            {c.published && c.shareToken ? (
                              <>
                                <input readOnly className="share-link" aria-label={`Share link for ${c.title}`} value={`${typeof window === 'undefined' ? '' : window.location.origin}/teach?shared=${c.shareToken}`} data-testid="share-link" />
                                <button className="ghost" onClick={() => void run(async () => { await api(`/courses/${c.id}/unpublish`, { method: 'POST' }); await refresh(); })}>
                                  Stop sharing
                                </button>
                              </>
                            ) : (
                              <button className="ghost" data-testid="publish" onClick={() => void run(async () => { await api(`/courses/${c.id}/publish`, { method: 'POST' }); await refresh(); })}>
                                Publish (share link)
                              </button>
                            )}
                            <button className="ghost" onClick={() => void run(async () => { await api(`/courses/${c.id}`, { method: 'DELETE' }); await refresh(); })}>
                              Delete
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>

                    <section className="teach-card" aria-label="Classes">
                      <h2 className="section-title">Classes</h2>
                      <div className="teach-row">
                        <label className="row">
                          New class name
                          <input value={className} onChange={(e) => setClassName(e.target.value)} data-testid="class-name" />
                        </label>
                        <button className="primary" disabled={!className.trim()} data-testid="create-class" onClick={() => void run(async () => {
                          await api('/classes', { method: 'POST', json: { name: className.trim() } });
                          setClassName('');
                          await refresh();
                        })}>
                          Create class
                        </button>
                      </div>
                      <ul className="teach-list">
                        {classes.map((c) => (
                          <li key={c.id} data-testid="class-row">
                            <strong>{c.name}</strong> · code <code data-testid="class-code">{c.joinCode}</code> · {c.students} student{c.students === 1 ? '' : 's'}
                            <select
                              aria-label={`Add a course to ${c.name}`}
                              value=""
                              data-testid="assign-course"
                              onChange={(e) => e.target.value && void run(async () => {
                                await api(`/classes/${c.id}/courses`, { method: 'POST', json: { courseId: e.target.value } });
                                await refresh();
                              })}
                            >
                              <option value="">Add a course…</option>
                              {courses.filter((co) => !c.courseIds.includes(co.id)).map((co) => (
                                <option key={co.id} value={co.id}>
                                  {co.title}
                                </option>
                              ))}
                            </select>
                            <span className="hint">{c.courseIds.map((id) => courses.find((co) => co.id === id)?.title).filter(Boolean).join(', ')}</span>
                            <button className="ghost" data-testid="open-dashboard" onClick={() => void run(async () => setDash(await api<Dashboard>(`/classes/${c.id}/dashboard`)))}>
                              Progress
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>

                    {dash && (
                      <section className="teach-card" aria-label="Class progress">
                        <h2 className="section-title">{dash.class.name}: progress</h2>
                        <p className="hint">Only students who share their progress with you appear with numbers. ✓ = mastered; best accuracy and tests passed.</p>
                        <div className="table-wrap" tabIndex={0} role="region" aria-label="Progress table">
                          <table className="inventory dashboard" data-testid="dashboard">
                            <thead>
                              <tr>
                                <th scope="col">Student</th>
                                {dash.lessons.map((l) => (
                                  <th key={`${l.courseId}/${l.id}`} scope="col">
                                    {l.title}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {dash.students.map((s) => (
                                <tr key={s.id}>
                                  <th scope="row">{s.name}</th>
                                  {dash.lessons.map((l) => {
                                    const p = s.progress?.[`${l.courseId}/${l.id}`];
                                    return (
                                      <td key={`${l.courseId}/${l.id}`}>
                                        {!s.sharing ? <span className="hint">not shared</span> : p ? `${p.mastered ? '✓ ' : ''}${p.bestAccuracy !== null ? `${Math.round(p.bestAccuracy * 100)}%` : '—'} · ${p.testsPassed}/${p.attempts}` : '—'}
                                      </td>
                                    );
                                  })}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </section>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
