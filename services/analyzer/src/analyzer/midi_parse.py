"""MIDI parsing with a precomputed tempo map, FIFO note pairing and sustain-pedal handling."""

from __future__ import annotations

import bisect
from collections import defaultdict, deque
from dataclasses import dataclass, field

import mido

DEFAULT_TEMPO = 500_000  # 120 BPM
MIN_DURATION = 0.05
DANGLING_DURATION = 0.25

# mido reports key signatures as names; map tonic to pitch class (minor keys end in "m").
_TONIC_PC = {
    "C": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "F": 5, "F#": 6,
    "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10, "Bb": 10, "B": 11, "Cb": 11,
}


@dataclass
class Note:
    pitch: int
    start: float
    key_up: float  # when the finger released the key
    end: float  # audible/visual end (extended by the sustain pedal)
    velocity: int
    track: int
    channel: int


@dataclass
class TrackData:
    index: int
    name: str
    channels: set[int] = field(default_factory=set)
    program: int | None = None
    notes: list[Note] = field(default_factory=list)


@dataclass
class TempoMap:
    """Tick -> seconds conversion via cumulative segments (O(log n) per lookup)."""

    tpb: int
    ticks: list[int]
    tempos: list[int]
    secs: list[float]

    @classmethod
    def from_midi(cls, mid: mido.MidiFile) -> "TempoMap":
        events: dict[int, int] = {}
        for trk in mid.tracks:
            tick = 0
            for msg in trk:
                tick += msg.time
                if msg.type == "set_tempo":
                    events[tick] = msg.tempo  # last one at the same tick wins
        if 0 not in events:
            events[0] = DEFAULT_TEMPO
        ticks = sorted(events)
        tempos = [events[t] for t in ticks]
        secs = [0.0]
        for i in range(1, len(ticks)):
            secs.append(secs[-1] + (ticks[i] - ticks[i - 1]) * tempos[i - 1] / 1e6 / mid.ticks_per_beat)
        return cls(mid.ticks_per_beat, ticks, tempos, secs)

    def sec(self, tick: int) -> float:
        i = bisect.bisect_right(self.ticks, tick) - 1
        return self.secs[i] + (tick - self.ticks[i]) * self.tempos[i] / 1e6 / self.tpb

    def tempo_at_sec(self, t: float) -> int:
        i = max(0, bisect.bisect_right(self.secs, t) - 1)
        return self.tempos[i]

    def tick_at_sec(self, t: float) -> float:
        i = max(0, bisect.bisect_right(self.secs, t) - 1)
        return self.ticks[i] + (t - self.secs[i]) * 1e6 * self.tpb / self.tempos[i]


@dataclass
class ParsedMidi:
    tempo: TempoMap
    tracks: list[TrackData]
    time_signatures: list[tuple[float, int, int]]  # (sec, numerator, denominator)
    key: str | None
    key_tonic_pc: int | None
    duration: float
    # False when the file had no time-signature event (4/4 is then assumed)
    time_signature_from_file: bool = True


def parse_midi(path: str) -> ParsedMidi:
    mid = mido.MidiFile(path)
    tempo = TempoMap.from_midi(mid)
    tracks: list[TrackData] = []
    time_sigs: list[tuple[float, int, int]] = []
    key: str | None = None

    for t_index, trk in enumerate(mid.tracks):
        data = TrackData(t_index, (trk.name or "").strip() or f"Track {t_index}")
        open_notes: dict[tuple[int, int], deque[tuple[float, int]]] = defaultdict(deque)
        pedal_down: dict[int, bool] = defaultdict(bool)
        sustained: dict[int, list[Note]] = defaultdict(list)  # channel -> notes waiting for pedal-up
        tick = 0

        for msg in trk:
            tick += msg.time
            now = tempo.sec(tick)

            if msg.type == "time_signature":
                time_sigs.append((now, msg.numerator, msg.denominator))
                continue
            if msg.type == "key_signature" and key is None:
                key = msg.key
                continue
            if msg.is_meta:
                continue

            ch = getattr(msg, "channel", 0)
            data.channels.add(ch)

            if msg.type == "program_change" and data.program is None:
                data.program = msg.program
            elif msg.type == "control_change" and msg.control == 64:
                down = msg.value >= 64
                if pedal_down[ch] and not down:
                    for n in sustained[ch]:
                        n.end = max(n.key_up, now)
                    sustained[ch].clear()
                pedal_down[ch] = down
            elif msg.type == "note_on" and msg.velocity > 0:
                # A re-strike cuts a still-ringing sustained note of the same pitch.
                for n in sustained[ch]:
                    if n.pitch == msg.note:
                        n.end = max(n.key_up, now)
                sustained[ch] = [n for n in sustained[ch] if n.pitch != msg.note]
                open_notes[(ch, msg.note)].append((now, msg.velocity))
            elif msg.type in ("note_off", "note_on"):
                queue = open_notes.get((ch, msg.note))
                if not queue:
                    continue
                start, vel = queue.popleft()  # FIFO: overlapping same-pitch notes are kept
                key_up = max(start + MIN_DURATION, now)
                note = Note(msg.note, start, key_up, key_up, vel, t_index, ch)
                data.notes.append(note)
                if pedal_down[ch]:
                    sustained[ch].append(note)

        end_of_track = tempo.sec(tick)
        for (ch, pitch), queue in open_notes.items():
            for start, vel in queue:
                key_up = max(start + DANGLING_DURATION, min(end_of_track, start + 4.0))
                data.notes.append(Note(pitch, start, key_up, key_up, vel, t_index, ch))
        for notes in sustained.values():
            for n in notes:
                n.end = max(n.key_up, end_of_track)

        data.notes.sort(key=lambda n: (n.start, n.pitch))
        tracks.append(data)

    ts_from_file = bool(time_sigs)
    if not time_sigs:
        time_sigs = [(0.0, 4, 4)]
    time_sigs.sort()
    all_notes = [n for t in tracks for n in t.notes]
    duration = max((n.end for n in all_notes), default=0.0)

    tonic = None
    if key:
        tonic = _TONIC_PC.get(key[:-1] if key.endswith("m") else key)

    return ParsedMidi(tempo, tracks, time_sigs, key, tonic, duration, ts_from_file)
