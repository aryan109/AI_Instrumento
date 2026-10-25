"""Song analysis (P5.2): accuracy on the labelled set, honesty rules, and the async job API."""

import time
from pathlib import Path

import mido
import pytest
from fastapi.testclient import TestClient

from analyzer import main
from analyzer.analysis import ANALYSIS_VERSION, analyse
from analyzer.evaluate import boundary_f, run

ROOT = Path(__file__).resolve().parents[3]
EXAMPLES = ROOT / "examples"


@pytest.fixture(scope="module")
def report():
    return run()


def test_accuracy_on_labelled_set(report):
    assert report["tonalSongs"] == 32 and report["ragaSongs"] == 8
    assert report["keyTop1"] >= 0.8
    assert report["chordAccuracyByBar"] >= 0.85
    assert report["sectionBoundaryF1"] >= 0.8
    assert report["sectionLabelPairwiseF1"] >= 0.8
    assert report["meterAccuracy"] == 1.0
    assert report["motifRepeatRecall"] >= 0.8
    assert report["ragaTop3"] >= 0.75


def test_raga_is_never_a_single_unflagged_label(report):
    assert report["ragaAlwaysFlagged"]
    a = analyse(EXAMPLES / "jan gan man_piano_lead.mid")
    raga = a["raga"]
    assert raga["candidate"] is True
    assert len(raga["influences"]) >= 2
    assert raga["confidence"] <= 0.6
    assert "not an identification" in raga["note"]


def test_repeated_motifs():
    a = analyse(ROOT / "fixtures" / "eval" / "tonal_00.mid")  # AABA: A at bars 1, 9, 25
    top = a["motifs"][0]
    assert [o["bar"] for o in top["occurrences"]] == [1, 9, 25]
    assert top["notes"] >= 16 and 0 < top["confidence"] <= 0.9
    jgm = analyse(EXAMPLES / "jan gan man_piano_lead.mid")["motifs"]
    assert jgm and all(len(m["occurrences"]) >= 2 and m["notes"] >= 5 for m in jgm)


def test_boundary_f_measure():
    assert boundary_f([9, 17], [9, 17]) == (1.0, 1.0, 1.0)
    assert boundary_f([10], [9])[2] == 1.0  # within one bar
    assert boundary_f([11], [9])[2] == 0.0
    p, r, _ = boundary_f([9, 9], [9])  # one truth boundary can only be matched once
    assert (p, r) == (0.5, 1.0)


def test_jan_gan_man():
    a = analyse(EXAMPLES / "jan gan man_piano_lead.mid")
    assert a["version"] == ANALYSIS_VERSION and len(a["sourceHash"]) == 16
    assert a["key"]["best"]["name"] == "Db major"
    assert a["meter"] == {"numerator": 4, "denominator": 4, "fromFile": True, "confidence": 0.95}
    assert a["raga"]["influences"][0]["raga"] == "Bilawal" and a["raga"]["influences"][0]["saPc"] == 1
    for c in a["chords"]:
        assert 0 <= c["confidence"] <= 1
    assert all(0 < m["confidence"] <= 0.85 and m["evidence"] for m in a["mood"])
    assert a["sections"][0]["startBar"] == 1 and a["sections"][-1]["endBar"] == len(a["bars"])


def test_conflicting_key_is_reported_not_hidden():
    # the full arrangement's guitar loop sits in E minor under a D-flat piano melody
    a = analyse(EXAMPLES / "jan gan man.mid", "all")
    assert a["key"]["confidence"] <= 0.35
    assert a["key"]["conflict"]["lead"]["name"] == "Db major"
    lead = analyse(EXAMPLES / "jan gan man.mid", "lead")
    assert lead["key"]["best"]["name"] == "Db major" and "conflict" not in lead["key"]


def _write(path: Path, with_ts: bool, copies: int = 1) -> Path:
    mid = mido.MidiFile(type=1, ticks_per_beat=480)
    for c in range(copies):
        t = mido.MidiTrack()
        t.append(mido.MetaMessage("track_name", name="Piano", time=0))
        if with_ts and c == 0:
            t.append(mido.MetaMessage("time_signature", numerator=3, denominator=4, time=0))
        for p in [60, 64, 67, 72, 67, 64, 60, 62, 65, 69, 65, 62] * 2:
            t.append(mido.Message("note_on", note=p, velocity=90, time=0))
            t.append(mido.Message("note_off", note=p, velocity=0, time=440))
        mid.tracks.append(t)
    mid.save(str(path))
    return path


def test_meter_flagged_when_missing_and_duplicates_vote_once(tmp_path):
    a = analyse(_write(tmp_path / "a.mid", with_ts=False))
    assert a["meter"]["fromFile"] is False and a["meter"]["confidence"] < 0.5
    b = analyse(_write(tmp_path / "b.mid", with_ts=True))
    assert b["meter"]["numerator"] == 3 and b["meter"]["fromFile"] is True
    one = analyse(_write(tmp_path / "c.mid", with_ts=True))
    three = analyse(_write(tmp_path / "d.mid", with_ts=True, copies=3))
    assert one["key"] == three["key"]
    assert [c["chord"] for c in one["chords"]] == [c["chord"] for c in three["chords"]]


def _wait(client: TestClient, job_id: str) -> dict:
    for _ in range(200):
        job = client.get(f"/analysis/jobs/{job_id}").json()
        if job["status"] in ("done", "error"):
            return job
        time.sleep(0.02)
    raise AssertionError("analysis job did not finish")


def test_async_job_api_caches_per_source_and_version(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "ANALYSIS_DIR", tmp_path)
    client = TestClient(main.app)
    name = "jan gan man_piano_lead.mid"
    first = client.post(f"/examples/{name}/analysis")
    assert first.status_code == 202 and first.json()["status"] in ("queued", "running", "done")
    job = _wait(client, first.json()["id"])
    assert job["status"] == "done"
    result = job["result"]
    assert (tmp_path / f"{result['sourceHash']}.{ANALYSIS_VERSION}.json").exists()

    again = client.post(f"/examples/{name}/analysis").json()
    assert again["status"] == "done"  # served from the cache, no recompute
    assert client.get(f"/analysis/jobs/{again['id']}").json()["result"] == result

    forced = client.post(f"/examples/{name}/analysis?force=true").json()
    assert _wait(client, forced["id"])["result"] == result  # deterministic

    assert client.get("/analysis/jobs/not-a-job").status_code == 400
    assert client.get("/analysis/jobs/0123456789abcdef").status_code == 404
    assert client.post("/examples/missing.mid/analysis").status_code == 404


def test_uploaded_score_analysis(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "ANALYSIS_DIR", tmp_path / "analysis")
    monkeypatch.setattr(main, "UPLOAD_DIR", tmp_path / "uploads")
    client = TestClient(main.app)
    data = (EXAMPLES / "jan gan man_piano_lead.mid").read_bytes()
    score_id = client.post("/scores", files={"file": ("jgm.mid", data, "audio/midi")}).json()["id"]
    assert client.get(f"/scores/{score_id}/analysis").status_code == 404
    job = _wait(client, client.post(f"/scores/{score_id}/analysis").json()["id"])
    assert job["status"] == "done" and job["result"]["sourceHash"] == score_id
    assert client.get(f"/scores/{score_id}/analysis").json() == job["result"]


def test_melody_and_key_signature_win_over_an_accompaniment_in_another_key():
    # jan gan man.mid: the piano melody is in D-flat (the file's key signature says C#), the
    # guitar accompaniment plays in G / E minor; the song's key is the melody's, the clash is reported
    a = analyse(ROOT / "examples" / "jan gan man.mid", "all")
    assert (a["key"]["best"]["tonicPc"], a["key"]["best"]["mode"]) == (1, "major")
    c = a["key"]["conflict"]
    assert c["resolvedBy"] == "fileKey"
    assert (c["accompaniment"]["tonicPc"], c["accompaniment"]["mode"]) in ((4, "minor"), (7, "major"))


def test_tempo_metre_and_bar_one_from_the_playing():
    """C6.3b: a take saved at a placeholder 120 BPM — tempo, metre and chords come back"""
    from analyzer.perform_eval import run as perform_run

    r = perform_run(limit=12)
    assert r["tempoWithin5pct"] >= 0.9
    assert r["meterAccuracy"] >= 0.9
    assert r["chordAccuracyByBar"] >= 0.85
    a = analyse(EXAMPLES / "jan gan man_piano_lead.mid", "all", grid="estimate")
    assert abs(a["bpm"] - 100) < 2 and a["meter"]["numerator"] == 4 and a["grid"] == "estimate"
    assert a["meter"]["fromFile"] is False and 0 < a["tempoConfidence"] <= 0.95
    assert abs(a["bars"][0]["start"] - 19.22) < 0.1  # bar 1 starts on the first note


def test_draft_transcription_of_a_melody():
    # clean audio of the anthem's melody: every note found; with room reverb and noise most of them;
    # the result is always labelled a draft
    from analyzer.transcribe import transcribe, transcribe_wav, write_wav
    from analyzer.transcribe_eval import SR, melody, score, synth

    ref = melody(ROOT / "examples" / "jan gan man_piano_lead.mid", 40)
    t0 = min(n["start"] for n in ref)
    for timbre in ("sine", "piano"):
        clean = score(ref, transcribe(synth(ref, timbre, 0, snr_db=None, reverb=False), SR), t0)
        assert clean["noteF1"] >= 0.95, (timbre, clean)
    room = score(ref, transcribe(synth(ref, "piano", 1), SR), t0)
    assert room["noteF1"] >= 0.8, room
    out = transcribe_wav(write_wav(synth(ref[:10], "piano", 2), SR))
    assert out["gate"]["draft"] is True and len(out["notes"]) >= 8
    client = TestClient(main.app)
    r = client.post("/transcribe", files={"file": ("take.wav", write_wav(synth(ref[:10], "pluck", 3), SR), "audio/wav")})
    assert r.status_code == 200 and r.json()["gate"]["draft"] and r.json()["midiBase64"]
    assert client.post("/transcribe", files={"file": ("x.mid", b"MThd....", "audio/midi")}).status_code == 415


def test_polyphonic_piano_baseline_and_the_model_decoder():
    import numpy as np

    from analyzer.transcribe import write_wav
    from analyzer.transcribe_eval import SR, chords, score, synth
    from analyzer.transcribe_model import PRESETS, stitch, windows
    from analyzer.transcribe_poly import posteriorgram_notes, transcribe_poly

    # the CPU baseline finds most chord notes of a clean recording
    ref = chords(ROOT / "fixtures" / "eval" / "tonal_00.mid", 40)
    t0 = min(n["start"] for n in ref)
    s = score(ref, transcribe_poly(synth(ref, "piano", 3, snr_db=None, reverb=False), SR), t0)
    assert s["noteF1"] >= 0.55, s
    # a model's posteriorgrams: two notes, one re-struck
    fps = 50.0
    onset = np.zeros((100, 88), np.float32)
    frame = np.zeros((100, 88), np.float32)
    onset[10, 60 - 21] = 0.9
    frame[10:40, 60 - 21] = 0.8
    onset[50, 64 - 21] = 0.8
    frame[50:90, 64 - 21] = 0.7
    onset[70, 64 - 21] = 0.9  # re-strike while held
    notes = posteriorgram_notes(onset, frame, fps)
    assert [(n["pitch"], n["start"]) for n in notes] == [(60, 0.2), (64, 1.0), (64, 1.4)]
    # windows overlap and stitching restores one frame per hop
    p = PRESETS["basic-pitch"]
    ws = windows(100_000, p)
    assert ws[0] == (0, p.window) and ws[-1][1] >= 100_000
    per = p.window // p.hop
    parts = [np.full((per, 88), i, np.float32) for i in range(len(ws))]
    total = int(np.ceil(100_000 / p.hop))
    st = stitch(parts, p, total)
    assert st.shape == (total, 88) if st.shape[0] >= total else st.shape[0] > total * 0.95
    # the endpoint in piano mode
    client = TestClient(main.app)
    r = client.post("/transcribe?mode=piano", files={"file": ("p.wav", write_wav(synth(ref[:12], "piano", 4), SR), "audio/wav")})
    assert r.status_code == 200 and r.json()["kind"] == "polyphonic" and r.json()["engine"] == "baseline"
