'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import type { CanonicalTimeline, Segment, TimedNote, PracticeAttempt, MasteryState } from '@keysutra/timeline-schema';
import { TempoMapCore } from '@keysutra/music-core';
import {
  scoreAttempt,
  scoreRhythmAttempt,
  buildCumulativeSchedule,
  updateMasteryState,
  generateCoachRecommendations,
  PracticeClock,
  WebMidiAdapter,
  type InputEvent,
  type CoachRecommendation,
} from '@keysutra/learning-engine';
import { VirtualPiano, type KeyHighlightState } from '@keysutra/ui';

interface PracticeLabProps {
  timeline: CanonicalTimeline;
  onExit?: () => void;
}

export const PracticeLab: React.FC<PracticeLabProps> = ({ timeline, onExit }) => {
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number>(0);
  const [practiceMode, setPracticeMode] = useState<'full' | 'rhythm'>('full');
  const [tempoScale, setTempoScale] = useState<number>(0.75); // Start at comfortable beginner 75%
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activePitches, setActivePitches] = useState<Set<number>>(new Set());
  const [highlightedPitches, setHighlightedPitches] = useState<Map<number, KeyHighlightState>>(new Map());

  const [attempts, setAttempts] = useState<PracticeAttempt[]>([]);
  const [masteryState, setMasteryState] = useState<MasteryState | null>(null);
  const [recommendations, setRecommendations] = useState<CoachRecommendation[]>([]);
  const [lastAttemptSummary, setLastAttemptSummary] = useState<any | null>(null);

  // Engines & Clocks
  const tempoMapRef = useRef<TempoMapCore>(
    new TempoMapCore(
      timeline.tempoMap.ticksPerBeat,
      new Map(timeline.tempoMap.tempos.map((t) => [t.tick, t.usPerBeat])),
      timeline.tempoMap.timeSignatures,
    ),
  );
  const clockRef = useRef<PracticeClock>(new PracticeClock(tempoMapRef.current));
  const recordedInputs = useRef<InputEvent[]>([]);
  const midiAdapterRef = useRef<WebMidiAdapter | null>(null);

  // Cumulative schedule steps
  const scheduleSteps = useRef(buildCumulativeSchedule(timeline.segments));

  // Current segment
  const currentSegment: Segment | undefined = timeline.segments[activeSegmentIndex] || timeline.segments[0];

  // Notes belonging to active segment
  const segmentNotes: TimedNote[] = (timeline.notes || [])
    .filter((n) => currentSegment && n.startTick >= currentSegment.startTick && n.startTick < currentSegment.endTick)
    .map((n) => {
      const startSec = tempoMapRef.current.tickToSec(n.startTick);
      const endSec = tempoMapRef.current.tickToSec(n.endTick);
      const keyUpSec = tempoMapRef.current.tickToSec(n.keyUpTick);
      return { ...n, startSec, endSec, keyUpSec };
    });

  // Initialize MIDI Adapter
  useEffect(() => {
    const adapter = new WebMidiAdapter();
    midiAdapterRef.current = adapter;

    const handleInput = (e: InputEvent) => {
      recordedInputs.current.push(e);
      if (e.kind === 'on') {
        setActivePitches((prev) => new Set(prev).add(e.pitch));
      } else {
        setActivePitches((prev) => {
          const next = new Set(prev);
          next.delete(e.pitch);
          return next;
        });
      }
    };

    adapter.addListener(handleInput);
    void adapter.init();

    return () => {
      adapter.removeListener(handleInput);
    };
  }, []);

  // Update PracticeClock tempo scale
  useEffect(() => {
    clockRef.current.setTempoScale(tempoScale);
  }, [tempoScale]);

  // Handle Practice Loop Run
  const startPracticeAttempt = useCallback(() => {
    recordedInputs.current = [];
    const startSec = currentSegment ? tempoMapRef.current.tickToSec(currentSegment.startTick) : 0;
    clockRef.current.start(startSec);
    setIsPlaying(true);
  }, [currentSegment]);

  const finishPracticeAttempt = useCallback(() => {
    clockRef.current.pause();
    setIsPlaying(false);

    if (segmentNotes.length === 0) return;

    const expectedNotesWithTime = segmentNotes.map((note) => ({
      note,
      expectedHostTime: clockRef.current.songSecToExpectedHostTime(note.startSec),
      isCritical: note.pitch === 60 || note.bar === 1,
    }));

    let attempt: PracticeAttempt;

    if (practiceMode === 'full') {
      const summary = scoreAttempt(expectedNotesWithTime, recordedInputs.current);
      setLastAttemptSummary(summary);

      attempt = {
        id: `att-${Date.now()}`,
        projectId: timeline.id,
        segmentIndex: activeSegmentIndex,
        timestamp: Date.now(),
        tempoScale,
        pitchAccuracy: summary.pitchAccuracy,
        timingAccuracy: summary.timingAccuracy,
        correctCount: summary.correctCount,
        wrongPitchCount: summary.wrongPitchCount,
        earlyCount: summary.earlyCount,
        lateCount: summary.lateCount,
        missedCount: summary.missedCount,
        extraCount: summary.extraCount,
        missedCriticalNotes: summary.missedCriticalNotes,
        passed: summary.passed,
        mode: 'full',
        inputSource: 'midi',
      };
    } else {
      const targets = expectedNotesWithTime.map((e, idx) => ({
        id: `tgt-${idx}`,
        expectedHostTime: e.expectedHostTime,
      }));
      const rhythmSummary = scoreRhythmAttempt(targets, recordedInputs.current);
      setLastAttemptSummary(rhythmSummary);

      attempt = {
        id: `att-${Date.now()}`,
        projectId: timeline.id,
        segmentIndex: activeSegmentIndex,
        timestamp: Date.now(),
        tempoScale,
        pitchAccuracy: 1.0,
        timingAccuracy: rhythmSummary.timingAccuracy,
        correctCount: rhythmSummary.hitCount,
        wrongPitchCount: 0,
        earlyCount: rhythmSummary.earlyCount,
        lateCount: rhythmSummary.lateCount,
        missedCount: rhythmSummary.missedCount,
        extraCount: rhythmSummary.extraCount,
        missedCriticalNotes: 0,
        passed: rhythmSummary.passed,
        mode: 'rhythm',
        inputSource: 'midi',
      };
    }

    const updatedAttempts = [...attempts, attempt];
    setAttempts(updatedAttempts);

    const newMastery = updateMasteryState(masteryState, attempt);
    setMasteryState(newMastery);

    const recs = generateCoachRecommendations(updatedAttempts, newMastery, tempoScale);
    setRecommendations(recs);
  }, [segmentNotes, practiceMode, timeline.id, activeSegmentIndex, tempoScale, attempts, masteryState]);

  // Handle Note Input from Virtual Piano
  const handleVirtualNoteOn = (pitch: number, velocity: number) => {
    const ev: InputEvent = {
      source: 'virtual',
      deviceId: 'virtual-piano-1',
      pitch,
      velocity,
      kind: 'on',
      hostTime: performance.now(),
    };
    recordedInputs.current.push(ev);
    setActivePitches((prev) => new Set(prev).add(pitch));
  };

  const handleVirtualNoteOff = (pitch: number) => {
    const ev: InputEvent = {
      source: 'virtual',
      deviceId: 'virtual-piano-1',
      pitch,
      velocity: 0,
      kind: 'off',
      hostTime: performance.now(),
    };
    recordedInputs.current.push(ev);
    setActivePitches((prev) => {
      const next = new Set(prev);
      next.delete(pitch);
      return next;
    });
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        width: '100vw',
        backgroundColor: '#0a0b10',
        color: '#f0f2f5',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}
    >
      {/* Top Header & Navigation */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '12px 24px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          backgroundColor: '#10121a',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          {onExit && (
            <button
              onClick={onExit}
              style={{
                background: 'rgba(255,255,255,0.08)',
                border: 'none',
                color: '#fff',
                padding: '6px 14px',
                borderRadius: '6px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              ← Back to Studio
            </button>
          )}
          <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700, letterSpacing: '-0.3px' }}>
            🎹 Practice Lab: <span style={{ color: '#00f0ff' }}>{timeline.meta.title}</span>
          </h2>
        </div>

        {/* Practice Mode Switcher */}
        <div style={{ display: 'flex', backgroundColor: '#1a1d28', borderRadius: '8px', padding: '3px' }}>
          <button
            onClick={() => setPracticeMode('full')}
            style={{
              padding: '6px 16px',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '13px',
              backgroundColor: practiceMode === 'full' ? '#00f0ff' : 'transparent',
              color: practiceMode === 'full' ? '#000' : '#8a93a6',
              transition: 'all 0.2s',
            }}
          >
            Interactive Lesson (Full)
          </button>
          <button
            onClick={() => setPracticeMode('rhythm')}
            style={{
              padding: '6px 16px',
              border: 'none',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '13px',
              backgroundColor: practiceMode === 'rhythm' ? '#ff9a1f' : 'transparent',
              color: practiceMode === 'rhythm' ? '#000' : '#8a93a6',
              transition: 'all 0.2s',
            }}
          >
            🥁 Rhythm-Only Mode
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Left: Schedule & Segment Navigator */}
        <div
          style={{
            width: '280px',
            borderRight: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: '#0d0f16',
            padding: '16px',
            overflowY: 'auto',
          }}
        >
          <h4 style={{ margin: '0 0 12px 0', fontSize: '12px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
            Progressive Schedule
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {timeline.segments.map((seg, idx) => {
              const isSelected = idx === activeSegmentIndex;
              const isMastered = masteryState?.segmentIndex === idx && masteryState.status === 'mastered';
              return (
                <button
                  key={seg.id}
                  onClick={() => setActiveSegmentIndex(idx)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    border: isSelected ? '1px solid #00f0ff' : '1px solid rgba(255,255,255,0.06)',
                    backgroundColor: isSelected ? 'rgba(0, 240, 255, 0.1)' : '#131620',
                    color: isSelected ? '#fff' : '#9ca3af',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '14px' }}>{seg.name}</div>
                    <div style={{ fontSize: '11px', color: '#6b7280' }}>
                      Bars {seg.startBar}–{seg.endBar} • {seg.noteCount} notes
                    </div>
                  </div>
                  {isMastered && <span style={{ color: '#4caf50', fontSize: '16px' }}>★</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Interactive Practice Highway & Piano */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '20px', gap: '16px', overflowY: 'auto' }}>
          {/* Controls Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 20px',
              backgroundColor: '#131622',
              borderRadius: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              {!isPlaying ? (
                <button
                  onClick={startPracticeAttempt}
                  style={{
                    backgroundColor: '#00f0ff',
                    color: '#000',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '10px 24px',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: 'pointer',
                    boxShadow: '0 0 15px rgba(0, 240, 255, 0.4)',
                  }}
                >
                  ▶ Start Attempt
                </button>
              ) : (
                <button
                  onClick={finishPracticeAttempt}
                  style={{
                    backgroundColor: '#ff4d6d',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '10px 24px',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: 'pointer',
                  }}
                >
                  ⏹ Finish & Score
                </button>
              )}

              {/* Tempo Slider & Chips */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginLeft: '20px' }}>
                <span style={{ fontSize: '13px', color: '#9ca3af' }}>Tempo:</span>
                {[0.5, 0.75, 1.0].map((t) => (
                  <button
                    key={t}
                    onClick={() => setTempoScale(t)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '5px',
                      border: 'none',
                      backgroundColor: tempoScale === t ? '#2563eb' : '#1e2230',
                      color: tempoScale === t ? '#fff' : '#9ca3af',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: 600,
                    }}
                  >
                    {Math.round(t * 100)}%
                  </button>
                ))}
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#00f0ff' }}>
                  {Math.round((timeline.meta.bpm || 120) * tempoScale)} BPM
                </span>
              </div>
            </div>

            {/* Streak & Mastery Ring */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <span style={{ fontSize: '13px', color: '#9ca3af' }}>Mastery Streak:</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {[1, 2, 3].map((passNum) => {
                  const isAchieved = (masteryState?.consecutivePasses || 0) >= passNum;
                  return (
                    <div
                      key={passNum}
                      style={{
                        width: '12px',
                        height: '12px',
                        borderRadius: '50%',
                        backgroundColor: isAchieved ? '#4caf50' : '#2b3040',
                        boxShadow: isAchieved ? '0 0 8px #4caf50' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Passage Notes View */}
          <div
            style={{
              flex: 1,
              minHeight: '200px',
              backgroundColor: '#07080c',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: '10px',
              padding: '16px',
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            {segmentNotes.length > 0 ? (
              <div style={{ textAlign: 'center' }}>
                <h3 style={{ margin: '0 0 8px 0', color: '#fff', fontSize: '20px' }}>
                  {currentSegment?.name} ({segmentNotes.length} notes)
                </h3>
                <p style={{ margin: 0, color: '#8892a4', fontSize: '14px' }}>
                  {isPlaying
                    ? '🎵 Listening... play notes on your MIDI or virtual piano!'
                    : 'Press "Start Attempt" to begin practicing this passage.'}
                </p>
                {/* Note timeline pill stream */}
                <div style={{ display: 'flex', gap: '6px', marginTop: '20px', flexWrap: 'wrap', justifyContent: 'center' }}>
                  {segmentNotes.slice(0, 16).map((n, idx) => (
                    <span
                      key={n.noteId || idx}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '6px',
                        backgroundColor: '#1b1f2e',
                        border: '1px solid #2e364f',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#00f0ff',
                      }}
                    >
                      P{n.pitch}
                    </span>
                  ))}
                  {segmentNotes.length > 16 && <span style={{ color: '#687385', fontSize: '12px' }}>+{segmentNotes.length - 16} more</span>}
                </div>
              </div>
            ) : (
              <p style={{ color: '#687385' }}>No notes in this segment.</p>
            )}
          </div>

          {/* Interactive 2D Virtual Piano */}
          <div style={{ width: '100%' }}>
            <VirtualPiano
              pitchMin={timeline.meta.pitchMin || 48}
              pitchMax={timeline.meta.pitchMax || 72}
              activePitches={activePitches}
              highlightedPitches={highlightedPitches}
              labelMode="western"
              onNoteOn={handleVirtualNoteOn}
              onNoteOff={handleVirtualNoteOff}
            />
          </div>
        </div>

        {/* Right: Results & Sutra AI Adaptive Coach */}
        <div
          style={{
            width: '320px',
            borderLeft: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: '#0d0f16',
            padding: '16px',
            overflowY: 'auto',
          }}
        >
          {/* Latest Attempt Score */}
          {lastAttemptSummary ? (
            <div style={{ marginBottom: '24px' }}>
              <h4 style={{ margin: '0 0 12px 0', fontSize: '12px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
                Latest Attempt Results
              </h4>
              <div
                style={{
                  padding: '16px',
                  backgroundColor: '#131620',
                  borderRadius: '10px',
                  border: lastAttemptSummary.passed ? '1px solid #4caf50' : '1px solid #ff4d6d',
                }}
              >
                <div style={{ fontSize: '24px', fontWeight: 800, color: lastAttemptSummary.passed ? '#4caf50' : '#ff4d6d', marginBottom: '8px' }}>
                  {lastAttemptSummary.passed ? 'PASSED ★' : 'RETRY NEEDED'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                  <span style={{ color: '#9ca3af' }}>Pitch Accuracy:</span>
                  <span style={{ fontWeight: 700 }}>
                    {Math.round((lastAttemptSummary.pitchAccuracy ?? 1.0) * 100)}%
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '6px' }}>
                  <span style={{ color: '#9ca3af' }}>Timing Accuracy:</span>
                  <span style={{ fontWeight: 700 }}>
                    {Math.round(lastAttemptSummary.timingAccuracy * 100)}%
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span style={{ color: '#9ca3af' }}>Timing Bias:</span>
                  <span style={{ fontWeight: 700, color: '#ffc107' }}>
                    {Math.round(lastAttemptSummary.meanOffsetMs || 0)} ms
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          {/* Sutra AI Coach Recommendations */}
          <div>
            <h4 style={{ margin: '0 0 12px 0', fontSize: '12px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
              🤖 Sutra AI Coach
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {recommendations.length > 0 ? (
                recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    style={{
                      padding: '14px',
                      backgroundColor: 'rgba(0, 240, 255, 0.05)',
                      borderRadius: '8px',
                      border: '1px solid rgba(0, 240, 255, 0.2)',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: '#00f0ff', marginBottom: '4px' }}>
                      {rec.title}
                    </div>
                    <p style={{ margin: '0 0 8px 0', fontSize: '12px', color: '#cbd5e1', lineHeight: '1.4' }}>
                      {rec.reason}
                    </p>
                    {rec.suggestedTempoScale && (
                      <button
                        onClick={() => setTempoScale(rec.suggestedTempoScale!)}
                        style={{
                          backgroundColor: '#00f0ff',
                          color: '#000',
                          border: 'none',
                          padding: '4px 10px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Apply {Math.round(rec.suggestedTempoScale * 100)}% Tempo
                      </button>
                    )}
                  </div>
                ))
              ) : (
                <div style={{ padding: '12px', color: '#687385', fontSize: '13px' }}>
                  Complete your first practice attempt to receive evidence-based practice suggestions.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
