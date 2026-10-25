from pathlib import Path

import mido
import pytest
from fastapi.testclient import TestClient

from analyzer.export import export_lead_midi
from analyzer.main import app
from analyzer.midi_parse import parse_midi
from analyzer.timeline import build_timeline

EXAMPLES = Path(__file__).resolve().parents[3] / "examples"
LEAD = EXAMPLES / "jan gan man_piano_lead.mid"
FULL = EXAMPLES / "jan gan man.mid"


@pytest.fixture(scope="module")
def lead_timeline():
    return build_timeline(LEAD)


def test_lead_file_facts(lead_timeline):
    m = lead_timeline["meta"]
    assert m["noteCount"] == 131
    assert (m["pitchMin"], m["pitchMax"]) == (60, 73)
    assert m["bpm"] == 100
    assert m["timeSig"] == [4, 4]
    assert m["firstNote"] == pytest.approx(19.22, abs=0.01)
    assert m["trimStart"] == pytest.approx(19.22 - 3.5, abs=0.01)
    assert m["title"] == "Jan Gan Man"


def test_notes_sorted_and_well_formed(lead_timeline):
    notes = lead_timeline["notes"]
    assert [n["start"] for n in notes] == sorted(n["start"] for n in notes)
    assert all(n["end"] >= n["keyUp"] > n["start"] for n in notes)
    assert all(n["hand"] == "R" for n in notes)


def test_camera_frames_the_melody(lead_timeline):
    cam = lead_timeline["camera"]
    assert cam[0]["t"] == lead_timeline["meta"]["trimStart"]
    for k in cam:
        lo, hi = k["center"] - k["span"] / 2, k["center"] + k["span"] / 2
        assert k["span"] >= 20 - 1e-6
        assert lo <= 61 and hi >= 72  # whole C4..C#5 melody stays in frame


def test_phrases_and_cues(lead_timeline):
    phrases = lead_timeline["phrases"]
    assert 4 <= len(phrases) <= 40
    kinds = {c["kind"] for c in lead_timeline["cues"]}
    assert {"phraseStart", "shockwave", "flare", "climax"} <= kinds
    beats = lead_timeline["beats"]
    assert beats[1]["t"] - beats[0]["t"] == pytest.approx(0.6, abs=1e-3)


def test_full_file_groups_segmented_piano_tracks():
    tl = build_timeline(FULL)
    lead = next(p for p in tl["parts"] if p["included"])
    assert lead["name"] == "Studio Grand"
    assert lead["role"] == "PIANO_LEAD"
    assert lead["trackIds"] == list(range(16, 29))
    assert tl["meta"]["noteCount"] == 131
    drums = next(p for p in tl["parts"] if p["name"] == "SoCal+")
    assert drums["role"] == "DRUMS"


def test_fifo_pairing_keeps_overlapping_same_pitch(tmp_path):
    mid = mido.MidiFile(ticks_per_beat=480)
    trk = mido.MidiTrack()
    mid.tracks.append(trk)
    trk += [
        mido.Message("note_on", note=60, velocity=90, time=0),
        mido.Message("note_on", note=60, velocity=80, time=240),
        mido.Message("note_off", note=60, time=240),
        mido.Message("note_off", note=60, time=240),
        mido.Message("control_change", control=64, value=127, time=0),
        mido.Message("note_on", note=64, velocity=70, time=0),
        mido.Message("note_off", note=64, time=240),
        mido.Message("control_change", control=64, value=0, time=480),
    ]
    path = tmp_path / "t.mid"
    mid.save(path)
    notes = parse_midi(str(path)).tracks[0].notes
    assert len(notes) == 3
    sustained = next(n for n in notes if n.pitch == 64)
    assert sustained.key_up == pytest.approx(1.0)
    assert sustained.end == pytest.approx(1.5)  # held by the pedal until it lifts


def test_lead_export_roundtrip(tmp_path):
    out = tmp_path / "lead.mid"
    out.write_bytes(export_lead_midi(str(FULL)))
    assert build_timeline(out)["meta"]["noteCount"] == 131


def test_api_rejects_traversal_and_serves_examples():
    client = TestClient(app)
    names = [e["name"] for e in client.get("/examples").json()]
    assert "jan gan man_piano_lead.mid" in names
    assert client.get("/examples/..%2Fapp.py/timeline").status_code == 404
    assert client.get("/scores/../../x/timeline").status_code in (400, 404)
    r = client.get("/examples/jan gan man_piano_lead.mid/timeline")
    assert r.status_code == 200 and r.json()["meta"]["noteCount"] == 131
    f = client.get("/examples/jan gan man.mid/file.mid")
    assert f.status_code == 200 and f.content[:4] == b"MThd"
    assert client.get("/examples/..%2Fapp.py/file.mid").status_code == 404
