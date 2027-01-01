import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { handleRequest } from "../cloudflare/worker.js";

// A site still configured for the old chat, as an existing deployment may be.
const leftovers = {
  AKUN_API_HOST: "https://api.example",
  AKUN_AI_ENABLED: "true",
  AKUN_AI_PROVIDER: "custom",
  AKUN_AI_CUSTOM_BASE__URL: "https://ai.example/v1",
  AKUN_AI_CUSTOM_API__KEY: "provider-secret",
  AKUN_AI_CUSTOM_MODEL: "model",
};
const assets = async () =>
  new Response("<html><!--AKUN_RUNTIME--></html>", {
    headers: { "Content-Type": "text/html" },
  });

test("Tebby is the only AI address: every other one is gone and calls nobody", async (t) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    calls.push(String(input));
    return Response.json({ data: [] });
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  for (const route of ["/ai", "/ai/chat", "/ai/mcp", "/ai/config", "/ai/x"])
    for (const method of ["GET", "POST"]) {
      const response = await handleRequest(
        new Request("https://ui.example/__akun" + route, {
          method,
          headers: {
            Authorization: "Bearer t",
            "x-akun-target": "https://api.example",
          },
          ...(method === "POST" ? { body: "{}" } : {}),
        }),
        leftovers,
        assets,
      );
      assert.equal(response.status, 404, `${method} ${route}`);
      assert.match((await response.json()).error, /Tebby/);
    }
  assert.deepEqual(calls, [], "neither the provider nor the backend is asked");
});

test("the page names no AI setting except whether Tebby is available", async () => {
  const response = await handleRequest(
    new Request("https://ui.example/"),
    leftovers,
    assets,
  );
  const html = await response.text();
  assert.match(html, /"ai":\{"agentEnabled":false\}/);
  assert.doesNotMatch(html, /ai\.example|provider-secret|__akun\/ai/);
});

test("no code of the site can reach a model or an AI tool by itself", () => {
  const files = ["src", "server", "cloudflare", "functions"].flatMap((root) =>
    fs
      .readdirSync(root, { recursive: true })
      .map((file) => path.join(root, file))
      .filter((file) => /\.(c|m)?jsx?$/.test(file)),
  );
  assert.ok(files.length > 40);
  for (const file of files)
    assert.doesNotMatch(
      fs.readFileSync(file, "utf8"),
      /chat\/completions|ninerouter|\/__akun\/ai\/(chat|mcp|config)|AKUN_AI_|chat lama/i,
      file,
    );
});
