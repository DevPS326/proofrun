# Validation — 29 December 2026

Executed locally in build workspace with Node.js 24.24.0 and Git 2.56.1. This is a release-candidate validation record, not live model benchmark results.

| Check | Actual result |
|---|---|
| Unit/integration tests (`npm test`) | 30/30 passed locally |
| Synthetic fixture audit (`npm run audit:fixtures`) | 50/50 valid, exact results in `validation/fixture-audit.json` |
| Hidden checks on reference fixes | 150/150 passed |
| Buggy fixture validity | All 50 pass public tests and fail at least one independent hidden check |
| New multi-file workflow cases | 10/10 valid |
| Declarative reproduction + exact edit + gated repair | Passed using test-only trusted fixture runner |
| Crash-safe resume and unauthorized pending mutation rejection | Passed |
| Baseline/candidate test count parity | Passed; reduced test inventory rejected |
| Patch export | Passed `git apply --check` on original fixture |
| Model-free gate replay and tamper rejection | Passed |
| HTTP adapter | Passed against a local mock server; auth, max output, usage and 429 tested |
| Overfit counterexample | Gate passes weak reproduction; independent hidden checks fail — intentionally demonstrated |
| Compiled JS build and CLI help | Passed |
| npm pack + offline local install + installed CLI help | Passed |
| Real Docker integration | Passed on GitHub Actions Ubuntu runner (Docker integration, scripted demo and 50/50 fixtures) |
| TypeScript static typecheck | Passed on GitHub Actions Ubuntu and Windows runners |
| Live API benchmark | Pending compatible model credentials |
| GitHub CI (public repo) | All 3 jobs passed in run 52380397401: Ubuntu, Windows, Docker (including 50/50 fixture validation) |

Local tests deliberately use a host subprocess adapter restricted to self-authored fixtures. It is not exposed as an unsafe CLI execution mode. Real Docker integration is included separately in `test/docker.integration.ts` and passed in hosted CI. No model calls were billed and no real-model accuracy, false-done reduction, throughput or cost-per-solved-task numbers are claimed.

Hosted CI evidence (fully green): https://github.com/DevPS326/proofrun/actions/runs/52380397401

Validated source commit: `992d5f73aef48af0ea9eeb1e4b825ffaa0a07d2d`. Initial run 52379464959 had a Windows CRLF patch-test failure; the corrective commit explicitly disabled automatic LF conversion for exact-byte patch generation/application testing. The rerun passed all three jobs.

## First live pilot attempt (infrastructure failure)

Run https://github.com/DevPS326/proofrun/actions/runs/52381335687 authenticated to Gemini 3.5 Flash-Lite and completed A01 ungated (9 model requests; independent hidden checks passed). The first gated request received HTTP 503. The run stopped, uploaded a partial artifact, and did not produce a completed paired comparison. This is not a model-performance result. The next revision adds rate pacing, bounded transient retries and portable checkpoints, so the failed pilot is restarted rather than silently selecting a completed trial.

## Second live pilot attempt (checkpoint retained)

Run https://github.com/DevPS326/proofrun/actions/runs/52382453011 completed 3 of 10 trials (A01 ungated/gated and S01 gated; all three passed hidden checks), 1 completed pair, 27 provider attempts. S01 ungated paused after an HTTP success response without text. No complete pilot/full comparison is claimed. Artifact SHA-256 `2bff57070f12e4bc8e2569acf0bdbf4c915f2656131ac27d0394ef8e63c30695` was verified. Infrastructure-only recovery handles empty replies without fabricating model actions and records source provenance when resuming this diagnostic pilot.

## Third live pilot attempt (provider payment restriction)

Run https://github.com/DevPS326/proofrun/actions/runs/52384681657 restored the earlier checkpoint and verified integrity/migration; the model API returned HTTP 402 on the next request. No new trial was completed. The 3/10 pilot trial checkpoint remains available, 28 attempted requests total, no full-model result. To preserve the owner's free-only constraint, do not pay or retry a payment-required provider. The separate keyless local workflow uses a different model, fresh pilot and fresh full comparison; Gemini's partial observations do not enter its metrics.


## Keyless benchmark and independent artifact audit

Hosted CI run [52386385961](https://github.com/DevPS326/proofrun/actions/runs/52386385961) passed all three jobs (35 unit tests, static typecheck on Ubuntu and Windows, Docker integration, scripted Docker smoke, and fixture validation). Commit `d128d4569281c83aaee49443ff2ea90dc549ab77`.

[Run 52386385925](https://github.com/DevPS326/proofrun/actions/runs/52386385925) completed the five-defect/ten-trial diagnostic pilot, all five full shards, merge, and publication. Five shard ZIPs, the pilot ZIP and the full ZIP were downloaded; each SHA-256 matched the provider's published artifact digest. The local independent shard merge reproduced report.json, trials.csv and manifest.json byte-for-byte. Aggregate: 50 paired defects, 100 trials, gated solved 1/50 and ungated 0/50; gated had no claims, ungated 2 both incorrect. False claims per trial 0/50 vs 2/50; false-done rate among gated claims is undefined, not zero. API cost $0 at configured prices; no invoices or compute cost estimates are claimed. See [report](benchmark-results/local-52386385925/report.md).

The pilot's model frequently guessed a nonexistent source path and gave up despite valid files. The next revision changes discovery context equally in both arms with a bounded inventory of actual snapshot paths and explicit recovery for empty lists, tested without using hidden labels. These changes do not retrospectively change the published benchmark.

## Public evidence dashboard and discovery remediation

[Live dashboard](https://proofrun-one.vercel.app/) was deployed on the owner's Hobby hosting account. [Hosted browser check 52450441471](https://github.com/DevPS326/proofrun/actions/runs/52450441471) executed the local built site and the public production URL: 100 trial rows, 2 ungated false-claim rows, 0 gated false-claim rows, recorded scripted Docker replay VERIFIED and zero page errors, in both runs. The browser dashboard is an evidence viewer, not remote execution of arbitrary repos. [Hosted checks 52450441650](https://github.com/DevPS326/proofrun/actions/runs/52450441650) passed Ubuntu/Windows unit and typecheck jobs, Docker integration, scripted demo and fixture validation; local suite 36/36. The post-remediation fresh paired evaluation is running in [52450441498](https://github.com/DevPS326/proofrun/actions/runs/52450441498). It is a follow-up, not a replacement for the completed frozen baseline.


## Checkpoint recovery and pilot verification

[Run 52450441498](https://github.com/DevPS326/proofrun/actions/runs/52450441498) used source `71e461bd8d73722fc3ef70ba164400b36f2c8818`. The local inference endpoint stopped responding after seven recorded trials. The retry restored the original metadata and seven completed entries byte-for-byte when serialized, with the same model, sandbox, suite and limits. The [completed pilot](benchmark-results/pilot-52450441498/report.json) records 88 attempted model requests. Nine attempts on O01 had no usage figures. Treat its timing as interrupted wall time. The rerun passed the Docker integration tests. An independent report rebuild from the pilot ledger reproduced the Markdown, JSON and CSV byte-for-byte.

- Original partial ZIP SHA-256 `408fd0eae381c071d7a6553fbf82f31c8c0cb7d66937f53f15d168853a75ad9f`
- Recovered pilot ZIP SHA-256 `457b86c00704d5cc34859d9493924bff5a468a840a37454184b3da2f7a0a4ba8`

The five full jobs start from fresh worktrees. Pilot scores are kept outside the 50-pair comparison.
