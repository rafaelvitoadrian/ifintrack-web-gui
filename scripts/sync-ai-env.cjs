// Read values only in memory and transmit them to Wrangler through stdin.
// Never create a secret-bearing file, argument, log, or frontend variable.
const path = require("node:path");
const { spawn } = require("node:child_process");
const { loadEnvFile } = require("../server/ai.js");

const source =
  process.env.AKUN_AI_ENV_FILE ||
  path.resolve(__dirname, "../etc/ai.env");
const loaded = loadEnvFile(source);
if (!loaded.exists) {
  console.error("AI env source file does not exist.");
  process.exit(1);
}
const secrets = {};
for (const [key, value] of Object.entries(loaded.values)) {
  const name = key.startsWith("ai.")
    ? "AKUN_AI_" +
      key.slice(3).replaceAll("-", "__").replaceAll(".", "_").toUpperCase()
    : key.startsWith("AKUN_AI_")
      ? key
      : null;
  if (!name)
    throw new Error("Unexpected non-AI configuration key; nothing uploaded.");
  if (Object.hasOwn(secrets, name))
    throw new Error("Duplicate AI variable mapping; nothing uploaded.");
  secrets[name] = String(value);
}
const names = Object.keys(secrets).sort();
if (!names.length)
  throw new Error("No AI configuration found; nothing uploaded.");
if (process.argv.includes("--check")) {
  console.log(
    JSON.stringify({
      project: "fintrack-new-gen",
      count: names.length,
      names,
      emptyCount: Object.values(secrets).filter((value) => value === "").length,
    }),
  );
} else {
  const wrangler = path.join(
    path.dirname(require.resolve("wrangler/package.json")),
    "bin/wrangler.js",
  );
  const child = spawn(
    process.execPath,
    [wrangler, "pages", "secret", "bulk", "--project-name", "fintrack-new-gen"],
    {
      cwd: path.resolve(__dirname, ".."),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  // Wrangler's output is deliberately suppressed to avoid echoing secret data
  // in an upstream error. Only the final exit code and names are reported.
  child.stdout.resume();
  child.stderr.resume();
  child.on("error", () => {
    console.error("Unable to start Wrangler secret upload.");
    process.exitCode = 1;
  });
  child.on("close", (code) => {
    if (code !== 0) {
      console.error("AI secret upload failed; secret values were not logged.");
      process.exitCode = 1;
    } else
      console.log(
        JSON.stringify({
          project: "fintrack-new-gen",
          uploaded: names.length,
          names,
        }),
      );
  });
  child.stdin.on("error", () => {});
  child.stdin.end(JSON.stringify(secrets));
}
