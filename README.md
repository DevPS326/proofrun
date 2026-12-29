# ProofRun — evidence-gated coding-agent CLI

Release candidate v0.2.0 | TypeScript | Node 24 | Docker | zero runtime dependencies

[Live evidence dashboard](https://proofrun-one.vercel.app/) · [Baseline benchmark](benchmark-results/local-52386385925/report.md).

Coding agents can report a successful repair without having fixed the bug. ProofRun runs a bounded repair loop and requires a reproducible test-based evidence chain before accepting `finish`. It leaves the original repository untouched and produces a reviewable patch and replayable record.

**Status:** functional release candidate, with [passing hosted Linux, Windows and Docker validation](https://github.com/DevPS326/proofrun/actions/runs/52380397401). See [VALIDATION.md](VALIDATION.md) for the exact checks and remaining release gates. A complete 100-trial keyless benchmark is published below; it is a negative/low-power result, not a demonstration of improved solve effectiveness.

## Start in five minutes

Prerequisites: Node.js 24+, Git, Docker Desktop or a Docker daemon running locally. For a live run, use a model API implementing OpenAI-compatible text chat completions. No npm runtime packages are needed.

```sh
npm test
npm run build
# Optional development-only static checking (requires npm registry access):
# npm install --ignore-scripts && npm run typecheck
docker pull node:24-alpine
npm run test:docker
npm run demo
npm run demo:pilot
```

The [pilot replay](examples/replay-pilot.ts) feeds 26 recorded Qwen actions into the same agent loop in fresh worktrees. It reruns tests in Docker, checks each candidate fingerprint, then calls the separate scorer. No API key is required. These three deliberately selected examples illustrate different outcomes. See [all ten pilot rows](benchmark-results/pilot-52450441498/trials.csv) for the denominators.

| Case | What happened | Independent checks |
|---|---|---:|
| S01, gated | The frozen palindrome test failed before the edit and passed after it. The gate verified the repair. | 3/3 |
| W01, ungated | The model rewrote identical payment code and claimed success after a public test passed. | 1/3 |
| N01, gated | The candidate fixed signed inputs, then the model gave up. | 3/3 |

[Recorded actions](examples/pilot-traces.json) preserve the model's mistakes. Tool feedback is condensed for display. Replay uses only the recorded actions as input and computes fresh observations and verdicts. The output is a repeatability check, excluded from all solve rates.

`demo` is a no-API, scripted repair of a bundled example in actual Docker. It should print a verified run directory. It is a smoke test, not a benchmark. `doctor` checks the local Docker image and reports whether model env vars are configured without revealing credentials:

```sh
node dist/cli.mjs doctor
node dist/cli.mjs --help
```

For a real model, set the following environment variables securely:

- `PROOFRUN_MODEL`: exact model ID supported by your account.
- `PROOFRUN_BASE_URL`: trusted compatible endpoint base URL; defaults to `https://api.openai.com/v1`.
- `PROOFRUN_API_KEY`: secret key; `OPENAI_API_KEY` is also accepted. Localhost HTTP can omit the key.
- Optional: `PROOFRUN_TEMPERATURE` (default 0, or `omit`), `PROOFRUN_MAX_OUTPUT_TOKENS` (default 4096), `PROOFRUN_TOKEN_PARAMETER` (`max_tokens`, or `max_completion_tokens` for compatible endpoints that use that name). These affect model identity and must match when resuming.

Do not paste keys into a repo, model prompt, chat, shell history, or `.env` file tracked by Git. The provider receives selected repository source and test output; only send data you are authorized to share.

```sh
npm run start -- run --repo examples/example-repo --task "Fix clamp below the lower bound" --config examples/proofrun.config.json
```

Windows PowerShell: use the same commands above. Set model name and trusted endpoint as `$env:PROOFRUN_MODEL = 'your-model-id'` and `$env:PROOFRUN_BASE_URL = 'your-provider-base-url'`. Provide the API secret through your environment or a secret manager. Use `--yes` only to explicitly preapprove model source disclosure, edits, and sandboxed tests. Docker Desktop must be running and able to mount temporary directories.

## CLI

```text
proofrun run --repo PATH --task TEXT [--config PATH] [--model NAME] [--mode gate|ungated] [--steps N] [--out DIR] [--yes]
proofrun resume RUN_DIR [--model NAME] [--yes]
proofrun status RUN_DIR
proofrun diff RUN_DIR
proofrun verify RUN_DIR
proofrun export RUN_DIR --out NEW_DIRECTORY
proofrun doctor [--config PATH]
```

Run via `node dist/cli.mjs` after `npm run build`, or `npm link` then `proofrun`. The CLI outputs the run directory (`~/.proofrun/runs/...` by default); use it for status, diff, verify or export. `verify` independently re-runs the gate using the saved baseline and candidate, without any model API calls. `export` writes a Git-compatible `candidate.patch`, `changes.json`, and `evidence.json`; review the patch, then run `git -c core.autocrlf=false apply --check /path/to/candidate.patch` against the original source before applying. ProofRun never applies it automatically.

## Architecture

[Trace a repair through the agent loop, gate and independent scorer](docs/agent-and-gate.md).

```mermaid
flowchart TD
  T[Repository plus task] --> S[Immutable baseline + isolated worktree]
  S --> A[Bounded TypeScript agent loop]
  M[Compatible model API] <--> A
  A --> R[Read / list / search / changes]
  A --> P[Permission + allowlist + atomic edit]
  P --> W[Candidate]
  A --> D[Read-only Docker test execution]
  D --> A
  A --> G[Verification gate]
  S --> G
  W --> G
  G -->|Reject| A
  G -->|Verified| E[Evidence + patch + replay]
  A --> L[Atomic checkpoint + JSONL journal]
  A -->|Any terminal verdict| H[Independent benchmark scorer]
```

| Module | Responsibility |
|---|---|
| `src/agent.ts` | Agent loop, action validation, permissions, budgets and checkpoint recovery |
| `src/workspace.ts` | File/path policy, snapshot, content hashes, atomic writes and exact-text edits |
| `src/reproduction.ts` | Declarative JSON input/output assertions compiled by host |
| `src/gate.ts` | Baseline/candidate reproduction, regression suites, test-count parity and integrity |
| `src/sandbox.ts` | Fixed Docker argv, read-only mounts, network isolation, unprivileged UID, CPU/memory/PID/timeout bounds |
| `src/model.ts` | Compatible API adapter, bounded response, token usage, configurable output cap |
| `src/audit.ts` | Replay independent of model; inspect source changes; export patch/evidence |
| `benchmark/` | 50 synthetic bugs, independent scoring, paired experiment, budget/ledger/reports |

## How the gate works

1. Snapshot input into baseline and worktree; reject disallowed paths, symlinks, special files and oversized snapshots.
2. Require a frozen reproduction that fails by assertion on the original baseline before gated writes. In declarative mode the model provides `{module, export, cases:[{args,expected}]}`; the host generates test code. Script mode permits authored Node test source for broader repairs, with the same gate. A reproduction cannot be swapped after freezing.
3. Permit only approved writes inside the source allowlist. A targeted `edit` requires a unique exact old text match; `write` replaces the full file. Record the planned candidate hash before committing each atomic write.
4. On `finish`, reject unchanged candidates; rerun frozen reproduction before and after; require identical test counts and assertion-fail/pass respectively. Run original and candidate public suites; the candidate must pass with the same test count. Verify baseline hash, candidate hash and protected files.
5. Record `verified` only on success; otherwise give evidence back to the agent. Budget exhaustion yields `inconclusive`; give-up yields `failed`. In ungated control, finish records `claimed` without mandatory checks.
6. Replay the evidence after a finished run without calling the model. Benchmark separately scores each candidate, including rejected or unclaimed ones, against host-held expected values.

A test-based gate is not a formal proof or an adversarial security guarantee. A weak reproduction can pass an overfit repair. One regression test explicitly demonstrates this, and the hidden evaluator rejects that candidate.

## Configuration and execution boundaries

See `examples/proofrun.config.json`. Commands are fixed argument arrays rather than shell strings. Default public and reproduction commands use `node --test --test-reporter=tap`; the reproduction command must contain exactly one `{repro}` placeholder. The trusted config sets editable prefixes, Docker image, time/output/request/token limits and reproduction mode. All tests, fixtures, configuration and build infrastructure must be outside editable paths. Common test/config names are protected independently of that allowlist.

The initial release supports small dependency-free JS/TS repositories best. Custom projects may need a prebuilt Docker image containing their runtimes/dependencies; `node_modules` is not copied. The sandbox's source mount is read-only and network disabled. It does not provide arbitrary shell, dependency installation, file deletion, network fetch, or unrestricted host access. Docker image ID is captured and reused. Reproduction mode `declarative` expects JSON-serializable async or sync function outputs; use script mode for more complex tests.

Snapshot caps: 1 MB per file, 30 MB total, 5,000 files; common credential filenames excluded, not a complete secret scanner. No multi-tenant/hostile code assurance: trust host operator, daemon, Docker image and configured commands, and use a dedicated VM for untrusted public code. The source can influence its own runtime, hence independent hidden scoring. Test counts catch test removal by many mechanisms, not every possible fake test behavior. Manifest digests cover file contents, not cryptographic attestation of the operating system.

## Logs, recovery and budgets

Each run contains `baseline/`, `worktree/`, `state.json`, `events.jsonl`, `summary.json` (on completion), and `replay.json` (after independent replay). These contain source snippets and test output: keep private. On resume, original model identity and image ID must match. If a process crashed holding `run.lock`, confirm it is inactive before manually removing the stale lock. Resume accepts only checkpointed content or the exact already-approved mutation hash, not arbitrary changes. Version 0.1 run state is not compatible with v0.2.

Both model attempts and returned actions are bounded by `maxSteps`; attempted requests are saved before dispatch, including interrupted ones. `maxTokens` is a post-response observed-token ceiling; unreported usage and in-flight calls cannot be priced exactly. Benchmark supports an additional global provider-request ceiling. The CLI stops on provider errors and can resume. The benchmark adds bounded, logged backoff for transient rate-limit or server errors, and hosted benchmark checkpoints can be restored from previous Actions artifacts. Never assume a subscription includes free API usage.

Exit codes: 0 = verified or ungated claimed; 2 = failed/inconclusive; 1 = setup, permissions or provider error. For benchmark metrics, see [BENCHMARK.md](BENCHMARK.md).

## Publication / CI

GitHub-ready source includes push/PR validation and a Docker integration job. A separate manual `Live paired benchmark` workflow runs only via workflow dispatch; it checks the configured repository secret and optional trusted endpoint variable (defaults to Gemini), applies request limits, and uploads report artifacts. See [RELEASE.md](RELEASE.md). Hosted CI evidence is linked in [VALIDATION.md](VALIDATION.md); the completed keyless report is linked below. The original incomplete Gemini pilot is not included.

## Keyless comparative benchmark

The manual [Keyless local paired benchmark](https://github.com/DevPS326/proofrun/actions/workflows/local-benchmark.yml) uses an open-weight, Apache-2.0 Qwen3-4B-Instruct-2507 GGUF (Q4_K_M quantization from Unsloth) served by llama.cpp on the standard public GitHub Actions CPU runner, no inference credential or paid API. It verifies the model file SHA-256, freezes the inference image digest after the pilot, runs a fresh 10-trial pilot, then five independent 20-trial shards. The merge verifies the exact 50 paired cases, identical settings and request accounting before publishing aggregate reports in `benchmark-results/local-RUN_ID/`. Synthetic state checkpoints can be restored on a failed-job rerun. This conservative local model may score differently from hosted Gemini; do not combine results.


## Repository inventory follow-up

[Five-defect pilot](benchmark-results/pilot-52450441498/report.md) · [Trial CSV](benchmark-results/pilot-52450441498/trials.csv) · [Run 52450441498](https://github.com/DevPS326/proofrun/actions/runs/52450441498)

Both arms now receive the actual file paths from the snapshot and guidance after an empty directory listing. The pilot used the same Qwen model and a 15-request limit per trial. Separate hidden tests scored all ten candidates.

| Diagnostic pilot | Ungated | Gated |
|---|---:|---:|
| Solved | 3/5 | 2/5 |
| Accepted completions | 5/5 | 1/5 |
| Incorrect completions among claims | 2/5 | 0/1 |
| Model requests | 37 | 51 |
| Configured API cost per solve | $0 | $0 |

The gate accepted fewer correct completions as well as fewer incorrect ones. Five pairs cannot establish an improvement. A local connection failure interrupted the pilot. The retry preserved the first seven results and charged all attempted requests to the original budgets. Nine attempts lack token counts. The full comparison uses fresh trials and excludes these pilot rows. CPU time is outside the API cost.

## Completed, independently scored baseline (29 December 2026)

[Full report](benchmark-results/local-52386385925/report.md) · [Trial CSV](benchmark-results/local-52386385925/trials.csv) · [Run](https://github.com/DevPS326/proofrun/actions/runs/52386385925) · [Manifest](benchmark-results/local-52386385925/manifest.json)

| Metric | Ungated (50) | Gated (50) |
|---|---:|---:|
| Independently solved | 0/50 (0%) | 1/50 (2%) |
| Completion claims | 2 | 0 |
| Incorrect completion claims | 2 | 0 |
| Incorrect completion claims / all trials | 4% | 0% |
| Incorrect completion claims / claims | 100% | Undefined (no claims) |
| Model requests | 322 | 392 |
| Configured inference API cost | $0 | $0 |

Qwen3-4B-Instruct-2507 Q4_K_M, 15 model requests or actions per trial, frozen model and environment; 714 attempts total. Hidden tests were evaluated separately from the verification gate. All 100 trials completed; five ledger ZIP digests and the aggregate and pilot ZIP digests matched GitHub, and an independent rerun of the shard merge reproduced report.json, trials.csv and manifest.json byte-for-byte. The pilot finished 10/10 trials but solved none. The zero false-claim count in the gated arm cannot establish a reliable improvement because the gated arm accepted no completions. One gated candidate passed the hidden tests without claiming completion. The model's dominant observed pilot failure was guessing nonexistent paths instead of inspecting the real source. A subsequent generic workspace-inventory improvement supplies exact snapshot paths and explicit empty-list recovery in both arms; the follow-up above reports it separately. No paid API requests were made by the keyless run. Runner resource/time costs are not included in the zero API-price accounting.

The browser dashboard is an interactive evidence viewer. It replays the recorded scripted Docker smoke test and filters the completed benchmark trials; it does not run arbitrary repository code or an LLM in the visitor's browser.
