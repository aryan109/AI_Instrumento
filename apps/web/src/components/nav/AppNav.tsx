'use client';

/**
 * The top navigation of every desktop page (design system v2): the KeySutra mark, the four pillars
 * of the tagline (Learn · Perform · Create · Share), each opening its pages on hover or focus, then
 * the page's own links, the sync status, Help and a Tools menu that holds the owner / developer
 * pages (Insights, Hardware Lab, Timeline inspector) so learners are not shown them first.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import SyncBadge from '../sync/SyncBadge';

interface NavLink {
  href: string;
  label: string;
  hint?: string;
}
const PILLARS: { id: string; label: string; href: string; pages: NavLink[] }[] = [
  {
    id: 'learn',
    label: 'Learn',
    href: '/library',
    pages: [
      { href: '/library', label: 'Your songs', hint: 'Library' },
      { href: '/learn', label: 'Learning room', hint: 'Learn · Practise · Test · Rhythm' },
      { href: '/results', label: 'Results' },
      { href: '/play', label: 'Play app', hint: 'The tablet and phone player' },
    ],
  },
  {
    id: 'perform',
    label: 'Perform',
    href: '/perform',
    pages: [
      { href: '/perform', label: 'Live stage' },
      { href: '/overlay', label: 'Stream overlay', hint: 'For OBS' },
    ],
  },
  {
    id: 'create',
    label: 'Create',
    href: '/',
    pages: [
      { href: '/', label: 'Studio', hint: 'Video maker' },
      { href: '/compose', label: 'Composer', hint: 'Chords, guitar, bass, drums' },
      { href: '/media', label: 'Recordings', hint: 'Audio or video to MIDI' },
    ],
  },
  {
    id: 'share',
    label: 'Share',
    href: '/lessons',
    pages: [
      { href: '/lessons', label: 'Lessons' },
      { href: '/teach', label: 'Classes' },
    ],
  },
];
const TOOLS: NavLink[] = [
  { href: '/sync', label: 'Sync' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/unlock', label: 'Access code' },
  { href: '/insights', label: 'Insights', hint: 'Owner' },
  { href: '/lab', label: 'Hardware lab', hint: 'Owner' },
];

const norm = (p: string) => (p.length > 1 ? p.replace(/\/$/, '').replace(/\.html$/, '') : p);

export function pillarOf(path: string): string | null {
  const p = norm(path);
  for (const pl of PILLARS) if (pl.pages.some((x) => x.href === p)) return pl.id;
  return null;
}

export default function AppNav({ children, tools = [] }: { children?: ReactNode; tools?: NavLink[] }) {
  const path = norm(usePathname() ?? '/');
  const active = pillarOf(path);
  return (
    <nav className="ks-nav" aria-label="Main">
      <Link href="/library" className="ks-brand" aria-label="KeySutra home">
        <img src="/brand/keysutra-mark.png" alt="" width={34} height={34} />
        <span>
          <b>KEYSUTRA</b>
          <small>Learn · Perform · Create · Share</small>
        </span>
      </Link>
      <div className="ks-pillars">
        {PILLARS.map((pl) => (
          <div key={pl.id} className={`ks-pillar${active === pl.id ? ' on' : ''}`}>
            <Link href={pl.href} className="ks-pillar-btn" aria-current={active === pl.id ? 'page' : undefined}>
              {pl.label}
            </Link>
            <div className="ks-menu" role="menu" aria-label={pl.label}>
              {pl.pages.map((pg) => (
                <Link key={pg.href} href={pg.href} role="menuitem" className={path === pg.href ? 'on' : ''}>
                  {pg.label}
                  {pg.hint && <small>{pg.hint}</small>}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
      {children && <div className="ks-context">{children}</div>}
      <div className="ks-utils">
        <SyncBadge />
        <Link href="/help" className="ks-icon-btn" title="Help" aria-label="Help">
          ?
        </Link>
        <div className="ks-pillar ks-tools">
          <button type="button" className="ks-icon-btn" aria-haspopup="menu" title="Settings and tools">
            ⚙ Tools
          </button>
          <div className="ks-menu right" role="menu" aria-label="Tools">
            {[...tools, ...TOOLS].map((tl) => (
              <Link key={tl.href} href={tl.href} role="menuitem">
                {tl.label}
                {tl.hint && <small>{tl.hint}</small>}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}
