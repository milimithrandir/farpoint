import { EnvironmentId, RunId } from "@t3tools/contracts/baseSchemas";
import { v2ThreadShell } from "./state/orchestrationV2TestFixtures.ts";
import { presentThreadShell } from "./state/models.ts";
import { expect, it } from "vite-plus/test";
import { category, command, canConfirm, projectRow } from "./farpointCommander.ts";
it("understands briefings, numbers and follow-ups", () => {
  expect(command("What needs my attention?", -1)).toEqual({ kind: "list", group: "attention" });
  expect(command("What's running?", -1)).toEqual({ kind: "list", group: "running" });
  expect(command("read number two.", -1)).toEqual({ kind: "select", index: 1 });
  expect(command("Next", 1)).toEqual({ kind: "select", index: 2 });
  expect(command("Open it", 1)).toEqual({ kind: "open", index: 1 });
  expect(command("Find studio", 0)).toEqual({ kind: "search", text: "studio" });
});
it("keeps dictated text verbatim and never converts confirmations to actions", () => {
  expect(command("Tell number two to Stop all work!", 0)).toEqual({
    kind: "send",
    index: 1,
    text: "Stop all work!",
  });
  expect(command("Reply: Are we done?", 3)).toEqual({
    kind: "send",
    index: 3,
    text: "Are we done?",
  });
  expect(command("stop one", 2)).toEqual({ kind: "stop", index: 0 });
  expect(command("yes send it", 2)).toEqual({ kind: "help" });
  expect(command("stop all", 2).kind).not.toBe("stop");
  expect(category("approval")).toBe("attention");
  expect(category("limited")).toBe("failed");
});

it("confirms only the previewed destination, permissions and run", () => {
  const env = EnvironmentId.make("lab");
  const idle = presentThreadShell(env, v2ThreadShell);
  const first = projectRow(idle, true);
  expect(canConfirm(first, first, "send")).toBe(true);
  expect(canConfirm(first, first, "stop")).toBe(false);
  for (const changed of [
    projectRow(idle, false),
    projectRow({ ...idle, hasPendingUserInput: true }, true),
    projectRow({ ...idle, runtimeMode: "approval-required" }, true),
    projectRow({ ...idle, environmentId: EnvironmentId.make("other") }, true),
    projectRow({ ...idle, updatedAt: "2026-10-25T01:00:00Z" }, true),
  ])
    expect(canConfirm(first, changed, "send")).toBe(false);
  const running = (id: string) =>
    projectRow(
      presentThreadShell(env, {
        ...v2ThreadShell,
        status: "running",
        activeRunId: RunId.make(id),
        latestRunId: RunId.make(id),
      }),
      true,
    );
  expect(canConfirm(running("a"), running("a"), "stop")).toBe(true);
  expect(canConfirm(running("a"), running("b"), "stop")).toBe(false);
  expect(canConfirm(running("a"), running("a"), "send")).toBe(false);
});

it("allows a follow-up after the latest run has completed", () => {
  const completed = projectRow(
    presentThreadShell(EnvironmentId.make("lab"), {
      ...v2ThreadShell,
      latestRunId: RunId.make("finished"),
      status: "completed",
    }),
    true,
  );
  expect(completed.status).toBe("ready");
  expect(canConfirm(completed, completed, "send")).toBe(true);
});
