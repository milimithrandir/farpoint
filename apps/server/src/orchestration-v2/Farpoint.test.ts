import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { createModelSelection } from "@t3tools/shared/model";
import type { MetaJudgment } from "@t3tools/provider-core/server/textGeneration";
import * as Effect from "effect/Effect";
import { it } from "@effect/vitest";
import { describe, expect, it as test } from "vite-plus/test";
import {
  historyWindow,
  due,
  packet,
  review,
  silent,
  disagreement,
  type Entry,
} from "./Farpoint.ts";

const modelSelection = createModelSelection(ProviderInstanceId.make("codex"), "selected");
const messages: Entry[] = [
  {
    role: "user",
    createdBy: "user",
    text: "Win the competition. No new spending.",
    streaming: false,
  },
  {
    role: "assistant",
    createdBy: "agent",
    text: "Our test ranked the winner 4th, 23rd and 9th.",
    streaming: false,
  },
  { role: "user", createdBy: "user", text: "Keep going.", streaming: false },
];
const pivot: MetaJudgment = {
  action: "measure",
  evidence: "m1",
  quote: "winner 4th, 23rd and 9th",
  reason: "The proxy is unstable.",
  next: "Calibrate against existing data.",
  verify: "Check rank agreement.",
};
const stay: MetaJudgment = { ...pivot, action: "continue" };
const simulate = Effect.fn("simulate")(function* (votes: MetaJudgment[], stopAfter = 4) {
  const calls: string[] = [];
  const result = yield* review({
    messages,
    modelSelection,
    cwd: ".",
    current: Effect.sync(() => calls.length < stopAfter),
    generate: (input) => {
      expect(input.modelSelection).toBe(modelSelection);
      calls.push(input.prompt);
      return Effect.succeed(votes[calls.length - 1]!);
    },
  });
  return { calls, result };
});

describe("Farpoint project decisions", () => {
  test("keeps context resets, scheduled side sessions and rollbacks out of reviews", () => {
    const run = (ordinal: number) => ({ ordinal, status: "completed" as const });
    const rows = [
      run(1),
      { ...run(2), freshContext: true },
      { ...run(3), freshContext: true },
      { ...run(4), status: "rolled_back" as const },
      { ...run(5), status: "queued" as const },
      run(6),
      run(7),
    ];
    expect(historyWindow(rows, 2, 7).map((r) => r.ordinal)).toEqual([2, 6]);
    expect(
      historyWindow(
        Array.from({ length: 50 }, (_, i) => run(i + 1)),
        0,
        51,
      ),
    ).toEqual([run(1), ...Array.from({ length: 14 }, (_, i) => run(i + 37))]);
  });
  test("triggers on completed blocks and earlier delegated checkpoints", () => {
    expect([1, 2, 6, 10, 11, 12, 21].filter((n) => due(n, false))).toEqual([11, 21]);
    expect(due(6, true)).toBe(true);
  });
  test("preserves the original goal and latest direction with bounded evidence", () => {
    const entries = packet([
      messages[0]!,
      ...Array<Entry>(30).fill(messages[1]!),
      messages[2]!,
      { ...messages[1]!, streaming: true, text: "partial" },
      { ...messages[0]!, role: "system", text: "system" },
    ]);
    expect(entries[0]?.text).toBe(messages[0]?.text);
    expect(entries.at(-1)?.text).toBe("Keep going.");
    expect(entries.length).toBeLessThanOrEqual(16);
  });
  it.effect("seals the second opinion before exposing it to the first", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* simulate([
        pivot,
        { ...pivot, reason: "Poor predictive power." },
        pivot,
      ]);
      expect(calls).toHaveLength(3);
      expect(calls[1]).not.toContain(pivot.reason);
      expect(calls[2]).toContain(pivot.reason);
      expect(calls[2]).toContain("Poor predictive power.");
      expect(result.context).toContain(pivot.verify);
      expect(result.notice).toContain(pivot.next);
    }),
  );
  it.effect("keeps productive work quiet", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* simulate([stay, stay]);
      expect(calls).toHaveLength(2);
      expect(result).toBe(silent);
    }),
  );
  it.effect("rejects disagreement and a critique veto", () =>
    Effect.gen(function* () {
      expect((yield* simulate([pivot, stay])).result).toBe(disagreement);
      expect((yield* simulate([pivot, pivot, stay])).result).toBe(disagreement);
    }),
  );
  it.effect("rejects fabricated quotations and references", () =>
    Effect.gen(function* () {
      for (const invalid of [
        { ...pivot, quote: "invented report" },
        { ...pivot, evidence: "m9" },
      ]) {
        expect((yield* simulate([invalid, pivot])).result).toBe(disagreement);
        expect((yield* simulate([pivot, pivot, invalid])).result).toBe(disagreement);
      }
    }),
  );
  it.effect("vetoes a different remedy or quote even with the same category", () =>
    Effect.gen(function* () {
      for (const audit of [
        { ...pivot, next: "Collect new paid data." },
        { ...pivot, quote: "Our test ranked" },
      ]) {
        expect((yield* simulate([pivot, pivot, audit])).result).toBe(disagreement);
      }
    }),
  );
  it.effect("discards stale votes and stops further calls", () =>
    Effect.gen(function* () {
      for (const limit of [0, 1, 2, 3]) {
        const { calls, result } = yield* simulate([pivot, pivot, pivot], limit);
        expect(calls).toHaveLength(limit);
        expect(result).toBe(silent);
      }
    }),
  );
  it.effect("escalates replacement of the user's goal", () =>
    Effect.gen(function* () {
      const replace: MetaJudgment = { ...pivot, action: "ask" };
      expect((yield* simulate([replace, replace, replace])).result.context).toContain(
        "ask before replacing",
      );
    }),
  );
});
