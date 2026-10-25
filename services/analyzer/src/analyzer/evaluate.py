"""Measures the analysis against the labelled set in fixtures/eval (plan P5.2 evaluation).

    uv run python -m analyzer.evaluate            # prints the report, writes evidence/phase-P5/analysis-eval.json
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from .analysis import ANALYSIS_VERSION, analyse

ROOT = Path(__file__).resolve().parents[4]
EVAL = ROOT / "fixtures" / "eval"


def boundary_f(pred: list[int], truth: list[int], tol: int = 1) -> tuple[float, float, float]:
    """Precision, recall and F-measure of section boundaries (bar numbers), matched one-to-one within ±tol bars."""
    if not truth and not pred:
        return 1.0, 1.0, 1.0
    used: set[int] = set()
    hits = 0
    for p in pred:
        for i, t in enumerate(truth):
            if i not in used and abs(p - t) <= tol:
                used.add(i)
                hits += 1
                break
    prec = hits / len(pred) if pred else 0.0
    rec = hits / len(truth) if truth else 0.0
    f = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    return prec, rec, f


def label_pairwise_f(truth: list[dict], pred: list[dict], n_bars: int) -> float:
    """Pairwise frame F-measure on bars: do two bars share a label in both truth and prediction?"""

    def per_bar(secs: list[dict]) -> list[str]:
        out = [""] * n_bars
        for s in secs:
            for b in range(s["startBar"] - 1, min(n_bars, s["endBar"])):
                out[b] = s["label"]
        return out

    t, p = per_bar(truth), per_bar(pred)
    tp = fp = fn = 0
    for i in range(n_bars):
        for j in range(i + 1, n_bars):
            st, sp = t[i] == t[j], p[i] == p[j]
            tp += st and sp
            fp += sp and not st
            fn += st and not sp
    prec = tp / (tp + fp) if tp + fp else 1.0
    rec = tp / (tp + fn) if tp + fn else 1.0
    return 2 * prec * rec / (prec + rec) if prec + rec else 0.0


def run() -> dict:
    labels = json.loads((EVAL / "labels.json").read_text(encoding="utf-8"))
    rows, ragas = [], []
    chord_hits = chord_total = root_hits = 0
    for name, lab in labels.items():
        a = analyse(EVAL / f"{name}.mid")
        if lab["kind"] == "tonal":
            by_bar = {c["bar"]: c for c in a["chords"]}
            hits = roots = 0
            for b in lab["bars"]:
                got = by_bar.get(b["bar"], {}).get("chord")
                if got and got["root"] == b["root"]:
                    roots += 1
                    if got["quality"] == b["quality"]:
                        hits += 1
            chord_hits += hits
            root_hits += roots
            chord_total += len(lab["bars"])
            truth = [s["startBar"] for s in lab["sections"][1:]]
            pred = [s["startBar"] for s in a["sections"][1:]]
            p, r, f = boundary_f(pred, truth)
            # repeated sections (a label seen twice) should start a repeated motif occurrence (±1 bar)
            labels_seen = [x["label"] for x in lab["sections"]]
            repeat_starts = [x["startBar"] for x in lab["sections"] if labels_seen.count(x["label"]) >= 2]
            motif_starts = {o["bar"] for m in a["motifs"] for o in m["occurrences"]}
            motif_hits = sum(any(abs(b - m) <= 1 for m in motif_starts) for b in repeat_starts)
            key_ok = a["key"]["best"]["tonicPc"] == lab["key"]["tonicPc"] and a["key"]["best"]["mode"] == lab["key"]["mode"]
            rows.append(
                {
                    "name": name,
                    "keyOk": key_ok,
                    "chordAcc": round(hits / len(lab["bars"]), 3),
                    "boundaries": {"truth": truth, "pred": pred, "p": round(p, 3), "r": round(r, 3), "f": round(f, 3)},
                    "labels": {
                        "truth": "".join(s["label"] for s in lab["sections"]),
                        "pred": "".join(s["label"] for s in a["sections"]),
                        "pairwiseF": round(label_pairwise_f(lab["sections"], a["sections"], len(lab["bars"])), 3),
                    },
                    "meterOk": a["meter"]["numerator"] == lab["meter"][0],
                    "motifRepeats": [motif_hits, len(repeat_starts)],
                }
            )
        else:
            infl = a["raga"]["influences"]
            names = [i["raga"] for i in infl]
            ragas.append(
                {
                    "name": name,
                    "truth": lab["raga"],
                    "top3": names,
                    "top1Ok": names[0] == lab["raga"] and infl[0]["saPc"] == lab["saPc"],
                    "top3Ok": any(i["raga"] == lab["raga"] and i["saPc"] == lab["saPc"] for i in infl),
                    "flagged": a["raga"]["candidate"] is True and len(infl) >= 2 and a["raga"]["confidence"] <= 0.6,
                }
            )
    n = len(rows)
    report = {
        "analyzerVersion": ANALYSIS_VERSION,
        "tonalSongs": n,
        "keyTop1": round(sum(r["keyOk"] for r in rows) / n, 3),
        "chordAccuracyByBar": round(chord_hits / chord_total, 3),
        "chordRootAccuracyByBar": round(root_hits / chord_total, 3),
        "sectionBoundaryF1": round(sum(r["boundaries"]["f"] for r in rows) / n, 3),
        "sectionBoundaryPrecision": round(sum(r["boundaries"]["p"] for r in rows) / n, 3),
        "sectionBoundaryRecall": round(sum(r["boundaries"]["r"] for r in rows) / n, 3),
        "sectionLabelPairwiseF1": round(sum(r["labels"]["pairwiseF"] for r in rows) / n, 3),
        "motifRepeatRecall": round(sum(r["motifRepeats"][0] for r in rows) / max(1, sum(r["motifRepeats"][1] for r in rows)), 3),
        "meterAccuracy": round(sum(r["meterOk"] for r in rows) / n, 3),
        "ragaSongs": len(ragas),
        "ragaTop1": round(sum(r["top1Ok"] for r in ragas) / len(ragas), 3),
        "ragaTop3": round(sum(r["top3Ok"] for r in ragas) / len(ragas), 3),
        "ragaAlwaysFlagged": all(r["flagged"] for r in ragas),
        "songs": rows,
        "ragas": ragas,
    }
    return report


def main() -> None:
    report = run()
    out = ROOT / "evidence" / "phase-P5" / "analysis-eval.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    summary = {k: v for k, v in report.items() if k not in ("songs", "ragas")}
    json.dump(summary, sys.stdout, indent=1)
    print()


if __name__ == "__main__":
    main()
