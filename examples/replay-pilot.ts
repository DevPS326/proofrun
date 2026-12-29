// Re-run recorded actions in new worktrees. No generation or API key is involved.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRun, runAgent } from '../src/agent.ts';
import { DEFAULT_CONFIG } from '../src/config.ts';
import { DockerRunner } from '../src/sandbox.ts';
import { manifestHash } from '../src/workspace.ts';
import { CASES } from '../benchmark/cases.ts';
import { createFixture, scoreHidden } from '../benchmark/fixture.ts';
import type { Mode, Model, Runner } from '../src/types.ts';

type Trace = {
  id: string; mode: Mode; task: string; verdict: string;
  candidateHash: string; passedChecks: number; totalChecks: number;
  steps: { action: unknown }[];
};

export async function replayTrace(trace: Trace, runner: Runner, dockerImage: string) {
  const fixture = CASES.find(c => c.id === trace.id);
  assert.ok(fixture && fixture.task === trace.task, 'Fixture drift');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'proofrun-replay-'));
  try {
    const repo = path.join(root, 'fixture');
    createFixture(repo, fixture);
    const config = { ...DEFAULT_CONFIG, maxSteps: 15, reproductionMode: 'declarative' as const, dockerImage };
    let index = 0;
    const model: Model = {
      id: 'recorded-pilot-' + trace.id + '-' + trace.mode,
      async complete() {
        const step = trace.steps[index++];
        assert.ok(step, 'The agent requested an action beyond the recording');
        return { text: JSON.stringify(step.action), inputTokens: 0, outputTokens: 0 };
      }
    };
    const dir = createRun({ repo, task: fixture.task, config, mode: trace.mode, modelId: model.id }, path.join(root, 'runs'));
    const summary = await runAgent(dir, model, runner, async () => true);
    assert.equal(index, trace.steps.length, 'The run stopped before the final recorded action');
    assert.equal(summary.verdict, trace.verdict, 'Verdict changed');
    assert.equal(manifestHash(summary.worktree), trace.candidateHash, 'Candidate contents changed');

    // Keep the independent scorer outside runAgent even when replaying fixed actions.
    const hidden = await scoreHidden(summary.worktree, fixture.hidden, runner);
    assert.equal(hidden.infrastructureError, false, hidden.reason);
    assert.equal(hidden.totalChecks, trace.totalChecks);
    assert.equal(hidden.passedChecks, trace.passedChecks, 'Independent score changed');
    return { id: trace.id, mode: trace.mode, actions: index, verdict: summary.verdict,
      independentChecks: hidden.passedChecks + '/' + hidden.totalChecks, solved: hidden.passed };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const recording = JSON.parse(fs.readFileSync(new URL('./pilot-traces.json', import.meta.url), 'utf8'));
  const traces: Trace[] = recording.traces;
  assert.deepEqual(traces.map(t => [t.id, t.mode]), [['S01', 'gate'], ['W01', 'ungated'], ['N01', 'gate']]);
  const runner = new DockerRunner(DEFAULT_CONFIG);
  const image = await runner.ready();
  console.log('Replaying selected pilot actions from run ' + recording.runId + ' in Docker. No model calls.');
  for (const trace of traces) console.log(JSON.stringify(await replayTrace(trace, runner, image)));
}
