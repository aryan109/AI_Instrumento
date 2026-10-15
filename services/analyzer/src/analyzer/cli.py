"""Command line: build a timeline JSON (used by the offline exporter)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .timeline import build_timeline


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="analyzer-cli", description="MIDI -> Performance Timeline JSON")
    ap.add_argument("midi", type=Path)
    ap.add_argument("-o", "--out", type=Path, help="output JSON path (default: stdout)")
    ap.add_argument("--selection", choices=["lead", "all"], default="lead")
    args = ap.parse_args(argv)

    timeline = build_timeline(args.midi, args.selection)
    text = json.dumps(timeline, separators=(",", ":"))
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text, encoding="utf-8")
        m = timeline["meta"]
        print(
            f"{m['title']}: {m['noteCount']} notes, {m['bpm']} BPM, "
            f"{m['trimStart']:.2f}s -> {m['trimEnd']:.2f}s -> {args.out}",
            file=sys.stderr,
        )
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
