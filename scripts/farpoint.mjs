// Keep a development checkout independent of an installed upstream client.
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeChildProcess from "node:child_process";

const home = process.env.FARPOINT_HOME || NodePath.join(NodeOS.homedir(), ".farpoint");
const child = NodeChildProcess.spawn(
  process.execPath,
  ["scripts/dev-runner.ts", "dev", "--home-dir", home],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      T3CODE_HOME: home,
      T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "false",
      T3CODE_PORT_OFFSET: process.env.FARPOINT_PORT_OFFSET || "191",
      T3CODE_TELEMETRY_ENABLED: "false",
      T3CODE_TELEMETRY_TIER: "",
    },
  },
);
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  process.exitCode = code ?? (signal === "SIGINT" ? 130 : 1);
});
