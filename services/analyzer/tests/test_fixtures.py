"""The committed fixture expectations must still match the Python parser (guards against drift)."""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "fixtures" / "midi"))
from generate import expected  # noqa: E402

DIR = ROOT / "fixtures" / "midi"


def test_fixture_expectations_are_current():
    manifest = json.loads((DIR / "manifest.json").read_text(encoding="utf-8"))
    assert len(manifest) >= 15
    for m in manifest:
        want = json.loads((DIR / f"{m['name']}.expected.json").read_text(encoding="utf-8"))
        assert expected(DIR / m["file"]) == want, m["name"]


def test_fixture_timelines_are_current():
    """The recorded lesson timelines (used by the TS builder parity test) match build_timeline today."""
    from generate import timeline_or_error  # noqa: E402

    manifest = json.loads((DIR / "manifest.json").read_text(encoding="utf-8"))
    checked = 0
    for m in manifest:
        f = DIR / f"{m['name']}.timeline.json"
        if not f.exists():
            continue
        want = json.loads(f.read_text(encoding="utf-8"))
        for sel in ("lead", "all"):
            assert json.loads(json.dumps(timeline_or_error(DIR / m["file"], sel))) == want[sel], (m["name"], sel)
        checked += 1
    assert checked >= 20
