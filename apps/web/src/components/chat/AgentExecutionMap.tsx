import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import {
  formatSubagentDisplayTitle,
  subagentDetailPreview,
} from "@t3tools/client-runtime/state/subagent-display";
import {
  promptTitle,
  workflowMemberCachedLabel,
  type RuntimeSubagent,
} from "@t3tools/client-runtime/state/subagentRuntime";
import type {
  ThreadSubagentOverviewRow,
  ThreadSubagentsOverview,
} from "@t3tools/client-runtime/state/thread-subagents";
import { subagentRequest } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { isOrchestrationV2WorkActive } from "@t3tools/contracts/orchestrationV2";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  ChartGanttIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CornerDownRightIcon,
} from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { cn } from "~/lib/utils";
import { visibleClock } from "~/lib/visibleClock";
import { textDirection } from "~/textDirection";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { threadRelationshipStatusLabel } from "./ThreadRelationshipIcon";
import { toSubagentElapsedInput } from "./threadSubagentsPanel.logic";

export function panelAgentTitle(row: ThreadSubagentOverviewRow, fallback: string) {
  const { workflowGroup, childShell, subagent } = row;
  return formatSubagentDisplayTitle(
    workflowGroup?.workflow.workflowName?.trim() ||
      childShell?.title?.trim() ||
      subagent?.title?.trim() ||
      (subagent?.prompt.trim() ? promptTitle(subagent.prompt) : fallback),
  );
}

type Agent = ThreadSubagentOverviewRow | RuntimeSubagent;
type Lane = { key: string; agent: Agent; parent: Agent | undefined; depth: number };

// The overview is in tree order. Keep the parent even if it falls on the preceding page.
function mapLanes(overview: ThreadSubagentsOverview) {
  const lanes: Lane[] = [];
  const parents: Agent[] = [];
  function append(key: string, agent: Agent, depth: number) {
    lanes.push({ key, agent, depth, parent: parents[depth - 1] });
    parents[depth] = agent;
  }
  for (const row of overview.rows) {
    append(row.key, row, row.depth);
    const group = row.workflowGroup;
    if (!group) continue;
    for (const member of [...group.phases.flatMap((p) => p.members), ...group.unphasedMembers]) {
      append(`${row.key}:${member.id}`, member, row.depth + 1);
      if (member.childThreadId === null) continue;
      const descendants = overview.workflowMemberDescendants.get(member.childThreadId as ThreadId);
      for (const child of descendants ?? []) append(child.key, child, row.depth + 1 + child.depth);
    }
  }
  return lanes;
}

const PAGE_SIZE = 6;
const GRID = "grid grid-cols-[minmax(0,38%)_minmax(0,1fr)_4rem] items-center gap-x-2 px-2";
const stoppedClock = { subscribe: () => () => {}, getSnapshot: () => 0 };

interface MapProps {
  readonly overview: ThreadSubagentsOverview;
  readonly environmentId: EnvironmentId;
  readonly openInMain: (threadId: ThreadId) => void;
}

export function AgentExecutionMap(props: MapProps) {
  const [expanded, setExpanded] = useState(true);
  return (
    <section className="flex max-h-[55%] shrink-0 flex-col border-b border-border/60 px-1.5 pt-1">
      <CollapsibleSectionHeader
        variant="panel"
        tone="emphasized"
        expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="flex items-center gap-1.5">
          <ChartGanttIcon aria-hidden className="size-3.5" />
          <T>Execution map</T>
        </span>
      </CollapsibleSectionHeader>
      {expanded && <MapPages {...props} />}
    </section>
  );
}

function MapPages({ overview, environmentId, openInMain }: MapProps) {
  const gt = useGT();
  const [page, setPage] = useState(0);
  const lanes = mapLanes(overview);
  const pageCount = Math.ceil(lanes.length / PAGE_SIZE);
  const current = Math.max(0, Math.min(page, pageCount - 1));
  const visible = lanes.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  return (
    <div className="min-h-0 overflow-y-auto pb-2 text-2xs">
      <Timeline
        key={current}
        lanes={visible}
        environmentId={environmentId}
        openInMain={openInMain}
      />
      {pageCount > 1 && (
        <div className="mt-1 flex items-center justify-end gap-1 px-2 text-muted-foreground tabular-nums">
          <Button
            size="icon-micro"
            variant="ghost-muted"
            disabled={current === 0}
            aria-label={gt`Previous page`}
            onClick={() => setPage(current - 1)}
          >
            <ChevronLeftIcon aria-hidden />
          </Button>
          {current + 1} / {pageCount}
          <Button
            size="icon-micro"
            variant="ghost-muted"
            disabled={current + 1 >= pageCount}
            aria-label={gt`Next page`}
            onClick={() => setPage(current + 1)}
          >
            <ChevronRightIcon aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}

function Timeline({
  lanes,
  environmentId,
  openInMain,
}: Omit<MapProps, "overview"> & { lanes: Lane[] }) {
  const gt = useGT();
  const m = useMessages();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const view = useOwnerWindow();
  const live = lanes.some(
    ({ agent }) => agent.startedAt && isOrchestrationV2WorkActive(agent.status),
  );
  const clock = live ? visibleClock(secondTick, view) : stoppedClock;
  const now = toServerClock(
    environmentId,
    useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot),
  );
  const fallback = gt`Subagent`;
  const titleOf = (agent: Agent) =>
    "key" in agent ? panelAgentTitle(agent, fallback) : agent.title;

  const tracks = lanes.map(({ key, agent, depth, parent }) => {
    const row = "key" in agent ? agent : null;
    const cached = "cached" in agent && agent.cached;
    const timing = "key" in agent ? toSubagentElapsedInput(agent) : agent;
    const start = Date.parse(timing.startedAt ?? "");
    const active = isOrchestrationV2WorkActive(agent.status);
    const end = active ? Math.max(start, now) : Date.parse(timing.completedAt ?? "");
    const timed = !cached && Number.isFinite(start) && Number.isFinite(end) && end >= start;
    const request = row?.childShell ? subagentRequest(row.childShell) : null;
    const status = agent.status === "idle" && row?.rawSubagent?.parked ? "waiting" : agent.status;
    const label = cached
      ? workflowMemberCachedLabel(m)
      : request === "approval"
        ? gt`Needs approval`
        : request === "user_input"
          ? gt`Needs input`
          : threadRelationshipStatusLabel(status, m);
    const tone =
      request || status === "waiting"
        ? "text-warning-foreground"
        : status === "failed"
          ? "text-destructive"
          : status === "completed"
            ? "text-success"
            : active
              ? "text-info"
              : "text-muted-foreground";
    return {
      key,
      agent,
      depth,
      parent,
      title: titleOf(agent),
      label,
      tone,
      start,
      end,
      timed,
      waiting: status === "waiting" && !request,
    };
  });
  const timed = tracks.filter((track) => track.timed);
  const first = Math.min(...timed.map((track) => track.start));
  const last = Math.max(...timed.map((track) => track.end));
  const at = cursor !== null && cursor >= first && cursor < last ? cursor : null;
  const position = (time: number) => `${(100 * (time - first)) / Math.max(1, last - first)}%`;
  const selected = tracks.find((track) => track.key === selectedKey) ?? tracks[0];
  if (!selected) return null;
  const { agent, parent } = selected;
  const childThreadId = agent.childThreadId as ThreadId | null;
  const source = "key" in agent ? agent.subagent : agent;
  const parentTitle = parent ? titleOf(parent) : gt`This thread`;
  const context =
    "key" in agent
      ? (agent.subagent?.remoteChild?.label ?? agent.childShell?.branch)
      : (agent.phaseTitle ?? agent.role);
  const model =
    "key" in agent
      ? (agent.subagent?.executedModel ??
        agent.subagent?.model ??
        agent.childShell?.modelSelection?.model)
      : agent.model;
  const latest =
    "key" in agent
      ? agent.childShell?.latestVisibleMessage?.role === "assistant"
        ? agent.childShell.latestVisibleMessage.text
        : null
      : agent.error;
  const task = "key" in agent ? agent.subagent?.prompt : null;
  const preview =
    (source && subagentDetailPreview(source)) ||
    (selected.waiting ? gt`Wait reason unavailable` : (latest || task)?.slice(0, 280));
  const elapsed = (ms: number) => (ms === 0 ? "0" : formatDuration(ms, m));
  return (
    <>
      {tracks.map((track) => {
        const overlaps = at === null || (track.timed && track.start <= at && track.end > at);
        const reading = !track.timed
          ? track.label
          : at === null
            ? elapsed(track.end - track.start)
            : at < track.start
              ? gt`Before start`
              : overlaps
                ? gt`In run`
                : gt`Ended`;
        return (
          <button
            key={track.key}
            type="button"
            className={cn(
              GRID,
              "h-7 w-full cursor-pointer rounded-md text-left hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              selected.key === track.key && "bg-accent",
            )}
            aria-pressed={selected.key === track.key}
            onClick={() => setSelectedKey(track.key)}
            aria-label={`${track.title} · ${track.label}`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {track.depth > 0 && (
                <CornerDownRightIcon
                  aria-hidden
                  className="size-3 shrink-0 text-muted-foreground"
                />
              )}
              <span
                aria-hidden
                className={cn("size-1.5 shrink-0 rounded-full bg-current", track.tone)}
              />
              <span dir={textDirection(track.title)} className="truncate">
                {track.title}
              </span>
              {track.timed && <span className="sr-only">{track.label}</span>}
            </span>
            <span aria-hidden className="relative flex h-full items-center">
              <span className="h-px w-full bg-border" />
              {track.timed && (
                <span
                  className={cn(
                    "absolute h-2 min-w-0.5 rounded-sm bg-current",
                    track.tone,
                    overlaps ? "opacity-85" : "opacity-20",
                  )}
                  style={{
                    left: position(track.start),
                    right: `calc(100% - ${position(track.end)})`,
                  }}
                />
              )}
              {at !== null && (
                <span
                  className="absolute inset-y-0 w-px bg-foreground/75"
                  style={{ left: position(at) }}
                />
              )}
            </span>
            <span className="truncate text-right text-muted-foreground tabular-nums">
              {reading}
            </span>
          </button>
        );
      })}
      {last > first && (
        <div className={cn(GRID, "h-7 text-muted-foreground tabular-nums")}>
          <div className="flex items-center gap-1 truncate">
            {at === null ? (
              <T>Elapsed</T>
            ) : (
              <>
                <Button variant="ghost-muted" size="micro" onClick={() => setCursor(null)}>
                  {live ? gt`Live` : gt`Reset`}
                </Button>
                <span className="truncate">+{elapsed(at - first)}</span>
              </>
            )}
          </div>
          <input
            type="range"
            aria-label={gt`Inspect run overlap`}
            min={0}
            max={1000}
            value={at === null ? 1000 : Math.round((1000 * (at - first)) / (last - first))}
            aria-valuetext={elapsed((at ?? last) - first)}
            className="h-4 w-full cursor-pointer accent-foreground"
            onChange={(event) => {
              const value = event.currentTarget.valueAsNumber;
              setCursor(value === 1000 ? null : first + ((last - first) * value) / 1000);
            }}
          />
          <span className="truncate text-right">{elapsed(last - first)}</span>
        </div>
      )}
      <div className="mx-1 mt-1 rounded-md border border-border/60 px-2 py-1.5 text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <span
            dir={textDirection(selected.title)}
            className="min-w-0 flex-1 truncate font-medium text-foreground"
          >
            {selected.title}
          </span>
          <span className={selected.tone}>
            {at === null ? selected.label : gt`Latest · ${{ status: selected.label }}`}
          </span>
          {childThreadId && (
            <Button
              size="icon-micro"
              variant="ghost-muted"
              title={gt`Open in main view`}
              aria-label={gt`Open in main view`}
              onClick={() => openInMain(childThreadId)}
            >
              <ArrowUpRightIcon aria-hidden />
            </Button>
          )}
        </div>
        <div className="truncate">
          {gt`Parent · ${{ title: parentTitle }}`}
          {!selected.timed && !("cached" in agent && agent.cached) && (
            <span>
              {" "}
              · <T>Timing unavailable</T>
            </span>
          )}
          {context && <bdi> · {context}</bdi>}
          {model && <bdi> · {model}</bdi>}
        </div>
        {preview && (
          <p dir="auto" className="mt-1 line-clamp-2 wrap-anywhere">
            {preview}
          </p>
        )}
      </div>
    </>
  );
}
