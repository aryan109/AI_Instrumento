"""Builds the MIDI fixture corpus (plan L1.3) and the expected parser output for each file.

Deterministic: running it again produces byte-identical .mid files. The expected JSON comes from
the Python analyzer's `parse_midi`, the reference implementation the TypeScript parser must match.

    uv run --project services/analyzer python fixtures/midi/generate.py
"""

from __future__ import annotations

import json
import shutil
import struct
import sys
from pathlib import Path

import mido

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT / "services" / "analyzer" / "src"))
from analyzer.midi_parse import parse_midi  # noqa: E402
from analyzer.timeline import build_timeline  # noqa: E402

TPB = 480


def song(tracks: list[mido.MidiTrack], fmt: int = 1, tpb: int = TPB) -> mido.MidiFile:
    mid = mido.MidiFile(type=fmt, ticks_per_beat=tpb)
    mid.tracks.extend(tracks)
    return mid


def track(name: str | None, events: list[tuple[int, mido.Message | mido.MetaMessage]]) -> mido.MidiTrack:
    """events: (absolute tick, message), any order"""
    t = mido.MidiTrack()
    if name:
        t.append(mido.MetaMessage("track_name", name=name, time=0))
    last = 0
    for tick, msg in sorted(events, key=lambda e: (e[0], 0 if e[1].type == "note_off" else 1)):
        t.append(msg.copy(time=tick - last))
        last = tick
    t.append(mido.MetaMessage("end_of_track", time=0))
    return t


def notes(seq: list[tuple[int, int, int]], ch: int = 0, vel: int = 90) -> list[tuple[int, mido.Message]]:
    """(pitch, start tick, length ticks) -> note on/off events"""
    out: list[tuple[int, mido.Message]] = []
    for pitch, start, length in seq:
        out.append((start, mido.Message("note_on", note=pitch, velocity=vel, channel=ch)))
        out.append((start + length, mido.Message("note_off", note=pitch, velocity=0, channel=ch)))
    return out


def meta_tempo(bpm: float, tick: int = 0):
    return (tick, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(bpm)))


def meta_ts(num: int, den: int, tick: int = 0):
    return (tick, mido.MetaMessage("time_signature", numerator=num, denominator=den))


SCALE = [60, 62, 64, 65, 67, 69, 71, 72]


def build() -> dict[str, mido.MidiFile | bytes]:
    out: dict[str, mido.MidiFile | bytes] = {}

    out["type0_scale"] = song([track(None, [meta_tempo(100), meta_ts(4, 4)] + notes([(p, i * TPB, TPB - 40) for i, p in enumerate(SCALE)]))], fmt=0)

    ramp = [meta_tempo(120 - i * 5, i * TPB) for i in range(12)]  # 120 → 65 BPM, one step per beat
    out["tempo_ramp"] = song([track("Tempo", ramp + [meta_ts(4, 4)]), track("Piano", notes([(SCALE[i % 8], i * TPB, TPB // 2) for i in range(12)]))])

    out["tempo_change_mid_song"] = song(
        [track("Tempo", [meta_tempo(100), meta_tempo(140, 16 * TPB), meta_ts(4, 4)]), track("Melody", notes([(SCALE[i % 8], i * TPB, TPB - 60) for i in range(32)]))]
    )

    # 2 bars 4/4, 2 bars 3/4, 2 bars 6/8
    ts = [meta_ts(4, 4, 0), meta_ts(3, 4, 8 * TPB), meta_ts(6, 8, 14 * TPB)]
    seq = [(SCALE[i % 8], i * TPB, TPB // 2) for i in range(14)] + [(SCALE[i % 8], 14 * TPB + i * TPB // 2, TPB // 4) for i in range(12)]
    out["timesig_44_34_68"] = song([track("Meter", [meta_tempo(96)] + ts), track("Piano", notes(seq))])

    # anacrusis: the first note on beat 4 of a 4/4 bar
    out["pickup_bar"] = song([track("Piano", [meta_tempo(90), meta_ts(4, 4)] + notes([(67, 3 * TPB, TPB)] + [(SCALE[i % 8], (4 + i) * TPB, TPB - 30) for i in range(8)]))])

    ped = [(TPB * 0 + 10, mido.Message("control_change", control=64, value=127)), (TPB * 4, mido.Message("control_change", control=64, value=0)),
           (TPB * 4 + 20, mido.Message("control_change", control=64, value=127)), (TPB * 8, mido.Message("control_change", control=64, value=0))]
    out["sustain_pedal"] = song([track("Piano", [meta_tempo(80), meta_ts(4, 4)] + ped + notes([(60, 0, 120), (64, TPB, 120), (67, 2 * TPB, 120), (60, 3 * TPB, 100), (72, 5 * TPB, 200), (72, 6 * TPB, 200)]))])

    # C4 struck again before its first note-off: FIFO pairing keeps two notes
    ov = [(0, mido.Message("note_on", note=60, velocity=80)), (240, mido.Message("note_on", note=60, velocity=100)),
          (480, mido.Message("note_off", note=60, velocity=0)), (720, mido.Message("note_off", note=60, velocity=0)),
          (960, mido.Message("note_on", note=62, velocity=90)), (1200, mido.Message("note_off", note=62, velocity=0))]
    out["overlap_same_pitch"] = song([track("Piano", [meta_tempo(120), meta_ts(4, 4)] + ov)])

    chords = [[48, 55, 60, 64, 67, 72], [50, 57, 62, 65, 69, 74], [47, 55, 59, 62, 67, 71], [48, 55, 60, 64, 67, 76]]
    out["dense_chords"] = song([track("Piano", [meta_tempo(72), meta_ts(4, 4)] + notes([(p, i * TPB, TPB - 20) for i in range(16) for p in chords[i % 4]]))])

    rh = [(SCALE[i % 8] + 12, i * TPB // 2, TPB // 2 - 20) for i in range(16)]
    lh = [(48 + (i % 2) * 7, i * TPB, TPB - 20) for i in range(8)]
    out["two_hands_one_track"] = song([track("Piano", [meta_tempo(100), meta_ts(4, 4)] + notes(rh) + notes(lh))])
    out["two_hands_two_tracks"] = song([track("Right Hand", [meta_tempo(100), meta_ts(4, 4)] + notes(rh)), track("Left Hand", notes(lh, ch=1))])

    kit = [(36, i * TPB, 60) for i in range(8)] + [(38, i * TPB + TPB // 2, 60) for i in range(8)] + [(42, i * TPB // 2, 30) for i in range(16)]
    out["drums_only"] = song([track("Drums", [meta_tempo(110), meta_ts(4, 4)] + notes(kit, ch=9))])

    # 12 minutes of 8th notes at 120 BPM (≈ 2,880 notes, two hands)
    long_rh = [(SCALE[i % 8] + 12, i * TPB // 2, TPB // 2 - 30) for i in range(1440 * 2)]
    out["long_12min"] = song([track("Piano", [meta_tempo(120), meta_ts(4, 4)] + notes(long_rh) + notes([(48, i * TPB, TPB - 30) for i in range(1440)]))])

    out["fast_16ths_160"] = song([track("Piano", [meta_tempo(160), meta_ts(4, 4)] + notes([(SCALE[i % 8] + (12 if (i // 8) % 2 else 0), i * TPB // 4, TPB // 4 - 15) for i in range(16 * 16)]))])

    out["dangling_notes"] = song([track("Piano", [meta_tempo(100), meta_ts(4, 4), (0, mido.Message("note_on", note=60, velocity=90)), (TPB, mido.Message("note_on", note=64, velocity=90)),
                                                 (2 * TPB, mido.Message("note_off", note=64, velocity=0)), (4 * TPB, mido.MetaMessage("marker", text="end"))])])

    out["no_tempo_no_timesig"] = song([track("Piano", notes([(p, i * TPB, TPB // 2) for i, p in enumerate(SCALE)]))])

    out["key_e_minor"] = song([track("Piano", [meta_tempo(90), meta_ts(3, 4), (0, mido.MetaMessage("key_signature", key="Em"))] + notes([(64, 0, TPB), (67, TPB, TPB), (71, 2 * TPB, TPB), (66, 3 * TPB, 3 * TPB)]))])

    out["running_status"] = running_status_file()

    # spike S4: 2,000 notes, 30 notes/s, 10-note chords (3 chords a second at 90 BPM, two octaves wide)
    dense: list[tuple[int, int, int]] = []
    shapes = [[0, 4, 7, 12, 16, 19, 24, 28, 31, 36], [2, 5, 9, 14, 17, 21, 26, 29, 33, 38], [-1, 2, 7, 11, 14, 19, 23, 26, 31, 35], [0, 3, 7, 12, 15, 19, 24, 27, 31, 36]]
    step = TPB // 2  # an 8th at 90 BPM = 1/3 s → 3 chords/s
    for c in range(200):
        base = 41 + (c % 7) * 2
        for off in shapes[c % 4]:
            dense.append((base + off, c * step, step - 20))
    out["dense_bench_2000"] = song([track("Piano", [meta_tempo(90), meta_ts(4, 4)] + notes(dense))])

    lead = (ROOT / "examples" / "jan gan man_piano_lead.mid").read_bytes()
    out["jan_gan_man_lead"] = lead
    out["jan_gan_man_full"] = (ROOT / "examples" / "jan gan man.mid").read_bytes()
    out["malformed_truncated"] = lead[: len(lead) // 3]
    out["malformed_not_midi"] = b"RIFF\x00\x00\x00\x00WAVEfmt "
    return out


def running_status_file() -> bytes:
    """Hand-built track: running status throughout, note-offs as note-on velocity 0."""
    def vlq(n: int) -> bytes:
        b = [n & 0x7F]
        n >>= 7
        while n:
            b.insert(0, (n & 0x7F) | 0x80)
            n >>= 7
        return bytes(b)

    body = bytearray()
    body += vlq(0) + b"\xff\x51\x03" + (500_000).to_bytes(3, "big")
    body += vlq(0) + b"\x90" + bytes([60, 100])  # status once …
    for i, p in enumerate([62, 64, 65, 67]):
        body += vlq(TPB // 2) + bytes([SCALE[i] if i else 60, 0])  # … then running status: off (vel 0)
        body += vlq(0) + bytes([p, 100])  # on
    body += vlq(TPB // 2) + bytes([67, 0])
    body += vlq(0) + b"\xff\x2f\x00"
    header = b"MThd" + struct.pack(">IHHH", 6, 0, 1, TPB)
    return header + b"MTrk" + struct.pack(">I", len(body)) + bytes(body)


def expected(path: Path) -> dict:
    try:
        p = parse_midi(str(path))
    except Exception as e:  # noqa: BLE001 - malformed files must raise, never crash the app
        return {"error": type(e).__name__}
    r6 = lambda x: round(x, 6)  # noqa: E731
    return {
        "ticksPerBeat": p.tempo.tpb,
        "tempo": [[t, us] for t, us in zip(p.tempo.ticks, p.tempo.tempos)],
        "timeSignatures": [[r6(s), n, d] for s, n, d in p.time_signatures],
        "key": p.key,
        "durationSec": r6(p.duration),
        "noteCount": sum(len(t.notes) for t in p.tracks),
        "tracks": [
            {
                "index": t.index,
                "name": t.name,
                "channels": sorted(t.channels),
                "program": t.program,
                # [pitch, start, keyUp, end, velocity, channel], sorted by (start, pitch)
                "notes": [[n.pitch, r6(n.start), r6(n.key_up), r6(n.end), n.velocity, n.channel] for n in t.notes],
            }
            for t in p.tracks
        ],
    }


def timeline_or_error(path: Path, selection: str) -> dict:
    try:
        return build_timeline(path, selection)  # type: ignore[arg-type]
    except Exception as e:  # noqa: BLE001
        return {"error": type(e).__name__, "message": str(e)}


def main() -> None:
    files = build()
    manifest = []
    for name, data in files.items():
        mid_path = HERE / f"{name}.mid"
        if isinstance(data, bytes):
            mid_path.write_bytes(data)
        else:
            data.save(str(mid_path))
        exp = expected(mid_path)
        if not exp.get("error"):
            # the full lesson timeline the analyzer builds, for the on-device builder parity (L1.4)
            tls = {sel: timeline_or_error(mid_path, sel) for sel in ("lead", "all")}
            (HERE / f"{name}.timeline.json").write_text(json.dumps(tls, separators=(",", ":")) + "\n", encoding="utf-8")
        (HERE / f"{name}.expected.json").write_text(json.dumps(exp, indent=1) + "\n", encoding="utf-8")
        manifest.append({"name": name, "file": mid_path.name, "notes": exp.get("noteCount"), "error": exp.get("error")})
        print(f"{name:26s} {exp.get('noteCount', exp.get('error'))}")
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    shutil.os.chdir(ROOT)
    main()
