import * as NodeOS from "node:os";
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Profile selection precedes the Effect runtime.
import * as NodePath from "node:path";

// Set these before Electron resolves its profile and starts the bundled backend.
// A launch from an upstream terminal may inherit the other app's T3CODE_HOME.
// oxlint-disable-next-line t3code/no-global-process-runtime -- HostProcess is unavailable until main loads.
if (process.platform === "darwin") {
  process.env.T3CODE_HOME =
    process.env.FARPOINT_HOME?.trim() || NodePath.join(NodeOS.homedir(), ".farpoint");
  process.env.T3CODE_DISABLE_AUTO_UPDATE = "true";
  process.env.T3CODE_TELEMETRY_ENABLED = "false";
  delete process.env.T3CODE_TELEMETRY_TIER;
}

require("./compileCache.cjs");
require("./main.cjs");
