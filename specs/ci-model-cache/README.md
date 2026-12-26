# Model cache publication

Full model checks may publish reusable results only after every checked-out configuration has produced a successful result for the same revision. A failed or incomplete job leaves the previous cache untouched. Expected counterexamples count as success only when the model checker confirms the expected rule.

`Check` represents successful configuration outcomes, `Fail` a failed worker, `Change` a different checkout and `Publish` the final gate. `CompleteBeforePublish`, `FreshBeforePublish` and `NoFailedPublication` reject missing, stale and failed results. `Missing.cfg`, `Stale.cfg` and `FailedWorker.cfg` each drop one guard. `FailedWorker.cfg` keeps the completeness and revision checks, so a worker failure must block publication even after every configuration completed. The model abstracts each result and does not model GitHub artifact transport or TLC internals; the implementation must also check per-configuration input and toolchain fingerprints.

`Check` maps to `scripts/check-models.js`'s CI report and `scripts/ci/model-shards.js`'s worker collection. `Publish` maps to `validateReports` and the Models gate in `.github/workflows/ci.yml`; `Fail` and `Change` represent worker failure and mismatched checkouts. The gate also rejects a different workflow attempt or input fingerprint.

**CI result** requires Models success for code and unknown scope, with a skip allowed only for an explicit docs-only result or a successful reuse job that found a prior build. The workflow shell regression in `scripts/ci/model-shards.test.js` covers both job gates and the intentional skips.
