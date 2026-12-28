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
| Real Docker integration | Blocked — Docker executable absent (`spawn docker ENOENT`) |
| TypeScript static typecheck | Not executed — TypeScript compiler and dev types unavailable locally; included config + CI command |
| Live API benchmark | Not executed — no Docker and no configured model API credentials |
| GitHub CI / remote repository | Workflow definitions included, not executed or published |

Local tests deliberately use a host subprocess adapter restricted to self-authored fixtures. It is not exposed as an unsafe CLI execution mode. Real Docker integration is included separately in `test/docker.integration.ts` and must pass before production-readiness claims. No model calls were billed and no real-model accuracy, false-done reduction, throughput or cost-per-solved-task numbers are claimed.
