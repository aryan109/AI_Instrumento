# Polyphonic piano transcription (recording → notes)

*Draft the notes* (on a recording in the Library) turns audio into a MIDI song. Two kinds:

- **One melody line** (voice, flute, one hand): works on the CPU; see `transcribe.py`.
- **Piano with chords**: a CPU baseline is built in (`transcribe_poly.py`, numpy only), and a
  trained model can replace it (`transcribe_model.py`, ONNX) — on the DGX or any computer.

Every result is labelled a draft and never used for scoring until it passes the gate
(note F1 ≥ 0.90, `GATE_NOTE_F1` in `transcribe.py`).

## Where it stands

On synthesised piano (6 songs from `fixtures/eval`, `evidence/phase-C6/transcription-poly-eval.json`):

| Engine | Clean | In a room (reverb + noise) |
|---|---|---|
| CPU baseline | note F1 ≈ 0.61 | ≈ 0.46 |
| Trained model | not run yet | not run yet |

The baseline is not good enough for real use; it is there so the feature works end to end and so a
model has something to beat. Published models (Onsets-and-Frames, Basic Pitch) reach roughly
0.8–0.95 on real piano recordings.

## Run the model on the DGX (or another computer)

1. **Python tools**: install uv, copy or clone this repo.
2. **ONNX Runtime** — on the DGX with its GPU: `onnxruntime-gpu`; elsewhere `onnxruntime`. No need
   to change the project; add it when running:
   ```bash
   uv run --project services/analyzer --with onnxruntime-gpu python -c "import onnxruntime as o; print(o.get_available_providers())"
   ```
   It should list `CUDAExecutionProvider`.
3. **A model file** (`.onnx`). Either:
   - **Basic Pitch** (Spotify, Apache-2.0): its repo ships an ONNX export of the model
     (`nmp.onnx`, in `basic_pitch/saved_models/icassp_2022/`). Use preset `basic-pitch`.
   - **Onsets and Frames** (Magenta, Apache-2.0), or a model you train on the DGX: export to ONNX
     with input = mono 16 kHz audio and outputs = onset and frame probabilities for 88 keys. Use
     preset `onsets-frames`.

   Check the model's licence before shipping it to users.
4. **Tell the analyzer**:
   ```bash
   export KEYSUTRA_TRANSCRIBE_MODEL=/models/basic-pitch/nmp.onnx
   export KEYSUTRA_MODEL_PRESET=basic-pitch          # or onsets-frames
   # only if it cannot tell the outputs apart by itself:
   export KEYSUTRA_MODEL_OUTPUTS=onset=<output name>,frame=<output name>
   ```
5. **Measure it** (writes `evidence/phase-C6/transcription-poly-eval.json`, with rows for the
   baseline and the model):
   ```bash
   uv run --project services/analyzer --with onnxruntime-gpu python -m analyzer.transcribe_eval poly 6
   ```
   The summary shows note F1 for `model-clean` and `model-room` and whether each passes the gate.
   Then try real recordings: record a piece you have as MIDI, transcribe it, and compare.
6. **Serve it**: start the analyzer with the same variables; *Draft the notes → Piano with chords*
   then uses the model (the response says `"engine"`). Without the model or onnxruntime it falls
   back to the baseline by itself.
   ```bash
   uv run --project services/analyzer --with onnxruntime-gpu uvicorn analyzer.main:app --host 0.0.0.0 --port 8000
   ```

## Let the DGX take transcription jobs from the server

When the API server runs elsewhere, the DGX can pick up jobs (it never learns whose song it is):

1. On the API: `KEYSUTRA_WORKER_TOKENS=dgx:<a long random secret>`.
2. On the DGX, with its analyzer running (step 6):
   ```bash
   uv run --project services/api python -m api.worker --api https://<your api> --name dgx --token <the secret> --kinds analysis,transcription --analyzer http://127.0.0.1:8000
   ```
3. Jobs: `POST /transcription-jobs` with `{"sourceKey": "<a WAV you uploaded>", "mode": "piano"}`,
   then `GET /transcription-jobs/<id>`. While the DGX is up, jobs wait for it; if it goes quiet,
   the server's own worker takes them through the analyzer at `KEYSUTRA_ANALYZER_URL` (the CPU
   baseline unless that analyzer has the model too).

## Trying better approaches on the DGX

The harness in `transcribe_eval.py` scores any function `(audio, sample_rate) → notes`, so a new
model or method plugs in by adding it to `engines` in `run_poly`. Ideas, roughly by expected gain:
fine-tune on MAESTRO (real piano, aligned MIDI), add room reverb and noise as augmentation, and
sustain-pedal handling (long notes are the weak point of the offset score).
