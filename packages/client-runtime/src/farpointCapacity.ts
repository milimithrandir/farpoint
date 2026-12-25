import type { OrchestrationV2Run } from "@t3tools/contracts/orchestrationV2";
import type { ServerProviderUsageLimits } from "@t3tools/contracts/providerUsageLimits";
import { planUsageWindows, windowLimitsModel } from "@t3tools/shared/usageLimits";

export const CAPACITY_FRESH_MS = 90_000;
export const CAPACITY_PROBE_TIMEOUT_MS = 20_000;

export function capacityPlan(text: string, steps: number, minutes: number, reserve: number) {
  const prompts = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (
    !prompts.length ||
    prompts.some((line) => line.startsWith("/")) ||
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 10 ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    minutes > 480 ||
    !Number.isInteger(reserve) ||
    reserve < 1 ||
    reserve > 99
  )
    return null;
  return { prompts, count: Math.min(steps, prompts.length), duration: minutes * 60_000, reserve };
}

export function remainingCapacity(
  limits: ServerProviderUsageLimits | undefined,
  driver: string,
  model: string,
  now: number,
) {
  if (!limits || limits.unavailable || limits.needsUsageAccess || limits.zeroSpendCap) return null;
  const age = now - Date.parse(limits.checkedAt);
  if (!(age >= 0 && age < CAPACITY_FRESH_MS)) return null;
  const windows = planUsageWindows(driver, limits.windows).filter(
    (window) =>
      (!window.modelIds || window.modelIds.includes(model)) &&
      (!window.providerIds || window.providerIds.includes(model.split("/")[0] ?? "")) &&
      (driver !== "claudeAgent" || windowLimitsModel(window, model)),
  );
  if (
    !windows.length ||
    windows.some(
      ({ usedPercent, resetsAt }) =>
        !(usedPercent >= 0 && usedPercent <= 100) ||
        (resetsAt !== undefined && !(Date.parse(resetsAt) > now)),
    )
  )
    return null;
  return Math.floor(100 - Math.max(...windows.map((w) => w.usedPercent)));
}

export type CapacitySession = {
  readonly context: string;
  readonly deadline: number;
  readonly reserve: number;
  readonly count: number;
  readonly sent: number;
  readonly baseline: number;
  readonly stage:
    | {
        readonly type: "checking" | "checked";
        readonly previous: string | undefined;
        readonly started: number;
      }
    | { readonly type: "sending" | "sent"; readonly messageId: string };
};

type CapacityRun = Pick<OrchestrationV2Run, "ordinal" | "userMessageId" | "status" | "completedAt">;

export function capacityDecision(
  session: CapacitySession,
  observation: {
    readonly now: number;
    readonly context: string;
    readonly blocked: boolean;
    readonly needsInput: boolean;
    readonly failed: boolean;
    readonly busy: boolean;
    readonly runs: readonly CapacityRun[];
    readonly checkedAt: string | undefined;
    readonly remaining: number | null;
  },
) {
  const { now, context, blocked, needsInput, failed, busy, runs, checkedAt, remaining } =
    observation;
  const { stage } = session;
  if (now >= session.deadline) return "expired";
  if (needsInput) return "input";
  if (failed) return "failed";
  if (blocked || session.context !== context || runs.some((run) => run.status === "queued"))
    return "changed";
  const newer = runs.filter((run) => run.ordinal > session.baseline);
  if ("messageId" in stage) {
    const run = newer[0];
    if (!run) return "wait";
    if (newer.length !== 1 || run.userMessageId !== stage.messageId) return "changed";
    if (
      run.status === "interrupted" ||
      run.status === "cancelled" ||
      run.status === "failed" ||
      run.status === "rolled_back"
    )
      return "failed";
    if (stage.type !== "sent" || run.status !== "completed" || run.completedAt === null || busy)
      return "wait";
    return session.sent >= session.count ? "complete" : "refresh";
  }
  if (busy || newer.length || runs.some((run) => run.completedAt === null)) return "changed";
  if (now >= stage.started + CAPACITY_PROBE_TIMEOUT_MS) return "unavailable";
  // A limits-only RPC acknowledges the probe. Its reading arrives separately on the config stream.
  if (
    stage.type === "checking" ||
    !checkedAt ||
    checkedAt === stage.previous ||
    Date.parse(checkedAt) < stage.started
  )
    return "wait";
  if (
    remaining === null ||
    (stage.previous && !(Date.parse(checkedAt) > Date.parse(stage.previous)))
  )
    return "unavailable";
  if (remaining <= session.reserve) return "reserve";
  return session.sent < session.count ? "send" : "complete";
}
