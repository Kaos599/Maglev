# Start a restored link

`Downloads::resume` reports a start when a paused row joins the queue or when its first link check loses the hold requested by its add. Another Resume while that row is already free to run gets no start. A storage hold stays retryable. An existing-file choice, error or wait for a link requires its own action. A missing row reports `NOT_FOUND`.

The negative configuration treats a successful no-op as a start.

`RestoreLifetime` models one direct or queue child receipt. Download again keeps the row ID and queue origin while replacing the instance. Admission compares the original instance inside the row lock. The negative configurations accept an ID alone or a snapshot taken before replacement. An interrupted add without a receipt requires individual resume.

`DirectRetry` follows one direct download when another item in the batch needs a retry. A lost reply may follow a successful start and a later user pause. `startAdded` sends that download to Transfers for individual resume and retries only confirmed refusals and storage holds. The negative configurations replay an uncertain start or drop a confirmed refusal.
