import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";

function akunRuntime(agentEnabled, env) {
  return {
    name: "akun-runtime",
    apply: "serve",
    transformIndexHtml(html) {
      const schedule = JSON.stringify({
        dailyScheduleHost: env.AKUN_DAILY_SCHEDULE_HOST || "",
        schedulerSession: env.AKUN_DAILY_SCHEDULE_AUTH === "session",
        defaultHost: env.AKUN_API_HOST,
      }).replaceAll("<", "\\u003c");
      const runtime = `<script>window.__AKUN_RUNTIME__={...${schedule},mode:"proxy",appMode:"development",proxyPrefix:"/__akun",proxyTargetHeader:"x-akun-target",ai:{agentEnabled:${agentEnabled}}};<\/script>`;
      return html.replace("<!--AKUN_RUNTIME-->", runtime);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const proxyTarget = env.AKUN_DEV_PROXY || "http://127.0.0.1:5187";

  return {
    plugins: [akunRuntime(env.AKUN_MASTRA_ENABLED === "true", env), tailwindcss()],
    server: {
      host: "127.0.0.1",
      port: 5186,
      proxy: {
        "/__akun/agent": {
          target: env.AKUN_AGENT_PROXY || "http://127.0.0.1:4111",
          changeOrigin: false,
        },
        "/__akun": {
          target: proxyTarget,
          changeOrigin: false,
        },
        "/__ping": {
          target: proxyTarget,
          changeOrigin: false,
        },
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
    },
    preview: {
      port: 4186,
      proxy: {
        "/__akun": { target: proxyTarget, changeOrigin: false },
        "/__ping": { target: proxyTarget, changeOrigin: false },
      },
    },
  };
});
