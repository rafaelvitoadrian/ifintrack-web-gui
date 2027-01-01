#!/usr/bin/env node
/*
 * IFINTRACK / server/serve.cjs
 * ---------------------------------------------------------------------------
 * Server statis + proxy mandiri untuk IFINTRACK.
 *
 * Kenapa perlu? akunkeuangan-service-v2 tidak punya konfigurasi CORS, dan
 * Spring Security-nya hanya mengizinkan /api/v1/user/* dan /api/v1/integration/*.
 * Kalau UI di-host di server lain, browser akan memblokir cross-origin request.
 *
 * Cara kerja:
 *   - File statis (index.html, css, js) disajikan dari folder dist/.
 *   - index.html diberi sisipan  window.__AKUN_RUNTIME__ = {mode:'proxy', ...}
 *     supaya front-end tahu harus memakai mode proxy.
 *   - Semua request yang diawali /__akun diteruskan ke host yang ditentukan
 *     pada form login, lewat header  x-akun-target: http://localhost:8081
 *
 * Tidak ada dependency. Hanya modul bawaan Node.js.
 *
 * Pakai:
 *   node server/serve.cjs
 *   node server/serve.cjs --port 5187 --host 127.0.0.1
 *   AKUN_UI_PORT=5187 node server/serve.cjs
 */

"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { URL } = require("url");
const { randomUUID } = require("crypto");
const { ngrokHeaders } = require("./backend-headers.js");
const { securityHeaders, nonceScripts } = require("./security-headers.js");

// Vite serves source during development; this gateway serves compiled assets.
const APP_DIR = path.resolve(__dirname, "..");
const UI_DIR = path.join(APP_DIR, "dist");
const PROXY_PREFIX = "/__akun";
const TARGET_HEADER = "x-akun-target";
const PROXIED_PREFIXES = [
  "/api/",
  "/event",
  "/fileupload",
  "/actuator",
  "/admin",
];

/* ------------------------------------------------------------------ config file
 * Format sama seperti application.properties di backend: KEY=value, '#' komentar.
 * Lokasi default: new-gen/app/etc/app.config
 * Bisa diubah lewat AKUN_GUI_CONFIG atau flag --config.
 */
const DEFAULT_CONFIG_FILE = path.join(APP_DIR, "etc", "app.config");

function loadConfigFile(file) {
  const out = {};
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { values: out, exists: false, file };
  }
  raw.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("!")) return;
    const eq = trimmed.indexOf("=");
    if (eq < 0) return;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    // Buang tanda kutip pembungkus bila ada.
    if (value.length > 1 && /^["'].*["']$/.test(value))
      value = value.slice(1, -1);
    if (key) out[key] = value;
  });
  return { values: out, exists: true, file };
}

/* Ambil nilai pertama yang benar-benar terisi. Urutan: environment dulu,
   baru file config (env harus menang supaya bisa dipakai di docker run -e). */
function pick(cfg, env, keys, fallback) {
  for (const k of keys) {
    if (env && env[k] !== undefined && env[k] !== "") return env[k];
  }
  for (const k of keys) {
    if (cfg && cfg[k] !== undefined && cfg[k] !== "") return cfg[k];
  }
  return fallback;
}

/* ------------------------------------------------------------------ args */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port" || a === "-p") {
      const raw = argv[++i];
      const n = Number(raw);
      // NaN adalah falsy, jadi harus dicek eksplisit - kalau tidak, nilai
      // "--port abc" diam-diam jatuh ke bawaan dan bug-nya sulit dilacak.
      if (!Number.isFinite(n)) {
        console.error(`--port harus angka, bukan "${raw}"`);
        process.exit(1);
      }
      out.port = n;
    } else if (a === "--host" || a === "-h") out.bind = argv[++i];
    else if (a === "--api" || a === "--default-api") out.defaultApi = argv[++i];
    else if (a === "--config") out.config = argv[++i];
    else if (a === "--ai-config" || a === "--ai-env") out.aiConfig = argv[++i];
    else if (a === "--help") out.help = true;
  }
  return out;
}
const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log(`
IFINTRACK Gateway - static server + proxy

  node serve.js [options]

Options:
  -p, --port <n>      Port UI            (default: 3000)
  -h, --host <addr>   Bind address       (default: 127.0.0.1)
      --api <host>    Host API default   (default: dari config / AKUN_API_HOST)
      --config <file> Path file config   (default: ${DEFAULT_CONFIG_FILE})
      --ai-config <f> Path file env AI   (default: /opt/akungui/etc/ai/ai.env)
      --help          Tampilkan bantuan

Urutan prioritas (yang paling tinggi menang):
  flag CLI  >  environment  >  file config  >  nilai bawaan

Key yang dibaca dari file config:
  server.port                 = 3000
  server.address              = 0.0.0.0
  akun.api.default-host       = https://api-ifintrack.rafaelvito.online
  akun.api.allowed-hosts      = https://backend-lain.example   (pisahkan dengan koma)

Konfigurasi AI dibaca dari file env TERPISAH (ai.*), example:
  ai.enabled=true
  ai.provider=custom
  ai.custom.base-url=https://yamanomusume.my.id/v1
  ai.custom.api-key=<server-side-secret>
  ai.custom.model=delisto/deepseek-v4.1-flash

API key AI hanya dipakai di server dan tidak pernah dikirim ke browser.
`);
  process.exit(0);
}

const configFile =
  args.config || process.env.AKUN_GUI_CONFIG || DEFAULT_CONFIG_FILE;
const { values: cfg, exists: cfgExists } = loadConfigFile(configFile);

/* ------------------------------------------------------------------ AI
 * Konfigurasi AI ada di file ENV TERPISAH supaya pemetaan masukan API
 * (9router / provider custom) tidak bercampur dengan konfigurasi server.
 * Env Process masih menang, jadi `docker run -e` bisa menimpa.
 */
const AI_ENV_FILE =
  args.aiConfig ||
  process.env.AKUN_AI_CONFIG ||
  cfg["ai.env-file"] ||
  (fs.existsSync(path.join(APP_DIR, "etc", "ai.env"))
    ? path.join(APP_DIR, "etc", "ai.env")
    : fs.existsSync("/opt/akungui/etc/ai/ai.env")
      ? "/opt/akungui/etc/ai/ai.env"
      : path.join(APP_DIR, "etc", "ai.env"));
const AI_PREFIX = PROXY_PREFIX + "/ai";
const aiGateway = require("./ai.js");
const mcpGateway = require("./mcp.js");
const aiCfg = aiGateway.buildAiConfig({
  envFile: AI_ENV_FILE,
  env: process.env,
  log,
});

// CLI menang atas semuanya; kalau tidak ada CLI, pakai env; lalu file config.
const PORT = Number(
  args.port ||
    pick(cfg, process.env, ["server.port", "AKUN_UI_PORT", "port"], 5187),
);
const BIND =
  args.bind ||
  pick(
    cfg,
    process.env,
    ["server.address", "AKUN_UI_HOST", "host"],
    "127.0.0.1",
  );
const DEFAULT_API = normalizeHost(
  args.defaultApi ||
    pick(
      cfg,
      process.env,
      ["akun.api.default-host", "AKUN_API_HOST", "api.host", "api-host"],
      "https://api-ifintrack.rafaelvito.online",
    ),
);
const APP_MODE = String(
  pick(cfg, process.env, ["app.mode", "AKUN_APP_MODE"], "production"),
).toLowerCase();
if (!["development", "production"].includes(APP_MODE)) {
  console.error(`app.mode tidak valid: ${APP_MODE}`);
  process.exit(1);
}

if (!Number.isFinite(PORT) || PORT < 1 || PORT > 65535) {
  console.error(`Port tidak valid: ${PORT}`);
  process.exit(1);
}

function normalizeHost(raw) {
  let host = String(raw || "").trim();
  if (!host) return "http://localhost:8081";
  if (!/^https?:\/\//i.test(host)) host = "http://" + host;
  return host.replace(/\/+$/, "");
}

/* ----------------------------------------------------------- allowed hosts
 * Tanpa daftar ini server menjadi proxy terbuka: siapa pun yang dapat
 * menjangkaunya bisa membuka alamat di jaringan internal. */
const ALLOWED_TARGETS = new Set(
  [
    "https://api-ifintrack.rafaelvito.online",
    DEFAULT_API,
    process.env.AKUN_DAILY_SCHEDULE_HOST,
    ...String(
      pick(
        cfg,
        process.env,
        ["akun.api.allowed-hosts", "AKUN_ALLOWED_BACKENDS"],
        "",
      ),
    ).split(","),
  ]
    .filter((host) => host && host.trim())
    .map(normalizeHost),
);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const hostnameOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
};

/** Backend milik daftar, atau backend di komputer ini bila UI juga dibuka dari sini. */
function targetAllowed(req, raw) {
  const target = normalizeHost(raw || DEFAULT_API);
  return (
    ALLOWED_TARGETS.has(target) ||
    (LOOPBACK.has(BIND) &&
      LOOPBACK.has(hostnameOf("http://" + req.headers.host)) &&
      LOOPBACK.has(hostnameOf(target)))
  );
}

/** Situs lain di browser yang sama tidak boleh memakai gateway ini. */
function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}
const FORBIDDEN_TARGET =
  "Server ini tidak diizinkan. Tambahkan alamatnya ke AKUN_ALLOWED_BACKENDS lalu jalankan ulang.";

/* ------------------------------------------------------------------ mime */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

function log(...args) {
  const ts = new Date().toISOString().slice(11, 19);
  if (args[0] === "ai.trace") {
    console.log(
      `[${ts}]`,
      JSON.stringify({ service: "akunkeuangan-ai", ...args[1] }),
    );
    return;
  }
  console.log(`[${ts}]`, ...args);
}

/* ------------------------------------------------------- runtime inject */
// Ke browser hanya dikirim status AI (ada/tidak, provider, model) - API key
// TIDAK pernah keluar dari server.
const RUNTIME_SNIPPET =
  "<script>window.__AKUN_RUNTIME__=" +
  JSON.stringify({
    mode: "proxy",
    appMode: APP_MODE,
    proxyPrefix: PROXY_PREFIX,
    proxyTargetHeader: TARGET_HEADER,
    ai: {
      enabled: aiCfg.enabled,
      prefix: AI_PREFIX,
      provider: aiCfg.provider,
      agentEnabled: process.env.AKUN_MASTRA_ENABLED === "true",
    },
  }).replaceAll("<", "\\u003c") +
  ";</script>";

/* ------------------------------------------------------------ static */
function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendJson(res, 400, { error: "Bad request" });
  }
  if (pathname === "/" || pathname === "") pathname = "/index.html";

  const filePath = path.join(
    UI_DIR,
    path.normalize(pathname).replace(/^(\.\.[/\\])+/, ""),
  );
  if (!filePath.startsWith(UI_DIR + path.sep) || filePath.includes("\0")) {
    return sendJson(res, 403, { error: "Forbidden" });
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      return sendJson(res, 404, { error: "Not found", path: pathname });
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";

    if (ext === ".html") {
      fs.readFile(filePath, "utf8", (readErr, html) => {
        if (readErr) return sendJson(res, 500, { error: "read failed" });
        const nonce = randomUUID();
        const injected = nonceScripts(
          html.replace("<!--AKUN_RUNTIME-->", RUNTIME_SNIPPET),
          nonce,
        );
        res.writeHead(200, {
          ...securityHeaders({ nonce }),
          "Content-Type": type,
          "Cache-Control": "no-store",
          "X-Akun-Ui-Mode": "proxy",
        });
        res.end(injected);
      });
      return;
    }

    res.writeHead(200, {
      ...securityHeaders(),
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Akun-Ui-Mode": "proxy",
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...securityHeaders({ api: true }),
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/* ------------------------------------------------------------- proxy */
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
  TARGET_HEADER,
  "origin",
  "referer",
  "cookie",
  "x-forwarded-for",
]);

// Penanda bahwa response ini dibuat OLEH PROXY, bukan diteruskan dari target.
// Front-end memakainya agar "target tidak terjangkau" tidak dianggap "host hidup".
const PROXY_ERROR_HEADER = "x-akun-proxy-error";

function proxy(req, res, url) {
  const rawTarget = req.headers[TARGET_HEADER];
  const target = normalizeHost(rawTarget || DEFAULT_API);

  let targetUrl;
  try {
    const targetBase = new URL(target);
    const basePath = targetBase.pathname.replace(/\/+$/, "");
    const requestPath = url.pathname.slice(PROXY_PREFIX.length);
    targetUrl = new URL(
      basePath + requestPath + (url.search || ""),
      targetBase.origin,
    );
  } catch (e) {
    return sendJson(res, 400, { error: "Target host tidak valid: " + target });
  }

  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) headers[k] = v;
  }
  // Preserve end-to-end auth and origin headers required by upstream services.
  headers.host = targetUrl.host;
  Object.assign(headers, ngrokHeaders(targetUrl));

  const client = targetUrl.protocol === "https:" ? https : http;
  const options = {
    protocol: targetUrl.protocol,
    hostname: targetUrl.hostname,
    port: targetUrl.port || (targetUrl.protocol === "https:" ? 443 : 80),
    path: targetUrl.pathname + targetUrl.search,
    method: req.method,
    headers,
  };

  const started = Date.now();
  const upstream = client.request(options, (upRes) => {
    const outHeaders = {};
    for (const [k, v] of Object.entries(upRes.headers)) {
      if (/^(transfer-encoding|set-cookie|access-control-.*)$/i.test(k))
        continue;
      outHeaders[k] = v;
    }
    for (const [k, v] of Object.entries(securityHeaders({ api: true })))
      outHeaders[k.toLowerCase()] = v;
    outHeaders["cache-control"] = "no-store";
    res.writeHead(upRes.statusCode || 502, outHeaders);
    upRes.pipe(res);
    log(
      `${req.method} ${url.pathname} -> ${target}${url.pathname.slice(PROXY_PREFIX.length)} ${upRes.statusCode} ${Date.now() - started}ms`,
    );
  });

  upstream.on("error", (err) => {
    log(
      `${req.method} ${url.pathname} -> ${target} ERROR ${err.code || err.message}`,
    );
    if (!res.headersSent) {
      const payload = {
        error: `Tidak bisa menghubungi ${target}`,
        detail: err.code || err.message,
        hint: "Pastikan service sedang berjalan dan host yang diisi di form login benar.",
      };
      const body = JSON.stringify(payload);
      res.writeHead(502, {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store",
        [PROXY_ERROR_HEADER]: "target-unreachable",
      });
      res.end(body);
    } else {
      res.destroy();
    }
  });

  req.pipe(upstream);
}

/* -------------------------------------------------------------- server */
const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://localhost");
  } catch (e) {
    return sendJson(res, 400, { error: "Bad request" });
  }

  if (url.pathname.startsWith(PROXY_PREFIX + "/")) {
    if (!sameOrigin(req))
      return sendJson(res, 403, { error: "Origin tidak diizinkan." });
    if (!targetAllowed(req, req.headers[TARGET_HEADER]))
      return sendJson(res, 403, { error: FORBIDDEN_TARGET });
  }

  if (url.pathname.startsWith(PROXY_PREFIX + "/agent/")) {
    if (process.env.AKUN_MASTRA_ENABLED !== "true")
      return sendJson(res, 503, { error: "Asisten baru belum diaktifkan." });
    // Fixed server-side target, never a user-controlled proxy destination.
    const agentTarget = new URL(
      process.env.AKUN_AGENT_PROXY || "http://127.0.0.1:4111",
    );
    const transport = agentTarget.protocol === "https:" ? https : http;
    const upstream = transport.request(
      new URL(url.pathname, agentTarget),
      {
        method: req.method,
        headers: { ...req.headers, host: agentTarget.host },
      },
      (response) => {
        res.writeHead(response.statusCode, response.headers);
        response.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent)
        sendJson(res, 503, { error: "Asisten belum dapat dihubungi." });
      else res.destroy();
    });
    res.on("close", () => {
      if (!res.writableEnded) upstream.destroy();
    });
    req.pipe(upstream);
    return;
  }
  if (url.pathname === AI_PREFIX + "/mcp") {
    return mcpGateway.handleNode(req, res, { enabled: aiCfg.enabled });
  }
  // Gateway AI ditangani DI SERVER, bukan ikut proxy ke backend.
  // Harus dicek sebelum proxy: /__akun/ai/... akan ikut ter-rewrite ke host
  // backend kalau tidak di-branch lebih dulu.
  if (url.pathname === AI_PREFIX + "/chat") {
    return aiGateway.handleChat(req, res, url, {
      cfg: aiCfg,
      sendJson,
      log,
      targetAllowed: (target) => targetAllowed(req, target),
    });
  }
  if (url.pathname === AI_PREFIX + "/config") {
    // Endpoint publik: cukup statusnya, bukan alamat penyedia atau lokasi berkas.
    return sendJson(res, 200, {
      enabled: aiCfg.enabled,
      vision: { enabled: aiGateway.visionReady(aiCfg) },
      active: { ready: aiGateway.activeProvider(aiCfg).ready },
    });
  }

  if (
    url.pathname === PROXY_PREFIX ||
    url.pathname.startsWith(PROXY_PREFIX + "/")
  ) {
    return proxy(req, res, url);
  }

  // health UI server
  if (url.pathname === "/__ping") {
    return sendJson(res, 200, { ui: "up", mode: "proxy" });
  }

  return serveStatic(req, res, url);
});

server.listen(PORT, BIND, () => {
  const lanIps =
    BIND === "0.0.0.0"
      ? Object.values(os.networkInterfaces())
          .flat()
          .filter((n) => n && n.family === "IPv4" && !n.internal)
          .map((n) => n.address)
      : [];

  console.log("");
  console.log("  IFINTRACK Gateway");
  console.log("  ─────────────────────────────────────────────");
  console.log(
    `  Config   : ${configFile}${cfgExists ? "" : "  (tidak ada - pakai nilai bawaan)"}`,
  );
  if (lanIps.length) {
    console.log(`  Bind      : 0.0.0.0:${PORT}  (terbuka ke jaringan)`);
    lanIps.forEach((ip) => console.log(`  UI (LAN)  : http://${ip}:${PORT}`));
    console.log(`  UI (lokal): http://localhost:${PORT}`);
  } else {
    console.log(`  UI        : http://${BIND}:${PORT}`);
  }
  console.log(`  Default   : ${DEFAULT_API}`);
  console.log("  Mode      : proxy (x-akun-target dipilih dari form login)");
  console.log("");
  console.log("  AI");
  console.log("  ─────────────────────────────────────────────");
  console.log(
    `  Env file  : ${AI_ENV_FILE}${aiCfg.envFileExists ? "" : "  (tidak ada - pakai env/default)"}`,
  );
  if (!aiCfg.enabled) {
    console.log("  Status    : DIMATIKAN (ai.enabled=false)");
  } else if (aiCfg.provider === "custom" && aiCfg.custom.baseUrl) {
    console.log(
      `  Provider  : custom -> ${aiCfg.custom.baseUrl}${aiCfg.custom.path}`,
    );
    console.log(`  Model     : ${aiCfg.custom.model || "(tidak diisi)"}`);
  } else {
    const nr = aiCfg.ninerouter;
    console.log(`  Provider  : 9router -> ${nr.baseUrl}${nr.path}`);
    console.log(
      `  API key   : ${nr.apiKey ? "terisi (" + nr.apiKey.length + " karakter)" : "KOSONG - set ai.ninerouter.api-key"}`,
    );
    console.log(`  Model     : ${nr.chain.join("  ->  ")}`);
    if (aiCfg.custom.baseUrl)
      console.log(
        `  Fallback  : custom -> ${aiCfg.custom.baseUrl}${aiCfg.custom.path}`,
      );
  }
  console.log("");
  console.log("  Host API tetap bisa diganti kapan saja di halaman login.");
  console.log(
    "  Backend tidak perlu diubah / tidak ada konfigurasi CORS needed.",
  );
  if (lanIps.length) {
    console.log("");
    console.log("  [PENTUNG] Akses dari device lain:");
    console.log(
      '  field "Host API" di form login jangan diisi localhost/127.0.0.1 -',
    );
    console.log(
      "  itu akan menunjuk ke device CLIENT, bukan ke server backend.",
    );
    console.log(
      `  Isi alamat yang terjangkau dari device itu, mis. ${lanIps[0]}:<port-backend>.`,
    );
  }
  console.log("");
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\nPort ${PORT} sudah dipakai. Ubah "server.port" di ${configFile} atau pakai --port.\n`,
    );
  } else {
    console.error(err);
  }
  process.exit(1);
});

process.on("SIGINT", () => {
  console.log("\nServer dihentikan.");
  process.exit(0);
});
