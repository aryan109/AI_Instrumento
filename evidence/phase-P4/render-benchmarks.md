# Render benchmarks (plan P4.8 / P4 gate)

Recorded 2026-10-21T15:38:13.743Z on **ANGLE (AMD, AMD Radeon RX 6700 XT (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)** by `npm run test:perf`. Raw baseline: [`tests/perf/baseline.json`](../../tests/perf/baseline.json).

## Frame time (10 s of the densest passage, GPU-finished frames)

| Case | avg ms | p99 ms | avg fps | 1 % low fps |
|---|---|---|---|---|
| dense classic learning 1080p | 2.19 | 2.6 | 455.8 | 377.4 |
| dense runway learning 1080p | 2.16 | 2.6 | 463.3 | 379.7 |
| dense topdown learning 1080p | 2.2 | 2.7 | 453.7 | 357.1 |
| dense cinematic learning 1080p | 2.22 | 2.8 | 450.7 | 355 |
| dense runway performance 1080p | 2.18 | 2.7 | 459.6 | 350.9 |
| dense runway festival-pack 1080p | 2.13 | 2.7 | 468.6 | 355 |
| dense runway monsoon-pack 1080p | 2.13 | 2.6 | 470.4 | 375 |
| jan-gan-man classic learning 4k | 6.88 | 7.4 | 145.3 | 131.6 |

## Full-length determinism (every frame hashed, two runs)

| Render | frames | run A | run B |
|---|---|---|---|
| jan-gan-man classic learning (full song, 720p30) | 2148 | `4b84b647` | `4b84b647` |
| jan-gan-man runway cosmic-piano pack (full song, 720p30) | 2148 | `4b84f76b` | `4b84f76b` |

## Export speed (Jan Gan Man, first 10 s at 60 fps, encode + mux included)

| Resolution | View | Mode | wall s | × real time | MB |
|---|---|---|---|---|---|
| 720p | classic | learning | 11.8 | 0.85 | 10.5 |
| 720p | classic | performance | 11.8 | 0.85 | 10.6 |
| 720p | cinematic | learning | 12.2 | 0.82 | 10.5 |
| 720p | cinematic | performance | 11.9 | 0.84 | 10.3 |
| 1080p | classic | learning | 13.1 | 0.76 | 23 |
| 1080p | classic | performance | 12.4 | 0.81 | 23.6 |
| 1080p | cinematic | learning | 12.5 | 0.8 | 23.3 |
| 1080p | cinematic | performance | 12.4 | 0.81 | 23.1 |
| 4k | classic | learning | 17.4 | 0.57 | 59.2 |
| 4k | classic | performance | 17.4 | 0.57 | 56.9 |
| 4k | cinematic | learning | 17.3 | 0.58 | 55.6 |
| 4k | cinematic | performance | 16.9 | 0.59 | 53.8 |
