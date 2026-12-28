export type Command = string[];
export type Config = {
  editable: string[];
  test: Command;
  repro: Command;
  dockerImage: string;
  timeoutMs: number;
  maxSteps: number;
  maxOutputChars: number;
  reproductionMode: 'script' | 'declarative';
  maxTokens: number;
};
export type Mode = 'gate' | 'ungated';
export type Verdict = 'verified' | 'claimed' | 'failed' | 'inconclusive';
export type Message = { role: 'system' | 'user' | 'assistant'; content: string };
export type Usage = { inputTokens: number; outputTokens: number; requests: number; missingUsage: number; emptyReplies?: number };
export type ModelReply = { text: string; inputTokens?: number; outputTokens?: number; emptyReason?: string };
export interface Model { id: string; canRequest?(): void; complete(messages: Message[]): Promise<ModelReply> }
export type RunResult = { exitCode: number | null; timedOut: boolean; output: string; error?: string; truncated?: boolean; durationMs: number };
export interface Runner { run(root: string, command: Command): Promise<RunResult> }
export type TestOutcome = 'pass' | 'fail' | 'unknown';
export type Evidence = { outcome: TestOutcome; command: Command; result: RunResult; counts?: { tests: number; passed: number; failed: number; cancelled: number; skipped: number; todo: number } };
export type GateResult = { verdict: 'verified' | 'failed' | 'inconclusive'; reason: string; baseline?: Evidence; reproduction?: Evidence; regression?: Evidence; baselineRegression?: Evidence; reproHash?: string; workspaceHash?: string; baselineHash?: string };
export type Action =
  | { type: 'list'; path?: string }
  | { type: 'read'; path: string; start?: number; end?: number }
  | { type: 'search'; query: string }
  | { type: 'write'; path: string; content: string }
  | { type: 'edit'; path: string; old: string; replacement: string }
  | { type: 'changes' }
  | { type: 'reproduce'; content: string }
  | { type: 'reproduce_cases'; module: string; export: string; cases: {args: unknown[]; expected: unknown}[] }
  | { type: 'test' }
  | { type: 'repro_test' }
  | { type: 'check' }
  | { type: 'finish'; summary: string }
  | { type: 'give_up'; reason: string };
export type RunSpec = { repo: string; task: string; mode: Mode; config: Config; modelId: string; }
export type RunSummary = { verdict: Verdict; reason: string; steps: number; usage: Usage; gate?: GateResult; task: string; mode: Mode; worktree: string; runId: string };
