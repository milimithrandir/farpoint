import { useAtomValue } from "@effect/atom-react";
import {
  CAPACITY_FRESH_MS,
  CAPACITY_PROBE_TIMEOUT_MS,
  capacityDecision,
  capacityPlan,
  remainingCapacity,
  type CapacitySession,
} from "@t3tools/client-runtime/farpoint-capacity";
import type { ThreadOutline } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { isProviderAvailable } from "@t3tools/contracts/server";
import { msg, T, useGT, useMessages, Var } from "gt-react";
import { GaugeIcon, ListChecksIcon, SquareIcon } from "lucide-react";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { useNowAfter } from "../../hooks/useDeadline";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { newMessageId } from "../../lib/utils";
import { serverEnvironment } from "../../state/server";
import { startComposerTurn } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
  DialogTrigger,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

const outcomes = {
  expired: msg("Time limit reached. No more prompts will start."),
  input: msg("Stopped for an approval or question. Review the thread before starting again."),
  failed: msg("The turn failed or was interrupted. Check the thread before sending more work."),
  changed: msg("The thread, connection or provider changed. Review the remaining prompts."),
  unavailable: msg("Could not verify fresh quota for this account. Check Usage limits."),
  complete: msg("All selected steps completed."),
  reserve: msg("The remaining quota reached your reserve."),
  stopped: msg("Queue stopped. Any turn already sent continues in this thread."),
};

interface CapacityProps {
  readonly environmentId: EnvironmentId;
  readonly projection: ThreadOutline;
  readonly blocked: boolean;
  readonly needsInput: boolean;
  readonly failed: boolean;
  readonly busy: boolean;
}

export function FarpointCapacity({
  environmentId,
  projection,
  blocked,
  needsInput,
  failed,
  busy,
}: CapacityProps) {
  const gt = useGT();
  const m = useMessages();
  const view = useOwnerWindow();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [steps, setSteps] = useState("3");
  const [minutes, setMinutes] = useState("30");
  const [reserve, setReserve] = useState("25");
  const [outcome, setOutcome] = useState<keyof typeof outcomes | null>(null);
  const [session, setSession] = useState<CapacitySession | null>(null);
  const current = useRef<CapacitySession | null>(null);
  const plan = capacityPlan(text, Number(steps), Number(minutes), Number(reserve));
  const { thread, runs } = projection;
  const { instanceId, model } = thread.modelSelection;
  const provider = useAtomValue(serverEnvironment.providersValueAtom(environmentId), (providers) =>
    open || session ? providers?.find((entry) => entry.instanceId === instanceId) : undefined,
  );
  const limits = provider?.usageLimits;
  const readingTime = useNowAfter(
    open && limits ? Date.parse(limits.checkedAt) + CAPACITY_FRESH_MS : null,
  );
  const available =
    provider && open ? remainingCapacity(limits, provider.driver, model, readingTime) : null;
  const canRefresh = useAtomValue(serverEnvironment.refreshProviders.permissionAtom(environmentId));
  const refresh = useAtomCommand(serverEnvironment.refreshProviders, { reportFailure: false });
  const send = useOrchestrationCommand(startComposerTurn, { reportFailure: false });
  const context = JSON.stringify([
    environmentId,
    thread.id,
    thread.projectId,
    thread.branch,
    thread.worktreePath,
    thread.modelSelection,
    thread.runtimeMode,
    thread.interactionMode,
    provider?.driver,
    provider?.auth.endpoint,
    provider?.auth.email,
    provider?.auth.workspaceId,
    provider?.auth.profileId,
    limits?.credentialFingerprint,
  ]);
  const providerReady =
    canRefresh &&
    provider &&
    provider.enabled &&
    provider.installed &&
    isProviderAvailable(provider) &&
    provider.status === "ready" &&
    provider.auth.status === "authenticated" &&
    !provider.auth.endpointUnknown &&
    !limits?.needsUsageAccess &&
    limits?.unavailable?.reason !== "unsupported";
  const unavailable =
    blocked ||
    !providerReady ||
    thread.archivedAt !== null ||
    thread.providerInstanceId !== instanceId;
  const startBlocked =
    unavailable || needsInput || failed || busy || runs.some((run) => run.completedAt === null);

  // Claim the step synchronously, including before React commits and while the RPC is in flight.
  const replace = (next: CapacitySession | null, result: keyof typeof outcomes | null = null) => {
    current.current = next;
    setSession(next);
    setOutcome(result);
  };
  const check = async (
    input: Pick<CapacitySession, "sent" | "count" | "context" | "deadline" | "reserve">,
  ) => {
    const checking = {
      ...input,
      baseline: runs.reduce((max, run) => Math.max(max, run.ordinal), 0),
      stage: {
        type: "checking" as const,
        previous: limits?.checkedAt,
        started: Date.now(),
      },
    };
    replace(checking);
    const result = await refresh({
      environmentId,
      input: { instanceId, limitsOnly: true, fresh: true },
    });
    if (current.current !== checking) return;
    if (result._tag !== "Success") return replace(null, "unavailable");
    replace({ ...checking, stage: { ...checking.stage, type: "checked" } });
  };

  const observation = { context, blocked: unavailable, needsInput, failed, busy, runs, limits };
  const advance = useEffectEvent(async (snapshot: typeof observation) => {
    if (!session || current.current !== session || snapshot !== observation) return;
    const now = Date.now();
    const remaining = provider
      ? remainingCapacity(snapshot.limits, provider.driver, model, now)
      : null;
    const decision = capacityDecision(session, {
      ...snapshot,
      now,
      checkedAt: snapshot.limits?.checkedAt,
      remaining,
    });
    if (decision === "wait") return;
    if (decision === "refresh") return check(session);
    if (decision !== "send") return replace(null, decision);
    const prompt = plan?.prompts[0];
    if (!plan || !prompt) return replace(null, "changed");
    const messageId = newMessageId();
    const sending = {
      ...session,
      sent: session.sent + 1,
      stage: { type: "sending" as const, messageId },
    };
    replace(sending);
    setText(plan.prompts.slice(1).join("\n"));
    const result = await send({
      environmentId,
      input: {
        threadId: thread.id,
        message: { messageId, role: "user", text: prompt, attachments: [] },
        modelSelection: thread.modelSelection,
        runtimeMode: thread.runtimeMode,
        interactionMode: thread.interactionMode,
        dispatchMode: "start",
        resendAfterSocketLoss: false,
        waitForSession: false,
      },
    });
    if (current.current !== sending) return;
    if (result._tag !== "Success") return replace(null, "failed");
    replace({ ...sending, stage: { type: "sent", messageId } });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- drive the next dispatch from committed server updates and the queue's actual deadline
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void advance(observation);
    });
    const wake =
      "started" in session.stage
        ? Math.min(session.deadline, session.stage.started + CAPACITY_PROBE_TIMEOUT_MS)
        : session.deadline;
    const timer = view.setTimeout(() => void advance(observation), Math.max(0, wake - Date.now()));
    return () => {
      cancelled = true;
      view.clearTimeout(timer);
    };
  }, [session, observation, view]);

  const status = session
    ? "messageId" in session.stage
      ? gt`Running step ${{ step: session.sent }} of ${{ total: session.count }}`
      : gt`Checking quota for step ${{ step: session.sent + 1 }} of ${{ total: session.count }}`
    : outcome
      ? m(outcomes[outcome])
      : !providerReady
        ? gt`This provider needs an authenticated account with readable usage limits.`
        : startBlocked
          ? gt`Wait for this thread to be idle and resolve outstanding requests or errors.`
          : text.trim() && !plan
            ? gt`Use plain prompts, 1–10 steps, 1–480 minutes and a reserve of 1–99%.`
            : gt`Quota is checked before each step. An active turn can dip into the reserve or run past the time limit.`;
  return (
    <div className="flex shrink-0 items-center gap-1 [-webkit-app-region:no-drag]">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger
          render={
            <Button
              size="compact"
              variant={session ? "secondary" : "ghost-muted"}
              aria-label={gt`Capacity queue`}
              title={gt`Capacity queue`}
            />
          }
        >
          <GaugeIcon />
          <span className="hidden sm:inline">
            <T>Capacity</T>
          </span>
          {session ? (
            <span className="tabular-nums">
              {session.sent}/{session.count}
            </span>
          ) : null}
        </DialogTrigger>
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              <T>Capacity queue</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Run follow-ups one at a time in this thread using{" "}
                <Var>{provider?.displayName || instanceId}</Var> · <Var>{model}</Var>. Keep the
                thread open. Switching threads, approvals, questions or errors stop the queue.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="grid gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor={id}>
                  <ListChecksIcon className="size-4" />
                  <T>Unsent prompts · one per line</T>
                </Label>
                <Textarea
                  id={id}
                  rows={5}
                  value={text}
                  readOnly={session !== null}
                  onChange={(event) => {
                    setText(event.currentTarget.value);
                    setOutcome(null);
                  }}
                  placeholder={
                    session
                      ? gt`No more queued prompts`
                      : gt`Review the latest changes for regressions.\nAdd tests for any gaps you find.`
                  }
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor={id + "-steps"}>
                    <T>Max steps</T>
                  </Label>
                  <Input
                    id={id + "-steps"}
                    type="number"
                    min={1}
                    max={10}
                    value={steps}
                    disabled={!!session}
                    onChange={(e) => setSteps(e.currentTarget.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={id + "-time"}>
                    <T>Minutes</T>
                  </Label>
                  <Input
                    id={id + "-time"}
                    type="number"
                    min={1}
                    max={480}
                    value={minutes}
                    disabled={!!session}
                    onChange={(e) => setMinutes(e.currentTarget.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor={id + "-reserve"}>
                    <T>Reserve %</T>
                  </Label>
                  <Input
                    id={id + "-reserve"}
                    type="number"
                    min={1}
                    max={99}
                    value={reserve}
                    disabled={!!session}
                    onChange={(e) => setReserve(e.currentTarget.value)}
                  />
                </div>
              </div>
              <div className="grid gap-1">
                {available !== null ? (
                  <span className="text-xs font-medium tabular-nums">
                    {gt`${{ percent: available }}% remaining in the tightest quota window`}
                  </span>
                ) : null}
                <p role="status" className="text-xs leading-relaxed text-muted-foreground">
                  {status}
                </p>
              </div>
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              <T>Close</T>
            </Button>
            {session ? (
              <Button variant="destructive-outline" onClick={() => replace(null, "stopped")}>
                <T>Stop queue</T>
              </Button>
            ) : (
              <Button
                disabled={!plan || startBlocked}
                onClick={() => {
                  if (!plan || startBlocked || current.current) return;
                  void check({
                    context,
                    sent: 0,
                    count: plan.count,
                    reserve: plan.reserve,
                    deadline: Date.now() + plan.duration,
                  });
                }}
              >
                <T>Start queue</T>
              </Button>
            )}
          </DialogFooter>
        </DialogPopup>
      </Dialog>
      {session ? (
        <Button
          variant="ghost-destructive"
          size="icon-xs"
          aria-label={gt`Stop queue`}
          title={gt`Stop queue`}
          onClick={() => replace(null, "stopped")}
        >
          <SquareIcon />
        </Button>
      ) : null}
    </div>
  );
}
