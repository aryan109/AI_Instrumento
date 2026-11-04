'use client';

/** /help: every help topic, searchable and grouped; "Show me" opens Play with the on-screen guide. */
import Link from 'next/link';
import { useState } from 'react';
import Logo from '../Logo';
import { GROUPS, searchTopics } from './topics';

export default function HelpPage() {
  const [query, setQuery] = useState('');
  const found = searchTopics(query);
  return (
    <div className="play help-page">
      <header className="play-top">
        <Link href="/play" className="icon-btn" aria-label="Back to songs">
          ←
        </Link>
        <h1 className="brand-title">
          <Logo size={26} /> Help
        </h1>
      </header>
      <input className="help-search" type="search" placeholder="What do you want to do? e.g. loop, slow, fingers" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="help-page-search" />
      {!found.length && <p className="hint">Nothing found. Try another word.</p>}
      {GROUPS.map((g) => {
        const topics = found.filter((t) => t.group === g);
        if (!topics.length) return null;
        return (
          <section key={g} className="help-group">
            <h2>{g}</h2>
            {topics.map((t) => (
              <article key={t.id} className="help-topic" data-testid="help-page-topic">
                <header>
                  <h3>{t.title}</h3>
                  <Link href={`/play?guide=${t.id}`} className="primary" data-testid="help-show-me">
                    Show me
                  </Link>
                </header>
                <ol>
                  {t.steps.map((s, i) => (
                    <li key={i}>{s.text}</li>
                  ))}
                </ol>
              </article>
            ))}
          </section>
        );
      })}
    </div>
  );
}
