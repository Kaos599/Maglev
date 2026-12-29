# Paired pilot and safety checks

All 144 [pilot transfers](paired.md) verified. Each case rotated all four starting positions. The pilots shared the four-CPU quota with release safety checks on CPU 0 and some Rust compilation and testing. The timing-sensitive runtime test failed in this overlap. Three separate repeats of that test passed. Keep these observations separate from the later confirmation.

On edge-redirect the candidate finished sooner in all four rounds, including one gap under 10 ms. The median paired difference was −501 ms, at the cost of 1,338 KiB higher median paired peak RSS. The default remained 657 ms faster than Auto by the same paired measure. On slow-lane the separate medians worsened from 1.301 to 1.381 s, with Auto faster twice and slower twice. The paired change was +22 ms. Recover-limit split the rounds and showed no clear gain. Elastic ranged widely, including a 17.8 s v6 run that never exceeded four bodies. Keep all rounds. Do not infer a tail improvement.

The ten [integrity checks](../integrity.jsonl) passed, including six expected nonzero exits without publication. All sixteen size checks in [limits](../limits.jsonl) verified. At 32 MiB and one byte above it Auto peaked at 16 bodies, manual at eight. The two repeated requests for the same starting offset waited 30.002 and 48.003 seconds. These checks use the same uninstrumented candidate as the pilot.

Keep the code frozen for the generalization checks. The pilot offers a testable timing benefit on delayed setup. It gives no reason to shorten waits, change the default or tune a threshold. The separate delay sweep varies file size, latency and bandwidth continuously, with a shared control for every per-flow workload. Its seed was saved before launching pilots.
