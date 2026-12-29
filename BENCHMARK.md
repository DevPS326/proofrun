# ProofRun paired experiment v0.2

## Question

Does mandatory test-based verification reduce false-done claims relative to the same model and repair tooling without mandatory verification, while maintaining useful solve rate and cost? The result may be negative or inconclusive. Report it as observed.

## Dataset

50 independent **synthetic** injected defects with 150 held-back JSON input/output checks. Forty micro defects (10 arrays, 10 strings, 10 numeric, 10 data records), ten multi-file workflow defects (payments/idempotency, cache expiration, cursor pagination, inventory rollback, tenant authorization, webhook ordering, sliding-window rate limits, retry budget, transfers and invoice calculations). Each task is a small complete repository with public regression tests, a buggy implementation and an authored reference implementation. These are not production incidents or SWE-bench.

The local fixture audit is `validation/fixture-audit.json`: every buggy implementation must pass public tests but fail at least one hidden check; all references must pass both public tests and all hidden checks. Re-run in Docker before live measurements:

```sh
docker pull node:24-alpine
npm run test:docker
npm run validate:fixtures
```

## Separation

- Agent receives only task text and the buggy worktree's source/public tests. It cannot read reference solutions or hidden cases through its tools.
- Both arms use declarative reproductions. Gated requires a failing original reproduction before edits and accepts `finish` only on full verification. Ungated can voluntarily use reproduction and public tests but any integrity-preserving finish is marked `claimed`.
- Hidden expectations stay in the host grader, outside agent/gate snapshots and prompts. After repair ends, a disposable candidate copy receives only hidden input args. The host checks returned JSON against separately authored expected output; hidden results are never used for repair.
- A passing gate does not mean hidden correctness. A regression test detects an explicitly overfit candidate that passes gate but fails hidden evaluation. This is not an adversarial secure grader: candidate code receives hidden inputs at scoring time and could manipulate execution. The published fixture sources are inspectable by human developers, so new independently authored, private holdouts would be required for stronger generalization claims.

## Live run

Configure `PROOFRUN_MODEL`, trusted `PROOFRUN_BASE_URL`, and secret `PROOFRUN_API_KEY` as described in README. Pilot with five pairs (one per category):

```sh
npm run bench -- --out "$HOME/.proofrun/pilot" --limit 5 --steps 15 --max-requests 150 --yes
```

PowerShell use an equivalent local output path without shell substitutions. If quota permits, run the complete experiment in a NEW output folder with the same model/sampling settings:

```sh
npm run bench -- --out "$HOME/.proofrun/full" --limit 50 --steps 15 --max-requests 1500 --yes
```

In GitHub Actions select `full_after_pilot` to run the fresh 50-pair experiment only after all ten pilot trials finish. Pilot and full reports are uploaded separately. The full stage uses the exact same model, controls and per-trial request ceiling. Resume a failed full stage using its `proofrun-results-RUN_ID` artifact and `limit=50`; a chained pilot checkpoint uses `proofrun-pilot-RUN_ID` (keep `full_after_pilot` enabled when resuming that pilot).

For workflow-only evaluation add `--suite workflow --limit 10`, or `--suite micro --limit 40`. Budget is total attempted provider calls, not dollars. Set a low ceiling first if quota is uncertain. To calculate estimated cost, append **actual measured/account-listed** `--input-price` and `--output-price` USD per million tokens; both optional, both required together. Never invent prices. Token counts and configured rates estimate un-discounted model-call cost; not infrastructure cost or confirmed invoice charges. Missing usage or prices produces null cost unless both configured prices are zero (free tier); free-tier estimates are not verified invoices.

Resume in the same directory with identical experiment settings, model identity, image ID, case fingerprint and prices. Increase `--max-requests` if needed. Do not rerun an unsuccessful arm with changed settings and present it as the original pair. Transient HTTP 408/429/5xx responses trigger bounded, logged backoff (at most four retries per trial, honoring Retry-After up to 120 seconds); failed requests still count toward trial and global budgets. Other provider and scoring infrastructure errors pause the experiment; no hidden failures are fed back. Hosted Actions uploads the entire synthetic checkpoint and can resume via `resume_run_id` with the same source commit, pinned sandbox image, model, case set, step limit, rate interval, and prices. No API key is written to state. Wall time includes any pause between resumed attempts.

## Design and metrics

- Each pair receives identical buggy files, task, model identity, request limits, test commands, and isolated container image. Fresh run state and messages per arm; alternate order across categories.
- Pilot selection interleaves categories; full run covers all 50 cases. Temperature is fixed by configured model identity; deterministic repeatability may still vary by provider.
- Score hidden checks for every finished candidate irrespective of claimed completion; report only completed pairs in headline metrics and fully disclose exclusions. Partial reports are explicitly marked PARTIAL.

| Metric | Formula |
|---|---|
| Solve rate | Hidden-correct candidates / paired tasks |
| False-done rate | Accepted claims failing hidden checks / accepted claims |
| False-done per task | False accepted claims / paired tasks |
| Correct-done rate | Accepted claims passing hidden checks / paired tasks |
| Claim rate | Accepted claims / paired tasks |
| Cost per solved task | Estimated total model-call cost / hidden-correct candidates |

If there are no claims, false-done rate is null, not zero. Gate may reduce claim rate without improving correctness; always show solve rate, correct-done rate and false-done-per-task beside false-done rate. Paired outcome counts record both solved, gate-only, ungated-only, neither. Category metrics show the difference between micro and workflow tasks. This is a modest sample; do not claim statistical significance or production generalization without additional evidence.

Output `ledger.json`, `report.json`, readable `report.md`, `trials.csv`, and full run snapshots in the local output directory. The reports contain reproducibility metadata, case IDs, image ID, model and sampling identity, pricing (if supplied), request ceiling and requests started. No results are fabricated. The included `validation/fixture-audit.json` is dataset validation, not model evaluation.

### Provider response recovery

An HTTP success response with no text is counted as an empty model reply (and its reported token usage, when present). No synthetic model action is fabricated. The agent requests another JSON action within the original per-trial ceiling; explicit provider refusals or content filtering end the trial as failed. Transport timeouts, network failures and malformed response JSON use the same bounded retry budget. For the diagnostic pilot only, an operator may explicitly migrate a checkpoint to an audited infrastructure-only revision by setting `source_commit=migrate:<original SHA>`; all other metadata must match and the report records both revisions. The final 50-pair experiment is fresh on one source revision. Do not use migration to change the gate, scoring, model identity or trial settings.

## Keyless route (when an external API returns payment/quota errors)

Use the manual `Keyless local paired benchmark` workflow in the public repo. Model: Qwen3-4B-Instruct-2507 Q4_K_M, from `unsloth/Qwen3-4B-Instruct-2507-GGUF` (Apache-2.0), verified GGUF SHA-256 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`. Server: llama.cpp pinned to the digest observed in pilot; each full shard pulls that digest. Temperature 0, JSON-object output, 2048 maximum output tokens, 32768 server context, 4 CPU threads, 15 total requests per trial. No paid inference API or API key. Standard public GitHub runner compute is free under GitHub's current terms; report model API cost as zero, not a guarantee of future infrastructure cost. Record actual model requests, tokens, elapsed times and solve/claim metrics even if poor.

The full benchmark uses offsets 0, 10, 20, 30 and 40, ten paired defects per shard, fresh states in every arm, alternating per-case treatment order preserved. Merge rejects incomplete/duplicate case IDs, fixture hashes, mismatched model/backend/config/source, migrated shards and inconsistent request accounting. The pilot is diagnostic and excluded from the full comparison. This workflow publishes only the verified aggregate report/CSV/manifest in the repository; it does not publish raw prompt logs as release results. Docker candidate tests remain network-isolated and cannot call the localhost model server.

## Inference process recovery

Following the interruption in the inventory pilot, future runs pin the same llama.cpp server digest at startup and allow at most three automatic Docker restarts on a nonzero exit. Cleanup records exit status, OOM status and the restart count. Request ceilings, backoff, model weights, sandbox and scoring stay fixed. A connection error alone cannot establish why a process stopped. Run 52450441498 uses its original frozen workflow and recovered through the saved pilot checkpoint.
