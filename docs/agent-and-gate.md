# How a repair reaches a verdict

Start with the [clamp example](../examples/demo.ts). The original function returns `Math.min(n, high)`. It passes both existing tests, yet `clamp(-5, 0, 10)` returns −5. A correct lower bound gives 0.

Run the example with Node 24 and Docker.

```sh
docker pull node:24-alpine
npm run demo
```

The example uses scripted actions and actual Docker execution. The paired benchmark supplies actions from a model instead.

## Trace one repair

1. **Snapshot.** [createRun](../src/agent.ts) copies the repository into a baseline and a worktree outside the source repository. It records the baseline digest, budgets and model identity. The first prompt lists actual snapshot paths, editable files first. The listing is bounded, so the agent can also request the root with `{"type":"list","path":""}`.
2. **Choose one action.** `runAgent` locks the run directory and checks the stored hashes. It saves the request count before calling the model. It then checkpoints the returned JSON, parses the action and returns the tool observation to the model. Permission checks precede writes and sandbox runs. A rejected action uses a step.
3. **Reproduce.** In gated mode the agent must provide a failing reproduction before it can edit. The benchmark accepts declarative inputs and expected values. [The host](../src/reproduction.ts) generates a Node test. For this example the case is `{"args":[-5,0,10],"expected":0}`. An assertion failure on the original freezes the test content and hash.
4. **Edit.** The agent requests an allowed source write, for example replacing the return value with `Math.max(low, Math.min(n, high))`. The host saves the expected post-write hash before writing. On resume it can recognize that exact completed change without applying it twice. Unexpected changes stop the run.
5. **Finish.** In gated mode, `check` gives feedback. A later `finish` runs [verify](../src/gate.ts) again even if an earlier check passed. Rejection returns evidence to the loop. Budget exhaustion gives an inconclusive verdict. In the ungated control, `finish` can produce a claim after an integrity check without passing the gate.
6. **Score independently.** After the loop ends, [the benchmark](../benchmark/run.ts) runs a separate scorer on the worktree, including candidates for which the agent gave up. Hidden assertions stay out of the agent's snapshot, the gate and the feedback loop. The public benchmark code can be inspected separately. The cases are synthetic and do not constitute a private external holdout.

## What verify requires

| Check | If the check breaks |
|---|---|
| Original and protected files intact, frozen reproduction hash unchanged, candidate changed | Reject tampering or a no-op |
| Same test fails by assertion on the baseline and passes on the candidate with equal test counts | Reject a still-failing patch or return inconclusive for insufficient evidence |
| Original regression inventory is readable and the candidate passes that many tests | Reject regressions or changed test counts |
| Final worktree hash still matches the candidate checked at the start | Reject a change during verification |

The classifier expects TAP version 13 with a consistent, nonempty summary. A timeout, truncated output, skipped tests or an import failure cannot count as proof that the original bug was reproduced. An observed assertion failure still tells us only what the chosen test exercised.

## Three questions to try before opening the answers

<details><summary>Can a verified repair be wrong?</summary>

Yes. A repair that special-cases −5 could pass the shown reproduction and both public tests but fail on −6. Hidden tests can expose the gap. A false completion is an accepted claim whose candidate fails the independent checks.
</details>

<details><summary>Can a candidate solve the bug without a verified finish?</summary>

Yes. The follow-up pilot's N01 gated candidate passed all three hidden assertions, yet the model gave up. It counts as a solve and contributes no completion claim. See the [pilot rows](../benchmark-results/pilot-52450441498/trials.csv).
</details>

<details><summary>If a gate accepts nothing, what is its false-completion rate?</summary>

The rate among claims is undefined because its denominator is zero. Report incorrect claims per task, accepted claims and hidden solves alongside it. A gate can suppress both good and bad claims. See [metrics.ts](../benchmark/metrics.ts).
</details>
