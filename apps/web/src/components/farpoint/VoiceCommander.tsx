import { T, useGT, Var } from "gt-react";
import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AudioLinesIcon, ArrowUpRightIcon, ArrowUpIcon, RefreshCwIcon } from "lucide-react";
import {
  command,
  labels,
  canConfirm,
  projectRow,
  type Briefing,
  type ProjectRow,
} from "@t3tools/client-runtime/farpoint-commander";
import { useVisibleThreadShells, readThreadShell, useProjects } from "~/state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "~/state/environments";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { threadEnvironment } from "~/state/threads";
import { buildThreadRouteParams } from "~/threadRoutes";
import { newMessageId, cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Dialog, DialogTitle, DialogPopup, DialogDescription } from "../ui/dialog";
import { CommanderAudio } from "./CommanderAudio";

type Proposal = { row: ProjectRow; kind: "send" | "stop"; text: string };

export function VoiceCommander({ close }: { close: () => void }) {
  const gt = useGT();
  const filters: Record<Briefing, string> = {
    attention: gt`Needs you`,
    running: gt`Running`,
    failed: gt`Issues`,
    recent: gt`Recent`,
  };
  const help = gt`Try “What needs me?”, “What’s running?”, “Find website”, “Read two”, “Next”, “Open one” or “Tell two to check the tests”.`;
  const navigate = useNavigate();
  const start = useOrchestrationCommand(threadEnvironment.startTurn);
  const stop = useOrchestrationCommand(threadEnvironment.interruptTurn);
  const connected = new Set(useConnectedEnvironmentIds());
  const names = new Map(useEnvironmentIdentities().map((e) => [e.environmentId, e.label]));
  const projects = new Map(useProjects().map((p) => [p.environmentId + ":" + p.id, p.title]));
  const rows = useVisibleThreadShells()
    .filter((s) => !s.archivedAt)
    .map((shell) => projectRow(shell, connected.has(shell.environmentId)))
    .sort((a, b) => b.shell.updatedAt.localeCompare(a.shell.updatedAt));
  const live = new Map(rows.map((row) => [row.key, row]));
  function location(row: ProjectRow) {
    const s = row.shell;
    return [names.get(s.environmentId), projects.get(s.environmentId + ":" + s.projectId)]
      .filter(Boolean)
      .join(" · ");
  }
  function snapshot(group: Briefing, query = "") {
    const keys = rows
      .filter(
        (r) =>
          (group === "recent" || r.group === group) &&
          (!query || (r.shell.title + " " + location(r)).toLowerCase().includes(query)),
      )
      .slice(0, 30)
      .map((r) => r.key);
    return { group, keys, query };
  }
  // Numbers are stable for the whole briefing, even if a project finishes mid-sentence.
  const [agenda, setAgenda] = useState(() =>
    snapshot(rows.some((r) => r.group === "attention") ? "attention" : "recent"),
  );
  const [selected, setSelected] = useState(-1);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const active = live.get(agenda.keys[selected] ?? "");
  const latest = active?.shell.source.latestVisibleMessage;
  const summary = agenda.keys
    .slice(0, 5)
    .map((key, i) => {
      const row = live.get(key);
      return row ? i + 1 + ". " + row.shell.title + ". " + labels[row.status] + "." : "";
    })
    .join(" ");
  const response =
    notice ||
    (proposal
      ? (proposal.kind === "stop" ? "Stop work on " : "Message for ") +
        proposal.row.shell.title +
        ". " +
        proposal.text
      : active
        ? active.shell.title +
          ". " +
          labels[active.status] +
          ". " +
          (latest?.role === "assistant"
            ? latest.text.slice(0, 800)
            : gt`No recent agent reply to read.`)
        : summary ||
          (rows.length
            ? gt`No matching conversations.`
            : gt`Start a project to see updates here.`));
  function list(group: Briefing, query = "") {
    setAgenda(snapshot(group, query));
    setSelected(-1);
    setNotice("");
    setProposal(null);
  }
  function open(row: ProjectRow) {
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(row.ref) });
    close();
  }
  function run(text: string) {
    if (inFlight.current || proposal) return;
    const intent = command(text, selected);
    setNotice("");
    if (intent.kind === "help") {
      setNotice(help);
      setInput(text);
      return;
    }
    setInput("");
    if (intent.kind === "search") {
      list("recent", intent.text);
      return;
    }
    if (intent.kind === "list") {
      list(intent.group);
      return;
    }
    const row = live.get(agenda.keys[intent.index] ?? "");
    if (!row) {
      setNotice(gt`Choose a numbered project from this briefing first.`);
      setInput(text);
      return;
    }
    setSelected(intent.index);
    if (intent.kind === "open") {
      open(row);
      return;
    }
    if (intent.kind === "send" || intent.kind === "stop") {
      if (!canConfirm(row, row, intent.kind)) {
        setNotice(
          gt`Open this conversation to act on it directly. Commander sends only to idle projects and stops only active runs.`,
        );
        setInput(text);
        return;
      }
      setProposal({
        row,
        kind: intent.kind,
        text: intent.kind === "send" ? intent.text : gt`This also interrupts delegated work.`,
      });
    }
  }
  async function confirm(p: Proposal) {
    if (inFlight.current) return;
    const { environmentId, threadId } = p.row.ref;
    const shell = readThreadShell(p.row.ref);
    setProposal(null);
    if (
      !shell ||
      !live.has(p.row.key) ||
      !canConfirm(p.row, projectRow(shell, connected.has(environmentId)), p.kind)
    ) {
      setNotice(gt`The project changed. Nothing was sent. Refresh and check it again.`);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const result =
        p.kind === "stop"
          ? await stop({ environmentId, input: { threadId, runId: shell.latestRun!.runId } })
          : await start({
              environmentId,
              input: {
                threadId,
                message: { messageId: newMessageId(), role: "user", text: p.text, attachments: [] },
                runtimeMode: shell.runtimeMode,
                interactionMode: shell.interactionMode,
                dispatchMode: "start",
                resendAfterSocketLoss: false,
                waitForSession: false,
                createdAt: new Date().toISOString(),
              },
            });
      setNotice(
        result._tag === "Failure"
          ? gt`Unconfirmed. Check the conversation before trying again.`
          : p.kind === "stop"
            ? gt`Stop requested.`
            : gt`Message sent. Select the conversation to hear its latest update.`,
      );
    } catch {
      setNotice(gt`Unconfirmed. Check the conversation before trying again.`);
    }
    setBusy(false);
    inFlight.current = false;
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <div className="px-5 pt-5 pb-3">
          <DialogTitle className="flex items-center">
            <AudioLinesIcon className="mr-2 size-5 text-primary" /> <T>Voice Commander</T>
          </DialogTitle>
          <DialogDescription>
            <T>Briefings across connected workspaces. Confirm before sending or stopping.</T>
          </DialogDescription>
        </div>
        <div className="flex flex-wrap gap-1 border-b px-4 pb-3">
          {(["attention", "running", "failed", "recent"] as const).map((f) => (
            <Button
              key={f}
              size="xs"
              variant={agenda.group === f && !agenda.query ? "secondary" : "ghost"}
              disabled={busy || !!proposal}
              onClick={() => list(f)}
            >
              {filters[f]}{" "}
              <span className="text-muted-foreground">
                {f === "recent"
                  ? Math.min(rows.length, 30)
                  : rows.filter((r) => r.group === f).length}
              </span>
            </Button>
          ))}
          <Button
            size="icon-sm"
            className="ml-auto"
            variant="ghost"
            aria-label={gt`Refresh briefing`}
            disabled={busy || !!proposal}
            onClick={() => list(agenda.group, agenda.query)}
          >
            <RefreshCwIcon />
          </Button>
        </div>
        <div className="min-h-12 max-h-[34vh] overflow-y-auto p-2">
          {agenda.query && (
            <div className="px-3 py-1 text-xs text-muted-foreground">
              <T>
                Matches for “<Var>{agenda.query}</Var>”
              </T>
            </div>
          )}
          {agenda.keys.map((key, i) => {
            const row = live.get(key);
            return (
              <button
                type="button"
                key={key}
                disabled={!row || busy || !!proposal}
                onClick={() => {
                  setSelected(i);
                  setNotice("");
                }}
                aria-pressed={i === selected}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted/60",
                  i === selected && "bg-muted",
                )}
              >
                <span className="w-5 shrink-0 font-mono text-xs text-muted-foreground">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{row?.shell.title || gt`Unavailable`}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {row && location(row)}
                  </span>
                </span>
                {row && (
                  <span
                    className={cn(
                      "text-xs text-muted-foreground",
                      row.group === "attention" && "text-warning",
                      row.group === "running" && "text-primary",
                    )}
                  >
                    {labels[row.status]}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="space-y-3 border-t p-4">
          {proposal ? (
            <div className="space-y-2 rounded-xl border p-3 text-sm">
              <div className="font-medium">{proposal.row.shell.title}</div>
              <div className="text-xs text-muted-foreground">
                {location(proposal.row)} · {proposal.row.shell.modelSelection?.model} ·{" "}
                {proposal.row.shell.runtimeMode}
              </div>
              <p className="max-h-28 overflow-auto whitespace-pre-wrap wrap-anywhere">
                {proposal.text}
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setProposal(null);
                    if (proposal.kind === "send") setInput("Reply: " + proposal.text);
                  }}
                >
                  <T>Cancel</T>
                </Button>
                <Button
                  size="sm"
                  variant={proposal.kind === "stop" ? "destructive" : "default"}
                  onClick={() => void confirm(proposal)}
                >
                  {proposal.kind === "stop" ? gt`Confirm stop` : gt`Send message`}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div role="status" className="max-h-28 overflow-auto text-sm break-words">
                {busy
                  ? gt`Waiting for confirmation…`
                  : active || !summary || notice
                    ? response
                    : help}
              </div>
              {active && (
                <div className="flex flex-wrap gap-1">
                  <Button disabled={busy} size="xs" variant="outline" onClick={() => open(active)}>
                    <T>Open project</T> <ArrowUpRightIcon />
                  </Button>
                  {canConfirm(active, active, "send") && (
                    <Button
                      size="xs"
                      disabled={busy}
                      variant="ghost"
                      onClick={() => setInput("Reply: ")}
                    >
                      <T>Reply</T>
                    </Button>
                  )}
                  {canConfirm(active, active, "stop") && (
                    <Button
                      size="xs"
                      disabled={busy}
                      variant="ghost"
                      onClick={() => run("stop it")}
                    >
                      <T>Stop…</T>
                    </Button>
                  )}
                  {selected + 1 < agenda.keys.length && (
                    <Button size="xs" variant="ghost" disabled={busy} onClick={() => run("next")}>
                      <T>Next</T>
                    </Button>
                  )}
                </div>
              )}
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (input.trim()) run(input);
                }}
              >
                <Input
                  aria-label={gt`Command`}
                  placeholder={gt`What needs my attention?`}
                  value={input}
                  disabled={busy}
                  onChange={(event) => setInput(event.target.value)}
                />
                <Button
                  type="submit"
                  size="icon"
                  aria-label={gt`Run command`}
                  disabled={!input.trim() || busy}
                >
                  <ArrowUpIcon />
                </Button>
              </form>
            </>
          )}
          {!busy && !proposal && (
            <CommanderAudio
              response={response}
              onTranscript={(text) => run(input.trim() ? input.trim() + " " + text : text)}
            />
          )}
        </div>
      </DialogPopup>
    </Dialog>
  );
}
