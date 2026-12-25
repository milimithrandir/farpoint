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
  goal: "Win the competition without new spending.",
  strategy: "Optimize using a small panel.",
  assumption: "The panel reliably predicts the final ranking.",
  action: "measure",
  evidence: "m1",
  quote: "winner 4th, 23rd and 9th",
  reason: "The proxy is unstable.",
  next: "Calibrate against existing data.",
  verify: "Check rank agreement.",
};
const stay: MetaJudgment = { ...pivot, action: "continue" };
const simulate = Effect.fn("simulate")(function* (
  votes: (MetaJudgment | { agree: boolean })[],
  stopAfter = 3,
) {
  const calls: string[] = [];
  const result = yield* review({
    messages,
    modelSelection,
    cwd: ".",
    current: Effect.sync(() => calls.length < stopAfter),
    generate: (input) => {
      expect(input.modelSelection).toBe(modelSelection);
      expect(input.phase).toBe(calls.length === 0 ? "assess" : "confirm");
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
  test("checks every ten turns with no midpoint exception", () => {
    expect(Array.from({ length: 31 }, (_, i) => i + 1).filter(due)).toEqual([11, 21, 31]);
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
  it.effect("asks only for agreement with the complete evidence-backed assessment", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* simulate([pivot, { agree: true }]);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toContain("goal, strategy, assumption");
      expect(calls[0]).toContain("Keep going.");
      expect(calls[1]).toContain(JSON.stringify(pivot));
      expect(calls[1]).toContain('{"agree":false}');
      for (const field of [pivot.goal, pivot.strategy, pivot.assumption, pivot.verify])
        expect(result.context).toContain(field);
      expect(result.notice).toContain(pivot.next);
    }),
  );
  it.effect("keeps productive work quiet without a second call", () =>
    Effect.gen(function* () {
      const { calls, result } = yield* simulate([stay]);
      expect(calls).toHaveLength(1);
      expect(result).toBe(silent);
    }),
  );
  it.effect("requires explicit agreement and never accepts a counterproposal", () =>
    Effect.gen(function* () {
      expect((yield* simulate([pivot, { agree: false }])).result).toBe(disagreement);
      expect((yield* simulate([pivot, pivot])).result).toBe(disagreement);
    }),
  );
  it.effect("rejects unsupported changes before seeking agreement", () =>
    Effect.gen(function* () {
      for (const invalid of [
        { ...pivot, quote: "invented report" },
        { ...pivot, evidence: "m9" },
        { ...pivot, goal: " " },
        { ...pivot, strategy: "" },
        { ...pivot, assumption: "" },
      ]) {
        const { calls, result } = yield* simulate([invalid]);
        expect(calls).toHaveLength(1);
        expect(result).toBe(disagreement);
      }
    }),
  );
  it.effect("discards stale decisions and stops further calls", () =>
    Effect.gen(function* () {
      for (const limit of [0, 1, 2]) {
        const { calls, result } = yield* simulate([pivot, { agree: true }], limit);
        expect(calls).toHaveLength(limit);
        expect(result).toBe(silent);
      }
    }),
  );
  it.effect("escalates replacement of the user's goal", () =>
    Effect.gen(function* () {
      expect(
        (yield* simulate([{ ...pivot, action: "ask" }, { agree: true }])).result.context,
      ).toContain("ask before replacing");
    }),
  );
});
