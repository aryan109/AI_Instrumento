"""Standalone Main Piano Lead MIDI export (successor of MidiScanner.export_piano_lead_midi)."""

from __future__ import annotations

import io

import mido

from .lead import analyse_parts
from .midi_parse import parse_midi


def export_lead_midi(src_path: str) -> bytes:
    src = mido.MidiFile(src_path)
    parsed = parse_midi(src_path)
    parts = analyse_parts(parsed)
    if not parts:
        raise ValueError("MIDI file contains no notes")
    lead = parts[0]
    lead_tracks = set(lead.track_ids)

    out = mido.MidiFile(type=1, ticks_per_beat=src.ticks_per_beat)

    # Conductor track: tempo/meter/key meta events from *every* track (the legacy exporter only read track 0).
    meta_events: list[tuple[int, mido.MetaMessage]] = []
    for trk in src.tracks:
        tick = 0
        for msg in trk:
            tick += msg.time
            if msg.is_meta and msg.type in ("set_tempo", "time_signature", "key_signature"):
                meta_events.append((tick, msg.copy(time=0)))
    conductor = mido.MidiTrack([mido.MetaMessage("track_name", name="Tempo & Time Signature", time=0)])
    _append_absolute(conductor, sorted(meta_events, key=lambda e: e[0]))
    out.tracks.append(conductor)

    events: list[tuple[int, int, mido.Message]] = []
    for idx in lead_tracks:
        tick = 0
        for msg in src.tracks[idx]:
            tick += msg.time
            if msg.type in ("note_on", "note_off"):
                order = 0 if (msg.type == "note_off" or msg.velocity == 0) else 1  # offs before ons
                events.append((tick, order, msg.copy(channel=0, time=0)))
            elif msg.type == "control_change" and msg.control == 64:
                events.append((tick, 0, msg.copy(channel=0, time=0)))
    events.sort(key=lambda e: (e[0], e[1]))

    lead_track = mido.MidiTrack(
        [
            mido.MetaMessage("track_name", name=f"Main Piano Lead - {lead.name}", time=0),
            mido.Message("program_change", program=0, channel=0, time=0),
        ]
    )
    _append_absolute(lead_track, [(t, m) for t, _, m in events])
    out.tracks.append(lead_track)

    buf = io.BytesIO()
    out.save(file=buf)
    return buf.getvalue()


def _append_absolute(track: mido.MidiTrack, events: list[tuple[int, mido.Message]]) -> None:
    last = 0
    for tick, msg in events:
        track.append(msg.copy(time=tick - last))
        last = tick
    track.append(mido.MetaMessage("end_of_track", time=0))
