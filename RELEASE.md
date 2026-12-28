# Release and resume evidence checklist

This is a **release candidate**, not an already-deployed SaaS or a completed live model benchmark. ProofRun is a locally installed CLI, so production delivery means packaged install, reproducible Docker tests, public or private GitHub source, API pilot and reviewed evidence—not a web host.

## Done in workspace

- Handwritten TypeScript CLI and model/action policy.
- Atomic edits and exact pending-action crash recovery; source and test integrity.
- Declarative and script reproduction with immutable baseline, candidate, test-count parity and replay.
- Independent scoring for 50 synthetic bugs, including ten multi-file workflow scenarios; local fixture audit with 150 hidden checks.
- Patch export, local tests, compiled JS entrypoint, CI and manual benchmark workflow.

## Release gates (all before public production claim)

1. `npm install --ignore-scripts`, `npm run typecheck`, `npm test` and `npm run build` green in the repository. Review source, test threat model, license and intentional limitations.
2. `docker pull node:24-alpine`; `npm run test:docker`; `npm run demo`; `npm run validate:fixtures`. Check actual mount isolation, non-root UID, timeout cleanup and Docker repair/replay.
3. Public GitHub repository: https://github.com/DevPS326/proofrun (owner-approved visibility). Source imported; do not commit `.env`, keys, live source snapshots or personal run logs. Use the CI checks on push and PR.
4. Repo Settings → Secrets and variables → Actions: set repository secret `PROOFRUN_API_KEY` to a free-tier Gemini key. The default endpoint is Google’s OpenAI-compatible Gemini endpoint; set repository variable `PROOFRUN_BASE_URL` only for a different trusted provider and matching key. Chosen model ID is a manual workflow input (default `gemini-3.5-flash-lite`). Do not send keys in chat. Configure GitHub Actions access and quota. For local use, set the same environment vars instead.
5. Run manual `Live paired benchmark` with `limit=5`, `steps=15`, `max_requests=150` **only after confirming API quota and costs**. Review `report.json` and `trials.csv`; resolve adapter and tool errors; do not repeatedly tune to hidden examples.
6. Once pilot works, freeze implementation and model/settings, run full 50 pairs (100 trials) and verify all expected pairs in reporting. A full run at the pilot’s 15-step ceiling uses at most 1,500 API requests; actual number is capped by `max_requests`. Local execution supports resume; CI uploads synthetic checkpoints and reports on completion/failure. Resume an interrupted hosted run with `resume_run_id` and matching original source commit and parameters.
7. Report null cost if provider usage/pricing missing. Record results even if gate is worse or refuses too often. Consider independently authored private holdout before any broad claims.
8. Audit repository for secrets and license, tag a release, and publish reviewed benchmark reports. Record exact commit, model ID and image ID alongside report.

## CV truthfulness

Evidence available now: 50 validated synthetic defects, 150 hidden assertions, passing local tests. This does **not** establish 50 solved defects, accuracy improvement, or live-model solve rate.

Conservative project line after real Docker smoke succeeds:

> Built a TypeScript coding-agent harness with Docker-isolated execution, immutable test verification, crash-safe resume, and independent evaluation across 50 synthetic repair tasks.

Final line after complete live benchmark:

> Built a sandboxed TypeScript coding-agent CLI, measuring false-done claims of [X%] ungated vs [Y%] gated over [N] paired defects with independent hidden scoring ([S%] vs [T%] solve rate).

Replace placeholders only from versioned complete `report.json`; include actual solver and category/scale. If reduction doesn't occur, use a neutral framing. Never claim formal correctness or institutional production adoption. Once published, link the verified GitHub repo/release. The user’s current resume should only be edited with genuine, reproducible results and a working public link.
