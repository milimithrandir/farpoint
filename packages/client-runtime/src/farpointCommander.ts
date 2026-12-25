import { scopeThreadRef, scopedThreadKey } from "./environment/scoped.ts";
import type { EnvironmentThreadShell } from "./state/models.ts";
import { resolveThreadListStatus, type ThreadListStatus } from "./state/threadStatus.ts";

export type Briefing = "attention" | "running" | "recent" | "failed";
export const labels: Record<ThreadListStatus, string> = {
  approval: "Approval needed",
  input: "Question",
  action: "Action needed",
  request: "Guest request",
  working: "Working",
  preparing: "Starting",
  waiting: "Waiting",
  limited: "At limit",
  failed: "Failed",
  ready: "Ready",
  connecting: "Connecting",
  reconnecting: "Reconnecting",
  offline: "Offline",
};

export function category(status: ThreadListStatus): Briefing {
  switch (status) {
    case "approval":
    case "input":
    case "action":
    case "request":
      return "attention";
    case "working":
    case "preparing":
    case "waiting":
      return "running";
    case "failed":
    case "limited":
      return "failed";
    default:
      return "recent";
  }
}

export function projectRow(shell: EnvironmentThreadShell, connected: boolean) {
  const ref = scopeThreadRef(shell.environmentId, shell.id);
  const status = connected ? resolveThreadListStatus(shell) : "offline";
  return { ref, shell, key: scopedThreadKey(ref), status, group: category(status) };
}
export type ProjectRow = ReturnType<typeof projectRow>;

export function canConfirm(original: ProjectRow, now: ProjectRow, kind: "send" | "stop") {
  const a = original.shell,
    b = now.shell;
  if (
    original.key !== now.key ||
    b.archivedAt ||
    a.projectId !== b.projectId ||
    a.latestRun?.runId !== b.latestRun?.runId ||
    a.runtimeMode !== b.runtimeMode ||
    a.interactionMode !== b.interactionMode ||
    a.providerInstanceId !== b.providerInstanceId ||
    a.modelSelection?.model !== b.modelSelection?.model ||
    a.branch !== b.branch ||
    a.worktreePath !== b.worktreePath ||
    b.source.pendingRuntimeRequest ||
    b.remoteWorking
  )
    return false;
  return kind === "stop"
    ? now.group === "running" && !!b.latestRun && !b.latestRun.completedAt
    : now.status === "ready" &&
        a.updatedAt === b.updatedAt &&
        !b.pendingBackgroundTasks.length &&
        !b.workflowRun;
}

const numbers = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
];
const indexOf = (word: string) => (/^\d+$/.test(word) ? Number(word) : numbers.indexOf(word)) - 1;

type Intent =
  | { kind: "list"; group: Briefing }
  | { kind: "select" | "open" | "stop"; index: number }
  | { kind: "send"; index: number; text: string }
  | { kind: "search"; text: string }
  | { kind: "help" };

// A transcription can navigate, but never authorizes an agent action.
export function command(raw: string, selected: number): Intent {
  const input = raw.trim().replace(/^please\s+/i, "");
  const phrase = input
    .toLowerCase()
    .replace(/[.,?!]+$/, "")
    .trim();
  const tell =
    /^(?:tell|ask|message)\s+(?:(?:number|project)\s+)?(\w+)[,:]?\s+(?:to\s+)?([\s\S]+)$/i.exec(
      input,
    );
  if (tell) return { kind: "send", index: indexOf(tell[1]!.toLowerCase()), text: tell[2]!.trim() };
  const reply = /^(?:reply|draft|say)\b[,:]?\s+([\s\S]+)$/i.exec(input);
  if (reply) return { kind: "send", index: selected, text: reply[1]!.trim() };
  if (/^(?:next|next one|skip)$/.test(phrase)) return { kind: "select", index: selected + 1 };
  if (/^(?:back|previous|previous one)$/.test(phrase))
    return { kind: "select", index: selected - 1 };
  const action =
    /^(?:(open|show|read|stop|interrupt|select|status of|read out)\s*)?(?:(?:number|project)\s+|#)?(\w+)?$/.exec(
      phrase,
    );
  if (action && (action[1] || indexOf(action[2] ?? "") >= 0)) {
    const index =
      !action[2] || ["it", "this", "that"].includes(action[2]) ? selected : indexOf(action[2]);
    if (index >= 0)
      return {
        kind:
          action[1] === "open"
            ? "open"
            : action[1] === "stop" || action[1] === "interrupt"
              ? "stop"
              : "select",
        index,
      };
  }
  const search = /^(?:find|search for|search) (.+)/.exec(phrase);
  if (search) return { kind: "search", text: search[1]! };
  if (/\b(need[s]? (me|my|a)|attention|approval[s]?|question[s]?|blocked)\b/.test(phrase))
    return { kind: "list", group: "attention" };
  if (/\b(running|working|active|busy|in progress)\b/.test(phrase))
    return { kind: "list", group: "running" };
  if (/\b(failed|failures|errors)\b/.test(phrase)) return { kind: "list", group: "failed" };
  if (/\b(recent|briefing|status|update|all|refresh)\b/.test(phrase))
    return { kind: "list", group: "recent" };
  return { kind: "help" };
}
