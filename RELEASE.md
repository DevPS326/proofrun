# Release evidence

ProofRun is a TypeScript command-line tool. The [public dashboard](https://proofrun-one.vercel.app/) replays a recorded Docker example and displays measured benchmark results. Run the CLI locally for an interactive repair.

- [Setup, commands and execution boundaries](README.md)
- [Agent and gate walkthrough](docs/agent-and-gate.md)
- [Hosted CI, Docker validation and artifact audit](VALIDATION.md)
- [Experiment design and independent scoring](BENCHMARK.md)
- [Original 50-pair baseline](benchmark-results/local-52386385925/report.md)
- [Repository inventory pilot](benchmark-results/pilot-52450441498/report.md)

## Release checks

1. Use Node 24. Run `npm install --ignore-scripts`, `npm run typecheck`, `npm test` and `npm run build`. Inspect the packaged CLI and review the license before distribution.
2. With Docker running, pull `node:24-alpine`, then run `npm run test:docker`, `npm run demo` and `npm run validate:fixtures`. Inspect the isolated filesystem, timeout handling and evidence replay.
3. Use the keyless workflow for local CPU inference. Its initial five-pair pilot and full 50-pair experiment have separate states. Preserve model identity, source revision, sandbox and budgets on recovery. Publish aggregate files only. Keep local credentials, source snapshots and real user journals private.
4. Verify artifacts against their digests, rebuild the report from all five ledgers and compare the generated files. Record hidden solves, accepted claims, incorrect claims among claims and per task, missing usage, and cost per solve. Use an undefined rate for an empty denominator. Count CPU time separately from API charges.
5. Compare the deployed dashboard with the published files and test trial filters and the replay. Keep negative and inconclusive results visible. No finite test suite establishes general correctness.
