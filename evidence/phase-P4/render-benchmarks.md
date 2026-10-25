# Render benchmarks (plan P4.8 / P4 gate)

Recorded 2026-10-22T06:01:54.776Z on **ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)** by `npm run test:perf`. Raw baseline: [`tests/perf/baseline.json`](../../tests/perf/baseline.json).

## Frame time (10 s of the densest passage, GPU-finished frames)

| Case | avg ms | p99 ms | avg fps | 1 % low fps |
|---|---|---|---|---|
| dense classic learning 1080p | 2.42 | 3.4 | 413.9 | 283 |
| dense runway learning 1080p | 2.49 | 3.5 | 400.8 | 279.1 |
| dense topdown learning 1080p | 2.33 | 3.2 | 428.9 | 304.6 |
| dense cinematic learning 1080p | 2.3 | 3.2 | 434.3 | 306.1 |
| dense runway performance 1080p | 2.39 | 3.3 | 417.6 | 294.1 |
| dense runway festival-pack 1080p | 2.43 | 3.3 | 411.3 | 288.5 |
| dense runway monsoon-pack 1080p | 2.41 | 3.4 | 415.3 | 284.4 |
| jan-gan-man classic learning 4k | 7.12 | 8.2 | 140.4 | 117.9 |

## Full-length determinism (every frame hashed, two runs)

| Render | frames | run A | run B |
|---|---|---|---|
| jan-gan-man classic learning (full song, 720p30) | 2148 | `a135bc7e` | `a135bc7e` |
| jan-gan-man runway cosmic-piano pack (full song, 720p30) | 2148 | `fdc826ed` | `fdc826ed` |

## Export speed (Jan Gan Man, first 10 s at 60 fps, encode + mux included)

| Resolution | View | Mode | wall s | × real time | MB |
|---|---|---|---|---|---|
| 720p | classic | learning | 12.8 | 0.78 | 10.3 |
| 720p | classic | performance | 12.5 | 0.8 | 10.8 |
| 720p | cinematic | learning | 12.7 | 0.79 | 10.4 |
| 720p | cinematic | performance | 13 | 0.77 | 10.5 |
| 1080p | classic | learning | 13.9 | 0.72 | 24.1 |
| 1080p | classic | performance | 16.3 | 0.61 | 23.6 |
| 1080p | cinematic | learning | 13.2 | 0.76 | 23.6 |
| 1080p | cinematic | performance | 13.3 | 0.75 | 23.8 |
| 4k | classic | learning | 18.5 | 0.54 | 50.6 |
| 4k | classic | performance | 18.2 | 0.55 | 50 |
| 4k | cinematic | learning | 18.4 | 0.54 | 59.7 |
| 4k | cinematic | performance | 18.5 | 0.54 | 59.6 |
