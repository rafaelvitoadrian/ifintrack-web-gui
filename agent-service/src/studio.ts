import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const child = spawn(
  process.execPath,
  [
    fileURLToPath(
      new URL("../node_modules/mastra/dist/index.js", import.meta.url),
    ),
    "dev",
    "--dir",
    "src/mastra",
  ],
  {
    cwd: root,
    env: {
      ...process.env,
      AGENT_PROJECT_ROOT: root,
      MASTRA_TELEMETRY_DISABLED: "true",
    },
    stdio: "inherit",
    windowsHide: true,
  },
);
child.on("exit", (code) => {
  process.exitCode = code || 0;
});
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
