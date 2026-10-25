'use client';

import { useState } from 'react';
import { DEFAULT_MASTERY_RULES, type CoachMessage, type CoachSuggestion, type MasteryRules, type Progress, type Recommendation } from '@keysutra/learning-engine';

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
  recommendations: (Recommendation | CoachSuggestion)[];
  /** specific, measured improvements (Sutra coach) */
  encouragement?: CoachMessage[];
  /** a lesson's own pass rules (C6.1); default: the engine's */
  rules?: MasteryRules;
  disabled: boolean;
  onAct: (rec: Recommendation) => void;
  onDismiss: (rec: Recommendation) => void;
}

const ACT_LABEL: Record<Recommendation['action']['kind'], string> = {
  mode: 'Switch',
  tempo: 'Use this tempo',
  next: 'Go',
  smaller: 'Use smaller sections',
  review: 'OK',
  split: 'Split it',
  previous: 'Go to it',
  combine: 'Join them',
  break: 'Pause here',
};

/**
 * Progress for the current section/step plus the Sutra coach's suggestion (plan L3.4, L3.9, P5.4).
 * Suggestions always show their reason, how sure the coach is and the evidence it used, and are
 * never forced: "Not now" hides one and is logged like an accept.
 */
export default function CoachPanel({ unitName, progress, recommendations, encouragement = [], rules, disabled, onAct, onDismiss }: Props) {
  const [showMore, setShowMore] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [top, ...rest] = recommendations;
  const need = rules ?? DEFAULT_MASTERY_RULES;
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
      {encouragement.map((m) => (
        <p key={m.id} className="encourage" data-testid="encouragement">
          {m.text}
        </p>
      ))}
      {top && (
        <div className="rec" data-testid="recommendation">
          <strong>Suggested: {top.title}</strong>
          <p>{top.reason}</p>
          {'evidence' in top && top.evidence.length > 0 && (
            <>
              <button className="link" onClick={() => setShowWhy((v) => !v)} data-testid="why">
                {showWhy ? 'Hide the evidence' : `Why? (${Math.round(top.confidence * 100)}% sure)`}
              </button>
              {showWhy && (
                <ul className="evidence" data-testid="evidence">
                  {top.evidence.map((x) => (
                    <li key={x.label}>
                      <span>{x.label}</span> <b>{x.value}</b>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="rec-actions">
            <button className="primary" onClick={() => onAct(top)} disabled={disabled}>
              {ACT_LABEL[top.action.kind]}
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
