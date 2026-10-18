'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import type { CanonicalTimeline, Segment, TimedNote, PracticeAttempt, MasteryState, Timeline } from '@keysutra/timeline-schema';
import type { PerformancePlayer } from '@keysutra/audio';
import type { ThemeId, ViewMode, LabelMode, Quality } from '@keysutra/engine';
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
import type { Aspect } from './Stage';

const Stage = dynamic(() => import('./Stage'), { ssr: false });

interface PracticeLabProps {
  timeline: CanonicalTimeline;
  timelineV1: Timeline;
  player: PerformancePlayer | null;
  onExit?: () => void;
}

export const PracticeLab: React.FC<PracticeLabProps> = ({ timeline, timelineV1, player, onExit }) => {
  const [activeSegmentIndex, setActiveSegmentIndex] = useState<number>(0);
  const [practiceMode, setPracticeMode] = useState<'full' | 'rhythm'>('full');
  const [tempoScale, setTempoScale] = useState<number>(0.75); // Start at beginner 75%
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [activePitches, setActivePitches] = useState<Set<number>>(new Set());
  const [highlightedPitches, setHighlightedPitches] = useState<Map<number, KeyHighlightState>>(new Map());

  // 3D Visual Engine controls
  const [theme, setTheme] = useState<ThemeId>('aurora');
  const [view, setView] = useState<ViewMode>('classic');
  const [labels, setLabels] = useState<LabelMode>('none');
  const [keyLabels, setKeyLabels] = useState<LabelMode>('western');
  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [quality] = useState<Quality>('high');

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

  // Highlight expected notes for current segment on the keys
  useEffect(() => {
    const highlights = new Map<number, KeyHighlightState>();
    segmentNotes.forEach((n) => {
      highlights.set(n.pitch, 'expected');
    });
    setHighlightedPitches(highlights);
  }, [activeSegmentIndex, segmentNotes.length]);

  // Initialize Web MIDI Adapter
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

  // Update PracticeClock and 3D Player tempo scale
  useEffect(() => {
    clockRef.current.setTempoScale(tempoScale);
    if (player) {
      player.setRate(tempoScale);
    }
  }, [tempoScale, player]);

  // Handle Practice Loop Run (synchronizing 3D engine and practice scoring clock)
  const startPracticeAttempt = useCallback(async () => {
    recordedInputs.current = [];
    const startSec = currentSegment ? tempoMapRef.current.tickToSec(currentSegment.startTick) : 0;

    clockRef.current.start(startSec);
    if (player) {
      player.seek(startSec);
      await player.play();
    }
    setIsPlaying(true);
  }, [currentSegment, player]);

  const finishPracticeAttempt = useCallback(() => {
    clockRef.current.pause();
    if (player) {
      player.pause();
    }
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
  }, [segmentNotes, practiceMode, timeline.id, activeSegmentIndex, tempoScale, attempts, masteryState, player]);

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
        backgroundColor: '#07080c',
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
          padding: '10px 24px',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          backgroundColor: '#0d0f18',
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
                fontSize: '13px',
              }}
            >
              ← Back to Studio
            </button>
          )}
          <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700, letterSpacing: '-0.3px' }}>
            🎹 3D Practice Lab: <span style={{ color: '#00f0ff' }}>{timeline.meta.title}</span>
          </h2>
        </div>

        {/* 3D Camera View & Theme Selectors */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: '#8892a4' }}>View:</span>
            <select
              value={view}
              onChange={(e) => setView(e.target.value as ViewMode)}
              style={{
                backgroundColor: '#1b1f2e',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.1)',
                padding: '4px 8px',
                borderRadius: '5px',
                fontSize: '12px',
              }}
            >
              <option value="classic">3D Classic</option>
              <option value="runway">3D Runway</option>
              <option value="topdown">3D Top-down</option>
              <option value="cinematic">3D Cinematic</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '12px', color: '#8892a4' }}>Theme:</span>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as ThemeId)}
              style={{
                backgroundColor: '#1b1f2e',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.1)',
                padding: '4px 8px',
                borderRadius: '5px',
                fontSize: '12px',
              }}
            >
              <option value="aurora">Aurora</option>
              <option value="royal-gold">Royal Gold</option>
              <option value="synthwave">Synthwave</option>
              <option value="tiranga">Tiranga</option>
              <option value="mono">Mono</option>
            </select>
          </div>

          {/* Practice Mode Switcher */}
          <div style={{ display: 'flex', backgroundColor: '#181b26', borderRadius: '7px', padding: '2px', marginLeft: '8px' }}>
            <button
              onClick={() => setPracticeMode('full')}
              style={{
                padding: '5px 14px',
                border: 'none',
                borderRadius: '5px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '12px',
                backgroundColor: practiceMode === 'full' ? '#00f0ff' : 'transparent',
                color: practiceMode === 'full' ? '#000' : '#8a93a6',
                transition: 'all 0.2s',
              }}
            >
              Full Interactive
            </button>
            <button
              onClick={() => setPracticeMode('rhythm')}
              style={{
                padding: '5px 14px',
                border: 'none',
                borderRadius: '5px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '12px',
                backgroundColor: practiceMode === 'rhythm' ? '#ff9a1f' : 'transparent',
                color: practiceMode === 'rhythm' ? '#000' : '#8a93a6',
                transition: 'all 0.2s',
              }}
            >
              🥁 Rhythm-Only
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
        {/* Left: Schedule & Segment Navigator */}
        <div
          style={{
            width: '260px',
            borderRight: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: '#0a0c12',
            padding: '14px',
            overflowY: 'auto',
          }}
        >
          <h4 style={{ margin: '0 0 10px 0', fontSize: '11px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
            Progressive Segments
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {timeline.segments.map((seg, idx) => {
              const isSelected = idx === activeSegmentIndex;
              const isMastered = masteryState?.segmentIndex === idx && masteryState.status === 'mastered';
              return (
                <button
                  key={seg.id}
                  onClick={() => {
                    setActiveSegmentIndex(idx);
                    if (player) {
                      const startSec = tempoMapRef.current.tickToSec(seg.startTick);
                      player.seek(startSec);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: '7px',
                    border: isSelected ? '1px solid #00f0ff' : '1px solid rgba(255,255,255,0.06)',
                    backgroundColor: isSelected ? 'rgba(0, 240, 255, 0.12)' : '#12141e',
                    color: isSelected ? '#fff' : '#9ca3af',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '13px' }}>{seg.name}</div>
                    <div style={{ fontSize: '11px', color: '#6b7280' }}>
                      Bars {seg.startBar}–{seg.endBar} • {seg.noteCount} notes
                    </div>
                  </div>
                  {isMastered && <span style={{ color: '#4caf50', fontSize: '15px' }}>★</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Center: Full 3D Visual Engine Stage & Piano */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', overflow: 'hidden' }}>
          {/* Controls Bar Overlay */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 18px',
              backgroundColor: '#111420',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
              zIndex: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              {!isPlaying ? (
                <button
                  onClick={() => void startPracticeAttempt()}
                  style={{
                    backgroundColor: '#00f0ff',
                    color: '#000',
                    border: 'none',
                    borderRadius: '7px',
                    padding: '8px 20px',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                    boxShadow: '0 0 12px rgba(0, 240, 255, 0.4)',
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
                    borderRadius: '7px',
                    padding: '8px 20px',
                    fontWeight: 700,
                    fontSize: '13px',
                    cursor: 'pointer',
                  }}
                >
                  ⏹ Finish & Score
                </button>
              )}

              {/* Tempo Presets */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: '12px' }}>
                <span style={{ fontSize: '12px', color: '#9ca3af' }}>Practice Tempo:</span>
                {[0.5, 0.75, 1.0].map((t) => (
                  <button
                    key={t}
                    onClick={() => setTempoScale(t)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '4px',
                      border: 'none',
                      backgroundColor: tempoScale === t ? '#2563eb' : '#1b1f2e',
                      color: tempoScale === t ? '#fff' : '#9ca3af',
                      cursor: 'pointer',
                      fontSize: '11px',
                      fontWeight: 600,
                    }}
                  >
                    {Math.round(t * 100)}%
                  </button>
                ))}
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#00f0ff' }}>
                  {Math.round((timeline.meta.bpm || 120) * tempoScale)} BPM
                </span>
              </div>
            </div>

            {/* Mastery Streak */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '12px', color: '#9ca3af' }}>Mastery Streak:</span>
              <div style={{ display: 'flex', gap: '4px' }}>
                {[1, 2, 3].map((passNum) => {
                  const isAchieved = (masteryState?.consecutivePasses || 0) >= passNum;
                  return (
                    <div
                      key={passNum}
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '50%',
                        backgroundColor: isAchieved ? '#4caf50' : '#2b3040',
                        boxShadow: isAchieved ? '0 0 6px #4caf50' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3D Visual Stage Viewport */}
          <div style={{ flex: 1, position: 'relative', minHeight: '300px', backgroundColor: '#000' }}>
            <Stage
              timeline={timelineV1}
              player={player}
              theme={theme}
              labels={labels}
              keyLabels={keyLabels}
              view={view}
              aspect={aspect}
              showSafeZone={false}
              quality={quality}
              onFrame={() => {}}
            />
          </div>

          {/* Companion On-Screen Keyboard */}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', backgroundColor: '#090a0f', padding: '6px 12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <span style={{ fontSize: '11px', color: '#687385', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
                Interactive Keyboard (Play via Web MIDI or Touch/Click)
              </span>
              <span style={{ fontSize: '11px', color: '#00f0ff' }}>
                {activePitches.size > 0 ? `Active: ${Array.from(activePitches).join(', ')}` : 'Ready for input'}
              </span>
            </div>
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
            width: '300px',
            borderLeft: '1px solid rgba(255,255,255,0.08)',
            backgroundColor: '#0a0c12',
            padding: '14px',
            overflowY: 'auto',
          }}
        >
          {/* Latest Attempt Score */}
          {lastAttemptSummary ? (
            <div style={{ marginBottom: '20px' }}>
              <h4 style={{ margin: '0 0 10px 0', fontSize: '11px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
                Latest Attempt Results
              </h4>
              <div
                style={{
                  padding: '14px',
                  backgroundColor: '#111420',
                  borderRadius: '8px',
                  border: lastAttemptSummary.passed ? '1px solid #4caf50' : '1px solid #ff4d6d',
                }}
              >
                <div style={{ fontSize: '20px', fontWeight: 800, color: lastAttemptSummary.passed ? '#4caf50' : '#ff4d6d', marginBottom: '6px' }}>
                  {lastAttemptSummary.passed ? 'PASSED ★' : 'RETRY NEEDED'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '5px' }}>
                  <span style={{ color: '#9ca3af' }}>Pitch Accuracy:</span>
                  <span style={{ fontWeight: 700 }}>
                    {Math.round((lastAttemptSummary.pitchAccuracy ?? 1.0) * 100)}%
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '5px' }}>
                  <span style={{ color: '#9ca3af' }}>Timing Accuracy:</span>
                  <span style={{ fontWeight: 700 }}>
                    {Math.round(lastAttemptSummary.timingAccuracy * 100)}%
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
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
            <h4 style={{ margin: '0 0 10px 0', fontSize: '11px', textTransform: 'uppercase', color: '#687385', letterSpacing: '0.8px' }}>
              🤖 Sutra AI Coach
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {recommendations.length > 0 ? (
                recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    style={{
                      padding: '12px',
                      backgroundColor: 'rgba(0, 240, 255, 0.05)',
                      borderRadius: '7px',
                      border: '1px solid rgba(0, 240, 255, 0.2)',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '12px', color: '#00f0ff', marginBottom: '3px' }}>
                      {rec.title}
                    </div>
                    <p style={{ margin: '0 0 8px 0', fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4' }}>
                      {rec.reason}
                    </p>
                    {rec.suggestedTempoScale && (
                      <button
                        onClick={() => setTempoScale(rec.suggestedTempoScale!)}
                        style={{
                          backgroundColor: '#00f0ff',
                          color: '#000',
                          border: 'none',
                          padding: '3px 8px',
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
                <div style={{ padding: '12px', color: '#687385', fontSize: '12px' }}>
                  Click &quot;Start Attempt&quot; and play along with the 3D waterfall notes to receive real-time coaching recommendations.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
