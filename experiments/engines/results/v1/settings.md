# Matched Maglev settings on the final binary

Three rounds per case from [the final rerun](latest.jsonl). Every file verified. Each worker ran on one logical CPU. Each cell gives median seconds and median peak RSS in MiB. The app defaults to eight parts. Torrent settings are independent of HTTP part count.

| Scenario | Auto | Eight | Sixteen |
| --- | ---: | ---: | ---: |
| small | 0.017 / 14.1 | 0.018 / 14.3 | 0.017 / 14.2 |
| lan | 0.268 / 42.5 | 0.309 / 35.9 | 0.373 / 43.2 |
| short | 0.523 / 16.6 | 0.357 / 17.8 | 0.359 / 17.6 |
| per-flow | 1.302 / 20.4 | 1.548 / 19.1 | 0.807 / 24.6 |
| distance | 1.725 / 19.1 | 1.087 / 19.2 | 0.726 / 24.2 |
| shared | 2.693 / 18.3 | 2.691 / 17.2 | 2.694 / 19.1 |
| single | 3.055 / 15.9 | 3.038 / 17.1 | 3.068 / 17.4 |
| limited | 2.718 / 16.7 | 2.703 / 16.9 | 2.705 / 18.6 |
| elastic | 9.334 / 20.2 | 15.037 / 16.7 | 15.055 / 18.4 |
| opens-up | 4.521 / 17.6 | 5.026 / 18.1 | 5.036 / 18.9 |
| staggered | 4.538 / 17.3 | 5.190 / 17.1 | 4.707 / 19.2 |
| slow-lane | 1.298 / 19.2 | 1.675 / 19.1 | 1.302 / 24.0 |
| disconnect | 0.778 / 19.2 | 0.535 / 19.4 | 0.279 / 24.3 |
| busy | 1.032 / 16.7 | 0.775 / 18.5 | 0.523 / 21.0 |
| sequential | 2.426 / 14.5 | 2.430 / 14.6 | 2.421 / 14.4 |
| no-validator | 2.420 / 14.8 | 2.428 / 14.4 | 2.419 / 14.7 |
| redirect | 0.861 / 18.8 | 0.718 / 19.3 | 0.398 / 24.5 |
| bt-small | 0.081 / 16.0 | — | — |
| bt-medium | 3.592 / 15.5 | — | — |
| bt-large | 0.198 / 19.5 | — | — |

## Tuning and repeatability

Times in seconds. Columns use separate runs. The unrestricted check ran alongside other jobs. See [run history](README.md).

| Scenario | Old Auto | First tuning | Second tuning | Second tuning unrestricted | Final Auto |
| --- | ---: | ---: | ---: | ---: | ---: |
| small | 0.018 | 0.018 | 0.020 | 0.021 | 0.017 |
| lan | 0.307 | 0.270 | 0.164 | 0.261 | 0.268 |
| short | 2.030 | 2.024 | 0.529 | 0.536 | 0.523 |
| per-flow | 3.037 | 2.042 | 1.289 | 1.300 | 1.302 |
| distance | 1.914 | 1.738 | 1.732 | 1.737 | 1.725 |
| shared | 2.694 | 2.699 | 2.693 | 2.704 | 2.693 |
| single | 3.043 | 3.046 | 4.288 | 3.085 | 3.055 |
| limited | 2.708 | 3.042 | 2.713 | 2.711 | 2.718 |
| elastic | 13.041 | 9.330 | 10.526 | 9.342 | 9.334 |
| opens-up | 5.047 | 4.535 | 4.279 | 4.279 | 4.521 |
| staggered | 4.836 | 4.472 | 4.525 | 4.455 | 4.538 |
| slow-lane | 6.693 | 1.566 | 1.302 | 1.309 | 1.298 |
| disconnect | 1.672 | 1.430 | 0.785 | 0.787 | 0.778 |
| busy | 1.155 | 1.048 | 1.040 | 1.036 | 1.032 |
| sequential | 2.437 | 2.431 | 2.431 | 2.438 | 2.426 |
| no-validator | 2.432 | 2.422 | 2.429 | 2.426 | 2.420 |
| redirect | 1.381 | 0.972 | 0.992 | 0.878 | 0.861 |
| bt-small | 0.085 | 0.080 | 0.071 | 0.073 | 0.081 |
| bt-medium | 3.683 | 3.540 | 3.575 | 3.480 | 3.592 |
| bt-large | 0.219 | 0.289 | 0.231 | 0.225 | 0.198 |

The measured slow-tail handoff also applies to manual settings in the last build. On slow-lane, eight parts went from 6.685 to 1.675 seconds and sixteen from 3.363 to 1.302 seconds.
