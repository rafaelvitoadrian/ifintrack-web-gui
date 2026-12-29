const path = require("node:path");
const { spawn } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
function launch(args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  children.push(child);
  child.on("error", () => stop(1));
  child.on("exit", (code) => stop(code || 0));
  return child;
}
process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
(async () => {
  // AKUN_DEV_PROXY means the caller intentionally provides another gateway.
  if (!process.env.AKUN_DEV_PROXY) {
    launch(["server/serve.cjs"]);
    let ready = false;
    for (let attempt = 0; attempt < 40 && !stopping; attempt++) {
      try {
        const res = await fetch("http://127.0.0.1:5187/__ping", {
          signal: AbortSignal.timeout(500),
        });
        ready = res.ok;
      } catch {}
      if (ready) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!ready) {
      console.error("Gateway IFINTRACK belum siap pada port 5187.");
      stop(1);
      return;
    }
  }
  if (stopping) return;
  const vite = path.join(
    path.dirname(require.resolve("vite/package.json")),
    "bin/vite.js",
  );
  launch([
    vite,
    "--host",
    "127.0.0.1",
    "--port",
    "5186",
    "--strictPort",
    ...process.argv.slice(2),
  ]);
})().catch(() => stop(1));
