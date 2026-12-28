# Automatic connection count

One experimental HTTP download. An eligible split starts with up to four active primary connections. Auto grows by two after a full sample with more work waiting. After growth it keeps the new ceiling only if measured throughput improves by more than 5%. The last two slots are reserved for mobile data when Boost participates. Small layouts clip each count to the available parts. Manual counts and stream downloads never enter this model.

| Action | Driver behavior |
| --- | --- |
| Admit, Finish | The coordinator starts a queued range under the current limit or reclaims a finished slot. |
| Grow | A full window of progress can increase the admission cap. |
| Accept | At the final ceiling a faster sample finishes the trial. |
| Stall | Drop an unmeasured increase and start a fresh sample. Settled ceilings and server backoff survive. |
| NoGain | A failed trial lowers the cap for future starts. Already running ranges finish in place. |
| Refusal, Recover | The existing Room wait and one-at-a-time recovery take precedence for the rest of the run. |

UnderCap bounds active connections including the mobile reserve. RespectsRoom prevents a throughput sample from overriding a refusal. Drains allows a reduction without aborting a worker. The model starts with a full-size fresh plan. Resume, tail handover and integrity remain covered by the existing link and Boost models and the driver tests.
