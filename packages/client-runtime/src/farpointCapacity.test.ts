import { MessageId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";
import {
  capacityDecision,
  capacityPlan,
  remainingCapacity,
  type CapacitySession,
} from "./farpointCapacity.ts";

const checkedAt = "2026-10-25T10:00:00.000Z";
const now = Date.parse(checkedAt);
const previous = "2026-10-25T09:59:50.000Z";
const session: CapacitySession = {
  context: "project-a/thread-a/codex",
  sent: 0,
  count: 2,
  reserve: 25,
  deadline: now + 60_000,
  baseline: 5,
  stage: { type: "checked", previous, started: now },
};
const observation = {
  context: session.context,
  now,
  checkedAt,
  remaining: 40,
  runs: [],
  blocked: false,
  needsInput: false,
  failed: false,
  busy: false,
};

describe("capacity queue", () => {
  it("uses the tightest applicable plan window and refuses unverified readings", () => {
    const limits = {
      checkedAt,
      windows: [
        { id: "primary", label: "Session", kind: "session", usedPercent: 14 },
        { id: "secondary", label: "Weekly", kind: "weekly", usedPercent: 74 },
        { id: "individual", label: "Credits", kind: "monthly", usedPercent: 100 },
      ],
    } as const;
    expect(remainingCapacity(limits, "codex", "gpt", now)).toBe(26);
    expect(remainingCapacity(limits, "codex", "gpt", now + 120_000)).toBeNull();
    expect(
      remainingCapacity({ ...limits, unavailable: { reason: "probeFailed" } }, "codex", "gpt", now),
    ).toBeNull();
    expect(
      remainingCapacity(
        { ...limits, windows: limits.windows.map((w) => ({ ...w, resetsAt: previous })) },
        "codex",
        "gpt",
        now,
      ),
    ).toBeNull();
    expect(
      remainingCapacity(
        { ...limits, windows: limits.windows.map((w) => ({ ...w, modelIds: ["other"] })) },
        "codex",
        "gpt",
        now,
      ),
    ).toBeNull();
  });

  it("requires a fresh measurement after refresh and checks permission and budget again before sending", () => {
    expect(capacityDecision(session, observation)).toBe("send");
    expect(
      capacityDecision(session, { ...observation, checkedAt: "2026-10-25T09:59:59.000Z" }),
    ).toBe("wait");
    expect(capacityDecision(session, { ...observation, checkedAt: previous })).toBe("wait");
    expect(
      capacityDecision(session, { ...observation, now: now + 20_000, checkedAt: previous }),
    ).toBe("unavailable");
    expect(capacityDecision(session, { ...observation, remaining: 25 })).toBe("reserve");
    expect(capacityDecision(session, { ...observation, now: session.deadline })).toBe("expired");
    expect(capacityDecision(session, { ...observation, blocked: true })).toBe("changed");
    expect(capacityDecision(session, { ...observation, context: "other" })).toBe("changed");
    expect(capacityDecision(session, { ...observation, busy: true })).toBe("changed");
  });

  it("advances only after the exact dispatched message succeeds and remains within the step cap", () => {
    const messageId = MessageId.make("queue-step");
    const sent: CapacitySession = { ...session, sent: 1, stage: { type: "sent", messageId } };
    const run = {
      userMessageId: messageId,
      ordinal: 6,
      status: "completed",
      completedAt: DateTime.makeUnsafe(now),
    } as const;
    const finished = { ...observation, runs: [run] };
    expect(capacityDecision(sent, observation)).toBe("wait");
    expect(
      capacityDecision(sent, {
        ...observation,
        runs: [{ ...run, status: "running", completedAt: null }],
      }),
    ).toBe("wait");
    expect(capacityDecision(sent, { ...finished, needsInput: true })).toBe("input");
    expect(capacityDecision(sent, { ...finished, failed: true })).toBe("failed");
    expect(capacityDecision(sent, { ...finished, runs: [{ ...run, status: "interrupted" }] })).toBe(
      "failed",
    );
    expect(
      capacityDecision(sent, {
        ...finished,
        runs: [{ ...run, userMessageId: MessageId.make("other") }],
      }),
    ).toBe("changed");
    expect(capacityDecision({ ...sent, stage: { type: "sending", messageId } }, finished)).toBe(
      "wait",
    );
    expect(capacityDecision(sent, finished)).toBe("refresh");
    expect(capacityDecision({ ...sent, sent: 2 }, finished)).toBe("complete");
  });

  it("caps a longer list, rejects unbounded plans and prevents slash commands from changing the session", () => {
    expect(capacityPlan("one\n\ntwo\nthree", 2, 30, 25)?.count).toBe(2);
    expect(capacityPlan("one\n/clear", 2, 30, 25)).toBeNull();
    expect(capacityPlan("one", 2, Infinity, 25)).toBeNull();
    expect(capacityPlan("one", 2, 30, 0)).toBeNull();
  });
});
