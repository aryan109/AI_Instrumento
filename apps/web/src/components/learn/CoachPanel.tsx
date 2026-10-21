'use client';

import { useState } from 'react';
import { DEFAULT_MASTERY_RULES, type Progress, type Recommendation } from '@keysutra/learning-engine';

const pct = (x: number) => `${Math.round(x * 100)}%`;
export const STAGE_LABEL: Record<Progress['stage'], string> = {
  notStarted: 'Not started',
  learning: 'Learning',
  passed: 'Passed',
  mastered: 'Mastered',
};

interface Props {
  unitName: string;
  progress: Progress;
  recommendations: Recommendation[];
  disabled: boolean;
  onAct: (rec: Recommendation) => void;
  onDismiss: (rec: Recommendation) => void;
}

/**
 * Progress for the current section/step plus the next suggested step (plan L3.4, L3.9). Suggestions
 * always show their reason and are never forced: "Not now" hides one and is logged like an accept.
 */
export default function CoachPanel({ unitName, progress, recommendations, disabled, onAct, onDismiss }: Props) {
  const [showMore, setShowMore] = useState(false);
  const [top, ...rest] = recommendations;
  const need = DEFAULT_MASTERY_RULES;
  return (
    <section className="coach" aria-label="Progress and next step">
      <h3>Progress · {unitName}</h3>
      <div className={`stage stage-${progress.stage}`} data-testid="stage">
        <b>{STAGE_LABEL[progress.stage]}</b>
        {progress.stage === 'passed' && (
          <span>
            {' '}
            · {progress.streak} of {need.passesToMaster} passing tests in a row
          </span>
        )}
        {progress.tests > 0 && (
          <small>
            Best: {pct(progress.bestAccuracy)} right, {pct(progress.bestTiming)} on time
            {progress.bestPassTempo > 0 ? ` · passed at ${pct(progress.bestPassTempo)} tempo` : ''}
          </small>
        )}
        <small className="hint">
          A test passes with {pct(need.minAccuracy)} right notes, {pct(need.minTiming)} on time and no missed key notes. {need.passesToMaster} passes in a row master it.
        </small>
      </div>
      {top && (
        <div className="rec" data-testid="recommendation">
          <strong>Suggested: {top.title}</strong>
          <p>{top.reason}</p>
          <div className="rec-actions">
            <button className="primary" onClick={() => onAct(top)} disabled={disabled}>
              {top.action.kind === 'mode' ? 'Switch' : top.action.kind === 'tempo' ? 'Use this tempo' : top.action.kind === 'next' ? 'Go' : top.action.kind === 'smaller' ? 'Use smaller sections' : 'OK'}
            </button>
            <button className="ghost" onClick={() => onDismiss(top)} disabled={disabled}>
              Not now
            </button>
          </div>
          {rest.length > 0 && (
            <button className="link" onClick={() => setShowMore((v) => !v)}>
              {showMore ? 'Hide other ideas' : `${rest.length} other idea${rest.length > 1 ? 's' : ''}`}
            </button>
          )}
          {showMore && (
            <ul className="rec-more">
              {rest.map((r) => (
                <li key={r.id}>
                  <button className="link" onClick={() => onAct(r)} disabled={disabled}>
                    {r.title}
                  </button>
                  <span>{r.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
